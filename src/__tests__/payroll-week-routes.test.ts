import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Payroll review ship 2 routes (featreq-0b4e42a1). server.js is not booted by
 * the tests, so the glue is pinned by reading the source between anchors, the
 * way the other route tests do. The rules are in
 * lib/payroll-week-approvals.test.mjs; what is stored is in
 * db/store-staleness.test.mjs.
 */

const server = readFileSync(resolve('server.js'), 'utf8').split('\r\n').join('\n')
const notifySource = readFileSync(resolve('lib/notify.js'), 'utf8')
const prefsSource = readFileSync(resolve('lib/notification-prefs.js'), 'utf8')

const slice = (startMark: string, endMark: string) => {
  const start = server.indexOf(startMark)
  const end = server.indexOf(endMark, start + startMark.length)
  expect(start).toBeGreaterThan(0)
  expect(end).toBeGreaterThan(start)
  return server.slice(start, end)
}

const gate = slice('async function requirePayrollWeekWriter(request, response) {', '\n}\n')
const read = slice("if (normalizedPath === '/api/payroll-weeks') {", "if (normalizedPath === '/api/payroll-weeks/marks') {")
const marks = slice("if (normalizedPath === '/api/payroll-weeks/marks') {", "if (normalizedPath === '/api/payroll-weeks/send-back') {")
const sendBack = slice("if (normalizedPath === '/api/payroll-weeks/send-back') {", "if (normalizedPath === '/api/payroll-weeks/deny') {")
const deny = slice("if (normalizedPath === '/api/payroll-weeks/deny') {", "if (normalizedPath === '/api/payroll-weeks/undo') {")
const undo = slice("if (normalizedPath === '/api/payroll-weeks/undo') {", '// Approve / reject / edit / delete a single time entry.')

describe('who may act: owners only, same origin, JSON, never in preview', () => {
  it('every write goes through one gate', () => {
    expect(gate).toContain('const session = await requireSession(request, response)')
    expect(gate).toContain("if (request.method !== 'POST') {")
    expect(gate).toContain("if (session.user.role !== 'owner') {")
    expect(gate).toContain("sendJson(response, 403, { error: 'Only owners can review payroll.' })")
    expect(gate).toContain('if (isCrossSiteOrigin(request)) {')
    expect(gate).toContain('if (!isJsonContentType(request)) {')
    for (const route of [marks, sendBack, deny, undo]) {
      expect(route).toContain('const session = await requirePayrollWeekWriter(request, response)')
      expect(route).toContain('if (!session) return')
    }
  })

  it('the read is owner only, takes a Sunday, and carries the capability marker', () => {
    expect(read).toContain("if (session.user.role !== 'owner') {")
    expect(read).toContain('if (!isWeekStart(weekStart)) {')
    expect(read).toContain('actions: { ok: true, sendBack: true, deny: true, undo: true, approve: true, reopen: true, paid: true }')
    // The full stored copies never leave the server.
    expect(read).toContain('deniedEntries: row.deniedEntries.map(({ entries: _stored, ...denial }) => denial)')
  })

  it('a preview is refused: the paths are not on the preview allowlist', () => {
    const allowlist = server.slice(server.indexOf('const PREVIEW_AWARE_API_PATHS = new Set(['), server.indexOf('])', server.indexOf('const PREVIEW_AWARE_API_PATHS = new Set([')))
    expect(allowlist).not.toContain('payroll-weeks')
  })
})

