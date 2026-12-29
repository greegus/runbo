<script setup lang="ts">
import { v4 as uuid } from 'uuid'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import catSticker from '@/assets/stickers/cat-peek.webp'
import dogeSticker from '@/assets/stickers/doge-peek.webp'
import escobarSticker from '@/assets/stickers/escobar-peek.webp'
import forestSticker from '@/assets/stickers/forest-peek.webp'
import BodyweightSheet from '@/components/BodyweightSheet.vue'
import DiagnosticsList from '@/components/DiagnosticsList.vue'
import ReadinessSheet from '@/components/ReadinessSheet.vue'
import SheetRow from '@/components/SheetRow.vue'
import ComebackCard from '@/components/today/ComebackCard.vue'
import ReplacePicker from '@/components/today/ReplacePicker.vue'
import TodayCard from '@/components/today/TodayCard.vue'
import { READINESS_CHECK } from '@/constants/features'
import type { Diagnostic } from '@/liftoscript/diagnostics'
import { strengthHeadline } from '@/session/strengthHeadline'
import { buildStrengthPlan, draftFromPlan } from '@/session/strengthSession'
import { buildToday, comebackPatch, replacedOutcome, swappedOutcome, type TodayOverride } from '@/session/today'
import { useBodyweightStore } from '@/stores/bodyweight'
import { useProfileStore } from '@/stores/profile'
import { type SessionDraft, useSessionsStore } from '@/stores/sessions'
import { planCardioWeek } from '@/training/cardioPlan'
import type { ReplacementOption } from '@/training/composer'
import type { ReadinessInput } from '@/training/readiness'
import { plannedCardioDays } from '@/training/schedule'
import type { PlannedItem, Session } from '@/types'
import { startOfWeekMonday, toIso } from '@/utils/date'

/**
 * The home screen: one card, one tap to the bar.
 *
 * The clock is read here and nowhere else below, and threaded into every pure
 * call as `todayIso`. Every decision (rest day, swap,
 * replace, deload, streak, tiles) comes from `buildToday`; this view only owns the
 * async edges: starting a session, accepting a comeback, saving a weight.
 */
const router = useRouter()
const profileStore = useProfileStore()
const sessionsStore = useSessionsStore()
const bodyweightStore = useBodyweightStore()

/**
 * The clock is read here and only here: once on mount, again whenever the app is
 * re-activated, and once more immediately before a write. A phone app is left
 * open across midnight as a matter of course, and a session started at 00:30
 * against yesterday's date is misfiled in the rollup, the streak and the cursor.
 */
const todayIso = ref(toIso(new Date()))

const model = computed(() =>
  profileStore.profile ? buildToday(profileStore.profile, sessionsStore.weekSessions, todayIso.value) : null,
)

/**
 * A swap or a replacement is a pure recomposition and persists
 * NOTHING: the program day (or the prescription) the athlete actually trains is
 * recorded on the session, `finishSession` derives the cursor from that, and the
 * composer re-plans the rest of the week around the logged day. So the chosen
 * item lives here, in local state, until the session document is created.
 */
const override = ref<TodayOverride | null>(null)

const item = computed<PlannedItem | null>(() => (override.value ? override.value.item : (model.value?.item ?? null)))

/** The day's mascot, by what the day holds. Widths keep the four at one scale. */
const STICKERS = {
  sauna: { src: catSticker, width: 'w-[min(76vw,18.5rem)]' },
  strength: { src: dogeSticker, width: 'w-[min(72vw,18rem)]' },
  cardio: { src: forestSticker, width: 'w-[min(80vw,20rem)]' },
  rest: { src: escobarSticker, width: 'w-[min(80vw,20rem)]' },
}

// A claimed sauna is recovery whatever else today holds, and has its own.
const sticker = computed(() => STICKERS[model.value?.saunaClaimed ? 'sauna' : (item.value?.kind ?? 'rest')])

/**
 * Derived from the EFFECTIVE item, not from the model: a swapped or replaced
 * strength day is exactly the case where the athlete has no idea what weight is
 * coming, and `model.headline` only ever describes the originally planned item.
 */
const headline = computed(() =>
  item.value?.kind === 'strength' && profileStore.profile
    ? strengthHeadline(profileStore.profile, item.value.programDay)
    : null,
)

const busy = ref(false)
const startError = ref<string | null>(null)
/** A program that does not prescribe cannot start a session; the parser says why. */
const planDiagnostics = ref<Diagnostic[]>([])

const readinessOpen = ref(false)
const pendingItem = ref<PlannedItem | null>(null)

const comebackProposal = computed(() => model.value?.resolution.comebackProposal ?? null)
/** Local only: dismissing persists nothing, so the offer returns while the gap holds. */
const comebackDismissed = ref(false)
const comebackBusy = ref(false)
const comebackError = ref<string | null>(null)

