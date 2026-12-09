/**
 * The read model behind the week strip: a composed week, cross-referenced with
 * what was actually logged.
 *
 * `composeWeek` answers "what does this week ask for"; it deliberately keeps
 * `planned` set on a day that already holds a done session, so it cannot answer
 * "what happened". That second question is what this module adds, and it is
 * answered from the session list alone — never from `planned === null`, which
 * means "rest day", not "already trained".
 *
 * Pure and date-free: `todayIso` comes in from the caller, so a whole week of
 * screen states can be replayed for any day in a test.
 */

import { coerceProfileForPreview } from '@/onboarding/previewProfile'
import { loggedHeadline, strengthHeadline } from '@/session/strengthHeadline'
import { isSauna, saunaDate } from '@/training/sauna'
import { planWeek, type WeekPlan } from '@/training/schedule'
import { describeTargets, prescriptionTitle } from '@/training/zones'
import type { Modality, PlannedItem, Profile, Session, TrainingKind } from '@/types'
import {
  addDays,
  daysBetween,
  formatHuman,
  startOfWeekMonday,
  WEEKDAY_LABELS,
  weekdayIndexMondayFirst,
} from '@/utils/date'

export type DayStatus = 'planned' | 'done' | 'missed' | 'rest' | 'future'

export interface WeekGridDay {
  date: string
  /** `WEEKDAY_LABELS` entry — 'Mon'. */
  label: string
  human: string
  isToday: boolean
  kind: 'strength' | 'cardio' | null
  /**
   * The sport of a cardio day, from the same source as its title. The title
   * does not name it, and the pace unit follows the sport (/km for a run, km/h
   * for a ride), so without it a ride reads as a run with a strange pace.
   */
  modality: Modality | null
  title: string
  /**
   * The line under the title, as the Today card has it: a strength day's lifts
   * and weights, a cardio day's targets, a rest day's sauna. `null` when there
   * is nothing certain to say — a missed lift names no program day.
   */
  subtitle: string | null
  /** What was logged, when something was; `null` for a day that only holds a plan. */
  detail: string | null
  status: DayStatus
  /** Set when a done or active session sits on that day, so the row can link to it. */
  sessionId: string | null
  /**
   * A note on the day, never a status of it: `claimed` when a sauna was logged
   * that day, `suggested` for the week's one rest-day suggestion. Either way a
   * day that holds nothing else is still a rest day.
   */
  sauna: 'claimed' | 'suggested' | null
}

export interface WeekGridModel {
  weekStart: string
  /** '25 Aug – 31 Aug'. */
  weekLabel: string
  isDeloadWeek: boolean
  shortfallMinutes: number
  explanations: string[]
  /** Exactly 7, Monday first. */
  days: WeekGridDay[]
}

/** The window of weeks the live session listener can actually describe. */
export interface WeekWindow {
  earliest: string
  latest: string
}

const WEEKS_BEFORE = 3
const WEEKS_AFTER = 1

/** 'Mon, 25 Aug 2026' → '25 Aug'. One formatter, so the strip and the range agree. */
function dayAndMonth(iso: string): string {
  const parts = formatHuman(iso).split(' ')

  return `${parts[1]} ${parts[2]}`
}

/** The range a week covers, for a heading: '25 Aug – 31 Aug'. */
export function weekRangeLabel(weekStart: string): string {
  return `${dayAndMonth(weekStart)} – ${dayAndMonth(addDays(weekStart, 6))}`
}

/**
 * Where a week sits relative to today, in words.
 *
 * A date range alone does not tell the athlete whether they are looking at the
 * week they are in — the range is the detail, this is the answer.
 */
export function weekOffsetLabel(weekStart: string, todayIso: string): string {
  const offset = daysBetween(startOfWeekMonday(todayIso), startOfWeekMonday(weekStart)) / 7

  if (offset === 0) return 'This week'
  if (offset === -1) return 'Last week'
  if (offset === 1) return 'Next week'

  return offset < 0 ? `${-offset} weeks ago` : `In ${offset} weeks`
}

/**
 * The weeks the live session listener covers — the only weeks a view may offer.
 *
 * Outside it the loaded session list holds nothing, and a week composed against
 * nothing renders a confident "0 done" for a week that may have been trained.
 * Refusing to navigate there is the honest answer.
 */