describe('each action checks its body on the server and refuses a changed entry', () => {
  it('OK, looked at', () => {
    expect(marks).toContain('normalizeMarkInput(await readJsonBody(request))')
    expect(marks).toContain('expectedSignature: signature')
    expect(marks).toContain('sendPayrollWeekRefusal(response, error)')
  })

  it('Send back is today’s reject, plus the mark', () => {
    expect(sendBack).toContain('normalizeSendBackInput(await readJsonBody(request))')
    expect(sendBack).toContain('if (entrySignature(entry) !== signature) {')
    expect(sendBack).toContain('sendJson(response, 409, { error: ENTRY_CHANGED_MESSAGE })')
    expect(sendBack).toContain('await sendTimeEntryBack({ entry, entryId, note, session, request })')
    // The mark is left by the shared helper, so the old queue's reject leaves it too.
    expect(sendBack).toContain('const { updated, week } = await sendTimeEntryBack({ entry, entryId, note, session, request })')
    // The old reject route uses the very same helper.
    const reject = slice('// ---- Reject ----', '// ---- Edit (PATCH) ----')
    expect(reject).toContain("sendJson(response, 400, { error: 'A rejection note is required' })")
    expect(reject).toContain('await sendTimeEntryBack({ entry, entryId, note, session, request })')
    const helper = slice('async function sendTimeEntryBack({', '\n}\n')
    expect(helper).toContain("approvalStatus: 'rejected'")
    expect(helper).toContain("'time_entry_rejected'")
    expect(helper).toContain("kind: 'sent_back'")
    expect(helper).toContain('appDataStore.savePayrollEntryMark({')
    expect(helper).toContain('message: sentBackMessage({')
    // Best effort: a failed mark is logged, the send-back stands.
    expect(helper).toContain("console.error('[payroll-weeks] send-back mark failed:'")
    expect(reject).toContain('const { updated } = await sendTimeEntryBack({ entry, entryId, note, session, request })')
  })

  it('Deny: note required, every part signed, the new notice, activity recorded', () => {
    expect(deny).toContain('normalizeDenyInput(await readJsonBody(request))')
    expect(deny).toContain('await appDataStore.denyPayrollEntries({')
    expect(deny).toContain("'time_entry_denied'")
    expect(deny).toContain('deniedMessage({')
    expect(deny).toContain("appDataStore.recordActivity(\n          session.user.id,\n          'time_entry_denied',")
    // After the commit everything is best effort: logged, and the answer is still 200.
    expect(deny).toContain("console.error('[payroll-weeks] deny activity failed:'")
    expect(undo).toContain("console.error('[payroll-weeks] undo activity failed:'")
    const helper = slice('async function sendTimeEntryBack({', '\n}\n')
    expect(helper).toContain("console.error('[time-entries] reviewer lookup failed:'")
    // The person is not told of their own entry (the reject's rule).
    expect(deny).toContain('if (userId !== session.user.id) {')
    expect(deny).not.toContain('currency')
  })

  it('Undo: puts back, records, tells the person', () => {
    expect(undo).toContain('normalizeUndoInput(await readJsonBody(request))')
    expect(undo).toContain('await appDataStore.undoPayrollDenial(checked.value)')
    expect(undo).toContain("'time_entry_denial_undone'")
    expect(undo).toContain("'time_entry_restored'")
  })

  it('no read of the workspace carries the week rows: not the staff read, not the owner read (file backend)', () => {
    expect(server).toContain('    payrollWeekApprovals: undefined,')
    expect(server).toContain('const { payrollWeekApprovals: _payrollRows, ...scopedData } = scopeAppDataForSession(scopingSession, data)')
    expect(server).toContain('sendJson(response, 200, served, {')
  })

  it('the notices name the client and task through narrow lookups, never the whole-workspace read', () => {
    const parts = slice('async function payrollNoticeParts(parts) {', '\n}\n')
    expect(parts).toContain('appDataStore.lookupNoticeNames({')
    expect(parts).not.toContain('.read()')
  })

  it('the read carries which invoices already bill the week, read only', () => {
    // Only the months the week touches, never every invoice.
    expect(read).toContain('await appDataStore.listInvoiceEvidence({ periods: weekInvoiceMonths(weekStart) }),')
    expect(read).toContain('{ weekStart, weeks, invoiced, actions:')
  })
})

