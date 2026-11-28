/**
 * THE WEEK LOCK (payroll approvals ship 3, featreq-2f5e9874; plan
 * docs/plans/payroll-week-approval-2026-11.md sections 4 and 5, Alex's decisions
 * in section 11): the rules the page and the server share about a person's
 * Sunday-to-Saturday week once an owner has approved it for payroll.
 *
 *  - A week whose `payroll_week_approvals` row is 'approved' or 'paid' is LOCKED:
 *    nobody changes the time in it, owners included, until an owner reopens it
 *    with a reason; a PAID week can never be reopened or changed.
 *  - The sentences a refusal says, the bodies the three new routes accept, what
 *    the bulk save restores, and when a pay period may be marked paid.
 *
 * Pure, plain JS with a sibling .d.ts (the SPA imports it too). No Node imports.
 */

import { dayText, instantDayText, isSignature, isWeekStart, noteInSentence, normalizeNote, PAYROLL_NOTE_MAX } from './payroll-week-approvals.js'
import { addDaysIso, payPeriodOf, sundayOf } from './payroll-week-checks.js'
import { stableStringify } from './stable-json.js'

/** The week-row statuses that lock the week. */
export const LOCKED_STATUSES = ['approved', 'paid']

export const WEEK_CHANGED_MESSAGE = 'This week changed while you were looking. Reload and look again.'
export const PAYROLL_BUSY_MESSAGE = "Another change to this person's time is being saved. Try again in a moment."
export const PAYROLL_UPDATING_MESSAGE = 'Payroll review is updating. Try again in a moment.'

const ID_PATTERN = /^[A-Za-z0-9_.:-]{1,200}$/
const MAX_SIGNATURES = 1000

/** `userId|weekStart`: how a person's week is named in a set. */
export const weekKey = (userId, weekStart) => `${userId}|${weekStart}`

export const isLockedStatus = (status) => LOCKED_STATUSES.includes(status)

/** `userId|weekStart` of an app-shaped entry, or '' when its date is not a calendar date (never throws). */
export function entryWeekKey(entry) {
  try {
    return typeof entry?.date === 'string' ? weekKey(entry.employeeId, sundayOf(entry.date.slice(0, 10))) : ''
  } catch {
    return ''
  }
}

/** "Nov 8 - Nov 14" for the week starting `weekStart`. */
export function weekRangeText(weekStart) {
  return `${dayText(weekStart)} - ${dayText(addDaysIso(weekStart, 6))}`
}

const firstNameOf = (name) => (typeof name === 'string' && name.trim() ? name.trim().split(/\s+/)[0] : '')

/** The last history entry of an action (history is oldest first), or null. */
export function lastHistory(history, action) {
  const list = Array.isArray(history) ? history : []
  for (let index = list.length - 1; index >= 0; index--) {
    if (list[index]?.action === action) return list[index]
  }
  return null
}

/**
 * What the lock message and the page need about one locked week row (the row
 * as `mapPayrollWeekRow` gives it): who approved it and when, and when it was
 * paid.
 */
export function lockInfoOfRow(row) {
  const approval = lastHistory(row?.history, 'approved')
  const paid = lastHistory(row?.history, 'paid')
  return {
    userId: row.userId,
    weekStart: row.weekStart,
    status: row.status,
    approvedBy: row.approvedBy ?? approval?.by ?? null,
    approvedByName: approval?.byName ?? '',
    approvedAt: row.approvedAt ?? approval?.at ?? null,
    paidAt: paid?.at ?? null,
  }
}

/**
 * Where a person's week stands for the pages and the gates: 'approved' / 'paid'
 * (locked), or 'reopened' (an OPEN row that carries an approval in its history:
 * it never blocks the person from logging later weeks, and the screens say it
 * was reopened). Null for any other row.
 */
export function weekStateOfRow(row) {
  const approved = lastHistory(row?.history, 'approved')
  if (isLockedStatus(row?.status)) return { ...lockInfoOfRow(row), reopenedByName: '', reopenedAt: null }
  if (row?.status === 'open' && approved) {
    const reopened = lastHistory(row.history, 'reopened')
    return { ...lockInfoOfRow({ ...row, status: 'reopened' }), reopenedByName: reopened?.byName ?? '', reopenedAt: reopened?.at ?? null }
  }
  return null
}

/**
 * The sentence a refused write says (423, code `payroll_week_locked`), by who reads it.
 * An employee, approved: "You can't add, change or delete time for Nov 8 - Nov 14:
 * Brittany approved that week for payroll on Nov 16. If something is missing or
 * wrong, tell Brittany; the week can be reopened."; paid: "... that week has been
 * paid. If something is wrong, tell Brittany." An owner, approved: "Time for Nov 8 -
 * Nov 14 is approved for payroll (Brittany, Nov 16). Reopen the week on Payroll
 * review to change it."; paid: "... A correction goes in a later week."
 */