export function liveWeekWindow(todayIso: string, weeksBefore = WEEKS_BEFORE, weeksAfter = WEEKS_AFTER): WeekWindow {
  const thisWeek = startOfWeekMonday(todayIso)

  return { earliest: addDays(thisWeek, -7 * weeksBefore), latest: addDays(thisWeek, 7 * weeksAfter) }
}

/** The week `delta` steps away, or `null` when that would leave the window. */
export function stepWeek(weekStart: string, delta: number, window: WeekWindow): string | null {
  const next = addDays(startOfWeekMonday(weekStart), 7 * delta)

  if (next < window.earliest || next > window.latest) return null

  return next
}

/** Title and the line under it, phrased as the Today card phrases the same day. */
function linesOf(
  planned: PlannedItem | null,
  session: Session | null,
  profile: Profile,
): { title: string; subtitle: string | null } {
  // What was logged outranks the plan: the program has moved on since, and
  // its current weights are not what was lifted that day.
  if (planned?.kind === 'strength') {
    const subtitle = session ? loggedHeadline(session) : strengthHeadline(profile, planned.programDay)
    return { title: `Strength · ${planned.programDay}`, subtitle }
  }
  if (planned?.kind === 'cardio') {
    return {
      title: prescriptionTitle(planned.prescription),
      subtitle: describeTargets(planned.prescription, profile.cardioTrack.zones),
    }
  }

  // Nothing planned but something logged: an unplanned session the athlete
  // chose to do. It is still their week, so name it from what they did.
  if (session?.kind === 'strength') {
    return {
      title: session.programDay ? `Strength · ${session.programDay}` : 'Strength session',
      subtitle: loggedHeadline(session),
    }
  }
  if (session?.kind === 'cardio') {
    return session.prescription
      ? {
          title: prescriptionTitle(session.prescription),
          subtitle: describeTargets(session.prescription, profile.cardioTrack.zones),
        }
      : { title: 'Cardio', subtitle: null }
  }

  return { title: 'Rest', subtitle: null }
}

function modalityOf(planned: PlannedItem | null, session: Session | null): Modality | null {
  if (planned?.kind === 'cardio') return planned.prescription.modality
  if (planned?.kind === 'strength') return null

  return session?.kind === 'cardio' ? (session.prescription?.modality ?? null) : null
}

/** What was logged, in the fewest words that are still true. `null` for a plan. */
function detailOf(session: Session | null): string | null {
  if (!session) return null
  if (session.status === 'active') return 'In progress'

  if (session.kind === 'strength') {
    const sets = (session.exercises ?? []).reduce(
      (count, exercise) => count + exercise.sets.filter((set) => (set.completedReps ?? 0) > 0).length,
      0,
    )

    return sets > 0 ? `${sets} ${sets === 1 ? 'set' : 'sets'} logged` : 'Logged'
  }

  const parts: string[] = []
  if (typeof session.minutes === 'number' && Number.isFinite(session.minutes)) parts.push(`${session.minutes} min`)
  if (typeof session.distanceKm === 'number' && Number.isFinite(session.distanceKm)) {
    parts.push(`${session.distanceKm} km`)
  }

  return parts.length > 0 ? parts.join(' · ') : 'Logged'
}

/**
 * One week, planned and done.
 *
 * `options.fromDate` is the frontier `planWeek` takes: pass `todayIso` for the
 * current week's day grid so it agrees with the Today card, and nothing for a
 * past or future week — a frontier of today would free a whole past week and
 * show an athlete an empty version of a week they trained.
 *
 * With a frontier the grid is stitched from two composes. Days before it come
 * from the whole week, so a lift that never happened still stands there as
 * missed. The frontier and after come from the trimmed week, which is the one
 * Today acts on: the rotation follows what was logged, so a missed Monday's
 * workout moves on to the next strength day. Showing the original plan there
 * had the calendar say Wednesday holds DAY 1 while Today offered to move
 * Wednesday's DAY 4 — and DAY 4 is what Wednesday would really bring.
 *
 * The profile is coerced the way the onboarding preview coerces it: harmless
 * for a live profile, and required for a half-filled wizard draft, which is the
 * other caller of this model.
 */