describe('the new notices', () => {
  it('are known events, in the "sent back" email switch', () => {
    expect(notifySource).toContain("'time_entry_denied',")
    expect(notifySource).toContain("'time_entry_restored',")
    expect(prefsSource).toContain(
      "events: ['time_entry_rejected', 'time_entry_denied', 'time_entry_restored', 'payroll_week_approved', 'payroll_week_reopened'],",
    )
  })
})

/**
 * PAYROLL APPROVALS SHIP 3 (featreq-2f5e9874): Approve week, Reopen, Mark paid, the
 * week lock mapped once for every time route, and the retired approvals. The
 * rules are in lib/payroll-week-lock.test.mjs and lib/payroll-week-holds.test.mjs;
 * what is stored is in db/store-staleness.test.mjs.
 */
const approveRoute = slice("if (normalizedPath === '/api/payroll-weeks/approve') {", "if (normalizedPath === '/api/payroll-weeks/reopen') {")
const reopenRoute = slice("if (normalizedPath === '/api/payroll-weeks/reopen') {", "if (normalizedPath === '/api/payroll-weeks/paid') {")
const paidRoute = slice("if (normalizedPath === '/api/payroll-weeks/paid') {", '// Approve / reject / edit / delete a single time entry.')

describe('ship 3: Approve week, Reopen and Mark paid go through the one owner-only gate', () => {
  it('each uses the writer gate (owner, POST, same-origin, JSON) and the body check in lib/payroll-week-lock.js', () => {
    for (const [route, normalizer] of [
      [approveRoute, 'normalizeApproveInput'],
      [reopenRoute, 'normalizeReopenInput'],
      [paidRoute, 'normalizePaidInput'],
    ] as const) {
      expect(route).toContain('const session = await requirePayrollWeekWriter(request, response)')
      expect(route).toContain('if (!session) return')
      expect(route).toContain(`${normalizer}(await readJsonBody(request))`)
      expect(route).toContain('sendJson(response, checked.status ?? 400, { error: checked.error })')
      expect(route).toContain('if (sendPayrollWeekRefusal(response, error)) return')
    }
    // Preview never reaches a write (the read-only guard) and the paths are not on its allowlist.
    const allowlist = server.slice(server.indexOf('const PREVIEW_AWARE_API_PATHS = new Set(['), server.indexOf('])', server.indexOf('const PREVIEW_AWARE_API_PATHS = new Set([')))
    expect(allowlist).not.toContain('payroll-weeks')
  })

  it('Approve week refuses a week that has not ended, hands the store the signatures and totals, and tells the person', () => {
    expect(approveRoute).toContain('if (addDaysIso(weekStart, 7) > todayIso()) {')
    expect(approveRoute).toContain('sendJson(response, 409, { error: weekNotEndedMessage(weekStart) })')
    // A former team member's week is still approved: the lookup includes inactive people.
    expect(approveRoute).toContain('appDataStore.getPayrollPersonName(userId)')
    expect(approveRoute).toContain('await appDataStore.approvePayrollWeek({')
    expect(approveRoute).toContain('signatures,')
    expect(approveRoute).toContain('totals,')
    expect(approveRoute).toContain("'payroll_week_approved',")
    expect(approveRoute).toContain("approvedMessage({ ownerName: owner?.name ?? '', weekStart })")
    // Committed: the rest is best effort, and the person is not told of their own approval.
    expect(approveRoute).toContain("console.error('[payroll-weeks] approve activity failed:'")
    expect(approveRoute).toContain("console.error('[notify] payroll_week_approved dispatch failed:'")
    // Not told: an owner's own week, a week with no time, and a FORMER team member (getTeamMember answers only for an active person).
    expect(approveRoute).toContain('appDataStore.getTeamMember(userId)')
    expect(approveRoute).toContain('if (userId !== session.user.id && activeMember && result.hours > 0) {')
    expect(approveRoute).toContain('stampedIds: result.stampedIds,')
  })

  it('Reopen records the reason and tells the person why; Mark paid sends no notice', () => {
    expect(reopenRoute).toContain('await appDataStore.reopenPayrollWeek({')
    expect(reopenRoute).toContain("'payroll_week_reopened'")
    expect(reopenRoute).toContain("reopenedMessage({ ownerName: owner?.name ?? '', weekStart, reason })")
    // A former team member is not told.
    expect(reopenRoute).toContain('if (userId !== session.user.id && activeMember) {')
    expect(paidRoute).toContain('await appDataStore.markPayrollPeriodPaid({')
    expect(paidRoute).toContain('weekStarts: periodWeekStarts(periodStart),')
    // A pay period still running cannot be marked paid (route and store both refuse).
    expect(paidRoute).toContain('if (!periodHasEnded(addDaysIso(periodStart, 13), todayIso())) {')
    expect(paidRoute).toContain('today: todayIso(),')
    expect(paidRoute).toContain("'payroll_period_paid',")
    expect(paidRoute).not.toContain('notify(')
    // Nobody paid: a 409 that says so; somebody paid: 200 with a result per person.
    expect(paidRoute).toContain('sendJson(response, paidUserIds.length > 0 ? 200 : 409, {')
  })

  it('the read carries the capability markers, and the page offers the buttons only when they are there', () => {
    expect(read).toContain('approve: true, reopen: true, paid: true }')
    const page = readFileSync(resolve('src/components/PayrollReviewSection.tsx'), 'utf8')
    expect(page).toContain('available: Boolean(live.actions.approve),')
    expect(page).toContain('canPay={Boolean(live?.actions.paid)}')
    // A 404 on a new route (an older server during the hand-over) says it is updating, never "saved".
    expect(page).toContain('error.status === 404 && /^(approve|reopen):/.test(entryId)')
  })
})

