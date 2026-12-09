/**
 * The line under a strength day's title, wherever a strength day is named: the
 * Today card, the session screen and the week strip all read it from here.
 */

import { exerciseKey, prescribe } from '@/liftoscript/evaluator'
import { parseProgram } from '@/liftoscript/parser'
import { format } from '@/liftoscript/weight'
import { evalContextFromSettings } from '@/training/plates'
import type { ExerciseState, Profile, Session } from '@/types'

/** How many lifts of the day the headline names before it gets unreadable at arm's length. */
const HEADLINE_LIFTS = 2

/**
 * What the day will ask of the athlete, e.g. `'Squat 100 kg - Bench Press 70 kg'`.
 *
 * Only the first two lines: the point is "is this the heavy day and how heavy",
 * read at a glance on the home screen, not a full session preview.
 *
 * `null` when the program text does not parse or has no such day — the card
 * then simply shows the program day, and the session screen is the place that
 * refuses to start on a broken program.
 */
export function strengthHeadline(profile: Profile, programDay: string): string | null {
  const { program, diagnostics } = parseProgram(profile.strengthTrack.programText)
  if (diagnostics.length > 0) return null

  let week = 0
  let day = 0

  for (const [weekIndex, programWeek] of program.weeks.entries()) {
    const dayIndex = programWeek.days.findIndex((entry) => entry.name === programDay)
    if (dayIndex >= 0) {
      week = weekIndex + 1
      day = dayIndex + 1
      break
    }
  }

  if (week === 0) return null

  // The slot matters: the same lift can sit on several days, and `prescribe`
  // resolves the line at `ctx.week`/`ctx.day` first.
  const ctx = evalContextFromSettings(profile.settings, { week, day })
  const lines = program.weeks[week - 1].days[day - 1].exercises.slice(0, HEADLINE_LIFTS)
  if (lines.length === 0) return null

  const parts = lines.map((line) => {
    const key = exerciseKey(line)
    const state: ExerciseState = profile.strengthTrack.programState[key] ?? {
      weights: [],
      setVariationIndex: 1,
      state: {},
      askWeight: true,
    }
    const { sets } = prescribe(program, key, state, ctx)
    const weight = sets[0]?.weight

    // DECISION: a lift whose weight is not known yet (`askWeight`, or a program
    // that resolved nothing) is named without a number rather than shown as
    // "0 kg" — the session screen is where the athlete is asked for it.
    return weight && weight.value > 0 ? `${line.name} ${format(weight)}` : line.name
  })

  return parts.join(' - ')
}

/**
 * The same line for a session already logged, read from what was lifted.
 *
 * Not `strengthHeadline`: that reads the program's CURRENT weights, which the
 * finish has already moved on — 52.5 kg under a session lifted at 50. The
 * weight is the first set that was actually done, else the first prescribed.
 */
export function loggedHeadline(session: Session): string | null {
  const exercises = (session.exercises ?? []).slice(0, HEADLINE_LIFTS)
  if (exercises.length === 0) return null

  return exercises
    .map((exercise) => {
      const set = exercise.sets.find((entry) => (entry.completedReps ?? 0) > 0) ?? exercise.sets[0]
      return set && set.weight.value > 0 ? `${exercise.name} ${format(set.weight)}` : exercise.name
    })
    .join(' - ')
}