export function lockedWeekMessage(info, reader = 'staff') {
  const range = weekRangeText(info.weekStart)
  const by = firstNameOf(info.approvedByName)
  const approvedDay = instantDayText(info.approvedAt)
  const paidDay = instantDayText(info.paidAt)
  if (reader === 'owner') {
    if (info.status === 'paid') {
      return `Time for ${range} was paid${paidDay ? ` on ${paidDay}` : ''} and can no longer be changed. A correction goes in a later week.`
    }
    const who = [by, approvedDay].filter(Boolean).join(', ')
    return `Time for ${range} is approved for payroll${who ? ` (${who})` : ''}. Reopen the week on Payroll review to change it.`
  }
  // An employee: the approver's name, what happened, and who to tell. No rebuke.
  const tell = by || 'the owner who approved it'
  if (info.status === 'paid') {
    return `You can't add, change or delete time for ${range}: that week has been paid. If something is wrong, tell ${tell}.`
  }
  return `You can't add, change or delete time for ${range}: ${by || 'an owner'} approved that week for payroll${approvedDay ? ` on ${approvedDay}` : ''}. If something is missing or wrong, tell ${tell}; the week can be reopened.`
}

/** The retired approvals (payroll approvals ship 3): the old Approval queue and Weekly submissions approve answer with these. */
export const WEEKS_APPROVED_ON_PAYROLL_REVIEW_MESSAGE = 'Weeks are approved on the Payroll review tab now.'
export const WEEKS_REVIEWED_ON_PAYROLL_REVIEW_MESSAGE = 'Weeks are reviewed on the Payroll review tab now. Send an entry back from there.'
export const WEEKS_REOPENED_ON_PAYROLL_REVIEW_MESSAGE = 'Weeks are reopened on the Payroll review tab now.'
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
/** "Saturday, Nov 28" for a calendar date. */
export function longDayText(date) {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay()
  return `${WEEKDAY_NAMES[weekday]}, ${dayText(date)}`
}
/** Approve: "This week ends Saturday, Nov 28. You can approve it from Sunday, Nov 29." */
export function weekNotEndedMessage(weekStart) {
  return `This week ends ${longDayText(addDaysIso(weekStart, 6))}. You can approve it from Sunday, ${dayText(addDaysIso(weekStart, 7))}.`
}
/** Mark paid: "You can mark this pay period paid after Saturday, Nov 28, when both weeks have ended." */
export function periodNotEndedMessage(periodEnd) {
  return `You can mark this pay period paid after ${longDayText(periodEnd)}, when both weeks have ended.`
}
/** Has the pay period that ends on `periodEnd` ended, on the firm's `today`? */
export const periodHasEnded = (periodEnd, today) => typeof today === 'string' && today > periodEnd

const ownerFirst = (ownerName) => firstNameOf(ownerName) || 'An owner'

/** What the person is told when their week is approved (it is locked). */
export function approvedMessage({ ownerName, weekStart }) {
  return `${ownerFirst(ownerName)} approved your time for ${weekRangeText(weekStart)} for payroll. That week is now closed: time in it can't be added, changed or deleted. If something is missing or wrong, tell ${ownerFirst(ownerName)} and the week can be reopened.`
}

/** What the person is told when their week is reopened. */
export function reopenedMessage({ ownerName, weekStart, reason }) {
  const why = noteInSentence(reason)
  const owner = ownerFirst(ownerName)
  return `${owner} reopened your week of ${weekRangeText(weekStart)} so its time can be changed again.${why ? ` Note from ${owner}: ${/[?!]$/.test(why) ? why : `${why}.`}` : ''} If you were asked to fix something, fix it on the Time page. Otherwise you don't need to do anything. The week will be approved again.`
}

/** What a week reads as to the person: "Approved for payroll" or "Paid". */
export const APPROVED_FOR_PAYROLL_LABEL = 'Approved for payroll'
export const PAID_LABEL = 'Paid'
export const lockedLabel = (status) => (status === 'paid' ? PAID_LABEL : status === 'reopened' ? 'Reopened' : APPROVED_FOR_PAYROLL_LABEL)

/** The Reopen refusal for a week that is not approved, and for one that is paid. */
export const REOPEN_NOT_APPROVED_MESSAGE = 'This week is not approved, so there is nothing to reopen.'
export function reopenPaidMessage(info) {
  const day = instantDayText(info?.paidAt)
  return `This week was paid${day ? ` on ${day}` : ''} and cannot be reopened. A correction goes in a later week.`
}

// ---------------------------------------------------------------------------
// The bodies of the three routes
// ---------------------------------------------------------------------------

const idOf = (value) => (typeof value === 'string' && ID_PATTERN.test(value) ? value : '')
const centsOf = (value) => (value === null || value === undefined ? null : Number.isInteger(value) && value >= 0 ? value : undefined)

