import { describe, expect, it } from 'vitest'
import { diagnoseTimeLogging } from './diagnostics.js'
import { entrySignature } from './payroll-week-approvals.js'
import {
  WEEK_CHANGED_MESSAGE,
  approvedMessage,
  entryWeekKey,
  lockInfoOfRow,
  lockedWeekMessage,
  normalizeApproveInput,
  normalizePaidInput,
  normalizeReopenInput,
  periodPaidEligibility,
  reopenPaidMessage,
  reopenedMessage,
  restoreLockedWeekEntries,
  restoreLogLine,
  weekKey,
  weekRangeText,
} from './payroll-week-lock.js'
import { listBlockingWeeks } from './time-entry.js'

/**
 * THE WEEK LOCK's shared rules (payroll approvals ship 3, featreq-2f5e9874): the
 * sentences a refusal says, the bodies of the three routes, the pay period's
 * eligibility, and what the bulk save puts back for a locked week.
 */

const SIG = 'v1-0123456789abcd'
const WEEK = '2026-11-08'

describe('the sentences', () => {
  const approved = {
    userId: 'emp-1',
    weekStart: WEEK,
    status: 'approved',
    approvedByName: 'Brittany Anderson',
    approvedAt: '2026-11-16T21:12:00.000Z',
    paidAt: null,
  }

  it('says what locked the week, who approved it and when, and what to do', () => {
    expect(weekRangeText(WEEK)).toBe('Nov 8 - Nov 14')
    // An employee: who approved it, what to do, no rebuke, and never "an owner".
    expect(lockedWeekMessage(approved)).toBe(
      "You can't add, change or delete time for Nov 8 - Nov 14: Brittany approved that week for payroll on Nov 16. If something is missing or wrong, tell Brittany; the week can be reopened.",
    )
    expect(lockedWeekMessage(approved, 'owner')).toBe(
      'Time for Nov 8 - Nov 14 is approved for payroll (Brittany, Nov 16). Reopen the week on Payroll review to change it.',
    )
  })

  it('a paid week says it can no longer be changed and where a correction goes', () => {
    const paid = { ...approved, status: 'paid', paidAt: '2026-11-20T15:00:00.000Z' }
    expect(lockedWeekMessage(paid)).toBe(
      "You can't add, change or delete time for Nov 8 - Nov 14: that week has been paid. If something is wrong, tell Brittany.",
    )
    expect(lockedWeekMessage(paid, 'owner')).toBe(
      'Time for Nov 8 - Nov 14 was paid on Nov 20 and can no longer be changed. A correction goes in a later week.',
    )
    expect(reopenPaidMessage({ paidAt: '2026-11-20T15:00:00.000Z' })).toBe(
      'This week was paid on Nov 20 and cannot be reopened. A correction goes in a later week.',
    )
  })

  it('reads who and when from a stored row (history, never a guess)', () => {
    const info = lockInfoOfRow({
      userId: 'emp-1',
      weekStart: WEEK,
      status: 'paid',
      approvedBy: 'emp-patrice',
      approvedAt: '2026-11-16T21:12:00.000Z',
      history: [
        { action: 'approved', by: 'emp-patrice', byName: 'Brittany', at: '2026-11-16T21:12:00.000Z' },
        { action: 'paid', by: 'emp-patrice', byName: 'Brittany', at: '2026-11-20T15:00:00.000Z' },
      ],
    })
    expect(info).toMatchObject({ approvedByName: 'Brittany', paidAt: '2026-11-20T15:00:00.000Z', status: 'paid' })
  })

  it('the notices to the person, and a client that cannot be deleted', () => {
    expect(approvedMessage({ ownerName: 'Brittany Anderson', weekStart: WEEK })).toBe(
      "Brittany approved your time for Nov 8 - Nov 14 for payroll. That week is now closed: time in it can't be added, changed or deleted. If something is missing or wrong, tell Brittany and the week can be reopened.",
    )
    expect(reopenedMessage({ ownerName: 'Brittany Anderson', weekStart: WEEK, reason: 'A client call was missed.' })).toBe(
      "Brittany reopened your week of Nov 8 - Nov 14 so its time can be changed again. Note from Brittany: A client call was missed. If you were asked to fix something, fix it on the Time page. Otherwise you don't need to do anything. The week will be approved again.",
    )
  })
})