const bodyweightBusy = ref(false)
const bodyweightError = ref<string | null>(null)
const bodyweightOpen = ref(false)
const todayBodyweight = computed(() => bodyweightStore.entryOn(todayIso.value))
const bodyweightLabel = computed(() => (todayBodyweight.value ? "Today's bodyweight" : 'Log bodyweight'))

function openBodyweight(): void {
  bodyweightError.value = null
  bodyweightOpen.value = true
}

/**
 * The auth store binds the profile and the sessions, but not the weights — so
 * this view owns both the bind and the teardown. It is driven by the uid, not by
 * the list being empty: a second account signing in without a reload would
 * otherwise keep reading the first account's rows.
 */
watch(
  () => profileStore.profile?.id,
  (uid) => {
    if (uid) bodyweightStore.bind(uid)
    else bodyweightStore.reset()
  },
  { immediate: true },
)

function refreshToday(): void {
  const now = toIso(new Date())
  if (now === todayIso.value) return

  const previousWeek = startOfWeekMonday(todayIso.value)
  todayIso.value = now
  // A swap or a replacement belongs to the day it was made on.
  override.value = null
  comebackDismissed.value = false

  // The live window is anchored on the week it was bound in.
  const uid = profileStore.profile?.id
  if (uid && startOfWeekMonday(now) !== previousWeek) sessionsStore.bind(uid, now)
}

function onVisible(): void {
  if (document.visibilityState === 'visible') refreshToday()
}

/**
 * DECISION: the block is rolled forward here, over blocks that have ENDED, and
 * never over the one on screen — adopting the current block would re-anchor it
 * while the planner keeps planning from that anchor, so today's prescription
 * would jump mid-block. `adoptCardioBlock` is idempotent (it refuses an action
 * the stored anchor no longer matches), so a second tab, a reload or a stale
 * snapshot is a no-op; one block is adopted per snapshot and the listener echo
 * re-fires this watcher until the state reaches today.
 *
 * `planCardioWeek` is called directly rather than through `planWeek`: the write
 * needs the mesocycle numbers and nothing else, and composing a week around them
 * only invited the anchor of the composed week and the anchor of the block to
 * disagree.
 */
let adopting = false

async function adoptEndedCardioBlocks(): Promise<void> {
  const profile = profileStore.profile
  if (!profile || adopting) return

  // An empty session list before the first snapshot is not an absence. The
  // rollover reads "nothing in the window" as a missed block, so acting on a
  // list that has not arrived yet would skip a block the athlete had trained
  // and freeze their mesocycle where it stood.
  if (!sessionsStore.isLoaded) return

  const action = profileStore.pendingCardioBlock(sessionsStore.weekSessions, todayIso.value)
  if (action.kind === 'idle') return

  adopting = true
  try {
    const plan =
      action.kind === 'advance'
        ? planCardioWeek(profile.cardioTrack, action.ratio, plannedCardioDays(profile.availability))
        : undefined

    await profileStore.adoptCardioBlock(action, plan)
  } catch (error) {
    console.error('[today] could not adopt the cardio block', error)
  } finally {
    adopting = false
  }
}

watch(
  () => [profileStore.profile, sessionsStore.weekSessions, sessionsStore.isLoaded] as const,
  () => void adoptEndedCardioBlocks(),
  {
    immediate: true,
  },
)

onMounted(() => {
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('focus', refreshToday)
})

onUnmounted(() => {
  document.removeEventListener('visibilitychange', onVisible)
  window.removeEventListener('focus', refreshToday)
})

function routeFor(session: Session): 'strength-session' | 'cardio-session' {
  return session.kind === 'strength' ? 'strength-session' : 'cardio-session'
}

function onSwap(): void {
  if (!model.value) return
  override.value = swappedOutcome(model.value)
}

function onReplace(option: ReplacementOption): void {
  if (!model.value) return
  override.value = replacedOutcome(model.value, option)
}

function undoOverride(): void {
  override.value = null
}

/** The readiness sheet sits between the tap and the write, and never blocks. */
function onStart(): void {
  // A day that is already logged has nothing to start. The card refuses to emit
  // this, but the guard belongs here too: a second session for the same day
  // would advance the rotation twice.
  if (!item.value || model.value?.doneSession) return

  startError.value = null
  planDiagnostics.value = []
  pendingItem.value = item.value
  if (READINESS_CHECK) readinessOpen.value = true
  else void startSession()
}

async function onResume(session: Session): Promise<void> {
  await router.push({ name: routeFor(session), params: { id: session.id } })
}

