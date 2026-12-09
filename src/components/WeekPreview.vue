<script setup lang="ts">
import { computed } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { Icon } from 'vuiii'

import Notice from '@/components/Notice.vue'
import { buildWeekGrid, type WeekGridDay } from '@/session/weekGrid'
import type { Profile, Session } from '@/types'

const props = withDefaults(
  defineProps<{
    profile: Profile
    todayIso: string
    sessions?: Session[]
    /** Frontier handed to `planWeek`; `null` composes the whole week. */
    fromDate?: string | null
    /** The week to compose; `null` is the week `todayIso` falls in. */
    anchorIso?: string | null
    /** Render what was logged: done marks, missed days, per-day detail. */
    showStatus?: boolean
    /** Rows carrying a session become links to it. */
    linkSessions?: boolean
  }>(),
  { sessions: () => [], fromDate: null, anchorIso: null, showStatus: false, linkSessions: false },
)

// One week model for the whole app: PlanView and the onboarding preview render
// the same `buildWeekGrid` output, so the two strips cannot drift. Computed
// rather than watched so a keystroke in the availability form re-composes
// immediately; `buildWeekGrid` coerces the half-filled wizard draft itself.
//
// Defaults reproduce the onboarding preview exactly: no frontier, the week
// today falls in — "what would a whole week look like", not "what is left of
// this one".
const model = computed(() =>
  buildWeekGrid(props.profile, props.sessions, props.anchorIso ?? props.todayIso, props.todayIso, {
    fromDate: props.fromDate,
  }),
)

/** `null` on a rest day: nothing to train, so nothing to draw. */
function iconFor(day: WeekGridDay): string | null {
  if (day.kind === 'strength') return 'dumbbell'
  if (day.kind === 'cardio') return day.modality ?? 'run'

  return null
}

/**
 * Everything under the title as one string, clamped to two lines, so every
 * row is the same height: the day's content first, then what was logged, then
 * a sauna claimed on a training day — a note beside the plan, which it leaves
 * untouched.
 */
function secondLineOf(day: WeekGridDay): string | null {
  const parts = [
    day.subtitle,
    props.showStatus ? day.detail : null,
    day.kind && day.sauna === 'claimed' ? 'Sauna claimed' : null,
  ].filter((part): part is string => !!part)

  return parts.length > 0 ? parts.join(' · ') : null
}

/** A row links out only when it has a session to link to — a rest day is inert. */
function linkFor(day: WeekGridDay): RouteLocationRaw | null {
  if (!props.linkSessions || !day.sessionId || day.kind === null) return null

  return {
    name: day.kind === 'strength' ? 'strength-session' : 'cardio-session',
    params: { id: day.sessionId },
  }
}

// The link is resolved once per row rather than in the template: `:is` and `:to`
// both read it, and a fresh object per read would re-render every keystroke.
// A rest day with a claimed sauna gets the done mark too: the claim is the
// one thing that day asked for.
const rows = computed(() =>
  model.value.days.map((day) => ({
    ...day,
    to: linkFor(day),
    icon: iconFor(day),
    secondLine: secondLineOf(day),
    showDone: day.status === 'done' || (day.status === 'rest' && day.sauna === 'claimed'),
  })),
)
</script>

<template>
  <section class="flex flex-col gap-4" aria-label="Your week">
    <header class="flex items-center justify-between gap-3">
      <h2 class="text-base font-semibold text-ink-900">Your week</h2>
      <!-- Hand-rolled: vuiii ships no Badge component. -->
      <span
        v-if="model.isDeloadWeek"
        class="rounded-full border border-ink-300 px-3 py-1 text-xs font-semibold text-ink-700"
      >
        Deload week
      </span>
    </header>

    <ul class="flex flex-col divide-y divide-ink-200 rounded-lg border border-ink-200">
      <li v-for="day in rows" :key="day.date">
        <component
          :is="day.to ? 'router-link' : 'div'"
          :to="day.to ?? undefined"
          class="flex h-[76px] items-center gap-3 px-3"
          :class="[
            day.isToday ? 'bg-accent-50' : '',
            day.to ? 'focus-visible:outline-2 focus-visible:outline-accent-600' : '',
          ]"
        >
          <!-- The three-letter label is for the eye; the full date is what a
               screen reader should read out, so both are in the DOM. -->
          <time
            :datetime="day.date"
            class="w-10 shrink-0 text-sm font-semibold"
            :class="day.isToday ? 'text-accent-600' : 'text-ink-500'"
          >
            <span aria-hidden="true">{{ day.label }}</span>
            <span class="sr-only">{{ day.human }}{{ day.isToday ? ' (today)' : '' }}</span>
          </time>

          <!-- One shape for every day: icon, title, and one line under it — a
               lift's weights, a run's targets, a rest day's sauna. The icon is
               centred on the row, not on the title. A rest day draws none but
               keeps its slot, so every title starts in one column. A cardio day
               logged with no prescription has no sport on record and keeps the
               runner. -->
          <Icon
            v-if="day.icon"
            :name="day.icon"
            class="shrink-0 text-accent-600 [--vuiii-icon-size:1.5rem]"
            aria-hidden="true"
          />
          <span v-else class="w-6 shrink-0" aria-hidden="true" />
          <span class="flex min-w-0 flex-col">
            <span class="truncate text-sm font-medium" :class="day.kind ? 'text-ink-900' : 'text-ink-500'">
              {{ day.title }}
            </span>
            <span v-if="day.secondLine" class="line-clamp-2 text-xs text-ink-500 tabular-nums">{{
              day.secondLine
            }}</span>
          </span>

          <!-- Status is a word and a shape, never colour alone: the app is used
               in a bright gym at arm's length, and "done" must survive that. -->
          <span v-if="props.showStatus && day.showDone" class="ml-auto flex shrink-0 items-center">
            <Icon name="check" class="text-success-600" aria-hidden="true" />
            <span class="sr-only">done</span>
          </span>
          <span
            v-else-if="props.showStatus && day.status === 'missed'"
            class="ml-auto shrink-0 rounded-full bg-ink-100 px-2 py-0.5 text-xs font-medium text-ink-600"
          >
            missed
          </span>
          <span v-else-if="day.to" class="ml-auto flex shrink-0 items-center">
            <Icon name="chevron-right" class="text-ink-400" aria-hidden="true" />
          </span>
        </component>
      </li>
    </ul>

    <!-- The planner never silently drops volume it cannot place; when minutes
         are left over the user is the only one who can fix it, by giving the
         week another day. -->
    <Notice v-if="model.shortfallMinutes > 0" tone="warning">
      {{ model.shortfallMinutes }} min of cardio don't fit this week — add a cardio day.
    </Notice>

    <details v-if="model.explanations.length > 0" class="text-sm">
      <summary class="min-h-[48px] cursor-pointer py-3 font-medium text-ink-700">Why these days?</summary>
      <ul class="flex flex-col gap-1 pb-2 text-ink-500">
        <li v-for="(line, index) in model.explanations" :key="index">{{ line }}</li>
      </ul>
    </details>
  </section>
</template>