describe('the three bodies', () => {
  const approve = { userId: 'emp-1', weekStart: WEEK, signatures: { e1: SIG }, totals: { hours: 38.42, costCents: 86445, billableCents: null, entries: 1 } }

  it('Approve week: a person, a Sunday, a signature per entry, and the totals the screen showed', () => {
    expect(normalizeApproveInput(approve)).toEqual({ ok: true, value: approve })
    // A week with no time at all can be approved (no entries, no signatures).
    expect(normalizeApproveInput({ ...approve, signatures: {}, totals: { hours: 0, costCents: null, billableCents: null, entries: 0 } }).ok).toBe(true)
    for (const bad of [
      { ...approve, weekStart: '2026-11-09' },
      { ...approve, userId: '' },
    ]) {
      expect(normalizeApproveInput(bad)).toMatchObject({ ok: false, status: 400 })
    }
    for (const bad of [
      { ...approve, signatures: { e1: 'nope' } },
      { ...approve, signatures: [] },
      { ...approve, totals: { ...approve.totals, hours: -1 } },
      { ...approve, totals: { ...approve.totals, costCents: 1.5 } },
      { ...approve, totals: { ...approve.totals, entries: 'two' } },
      { ...approve, totals: undefined },
    ]) {
      expect(normalizeApproveInput(bad)).toEqual({ ok: false, status: 409, error: WEEK_CHANGED_MESSAGE })
    }
  })

  it('Reopen: a reason is required', () => {
    expect(normalizeReopenInput({ userId: 'emp-1', weekStart: WEEK, reason: '  Missed a call  ' })).toEqual({
      ok: true,
      value: { userId: 'emp-1', weekStart: WEEK, reason: 'Missed a call' },
    })
    expect(normalizeReopenInput({ userId: 'emp-1', weekStart: WEEK, reason: '   ' })).toMatchObject({ ok: false, status: 400 })
    expect(normalizeReopenInput({ userId: 'emp-1', weekStart: WEEK })).toMatchObject({ ok: false })
    expect(normalizeReopenInput({ userId: 'emp-1', weekStart: WEEK, reason: 'x'.repeat(1001) })).toMatchObject({ ok: false })
  })

  it('Mark paid: people and the FIRST Sunday of a pay period', () => {
    expect(normalizePaidInput({ userIds: ['emp-1', 'emp-1', 'emp-2'], periodStart: '2026-11-01' })).toEqual({
      ok: true,
      value: { userIds: ['emp-1', 'emp-2'], periodStart: '2026-11-01' },
    })
    // The second week of a period is not where a period starts.
    expect(normalizePaidInput({ userIds: ['emp-1'], periodStart: '2026-11-08' })).toMatchObject({ ok: false, status: 400 })
    expect(normalizePaidInput({ userIds: [], periodStart: '2026-11-01' })).toMatchObject({ ok: false })
    expect(normalizePaidInput({ userIds: ['emp-1'], periodStart: '2026-11-02' })).toMatchObject({ ok: false })
  })
})

describe('when a pay period may be marked paid', () => {
  const row = (status) => ({ status })
  it('every week in which the person has time must be approved', () => {
    expect(periodPaidEligibility({ rows: [row('approved'), row('approved')], hasTime: [true, true] })).toMatchObject({ state: 'ready', missing: [] })
    expect(periodPaidEligibility({ rows: [row('approved'), row('open')], hasTime: [true, true] })).toMatchObject({ state: 'not_ready', missing: [1] })
    expect(periodPaidEligibility({ rows: [undefined, row('approved')], hasTime: [true, true] })).toMatchObject({ state: 'not_ready', missing: [0] })
  })

  it('a week with no time is stamped too, whatever its row says', () => {
    expect(periodPaidEligibility({ rows: [row('approved'), undefined], hasTime: [true, false] })).toMatchObject({ state: 'ready' })
    expect(periodPaidEligibility({ rows: [row('approved'), row('open')], hasTime: [true, false] })).toMatchObject({ state: 'ready' })
  })

  it('already paid, and nothing to pay', () => {
    expect(periodPaidEligibility({ rows: [row('paid'), row('paid')], hasTime: [true, true] }).state).toBe('paid')
    expect(periodPaidEligibility({ rows: [undefined, undefined], hasTime: [false, false] }).state).toBe('no_time')
    // One week paid, the other approved: the second is stamped.
    expect(periodPaidEligibility({ rows: [row('paid'), row('approved')], hasTime: [true, true] }).state).toBe('ready')
  })
})