describe('ship 3: the week lock reaches every time route as ONE mapping', () => {
  it('423 payroll_week_locked, in the refusal helper and once in the outer catch (no route turns it into a 500)', () => {
    const helper = slice("function sendPayrollWeekRefusal(response, error, role = 'owner') {", '\n}\n')
    expect(helper).toContain("sendJson(response, 423, { error: 'payroll_week_locked', message: lockedWeekMessage(error.info, role) })")
    expect(helper).toContain('...(error.holds ? { holds: error.holds } : {})')
    // The outer catch: the lock sentence depends on who is reading (an employee is told who approved it).
    const outer = server.slice(server.lastIndexOf('if (error instanceof PayrollWeekLockedError) {'))
    expect(outer).toContain("if (reader?.user?.role === 'owner') role = 'owner'")
    expect(outer.indexOf('sendPayrollWeekRefusal(response, error, role)')).toBeLessThan(
      outer.indexOf("sendJson(response, 500, { error: 'Server error' })"),
    )
    expect(helper).toContain('lockedWeekMessage(error.info, role)')
    // The split and the adjust catch their own errors: the lock is rethrown to the outer mapping.
    expect(server).toContain(
      "if (error instanceof PayrollWeekLockedError || error instanceof PayrollWeekError) throw error\n        console.error('[time-entry-split] failed:'",
    )
    expect(server).toContain(
      "if (error instanceof PayrollWeekLockedError || error instanceof PayrollWeekError) throw error\n        console.error('[time-entry-split-adjust] failed:'",
    )
  })

  it("a locked week never blocks logging later weeks: all three weekly-gate sites pass the person's locked weeks", () => {
    expect(server.split('await payrollLockedWeekStarts(').length - 1).toBe(3)
    expect(slice('async function payrollLockedWeekStarts(userId) {', '\n}\n')).toContain(
      'appDataStore.listPayrollWeekStates({ userIds: [userId] })',
    )
  })

  it('the workspace read hands each page only its own locked weeks, derived and read only; a save throws a copy away', () => {
    expect(server).toContain("userIds: scopingSession.user.role === 'owner' ? null : [scopingSession.user.id],")
    expect(server).toContain('payrollWeekLocks: lockRows.map((lock) => ({')
    expect(server).toContain("if (data && typeof data === 'object') delete data.payrollWeekLocks")
    const storeSource = readFileSync(resolve('db/store.js'), 'utf8').replace(/\r\n/g, '\n')
    expect(storeSource).toContain('payrollWeekLocks: _payloadPayrollWeekLocks,')
  })

  it("the assistant's diagnose_time_logging reads the locks from their own table", () => {
    expect(server).toContain('payrollLocks: await appDataStore.listPayrollWeekStates(),')
  })
})

