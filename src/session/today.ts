/**
 * The read model behind TodayView.
 *
 * Every rule the screen needs already exists in `src/training/`; this module
 * only calls them in the right order and hands the view plain data, so that
 * `TodayView.vue` decides nothing. Pure: no Vue, no Firestore, no `Date` — the
 * caller passes `todayIso` in, which is what makes the whole screen replayable
 * for any day in a test.
 */

import { coerceProfileForPreview } from '@/onboarding/previewProfile'
import { strengthHeadline } from '@/session/strengthHeadline'
import { weekGridFromPlans } from '@/session/weekGrid'
import { applyComeback, type ComebackProposal } from '@/training/comeback'
import { type ReplacementOption, replacementOptions, replaceToday, swapToday } from '@/training/composer'
import { isSauna, trainingSessions } from '@/training/sauna'
import { planWeek, resolveToday, type TodayResolution, type WeekPlan } from '@/training/schedule'
import { currentStreak, weeklyRollup, type WeeklyRollup } from '@/training/stats'
import type { PlannedItem, Profile, Session } from '@/types'
import { startOfWeekMonday } from '@/utils/date'

export interface TodayModel {
  todayIso: string
  plan: WeekPlan
  resolution: TodayResolution
  item: PlannedItem | null
  /**
   * What the athlete may train today instead — a later day's workout, or work
   * the week still owes. Empty once today is logged or a session is running.
   */
  replacements: ReplacementOption[]
  /**
   * What swapping today to the other track would give, offered as one more row
   * of the replace picker. `null` when there is nothing to swap, or when a
   * replacement already offers the same workout: moving it from its later day
   * keeps the week's shape, so that row is the one shown.
   */
  swap: PlannedItem | null
  isDeloadWeek: boolean
  headline: string | null
  activeSession: Session | null
  /**
   * Today's already-logged session, if the day is finished. `composeWeek` keeps
   * `planned` set on a day that already holds a done session, so `item` stays
   * non-null after training — without this flag the card would keep offering
   * "Start session" and a second document would advance the progression twice.
   */
  doneSession: Session | null
  streak: number
  rollup: WeeklyRollup
  /**
   * Today is the week's suggested sauna day. Taken from the week grid itself,
   * so the Today card and the calendar can never disagree on it.
   */
  saunaSuggested: boolean
  /** The sauna claimed today, if any — a note on the day, never its session. */
  saunaClaimed: Session | null
}

/**
 * What swapping or replacing today would produce. Both are pure
 * composer calls: nothing is persisted, and the sentence comes from the
 * recomposed week rather than from the view.
 */
export interface TodayOverride {
  item: PlannedItem | null
  explanation: string | null
}

/**
 * The week's tiles: the streak and the whole-week rollup. Shared by Today's
 * model and the Progress screen, so the two can never read differently; the
 * week is composed here unless the caller already has it.
 */
export function weekTiles(
  profile: Profile,
  sessions: Session[],
  todayIso: string,
  wholeWeek: WeekPlan['week'] = planWeek(profile, sessions, todayIso).week,
): { streak: number; rollup: WeeklyRollup } {
  return {
    streak: currentStreak(profile, sessions, todayIso),
    rollup: weeklyRollup(profile, sessions, startOfWeekMonday(todayIso), wholeWeek),
  }
}

/**
 * Today, fully resolved.
 *
 * `planWeek` is called here rather than reading `resolveToday` alone because
 * `TodayResolution` does not expose the `ComposeWeekInput`, and swap/replace need
 * exactly that input to recompose the week.
 */