async function startSession(readiness?: ReadinessInput): Promise<void> {
  const profile = profileStore.profile
  const target = pendingItem.value
  if (!profile || !target || busy.value) return

  // A desktop tab that never fires a visibility or focus event can still be the
  // one crossing midnight, so the date is re-read at the moment of the write.
  refreshToday()

  busy.value = true
  startError.value = null

  try {
    /**
     * The id is generated HERE and the write is deliberately not awaited.
     * Offline, `setDoc` stays pending until reconnect while the document is
     * already durable in the persistent cache and visible to the live listener
     * under this id — waiting on the ack would strand the athlete on the Today
     * card with 'Starting…' and no way forward. A genuine rejection (rules, bad
     * payload) surfaces as the start error.
     */
    const id = uuid()

    const write = (draft: SessionDraft): void => {
      void sessionsStore.startSession({ ...draft, id }).catch((error: unknown) => {
        console.error('[today] could not write the new session', error)
        startError.value = 'Could not start the session. Check your connection and try again.'
      })
    }

    if (target.kind === 'strength') {
      const plan = buildStrengthPlan(profile, target.programDay)

      // A broken program prescribes nothing sane — refuse rather than guess.
      if (plan.diagnostics.length > 0) {
        planDiagnostics.value = plan.diagnostics
        return
      }

      write(draftFromPlan(plan, todayIso.value, readiness))
      await router.push({ name: 'strength-session', params: { id } })
      return
    }

    write({
      date: todayIso.value,
      kind: 'cardio',
      prescription: target.prescription,
      source: 'manual',
      ...(readiness ? { readiness } : {}),
    })
    await router.push({ name: 'cardio-session', params: { id } })
  } catch (error) {
    console.error('[today] could not start the session', error)
    startError.value = 'Could not start the session. Check your connection and try again.'
  } finally {
    busy.value = false
    pendingItem.value = null
  }
}

/**
 * One write, not awaited, for the same reason as `startSession`: offline the
 * claim is durable in the cache and on screen through the live listener long
 * before the server acknowledges it. Nothing about the plan changes — a sauna
 * is a note on the day, not training.
 */
function claimSauna(): void {
  if (busy.value) return
  refreshToday()
  startError.value = null

  void sessionsStore.claimSauna(todayIso.value).catch((error: unknown) => {
    console.error('[today] could not claim the sauna', error)
    startError.value = 'Could not claim the sauna. Check your connection and try again.'
  })
}

function unclaimSauna(session: Session): void {
  if (busy.value) return
  startError.value = null

  void sessionsStore.unclaimSauna(session.id).catch((error: unknown) => {
    console.error('[today] could not take the sauna claim back', error)
    startError.value = 'Could not undo the sauna claim. Check your connection and try again.'
  })
}

async function onComebackAccept(): Promise<void> {
  const profile = profileStore.profile
  const proposal = comebackProposal.value
  if (!profile || !proposal || comebackBusy.value) return

  comebackBusy.value = true
  comebackError.value = null

  try {
    await profileStore.save(comebackPatch(profile, proposal))
    // The gap that produced the proposal is unchanged until a session is
    // logged, so without this the card redraws from the already-reduced
    // weights and a second tap cuts them again.
    comebackDismissed.value = true
  } catch (error) {
    console.error('[today] could not apply the comeback', error)
    comebackError.value = 'Could not save the comeback. Check your connection and try again.'
  } finally {
    comebackBusy.value = false
  }
}

async function onBodyweight(payload: { date: string; weight: number }): Promise<void> {
  if (bodyweightBusy.value) return

  bodyweightBusy.value = true
  bodyweightError.value = null

  try {
    await bodyweightStore.add(payload.date, payload.weight)
  } catch (error) {
    console.error('[today] could not save the bodyweight', error)
    bodyweightError.value = 'Could not save the weight. Check your connection and try again.'
  } finally {
    bodyweightBusy.value = false
  }
}
</script>