/**
 * The body of Approve week: `{ userId, weekStart, signatures: { <entryId>:
 * <signature> }, totals: { hours, costCents, billableCents, entries } }`.
 * `costCents` and `billableCents` are null when the screen could not say (a
 * rate is missing): never zero for unknown.
 */
export function normalizeApproveInput(body) {
  const userId = idOf(body?.userId)
  if (!userId || !isWeekStart(body?.weekStart)) return { ok: false, status: 400, error: 'Which person and week?' }
  const raw = body?.signatures
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, status: 409, error: WEEK_CHANGED_MESSAGE }
  const signatures = {}
  for (const [id, signature] of Object.entries(raw)) {
    if (!idOf(id) || !isSignature(signature)) return { ok: false, status: 409, error: WEEK_CHANGED_MESSAGE }
    signatures[id] = signature
  }
  if (Object.keys(signatures).length > MAX_SIGNATURES) return { ok: false, status: 409, error: WEEK_CHANGED_MESSAGE }
  const totals = body?.totals
  const hours = Number(totals?.hours)
  const costCents = centsOf(totals?.costCents)
  const billableCents = centsOf(totals?.billableCents)
  const entries = totals?.entries
  if (
    !totals ||
    typeof totals !== 'object' ||
    !Number.isFinite(hours) ||
    hours < 0 ||
    costCents === undefined ||
    billableCents === undefined ||
    !Number.isInteger(entries) ||
    entries < 0
  ) {
    return { ok: false, status: 409, error: WEEK_CHANGED_MESSAGE }
  }
  return {
    ok: true,
    value: { userId, weekStart: body.weekStart, signatures, totals: { hours, costCents, billableCents, entries } },
  }
}

/** The body of Reopen: `{ userId, weekStart, reason }`, the reason required. */
export function normalizeReopenInput(body) {
  const userId = idOf(body?.userId)
  if (!userId || !isWeekStart(body?.weekStart)) return { ok: false, status: 400, error: 'Which person and week?' }
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : ''
  if (!reason) return { ok: false, status: 400, error: 'Say why you are reopening this week.' }
  const note = normalizeNote(reason)
  if (!note.ok) return { ok: false, status: 400, error: `Keep the reason under ${PAYROLL_NOTE_MAX} characters.` }
  return { ok: true, value: { userId, weekStart: body.weekStart, reason: note.value } }
}

/** The body of Mark paid: `{ userIds, periodStart }`; `periodStart` is the first Sunday of a pay period. */
export function normalizePaidInput(body) {
  const ids = Array.isArray(body?.userIds) ? body.userIds : null
  if (!ids || ids.length === 0 || ids.length > 100) return { ok: false, status: 400, error: 'Who is being marked paid?' }
  const userIds = []
  for (const id of ids) {
    const clean = idOf(id)
    if (!clean) return { ok: false, status: 400, error: 'Who is being marked paid?' }
    if (!userIds.includes(clean)) userIds.push(clean)
  }
  if (!isWeekStart(body?.periodStart) || payPeriodOf(body.periodStart).start !== body.periodStart) {
    return { ok: false, status: 400, error: 'Which pay period?' }
  }
  return { ok: true, value: { userIds, periodStart: body.periodStart } }
}

// ---------------------------------------------------------------------------
// The pay period
// ---------------------------------------------------------------------------

/**
 * One person's two weeks of a pay period, and whether they may be marked paid.
 *
 * `rows` and `hasTime` are `[weekOne, weekTwo]`. A week with time must be
 * 'approved' (or already 'paid'); a week with NO time is fine whatever its row
 * says (it is stamped paid too, so nothing can be added to a paid period).
 * Already paid on both weeks: nothing to do.
 *
 * @returns {{ state: 'paid' | 'ready' | 'not_ready' | 'no_time', weeks: Array<'approved' | 'paid' | 'open' | 'no_time'>,
 *   missing: number[] }} `missing`: the 0-based weeks that still need approving.
 */
export function periodPaidEligibility({ rows, hasTime, today, periodEnd }) {
  const weeks = [0, 1].map((index) => {
    const status = rows?.[index]?.status
    if (status === 'paid') return 'paid'
    if (!hasTime?.[index]) return 'no_time'
    return status === 'approved' ? 'approved' : 'open'
  })
  const missing = weeks.map((status, index) => (status === 'open' ? index : -1)).filter((index) => index >= 0)
  // A period still running (or not ended) is never ready: a week with no time yet is not "no time".
  if (today && periodEnd && !weeks.every((status) => status === 'paid') && !periodHasEnded(periodEnd, today)) {
    return { state: 'not_ended', weeks, missing }
  }
  if (weeks.every((status) => status === 'paid')) return { state: 'paid', weeks, missing }
  if (weeks.every((status) => status === 'no_time')) return { state: 'no_time', weeks, missing }
  if (missing.length > 0) return { state: 'not_ready', weeks, missing }
  return { state: 'ready', weeks, missing }
}