export function buildToday(profile: Profile, sessions: Session[], todayIso: string): TodayModel {
  const plan = planWeek(profile, sessions, todayIso, todayIso)
  const resolution = resolveToday(profile, sessions, todayIso)

  // The tiles describe the WHOLE week, so they are composed without the frontier.
  // `plan` above drops every past day that was never logged — right for "what do
  // I do now", wrong for "what did this week ask of me": by Sunday it had thrown
  // the week away and the tiles read "0 of 0 planned" for a week with three
  // strength days and 132 minutes of cardio in it.
  const wholePlan = planWeek(profile, sessions, todayIso)
  const wholeWeek = wholePlan.week

  // Training only: a claimed sauna neither makes today "done" nor blocks a
  // replace, since a day holding only a sauna is a rest day.
  const onToday = sessions.filter((session) => session.date === todayIso)
  const todaysSessions = trainingSessions(onToday)
  const saunaClaimed = onToday.find(isSauna) ?? null
  const doneSession = todaysSessions.find((session) => session.status === 'done') ?? null
  const hasDoneSession = doneSession !== null
  const activeSession = todaysSessions.find((session) => session.status === 'active') ?? null
  // A running session already decided what today is; replacing it under the
  // athlete would start a second document beside it. A logged day is the
  // composer's to refuse.
  const replacements = activeSession ? [] : replacementOptions(plan.week, todayIso, plan.input)

  return {
    todayIso,
    plan,
    resolution,
    item: resolution.item,
    replacements,
    // A logged session is history — there is nothing left to swap.
    swap: activeSession || hasDoneSession ? null : swapOption(plan, todayIso, replacements),
    isDeloadWeek: resolution.isDeloadWeek,
    headline: resolution.item?.kind === 'strength' ? strengthHeadline(profile, resolution.item.programDay) : null,
    activeSession,
    doneSession,
    ...weekTiles(profile, sessions, todayIso, wholeWeek),
    saunaClaimed,
    // The calendar's own grid, built from the two weeks composed above — so
    // Today and the calendar cannot disagree, and nothing is composed twice.
    saunaSuggested:
      weekGridFromPlans(coerceProfileForPreview(profile), sessions, plan, wholePlan, todayIso, todayIso).days.find(
        (day) => day.isToday,
      )?.sauna === 'suggested',
  }
}

function plannedOn(days: { date: string; planned: PlannedItem | null }[], dateIso: string): PlannedItem | null {
  return days.find((day) => day.date === dateIso)?.planned ?? null
}

/** Items are plain data built from the same pool, so equal JSON is the same workout. */
function sameItem(a: PlannedItem, b: PlannedItem): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function swapOption(plan: WeekPlan, todayIso: string, replacements: ReplacementOption[]): PlannedItem | null {
  if (plannedOn(plan.week.days, todayIso) === null) return null

  const item = plannedOn(swapToday(plan.week, todayIso, plan.input).days, todayIso)
  if (item === null || replacements.some((option) => sameItem(option.item, item))) return null

  return item
}

/** Swapping today: the other track's next item. Nothing is dropped — the rotation is a cursor. */
export function swappedOutcome(model: TodayModel): TodayOverride {
  const week = swapToday(model.plan.week, model.todayIso, model.plan.input)

  return { item: plannedOn(week.days, model.todayIso), explanation: week.explanations[0] ?? null }
}

/**
 * Replacing today with the athlete's pick. A moved workout leaves its own day —
 * nothing is doubled; owed work (`from: null`) is added to the week.
 */
export function replacedOutcome(model: TodayModel, option: ReplacementOption): TodayOverride {
  const week = replaceToday(model.plan.week, model.todayIso, model.plan.input, option)

  return { item: plannedOn(week.days, model.todayIso), explanation: week.explanations[0] ?? null }
}

export function swappedItem(model: TodayModel): PlannedItem | null {
  return swappedOutcome(model).item
}

/**
 * The full profile slices an accepted comeback writes.
 *
 * `updateDoc` replaces a nested object wholesale, so `strengthTrack` is spread
 * complete — a patch carrying only `programState` would wipe `programText` and
 * `rotationCursor`. `cardioTrack` comes back complete from `applyComeback`,
 * including `lastPlannedMinutes` and `holdStreak`, without which the next week
 * reads as a miss and steps the baseline back on top of the comeback.
 */
export function comebackPatch(profile: Profile, proposal: ComebackProposal): Partial<Profile> {
  const { programState, cardioTrack } = applyComeback(profile, proposal)

  return { strengthTrack: { ...profile.strengthTrack, programState }, cardioTrack }
}