describe('what the bulk save puts back for a locked week', () => {
  const entry = (id, over = {}) => ({
    id,
    employeeId: 'emp-1',
    clientId: 'c1',
    date: '2026-11-10',
    minutes: 60,
    billable: true,
    description: 'Bank feed',
    approvalStatus: 'approved',
    ...over,
  })
  const locked = new Set([weekKey('emp-1', WEEK)])

  it('a payload row for a locked row is ignored: the stored row goes back, in its place', () => {
    const stored = [entry('a'), entry('b', { date: '2026-11-18' })]
    const payload = [entry('a', { minutes: 5, description: 'Rewritten' }), entry('b', { minutes: 90, date: '2026-11-18' })]
    const { entries, differed } = restoreLockedWeekEntries(payload, stored, locked)
    expect(entries).toEqual([stored[0], payload[1]])
    expect([...differed]).toEqual([[weekKey('emp-1', WEEK), 1]])
  })

  it('a locked row the payload lacks is kept', () => {
    const stored = [entry('a'), entry('b')]
    const { entries, differed } = restoreLockedWeekEntries([entry('b')], stored, locked)
    expect(entries.map((item) => item.id).sort()).toEqual(['a', 'b'])
    expect([...differed]).toEqual([[weekKey('emp-1', WEEK), 1]])
  })

  it('a NEW row dated into a locked week is dropped; a row MOVED into one stays where it was', () => {
    const stored = [entry('a'), entry('m', { date: '2026-11-18' })]
    const payload = [
      entry('a'),
      entry('new', { date: '2026-11-11' }),
      entry('m', { date: '2026-11-11', description: 'Moved and edited', minutes: 75 }),
    ]
    const { entries } = restoreLockedWeekEntries(payload, stored, locked)
    expect(entries.map((item) => item.id)).toEqual(['a', 'm'])
    const moved = entries.find((item) => item.id === 'm')
    // Its other edits apply; its day and person stay where they were.
    expect(moved).toMatchObject({ date: '2026-11-18', employeeId: 'emp-1', description: 'Moved and edited', minutes: 75 })
  })

  it('a row moved OUT of a locked week comes back to it (the stored row wins)', () => {
    const stored = [entry('a')]
    const { entries } = restoreLockedWeekEntries([entry('a', { date: '2026-11-18' })], stored, locked)
    expect(entries).toEqual(stored)
  })

  it('weeks that are not locked follow the payload, and an identical save says nothing', () => {
    const stored = [entry('a'), entry('u', { date: '2026-11-18' })]
    const payload = [entry('a'), entry('u', { date: '2026-11-18', minutes: 15 }), entry('v', { date: '2026-11-19' })]
    const { entries, differed } = restoreLockedWeekEntries(payload, stored, locked)
    expect(entries).toEqual(payload)
    expect(differed.size).toBe(0)
    expect(restoreLogLine(differed)).toBe('')
  })

  it('the one log line names the person, the week and a count, never an entry or its text', () => {
    const { differed } = restoreLockedWeekEntries([], [entry('a', { description: 'Secret client matter' })], locked)
    const line = restoreLogLine(differed)
    expect(line).toBe('[payroll-lock] a save carried a different copy of emp-1 week 2026-11-08 (1); the stored time was kept')
    expect(line).not.toContain('Secret')
  })

  it('an entry with a date that is not a date has no week and is never treated as locked', () => {
    expect(entryWeekKey({ employeeId: 'emp-1', date: 'garbage' })).toBe('')
    // Never treated as unlocked, and ONE behavior for both backends: the save is refused (reported in `invalid`),
    // with no stored row to fall back on AND with one (even one whose home is an unlocked week).
    const none = restoreLockedWeekEntries([entry('x', { date: 'garbage' })], [], locked)
    expect(none.entries).toHaveLength(0)
    expect(none.invalid).toEqual(['x'])
    const stored = entry('y')
    const back = restoreLockedWeekEntries([entry('y', { date: '20261110' })], [stored], locked)
    expect(back.invalid).toEqual(['y'])
  })
})