export function buildWeekGrid(
  profile: Profile,
  allSessions: Session[],
  anchorIso: string,
  todayIso: string,
  options?: { fromDate?: string | null },
): WeekGridModel {
  const safeProfile = coerceProfileForPreview(profile)
  const fromDate = options?.fromDate ?? undefined
  const plan = planWeek(safeProfile, allSessions, anchorIso, fromDate)
  const wholeWeek = fromDate === undefined ? plan : planWeek(safeProfile, allSessions, anchorIso)

  return weekGridFromPlans(safeProfile, allSessions, plan, wholeWeek, todayIso, fromDate)
}

/**
 * The grid from weeks already composed: `plan` with the frontier (or without,
 * when `fromDate` is undefined) and `wholeWeek` without. Split out so Today,
 * which composes both weeks anyway, can read the grid without composing them
 * twice more.
 */
export function weekGridFromPlans(
  safeProfile: Profile,
  allSessions: Session[],
  plan: WeekPlan,
  wholeWeek: WeekPlan,
  todayIso: string,
  fromDate: string | undefined,
): WeekGridModel {
  // Status, titles and links are about training; a claimed sauna is a note.
  const sessions: (Session & { kind: TrainingKind })[] = []
  const claimed = new Set<string>()
  for (const session of allSessions) {
    if (isSauna(session)) claimed.add(session.date)
    else sessions.push(session as Session & { kind: TrainingKind })
  }

  const days = plan.week.days.map((day, index): WeekGridDay => {
    const planned = fromDate !== undefined && day.date < fromDate ? wholeWeek.week.days[index].planned : day.planned
    const onDay = sessions.filter((session) => session.date === day.date)
    // A done session on a day the planner still calls "strength" is the case
    // `planned === null` cannot see: composeWeek keeps the plan on a trained
    // day, so "done" is decided here, from the session list.
    const done =
      onDay.find((session) => session.status === 'done' && planned !== null && session.kind === planned.kind) ??
      onDay.find((session) => session.status === 'done') ??
      null
    const active = onDay.find((session) => session.status === 'active') ?? null
    const session = done ?? active

    let status: DayStatus
    if (done) status = 'done'
    else if (active) status = 'planned'
    else if (planned === null) status = 'rest'
    else if (day.date > todayIso) status = 'future'
    else if (day.date < todayIso) status = 'missed'
    else status = 'planned'

    // A missed lift names no program day. Which one it would have been is not
    // stored anywhere: it is recomposed from the CURRENT rotation cursor, so as
    // soon as a later lift is logged a missed Monday's DAY 4 reads DAY 1.
    // "Strength" is all that is known for certain — and so no lifts under it.
    const lines =
      status === 'missed' && planned?.kind === 'strength'
        ? { title: 'Strength', subtitle: null }
        : linesOf(planned, session, safeProfile)

    return {
      date: day.date,
      label: WEEKDAY_LABELS[weekdayIndexMondayFirst(day.date)],
      human: formatHuman(day.date),
      isToday: day.date === todayIso,
      kind: session?.kind ?? planned?.kind ?? null,
      modality: modalityOf(planned, session),
      ...lines,
      detail: detailOf(session),
      status,
      sessionId: session?.id ?? null,
      sauna: claimed.has(day.date) ? 'claimed' : null,
    }
  })

  // Read off the finished grid rather than planned alongside it: a suggestion
  // must never reach the composer, where it would start counting as a day.
  // A missed day is neither rest nor training — nothing happened on it. Opt-in
  // (absent is off), and a week with a sauna already claimed needs no nudge.
  const suggested =
    safeProfile.cardioTrack.saunaOnRestDays !== true || days.some((day) => day.sauna === 'claimed')
      ? null
      : saunaDate(
          days.map((day) => ({
            date: day.date,
            isRest: day.status === 'rest',
            trained: day.status === 'done' || day.status === 'planned' || day.status === 'future',
          })),
          todayIso,
        )
  const suggestedDay = days.find((day) => day.date === suggested)
  if (suggestedDay) suggestedDay.sauna = 'suggested'

  // On a rest day the sauna is the line under "Rest"; on a training day it
  // stays a note of its own, under the workout.
  for (const day of days) {
    if (day.kind === null && day.sauna) day.subtitle = day.sauna === 'claimed' ? 'Sauna claimed' : 'Sauna suggested'
  }

  return {
    weekStart: plan.week.weekStart,
    weekLabel: weekRangeLabel(plan.week.weekStart),
    isDeloadWeek: plan.isDeloadWeek,
    shortfallMinutes: plan.cardio.shortfallMinutes,
    explanations: plan.week.explanations,
    days,
  }
}