describe('fix round 1: the routes that take a date refuse anything but a real yyyy-mm-dd', () => {
  it('create and edit answer 400 "Pick a valid date." before the month lock or the store read the day', () => {
    expect(server).toContain("if (!isRealDate(date)) {\n          sendJson(response, 400, { error: 'Pick a valid date.' })")
    expect(server).toContain("if (typeof payload.date !== 'string' || !isRealDate(payload.date)) {")
    expect(server).toContain("sendJson(response, 400, { error: 'Pick a valid date.' })")
    // The create route validates BEFORE it slices the date for the month lock.
    expect(server.indexOf("if (!isRealDate(date)) {")).toBeLessThan(server.indexOf('const period = String(date).slice(0, 7)'))
  })
})

describe('ship 3: the old approvals are retired and answer in words', () => {
  const retired = (marker: string) => {
    const start = server.indexOf(marker)
    expect(start).toBeGreaterThan(0)
    return server.slice(start, start + 1400)
  }

  it('approve one, approve a batch and the weekly approve say "Weeks are approved on the Payroll review tab now." and change nothing', () => {
    const batch = retired("if (normalizedPath === '/api/time-entries/approve-batch') {")
    expect(batch).toContain('sendJson(response, 409, { error: WEEKS_APPROVED_ON_PAYROLL_REVIEW_MESSAGE })')
    expect(batch).not.toContain('approveTimeEntries(')
    const one = retired('// ---- Approve ----')
    expect(one).toContain('sendJson(response, 409, { error: WEEKS_APPROVED_ON_PAYROLL_REVIEW_MESSAGE })')
    expect(one).not.toContain('updateTimeEntry(')
    const weekly = retired('if (weeklyApproveMatch) {')
    expect(weekly).toContain('sendJson(response, 409, { error: WEEKS_APPROVED_ON_PAYROLL_REVIEW_MESSAGE })')
    expect(weekly).not.toContain('approveWeeklySubmission(')
  })

  it('the weekly reject and reopen are retired too, and reject-one keeps working only through the shared send-back', () => {
    expect(retired('if (weeklyRejectMatch) {')).toContain('WEEKS_REVIEWED_ON_PAYROLL_REVIEW_MESSAGE')
    expect(retired('if (weeklyReopenMatch) {')).toContain('WEEKS_REOPENED_ON_PAYROLL_REVIEW_MESSAGE')
    expect(server).not.toContain('appDataStore.approveWeeklySubmission(')
    expect(server).not.toContain('appDataStore.rejectWeeklySubmission(')
    expect(server).not.toContain('appDataStore.reopenWeeklySubmission(')
    expect(server).not.toContain('appDataStore.approveTimeEntries(')
    const reject = slice('// ---- Reject ----', '// ---- Edit (PATCH) ----')
    expect(reject).toContain('await sendTimeEntryBack({ entry, entryId, note, session, request })')
  })

  it("a manual entry's notice says it is waiting on Payroll review, and the link still lands there", () => {
    expect(server).toContain('is waiting on Payroll review')
    // A readable day, and the link opens Payroll review ON THAT ENTRY'S WEEK.
    expect(server).toContain('weekdayDayText(date)')
    expect(server).toContain('/time-approvals?section=payroll&week=')
  })
})
