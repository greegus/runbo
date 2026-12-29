<script setup lang="ts">
import { computed, ref } from 'vue'
import { Icon } from 'vuiii'

import AppSheet from '@/components/AppSheet.vue'
import SheetRow from '@/components/SheetRow.vue'
import { strengthHeadline } from '@/session/strengthHeadline'
import type { ReplacementOption } from '@/training/composer'
import { describeTargets, prescriptionTitle } from '@/training/zones'
import type { PlannedItem, Profile } from '@/types'
import { WEEKDAY_LABELS, weekdayIndexMondayFirst } from '@/utils/date'

/**
 * "Train something else today": a row on Today that opens a sheet with the
 * week's other workouts, one tap each, and the swap to the other track when it
 * offers something they do not.
 *
 * Like `TodayCard`, it decides nothing. The list arrives from
 * `replacementOptions` already filtered — no strength day past the one the
 * rotation is on, nothing that is already logged, no bonus work on a week that
 * is on track — and the pick goes straight back up; what the rest of the week
 * does about it is the composer's business.
 */

const props = withDefaults(
  defineProps<{
    options: ReplacementOption[]
    /** Today on the other track — offered only when no option already holds it. */
    swap?: PlannedItem | null
    zones?: Profile['cardioTrack']['zones']
    /** Names a strength day's lifts and weights under its title; without it the title stands alone. */
    profile?: Profile | null
    /** Offer to claim a sauna today. Off once today already has one, or while the card above already suggests it. */
    sauna?: boolean
    busy?: boolean
  }>(),
  { swap: null, zones: undefined, profile: null, sauna: false, busy: false },
)

const emit = defineEmits<{
  pick: [option: ReplacementOption]
  swap: []
  sauna: []
}>()

const open = ref(false)

interface Row {
  icon: string
  title: string
  detail: string | null
  /** What the pick costs, in a sentence; `null` when the badge says it all. */
  origin: string | null
  /** A word in the corner, as the week strip marks the same day. */
  badge: string | null
  key: string
  choose: () => void
}

/** Title and the line under it, phrased as the Today card and the week strip phrase them. */
function describeItem(item: PlannedItem): Pick<Row, 'icon' | 'title' | 'detail'> {
  if (item.kind === 'strength') {
    return {
      icon: 'dumbbell',
      title: `Strength · ${item.programDay}`,
      detail: props.profile ? strengthHeadline(props.profile, item.programDay) : null,
    }
  }

  return {
    icon: item.prescription.modality,
    title: prescriptionTitle(item.prescription),
    detail: describeTargets(item.prescription, props.zones),
  }
}

const rows = computed(() => {
  // Where it comes from is what tells the athlete what the pick costs. Work
  // the week still owes needs no sentence: the badge says it, as the week
  // strip does on the day it was missed.
  const rows: Row[] = props.options.map((option) => ({
    ...describeItem(option.item),
    key: `${option.from}-${JSON.stringify(option.item)}`,
    origin: option.from !== null ? `Moves here from ${WEEKDAY_LABELS[weekdayIndexMondayFirst(option.from)]}` : null,
    badge: option.from === null ? 'missed' : null,
    choose: () => emit('pick', option),
  }))

  if (props.swap) {
    rows.push({
      ...describeItem(props.swap),
      key: 'swap',
      origin: "Swaps tracks — today's session moves later in the week",
      badge: null,
      choose: () => emit('swap'),
    })
  }

  // On offer every day the card above is not already suggesting it: a sauna is
  // not training, so it replaces nothing — today's plan stays exactly as it is,
  // and the claim sits beside it.
  if (props.sauna) {
    rows.push({
      icon: 'sauna',
      title: 'Sauna',
      detail: null,
      key: 'sauna',
      origin: "Claim it for today — in addition, today's plan stays",
      badge: null,
      choose: () => emit('sauna'),
    })
  }

  return rows
})

/** The pick waits for the sheet to leave: Today redraws under it as it lands. */
let picked: Row | null = null

function choose(row: Row, close: () => void): void {
  if (props.busy) return
  picked = row
  close()
}

function onClosed(): void {
  open.value = false
  const row = picked
  picked = null
  row?.choose()
}
</script>

<template>
  <template v-if="rows.length > 0">
    <SheetRow icon="swap" label="Train something else today" @click="open = true" />

    <AppSheet v-if="open" title="Train something else" @close="onClosed()">
      <template #default="{ close }">
        <ul class="flex flex-col gap-2">
          <li v-for="row in rows" :key="row.key">
            <button
              type="button"
              class="flex min-h-[56px] w-full items-start gap-3 rounded-xl bg-surface px-4 py-3 text-left"
              :aria-disabled="props.busy"
              @click="choose(row, close)"
            >
              <Icon :name="row.icon" class="mt-0.5 shrink-0 text-accent-600" aria-hidden="true" />
              <span class="flex min-w-0 flex-col">
                <span class="text-base font-semibold text-ink-900">{{ row.title }}</span>
                <span v-if="row.detail" class="text-sm tabular-nums text-ink-700">{{ row.detail }}</span>
                <span v-if="row.origin" class="text-sm text-ink-500">{{ row.origin }}</span>
              </span>
              <span
                v-if="row.badge"
                class="mt-0.5 ml-auto shrink-0 rounded-full bg-ink-100 px-2 py-0.5 text-xs font-medium text-ink-600"
                >{{ row.badge }}</span
              >
            </button>
          </li>
        </ul>
      </template>
    </AppSheet>
  </template>
</template>