describe('a locked week never blocks logging later weeks', () => {
  it('listBlockingWeeks drops locked weeks the way it drops locked months, submitted or not', () => {
    const today = '2026-11-22'
    const priors = ['2026-11-08', '2026-11-15']
    expect(listBlockingWeeks('2026-11-22', priors, [], new Set(), today).map((item) => item.weekStart)).toEqual(['2026-11-08', '2026-11-15'])
    expect(listBlockingWeeks('2026-11-22', priors, [], new Set(), today, ['2026-11-08']).map((item) => item.weekStart)).toEqual(['2026-11-15'])
    expect(listBlockingWeeks('2026-11-22', priors, [], new Set(), today, new Set(priors))).toEqual([])
    // Rejected weeks too.
    expect(
      listBlockingWeeks('2026-11-22', ['2026-11-08'], [{ weekStart: '2026-11-08', status: 'rejected' }], new Set(), today, ['2026-11-08']),
    ).toEqual([])
  })
})

describe('the signature ignores the scope flags, so tagging an invoice never reads as "changed after approval"', () => {
  it('billable and ad hoc are not payroll facts', () => {
    const base = { id: 'e1', employeeId: 'emp-1', clientId: 'c1', date: '2026-11-10', minutes: 60, billable: true, isAdhoc: false }
    expect(entrySignature({ ...base, billable: false, isAdhoc: true })).toBe(entrySignature(base))
    expect(entrySignature({ ...base, minutes: 61 })).not.toBe(entrySignature(base))
  })
})

describe('the assistant: the third cause of "can\'t log time"', () => {
  const data = {
    employees: [
      { id: 'emp-1', name: 'Lisa Reyes', role: 'bookkeeper', isActive: true },
      { id: 'emp-patrice', name: 'Brittany Anderson', role: 'owner', isActive: true },
    ],
    timeEntries: [],
    timesheetLocks: [],
    weeklySubmissions: [],
  }
  const lock = (over = {}) => ({
    userId: 'emp-1',
    weekStart: WEEK,
    status: 'approved',
    approvedByName: 'Brittany Anderson',
    approvedAt: '2026-11-16T21:12:00.000Z',
    paidAt: null,
    ...over,
  })

  it('names the payroll lock, who approved it and when, and that an owner can reopen it', () => {
    const result = diagnoseTimeLogging(data, { person: 'Lisa', today: '2026-11-10', payrollLocks: [lock()] })
    expect(result.canLogTime).toBe(false)
    expect(result.blockers).toMatchObject([{ kind: 'payroll-locked-week', weekStart: WEEK, status: 'approved' }])
    expect(result.summary).toContain('LOCKED for payroll')
    expect(result.summary).toContain('approved for payroll (Brittany, Nov 16)')
    expect(result.summary).toContain('You can reopen that week on Payroll review')
    expect(result.payrollLockedWeeks).toEqual([
      { weekStart: WEEK, label: 'Nov 8 - Nov 14', status: 'approved', approvedByName: 'Brittany Anderson', approvedAt: '2026-11-16T21:12:00.000Z', paidAt: null },
    ])
  })

  it('asked about LAST week from this week: nothing blocks today, but last week is listed as locked', () => {
    const result = diagnoseTimeLogging(data, { person: 'Lisa', today: '2026-11-18', payrollLocks: [lock({ weekStart: '2026-11-08' })] })
    // 2026-11-18 is in the week of Nov 15: the locked week is the one before.
    expect(result.canLogTime).toBe(true)
    expect(result.summary).toContain('Nov 8 - Nov 14')
    expect(result.summary).toContain('approved for payroll')
  })

  it('a paid week says it can never be reopened', () => {
    const result = diagnoseTimeLogging(data, {
      person: 'Lisa',
      today: '2026-11-10',
      payrollLocks: [lock({ status: 'paid', paidAt: '2026-11-20T15:00:00.000Z' })],
    })
    expect(result.blockers[0].fix).toContain('cannot be reopened')
    expect(result.summary).toContain('was paid on Nov 20')
  })

  it('owners are exempt from the month lock and the weekly gate, NOT from the week lock', () => {
    const none = diagnoseTimeLogging(data, { person: 'Brittany', today: '2026-11-18', payrollLocks: [] })
    expect(none.summary).toContain('owners are exempt')
    const owner = diagnoseTimeLogging(data, {
      person: 'Brittany',
      today: '2026-11-10',
      payrollLocks: [lock({ userId: 'emp-patrice' })],
    })
    expect(owner.canLogTime).toBe(false)
    expect(owner.summary).toContain('the payroll week lock does')
  })

  it('without locks the answer is what it always was', () => {
    const result = diagnoseTimeLogging(data, { person: 'Lisa', today: '2026-11-18' })
    expect(result.canLogTime).toBe(true)
    expect(result.payrollLockedWeeks).toEqual([])
  })
})