<template>
  <!-- At least the scroller's height, so the sticker can sit at the foot of a
       short page; a long one simply pushes it down below the content. No
       bottom padding: the sticker meets the nav. -->
  <section class="mx-auto flex min-h-full max-w-lg flex-col gap-4 px-6 pt-12">
    <h1 class="title-page">Today</h1>

    <!-- The profile and the session snapshot both arrive asynchronously; a
         "rest day" flashed before they land would be a lie. -->
    <div v-if="!model" role="status" class="flex flex-col gap-4" aria-busy="true">
      <span class="sr-only">Loading today's plan…</span>
      <div class="h-44 animate-pulse rounded-xl bg-ink-100" />
      <div class="grid grid-cols-2 gap-3">
        <div v-for="index in 4" :key="index" class="h-24 animate-pulse rounded-lg bg-ink-100" />
      </div>
    </div>

    <template v-else>
      <ComebackCard
        v-if="comebackProposal && !comebackDismissed"
        :proposal="comebackProposal"
        :busy="comebackBusy"
        :error="comebackError"
        @accept="onComebackAccept()"
        @dismiss="comebackDismissed = true"
      />

      <TodayCard
        :item="item"
        :is-rest-day="model.resolution.isRestDay && override === null"
        :is-deload-week="model.isDeloadWeek"
        :headline="headline"
        :zones="profileStore.profile?.cardioTrack.zones"
        :active-session="model.activeSession"
        :done-session="model.doneSession"
        :sauna-suggested="model.saunaSuggested && override === null"
        :sauna-claimed="model.saunaClaimed"
        :busy="busy"
        :error="startError"
        @start="onStart()"
        @resume="onResume($event)"
        @claim-sauna="claimSauna()"
        @unclaim-sauna="unclaimSauna($event)"
      />

      <ReplacePicker
        v-if="override === null"
        :options="model.replacements"
        :swap="model.swap"
        :zones="profileStore.profile?.cardioTrack.zones"
        :profile="profileStore.profile"
        :sauna="model.saunaClaimed === null && !model.saunaSuggested"
        :busy="busy"
        @pick="onReplace($event)"
        @swap="onSwap()"
        @sauna="claimSauna()"
      />

      <button
        v-if="override"
        type="button"
        class="min-h-[56px] rounded-xl border border-ink-300 px-4 text-base font-semibold text-ink-900"
        @click="undoOverride()"
      >
        Back to the planned day
      </button>

      <div v-if="planDiagnostics.length" class="flex flex-col gap-2 rounded-xl border border-accent-300 p-4">
        <h2 class="text-base font-semibold text-ink-900">This session cannot start</h2>
        <p class="text-sm text-ink-700">Your program text does not parse, so nothing can be prescribed.</p>
        <DiagnosticsList :diagnostics="planDiagnostics" />
        <router-link
          :to="{ name: 'program' }"
          class="min-h-[56px] rounded-xl border border-ink-300 px-4 py-3 text-center text-base font-semibold text-ink-900"
        >
          Fix the program
        </router-link>
      </div>

      <!-- One tap away rather than a form on the page: Today is for the
           workout, the weigh-in is a side errand. Once logged, the row shows
           the number and opens the same sheet to correct it. -->
      <SheetRow v-if="profileStore.profile" icon="scale" :label="bodyweightLabel" @click="openBodyweight()">
        <span v-if="todayBodyweight" class="text-base font-semibold tabular-nums text-ink-900">
          {{ todayBodyweight.weight }} {{ profileStore.profile.settings.units }}
        </span>
      </SheetRow>

      <BodyweightSheet
        v-if="bodyweightOpen && profileStore.profile"
        :today-iso="todayIso"
        :unit="profileStore.profile.settings.units"
        :entry="todayBodyweight"
        :busy="bodyweightBusy"
        :error="bodyweightError"
        @submit="onBodyweight($event)"
        @close="bodyweightOpen = false"
      />

      <!-- Decoration only, peeking in from the bottom left corner: the image
           is the sticker's top-right part, so its cut edges sit flush
           on the page's left edge (`-ml-6` undoes the padding) and on the
           nav. In the flow rather than fixed, so it can never cover a button;
           `mt-auto` drops it to the foot of a short page. -->
      <!-- A new day's kind (a swap, a pick, a sauna) trades the mascot: the old
           one slides back out to the left, then the new one slides in. -->
      <Transition name="sticker" mode="out-in">
        <img
          :key="sticker.src"
          :src="sticker.src"
          alt=""
          aria-hidden="true"
          draggable="false"
          class="pointer-events-none mt-auto -ml-6 self-start pt-6 select-none"
          :class="sticker.width"
        />
      </Transition>
    </template>

    <ReadinessSheet
      v-model:open="readinessOpen"
      :kind="pendingItem?.kind === 'cardio' ? 'cardio' : 'strength'"
      :busy="busy"
      @submit="startSession($event)"
      @skip="startSession()"
    />
  </section>
</template>

<style scoped>
.sticker-enter-active {
  transition:
    transform 320ms cubic-bezier(0.2, 0.8, 0.2, 1),
    opacity 320ms ease-out;
}

.sticker-leave-active {
  transition:
    transform 220ms cubic-bezier(0.4, 0, 1, 1),
    opacity 220ms ease-in;
}

.sticker-enter-from,
.sticker-leave-to {
  opacity: 0;
  transform: translateX(-100%);
}

@media (prefers-reduced-motion: reduce) {
  .sticker-enter-active,
  .sticker-leave-active {
    transition: opacity 150ms ease-out;
  }

  .sticker-enter-from,
  .sticker-leave-to {
    transform: none;
  }
}
</style>