/** The two week starts of the pay period that starts on `periodStart`. */
export function periodWeekStarts(periodStart) {
  return payPeriodOf(periodStart).weekStarts
}

// ---------------------------------------------------------------------------
// The bulk save
// ---------------------------------------------------------------------------

/** The facts of an entry a page can change and a lock protects: compared only to decide whether to log one line. */
function protectedFacts(entry) {
  return stableStringify({
    person: entry?.employeeId ?? '',
    date: typeof entry?.date === 'string' ? entry.date.slice(0, 10) : '',
    minutes: Math.round((Number(entry?.minutes) || 0) * 60),
    client: entry?.isAdministrative ? '' : entry?.clientId ?? '',
    administrative: Boolean(entry?.isAdministrative),
    description: entry?.description ?? '',
    billable: Boolean(entry?.billable),
    adhoc: Boolean(entry?.isAdhoc),
    task: entry?.taskId ?? '',
    approval: entry?.approvalStatus ?? '',
    sessions: (Array.isArray(entry?.sessions) ? entry.sessions : []).map((span) => [Date.parse(span?.startAt), Date.parse(span?.endAt)]),
    group: entry?.groupId ?? '',
  })
}

/**
 * THE BULK SAVE'S RESTORE. The whole-workspace save deletes every time entry
 * and writes the page's copy back. For every person-week that is approved or
 * paid, what goes back in is what is STORED, whatever the payload says:
 *
 *  - a payload row for a stored row of a locked week is ignored (the stored row
 *    is kept in its place);
 *  - a payload row MISSING from a locked week is kept (the stored row is
 *    appended);
 *  - a payload row that is NEW and dated into a locked week (or for a person
 *    whose week is locked) is DROPPED: the week takes no new time;
 *  - a payload row that MOVES an existing entry of an unlocked week into a
 *    locked week keeps its other edits but stays where it was (its stored
 *    person and day): the move is refused, nothing is lost.
 *
 * Rows of unlocked weeks follow the payload as they always did.
 *
 * @param {Array<object>} payload - the entries the save carries.
 * @param {Array<object>} stored - the entries stored now (app shape).
 * @param {Set<string>} lockedKeys - `weekKey(userId, weekStart)` of every locked week.
 * @returns {{ entries: Array<object>, differed: Map<string, number> }} the entries to
 *   write, and per locked week how many rows of the payload did not match what
 *   is stored (for the one log line; never entry text).
 */
export function restoreLockedWeekEntries(payload, stored, lockedKeys) {
  const keyOf = entryWeekKey
  const storedList = Array.isArray(stored) ? stored : []
  const storedById = new Map(storedList.map((entry) => [entry.id, entry]))
  const lockedStored = storedList.filter((entry) => lockedKeys.has(keyOf(entry)))
  const lockedStoredById = new Map(lockedStored.map((entry) => [entry.id, entry]))
  const differed = new Map()
  const bump = (key) => differed.set(key, (differed.get(key) ?? 0) + 1)
  const present = new Set()
  const out = []
  const invalid = []
  for (const row of Array.isArray(payload) ? payload : []) {
    // A date that cannot be read has no week: never treated as unlocked. The save is
    // REFUSED (reported in `invalid`), whatever stored copy the row has and wherever it lives,
    // so both backends answer the same way and the owner is told.
    if (!keyOf(row)) {
      invalid.push(row?.id ?? '')
      continue
    }
    const lockedCopy = lockedStoredById.get(row?.id)
    if (lockedCopy) {
      present.add(row.id)
      if (protectedFacts(row) !== protectedFacts(lockedCopy)) bump(keyOf(lockedCopy))
      out.push(lockedCopy)
      continue
    }
    const key = keyOf(row)
    if (key && lockedKeys.has(key)) {
      bump(key)
      const home = storedById.get(row.id)
      if (home) out.push({ ...row, employeeId: home.employeeId, date: home.date })
      continue
    }
    out.push(row)
  }
  for (const entry of lockedStored) {
    if (present.has(entry.id)) continue
    bump(keyOf(entry))
    out.push(entry)
  }
  return { entries: out, differed, invalid }
}

/** The one log line when a save carried something different for a locked week: ids and counts, no entry text. */
export function restoreLogLine(differed) {
  const parts = [...differed.entries()].map(([key, count]) => {
    const [userId, weekStart] = key.split('|')
    return `${userId} week ${weekStart} (${count})`
  })
  return parts.length === 0 ? '' : `[payroll-lock] a save carried a different copy of ${parts.join(', ')}; the stored time was kept`
}