describe('fix round 1: dates, the end of a period, reopened weeks', () => {
  it('only a real yyyy-mm-dd is a date (the lock fails closed on anything else)', async () => {
    const { isRealDate } = await import('./payroll-week-checks.js')
    for (const good of ['2026-11-10', '2024-02-29']) expect(isRealDate(good)).toBe(true)
    for (const bad of ['20261110', '2026-11-1', 'yesterday', 'today', 'tomorrow', '2026-02-31', '2026-13-01', '', null, undefined, 20261110, '2026-11-10T10:00:00Z']) {
      expect(isRealDate(bad)).toBe(false)
    }
  })

  it('a pay period still running is never ready, even for a week with no time', async () => {
    const { periodNotEndedMessage, weekNotEndedMessage, periodHasEnded } = await import('./payroll-week-lock.js')
    const base = { rows: [{ status: 'approved' }, undefined], hasTime: [true, false], periodEnd: '2026-11-28' }
    expect(periodPaidEligibility({ ...base, today: '2026-11-23' }).state).toBe('not_ended')
    expect(periodPaidEligibility({ ...base, today: '2026-11-28' }).state).toBe('not_ended')
    expect(periodPaidEligibility({ ...base, today: '2026-11-29' }).state).toBe('ready')
    expect(periodHasEnded('2026-11-28', '2026-11-29')).toBe(true)
    expect(periodNotEndedMessage('2026-11-28')).toBe('You can mark this pay period paid after Saturday, Nov 28, when both weeks have ended.')
    expect(weekNotEndedMessage('2026-11-22')).toBe('This week ends Saturday, Nov 28. You can approve it from Sunday, Nov 29.')
  })

  it('a week ever approved is a state for the gate and the pages, locked or reopened', async () => {
    const { weekStateOfRow } = await import('./payroll-week-lock.js')
    const history = [{ action: 'approved', byName: 'Brittany Anderson', at: '2026-11-16T21:12:00.000Z' }]
    expect(weekStateOfRow({ userId: 'e', weekStart: WEEK, status: 'approved', history })).toMatchObject({ status: 'approved' })
    const reopened = weekStateOfRow({
      userId: 'e',
      weekStart: WEEK,
      status: 'open',
      history: [...history, { action: 'reopened', byName: 'Brittany Anderson', at: '2026-11-18T15:00:00.000Z', reason: 'x' }],
    })
    expect(reopened).toMatchObject({ status: 'reopened', reopenedByName: 'Brittany Anderson' })
    expect(weekStateOfRow({ userId: 'e', weekStart: WEEK, status: 'open', history: [] })).toBeNull()
  })

  it('the assistant: a reopened week never blocks, a locked one does, and an owner reads "You can reopen it"', () => {
    const data = {
      employees: [{ id: 'emp-1', name: 'Lisa Reyes', role: 'bookkeeper', isActive: true }],
      timeEntries: [{ id: 'x', employeeId: 'emp-1', date: '2026-11-10' }],
      timesheetLocks: [],
      weeklySubmissions: [],
    }
    // Last week has time and no submission: it would block this week's logging, unless it was ever approved.
    const blocked = diagnoseTimeLogging(data, { person: 'Lisa', today: '2026-11-18', payrollLocks: [] })
    expect(blocked.canLogTime).toBe(false)
    const reopened = diagnoseTimeLogging(data, { person: 'Lisa', today: '2026-11-18', payrollLocks: [{ userId: 'emp-1', weekStart: WEEK, status: 'reopened', approvedByName: 'Brittany', approvedAt: null, paidAt: null }] })
    expect(reopened.canLogTime).toBe(true)
    expect(reopened.blockers).toEqual([])
  })
})
