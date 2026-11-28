import { PAYROLL_BUSY_MESSAGE } from '../../lib/payroll-week-lock.js'
import { ApiError, type TimeEntry, type TimerState, type WorkSession } from './types'

/**
 * The small rules of stopping a timer, kept out of App.tsx so they can be run.
 * They exist because "a timer is logged once" (see `findAlreadyLoggedTimer` in
 * lib/time-entry.js) has to hold without ever throwing away time that was NOT
 * saved: each of these answers one "is it really the same / really saved?"
 * question exactly.
 */

/** The server found this very timer saved already; nothing was saved a second time. */
export function isTimerAlreadyLogged(error: unknown): error is ApiError {
  return error instanceof ApiError && error.status === 409 && error.code === 'timer_already_logged'
}

/**
 * The server refused a list of stretches that names one start twice. A clean
 * refusal (nothing is unsaved), but NOT "already logged": it says the list is
 * wrong, not that this timer's stretch is stored. The timer keeps running.
 */
export function isDuplicateSessionRefusal(error: unknown): error is ApiError {
  return error instanceof ApiError && error.status === 409 && error.code === 'duplicate_session'
}

/**
 * The server refused because the week is approved for payroll (423,
 * `payroll_week_locked`; payroll approvals ship 3). Nothing was saved and
 * nothing is wrong: the sentence says what to do. A running timer is NEVER
 * cleared on this (its time was not saved), and the person can Cancel it or
 * ask an owner.
 */
export function isPayrollLockRefusal(error: unknown): error is ApiError {
  if (!(error instanceof ApiError)) return false
  // A lock wait that timed out ("Another change to this person's time is being saved...") is
  // just as clean and retryable: nothing was saved, nothing is cleared.
  return (error.status === 423 && error.code === 'payroll_week_locked') || (error.status === 503 && error.message === PAYROLL_BUSY_MESSAGE)
}

/**
 * What to do with a timer that keeps running because its week was approved or paid: note the time,
 * Cancel the timer, tell the approver by name (read from the server's own sentence; "the owner who
 * approved the week" when it names nobody). A paid week: the time goes in a later week.
 *
 * An OWNER gets the owner's sentence from the server ("Time for ..."). She is the one who can reopen
 * the week, so she is told that, not to "tell the owner who approved the week".
 */
export function timerRefusedAdvice(message: string) {
  if (/^Time for /.test(message)) {
    return /was paid/.test(message)
      ? 'Your timer is still running. Note how long you worked, then press Cancel to stop it and log that time in a later week.'
      : 'Your timer is still running. Reopen the week on Payroll review and press Stop & log again, or press Cancel to discard the timer.'
  }
  const who =
    /tell ([A-Z][\w'-]*)[.;]/.exec(message)?.[1] ?? /: ([A-Z][\w'-]*) approved that week/.exec(message)?.[1] ?? 'the owner who approved the week'
  const paid = /has been paid/.test(message)
  return `Your timer is still running. Note how long you worked, then press Cancel to stop it and tell ${who}${paid ? ' so the time can go in a later week' : ''}.`
}

/** The list with `saved` in it once: in place when it is already there, first when it is new. */
export function withSavedTimeEntry(entries: TimeEntry[], saved: TimeEntry): TimeEntry[] {
  return entries.some((entry) => entry.id === saved.id)
    ? entries.map((entry) => (entry.id === saved.id ? saved : entry))
    : [saved, ...entries]
}

/**
 * Clear the timer that was STOPPED, and only that one. A reply can come back
 * late (a deploy pause), after another tab logged this timer and the person
 * started the next one; that newer timer reached this tab through
 * `subscribeStoredTimer`, and a bare "clear the timer" would delete it unsaved.
 * A timer is identified by the millisecond it started.
 */
export function withoutStoppedTimer(current: TimerState | null, stoppedStartedAt: number): TimerState | null {
  return current && current.startedAt === stoppedStartedAt ? null : current
}

/**
 * Is a stretch starting at this instant already among these? A RESUMED timer
 * adds one stretch to its entry, so when the entry (as this tab now holds it)
 * already has that stretch, another tab added it: there is nothing to send.
 */
export function stretchAlreadyIn(prior: ReadonlyArray<WorkSession>, startAt: string): boolean {
  const wanted = Date.parse(startAt)
  if (!Number.isFinite(wanted)) return false
  return prior.some((session) => Date.parse(session.startAt) === wanted)
}
