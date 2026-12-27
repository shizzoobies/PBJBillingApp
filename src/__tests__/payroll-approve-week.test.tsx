import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { entrySignature } from '../../lib/payroll-week-approvals.js'
import { PayrollReviewSection } from '../components/PayrollReviewSection'
import {
  CHANGED_AFTER_APPROVAL_LABEL,
  PAYROLL_UPDATING_TEXT,
  REOPEN_NEEDS_REASON_TEXT,
  UNDO_ENDED_NOTE,
} from '../lib/payrollReviewText'
import { ApiError, DEFAULT_FIRM_SETTINGS, type Employee, type TimeEntry } from '../lib/types'
import type { PayrollWeekRow, PayrollWeekState } from '../lib/api'

/**
 * PAYROLL APPROVALS SHIP 3 (featreq-2f5e9874), on the page: Approve week held for
 * the reasons the server would refuse for, the confirm, an approved week (no
 * Actions, Reopen with a reason, "Changed after approval"), Paycheck totals with
 * Mark paid, and the "updating" fallback. "Today" is Thursday 2026-11-19, so the
 * page opens on the week of Nov 8 - Nov 14 (ended). Clock times are local.
 */

vi.mock('../lib/api', () => ({
  fetchQboStatus: vi.fn(async () => ({ configured: false, connected: false })),
  fetchRateVersions: vi.fn(async () => ({ billRateVersions: [], costRateVersions: [] })),
  fetchPayrollWeekRequest: vi.fn(async () => null),
  markPayrollEntryRequest: vi.fn(),
  sendBackPayrollEntryRequest: vi.fn(),
  denyPayrollEntryRequest: vi.fn(),
  undoPayrollDenialRequest: vi.fn(),
  approvePayrollWeekRequest: vi.fn(),
  reopenPayrollWeekRequest: vi.fn(),
  markPayrollPaidRequest: vi.fn(),
}))
vi.mock('../AppContext', () => ({
  useAppContext: () => ({ firmSettings: DEFAULT_FIRM_SETTINGS, sessionUser: { id: 'emp-owner', role: 'owner' } }),
}))

import {
  approvePayrollWeekRequest,
  fetchPayrollWeekRequest,
  fetchRateVersions,
  markPayrollPaidRequest,
  reopenPayrollWeekRequest,
} from '../lib/api'

const at = (day: number, hour: number, minute: number, second = 0) => new Date(2026, 10, day, hour, minute, second).toISOString()
const iso = (day: number) => `2026-11-${String(day).padStart(2, '0')}`
const APPROVED_AT = '2026-11-16T21:12:00.000Z'

const employees = [
  { id: 'emp-1', name: 'Lisa Reyes', role: 'Bookkeeper', billRate: 90 },
  { id: 'emp-owner', name: 'Brittany Smith', role: 'Owner', billRate: 150 },
] as unknown as Employee[]
const clients = [{ id: 'c1', name: 'Acme Dental' }] as never

function entry(over: Record<string, unknown>) {
  return {
    employeeId: 'emp-1',
    clientId: 'c1',
    isAdministrative: false,
    billable: true,
    taskId: null,
    taskLabel: 'Bookkeeping',
    description: 'Work',
    entryMethod: 'timer',
    approvalStatus: 'approved',
    ...over,
  } as unknown as TimeEntry
}
const timer = (id: string, day: number, over: Record<string, unknown> = {}) =>
  entry({ id, date: iso(day), minutes: 60, startAt: at(day, 9, 0, 13), endAt: at(day, 10, 0, 13), sessions: [{ startAt: at(day, 9, 0, 13), endAt: at(day, 10, 0, 13) }], ...over })
const MANUAL = entry({
  id: 'm1',
  date: iso(10),
  minutes: 72,
  entryMethod: 'manual',
  approvalStatus: 'pending',
  startAt: at(10, 13, 0),
  endAt: at(10, 14, 12),
  sessions: [{ startAt: at(10, 13, 0), endAt: at(10, 14, 12) }],
  description: 'Typed in by hand',
})
const PLAIN = timer('s1', 9)
const OLD = timer('old', 3)
const SENT_BACK = entry({ id: 'r1', date: iso(12), minutes: 30, approvalStatus: 'rejected', approvalNote: 'Which client?', description: 'Call' })

function row(over: Partial<PayrollWeekRow> = {}): PayrollWeekRow {
  return { id: 'pwa-1', userId: 'emp-1', weekStart: '2026-11-08', status: 'open', entryMarks: {}, deniedEntries: [], updatedAt: APPROVED_AT, ...over }
}
function state(rows: PayrollWeekRow[] = [], over: Partial<PayrollWeekState['actions']> = {}, weekStart = '2026-11-08'): PayrollWeekState {
  return { weekStart, weeks: rows, invoiced: [], actions: { ok: true, sendBack: true, deny: true, undo: true, approve: true, reopen: true, paid: true, ...over } }
}
const okMark = (target: TimeEntry) => ({
  kind: 'ok' as const,
  by: 'emp-owner',
  byName: 'Brittany Smith',
  at: '2026-11-16T15:00:00.000Z',
  note: '',
  signature: entrySignature(target),
  flags: ['manual'] as never,
})
const approvedRow = (entries: TimeEntry[], over: Partial<PayrollWeekRow> = {}): PayrollWeekRow =>
  row({
    status: 'approved',
    approvedBy: 'emp-owner',
    approvedAt: APPROVED_AT,
    totals: { hours: 2.2, costCents: null, billableCents: null, entries: entries.length },
    entrySignatures: Object.fromEntries(entries.map((item) => [item.id, entrySignature(item)])),
    history: [{ action: 'approved', by: 'emp-owner', byName: 'Brittany Smith', at: APPROVED_AT, totals: { hours: 2.2, costCents: null, billableCents: null, entries: entries.length } }],
    entryMarks: { m1: okMark(MANUAL) },
    ...over,
  })

const onEntryChange = vi.fn()
const text = (element: Element | null) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim()

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 10, 19, 12, 0, 0))
  vi.mocked(fetchRateVersions).mockResolvedValue({ billRateVersions: [], costRateVersions: [{ userId: 'emp-1', effectiveDate: '1970-01-01', rate: 20 }] } as never)
  for (const mock of [fetchPayrollWeekRequest, approvePayrollWeekRequest, reopenPayrollWeekRequest, markPayrollPaidRequest]) vi.mocked(mock).mockReset()
  onEntryChange.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
})

async function renderReview(answer: PayrollWeekState | null, entries: TimeEntry[], today = '2026-11-19') {
  vi.mocked(fetchPayrollWeekRequest).mockImplementation(async (week) => (answer ? { ...answer, weekStart: week } : null))
  render(
    <PayrollReviewSection
      employees={employees}
      inactiveEmployees={[]}
      clients={clients}
      checklists={[]}
      entries={entries}
      submissions={[]}
      today={today}
      onEntryChange={onEntryChange}
      ownerName="Brittany Smith"
    />,
  )
  await waitFor(() => expect(fetchPayrollWeekRequest).toHaveBeenCalled())
  const section = screen.getByRole('region', { name: 'Payroll review' })
  await waitFor(() => expect(section.querySelector('.payroll-review-approval, .payroll-review-rates')).not.toBeNull())
  return section
}
const bars = (section: HTMLElement) => [...section.querySelectorAll('.payroll-review-approval')] as HTMLElement[]

describe('Approve week is held for the reasons the server would refuse for', () => {
  it('a manual entry she has not OK\'d: disabled, with the hold in words, in the heading and again under the last day', async () => {
    const section = await renderReview(state(), [PLAIN, MANUAL])
    expect(bars(section)).toHaveLength(2)
    for (const bar of bars(section)) {
      expect(within(bar).getByRole('button', { name: 'Approve week' })).toBeDisabled()
      expect(text(bar)).toContain(
        'To approve this week: - 1 manual entry to OK. To OK an entry, open Actions on it and choose OK, looked at. Tick Show only flagged to list just these.',
      )
      expect(text(bar)).not.toContain('held')
    }
    expect(approvePayrollWeekRequest).not.toHaveBeenCalled()
  })

  it('an entry sent back to fix and waiting on the person holds it, naming the person', async () => {
    const section = await renderReview(state(), [PLAIN, SENT_BACK])
    expect(text(bars(section)[0])).toContain(
      'To approve this week: - 1 entry you sent back is still waiting on Lisa to fix it (or remove it with Deny and remove).',
    )
  })

  it('a long entry and a long day are shown but never hold the week, and the confirm counts them', async () => {
    const long = timer('lg', 10, { minutes: 240, startAt: at(10, 8, 0, 13), endAt: at(10, 12, 0, 13), sessions: [{ startAt: at(10, 8, 0, 13), endAt: at(10, 12, 0, 13) }] })
    const section = await renderReview(state(), [long])
    const bar = bars(section)[0]
    expect(within(bar).getByRole('button', { name: 'Approve week' })).toBeEnabled()
    fireEvent.click(within(bar).getByRole('button', { name: 'Approve week' }))
    expect(text(bar)).toContain('Still flagged on screen, but these do not stop approval: 1 long entry.')
    // The person has no submission here: the confirm says so (she will not be asked to once it is approved), and says they are told.
    expect(text(bar)).toContain('Lisa has not submitted this week. Lisa will not be asked to once it is approved.')
    expect(text(bar)).toContain('Lisa is told this week is approved.')
    expect(text(bar)).toContain("Billable and Ad hoc can still be changed from the invoice's Hours this period panel.")
  })

  it('a week that has not ended cannot be approved yet', async () => {
    const section = await renderReview(state([], {}, '2026-11-01'), [OLD, PLAIN], '2026-11-12')
    // The page opens on Nov 1 - 7 (last full week); step to Nov 8 - 14, which is still in progress.
    fireEvent.click(screen.getByRole('button', { name: 'Next week' }))
    await waitFor(() => expect(text(section.querySelector('.payroll-review-week'))).toContain('Nov 8'))
    await waitFor(() => expect(bars(section).length).toBeGreaterThan(0))
    for (const bar of bars(section)) {
      expect(within(bar).getByRole('button', { name: 'Approve week' })).toBeDisabled()
      expect(text(bar)).toContain('This week ends Saturday, Nov 14. You can approve it from Sunday, Nov 15.')
    }
  })

  it('a week that has not ended AND holds something says both, the holds introduced with "Also, before then:"', async () => {
    const section = await renderReview(state([], {}, '2026-11-01'), [OLD, PLAIN, MANUAL], '2026-11-12')
    fireEvent.click(screen.getByRole('button', { name: 'Next week' }))
    await waitFor(() => expect(text(section.querySelector('.payroll-review-week'))).toContain('Nov 8'))
    await waitFor(() => expect(bars(section).length).toBeGreaterThan(0))
    const words = text(bars(section)[0])
    expect(words).toContain('You can approve it from Sunday, Nov 15.')
    expect(words).toContain('Also, before then: - 1 manual entry to OK.')
    expect(words).not.toContain('To approve this week:')
  })
})

describe('Approve week, the confirm, and what an approved week reads as', () => {
  it('says exactly what will happen, then sends the signatures and the totals it showed', async () => {
    const entries = [PLAIN, MANUAL]
    vi.mocked(approvePayrollWeekRequest).mockResolvedValue({
      week: approvedRow(entries),
      stampedIds: ['m1'],
      approvedBy: 'emp-owner',
      approvedAt: APPROVED_AT,
    })
    const section = await renderReview(state([row({ entryMarks: { m1: okMark(MANUAL) } })]), entries)
    const top = bars(section)[0]
    fireEvent.click(within(top).getByRole('button', { name: 'Approve week' }))
    expect(text(top)).toContain("Approve Lisa's week of Nov 8 - Nov 14 for payroll? Hours 2.20 · Pay at cost $44.00 · Billable")
    expect(text(top)).toContain('After this, nobody can add, change or delete time in this week, you included, until you reopen it.')
    fireEvent.click(within(top).getByRole('button', { name: 'Approve and lock' }))
    await waitFor(() => expect(approvePayrollWeekRequest).toHaveBeenCalled())
    const body = vi.mocked(approvePayrollWeekRequest).mock.calls[0][0]
    expect(body).toMatchObject({ userId: 'emp-1', weekStart: '2026-11-08' })
    expect(body.signatures).toEqual({ s1: entrySignature(PLAIN), m1: entrySignature(MANUAL) })
    // The server's own hours rule: the rows' two-decimal hours.
    expect(body.totals).toMatchObject({ hours: 2.2, entries: 2 })
    // This tab's copy is brought in line: the pending entry flips, the week is locked.
    expect(onEntryChange).toHaveBeenCalledWith({
      approved: { ids: ['m1'], by: 'emp-owner', at: APPROVED_AT },
      lock: { userId: 'emp-1', weekStart: '2026-11-08', status: 'approved', approvedByName: 'Brittany Smith', approvedAt: APPROVED_AT, paidAt: null },
    })
    await waitFor(() => expect(text(bars(section)[0])).toContain('Approved and locked by Brittany'))
    expect(text(bars(section)[0])).toMatch(/Approved and locked by Brittany, Nov 16, 4:12 PM · 2\.20 hours/)
  })

  it('an approved week has no per-entry Actions, a Reopen button, and says who and when', async () => {
    const entries = [PLAIN, { ...MANUAL, approvalStatus: 'approved' } as TimeEntry]
    const section = await renderReview(state([approvedRow(entries)]), entries)
    expect(within(section).queryByRole('button', { name: 'Actions' })).toBeNull()
    expect(within(bars(section)[0]).getByRole('button', { name: 'Reopen' })).toBeInTheDocument()
    expect(within(bars(section)[0]).queryByRole('button', { name: 'Approve week' })).toBeNull()
    expect(text(section.querySelector('.payroll-review-status'))).toContain('approved for payroll')
    expect(section.querySelector('[data-flag="changed_after_approval"]')).toBeNull()
  })

  it('an entry that no longer matches what was approved is never silent: Changed after approval', async () => {
    const entries = [PLAIN, { ...MANUAL, approvalStatus: 'approved' } as TimeEntry]
    // The week was approved when s1 was 60 minutes; the copy on screen now holds 75.
    const changed = timer('s1', 9, { minutes: 75, endAt: at(9, 10, 15, 13), sessions: [{ startAt: at(9, 9, 0, 13), endAt: at(9, 10, 15, 13) }] })
    const section = await renderReview(state([approvedRow(entries)]), [changed, entries[1]])
    const flag = section.querySelector('tr.payroll-review-entry[data-entry-id="s1"] [data-flag="changed_after_approval"]')
    expect(flag).not.toBeNull()
    expect(text(flag)).toContain(CHANGED_AFTER_APPROVAL_LABEL)
    // The count of what needs a look includes it.
    expect(text(within(section).getByLabelText('Week totals'))).toContain('1 flagged entry')
  })

  it('an entry approved and no longer in the week is said, not hidden', async () => {
    const entries = [PLAIN, { ...MANUAL, approvalStatus: 'approved' } as TimeEntry]
    const section = await renderReview(state([approvedRow(entries)]), [PLAIN])
    expect(text(bars(section)[0])).toContain('1 entry that was approved for payroll is no longer in this week.')
  })

  it('Undo on removed time has ended once the week is approved', async () => {
    const entries = [PLAIN]
    const denied = { id: 'deny-1', deniedBy: 'emp-owner', deniedByName: 'Brittany Smith', deniedAt: '2026-11-15T15:00:00.000Z', note: 'Twice', hours: 1, parts: [{ id: 'gone', employeeId: 'emp-1', date: iso(11), clientId: 'c1', isAdministrative: false, taskId: null, description: 'Dup', minutes: 60, billable: true }] }
    const section = await renderReview(state([approvedRow(entries, { deniedEntries: [denied] as never })]), entries)
    expect(within(section).queryByRole('button', { name: 'Undo' })).toBeNull()
    expect(within(section).getByText(UNDO_ENDED_NOTE)).toBeInTheDocument()
  })
})

describe('Reopen', () => {
  const entries = [PLAIN, { ...MANUAL, approvalStatus: 'approved' } as TimeEntry]

  it('needs a reason, sends it, and then reads the reopen and what was approved before', async () => {
    const reopened = approvedRow(entries, {
      status: 'open',
      approvedBy: null,
      approvedAt: null,
      history: [
        { action: 'approved', by: 'emp-owner', byName: 'Brittany Smith', at: APPROVED_AT, totals: { hours: 2.2, costCents: null, billableCents: null, entries: 2 } },
        { action: 'reopened', by: 'emp-owner', byName: 'Brittany Smith', at: '2026-11-18T15:00:00.000Z', reason: 'A client call was missed.' },
      ],
    })
    vi.mocked(reopenPayrollWeekRequest).mockResolvedValue({ week: reopened })
    const section = await renderReview(state([approvedRow(entries)]), entries)
    const bar = bars(section)[0]
    fireEvent.click(within(bar).getByRole('button', { name: 'Reopen' }))
    fireEvent.click(within(bar).getByRole('button', { name: 'Reopen week' }))
    expect(within(bar).getByText(REOPEN_NEEDS_REASON_TEXT)).toBeInTheDocument()
    expect(reopenPayrollWeekRequest).not.toHaveBeenCalled()
    fireEvent.change(within(bar).getByRole('textbox'), { target: { value: 'A client call was missed.' } })
    fireEvent.click(within(bar).getByRole('button', { name: 'Reopen week' }))
    await waitFor(() => expect(reopenPayrollWeekRequest).toHaveBeenCalledWith({ userId: 'emp-1', weekStart: '2026-11-08', reason: 'A client call was missed.' }))
    // C4: the reopened row REPLACES the locked one in the owner's own tab (status 'reopened', with who and when).
    expect(onEntryChange).toHaveBeenCalledWith({
      lock: {
        userId: 'emp-1',
        weekStart: '2026-11-08',
        status: 'reopened',
        approvedByName: 'Brittany Smith',
        approvedAt: APPROVED_AT,
        paidAt: null,
        reopenedByName: 'Brittany Smith',
        reopenedAt: '2026-11-18T15:00:00.000Z',
      },
    })
    expect(text(section)).toContain("Reopened Lisa's week of Nov 8 - Nov 14. Lisa has been told and can change its time again. Approve the week again when it is right.")
    await waitFor(() =>
      expect(text(bars(section)[0])).toContain(
        'Reopened by Brittany on Nov 18: A client call was missed. It was approved on Nov 16 at 2.20 hours. Lisa can change its time again. Approve the week again to lock it.',
      ),
    )
  })

  it('a paid week says so and has no Reopen', async () => {
    const paid = approvedRow(entries, {
      status: 'paid',
      history: [
        { action: 'approved', by: 'emp-owner', byName: 'Brittany Smith', at: APPROVED_AT },
        { action: 'paid', by: 'emp-owner', byName: 'Brittany Smith', at: '2026-11-20T15:00:00.000Z' },
      ],
    })
    const section = await renderReview(state([paid]), entries)
    expect(text(bars(section)[0])).toContain('Paid Nov 20 · 2.20 hours. This week can no longer be reopened or changed.')
    expect(within(section).queryByRole('button', { name: 'Reopen' })).toBeNull()
    expect(text(section.querySelector('.payroll-review-status'))).toContain('paid')
  })
})

describe('an older server during a deploy hand-over', () => {
  it('without the approve marker there is no Approve week button, and the page says it is updating', async () => {
    const answer = state()
    delete answer.actions.approve
    const section = await renderReview(answer, [PLAIN])
    expect(within(section).queryByRole('button', { name: 'Approve week' })).toBeNull()
    expect(within(section).getAllByText(PAYROLL_UPDATING_TEXT).length).toBeGreaterThan(0)
  })

  it('a 404 on approve says it is updating and never pretends the week was approved', async () => {
    vi.mocked(approvePayrollWeekRequest).mockRejectedValue(new ApiError(404, 'Not found'))
    const section = await renderReview(state(), [PLAIN])
    const top = bars(section)[0]
    fireEvent.click(within(top).getByRole('button', { name: 'Approve week' }))
    fireEvent.click(within(top).getByRole('button', { name: 'Approve and lock' }))
    await waitFor(() => expect(text(bars(section)[0])).toContain(PAYROLL_UPDATING_TEXT))
    expect(onEntryChange).not.toHaveBeenCalled()
    expect(text(section)).not.toContain('Approved and locked by')
    // A 409 reads the page again (the week changed) and says the server's sentence.
    vi.mocked(approvePayrollWeekRequest).mockRejectedValue(new ApiError(409, 'This week changed while you were looking. Reload and look again.'))
    fireEvent.click(within(bars(section)[0]).getByRole('button', { name: 'Approve week' }))
    fireEvent.click(within(bars(section)[0]).getByRole('button', { name: 'Approve and lock' }))
    await waitFor(() => expect(text(bars(section)[0])).toContain('This week changed while you were looking.'))
  })
})

describe('Paycheck totals: where each person stands, and Mark paid', () => {
  const lisaWeeks = [OLD, PLAIN]
  const approvedWeek = (weekStart: string, items: TimeEntry[]) => approvedRow(items, { weekStart })
  const openPaycheck = async (rowsByWeek: Record<string, PayrollWeekRow[]>) => {
    vi.mocked(fetchPayrollWeekRequest).mockImplementation(async (week) => ({ ...state(rowsByWeek[week] ?? []), weekStart: week }))
    render(
      <PayrollReviewSection
        employees={employees}
        inactiveEmployees={[]}
        clients={clients}
        checklists={[]}
        entries={lisaWeeks}
        submissions={[]}
        today="2026-11-19"
        onEntryChange={onEntryChange}
        ownerName="Brittany Smith"
      />,
    )
    const section = await screen.findByRole('region', { name: 'Payroll review' })
    await waitFor(() => expect(section.querySelector('.payroll-review-approval')).not.toBeNull())
    fireEvent.click(within(section).getByRole('button', { name: 'Paycheck totals' }))
    const panel = await within(section).findByLabelText('Paycheck totals')
    await waitFor(() => expect(panel.querySelector('td[data-standing]')?.getAttribute('data-standing')).not.toBe('unknown'))
    return { section, panel }
  }

  it('Mark paid is available only when every week in which the person has time is approved, and the confirm is blunt', async () => {
    vi.mocked(markPayrollPaidRequest).mockResolvedValue({
      periodStart: '2026-11-01',
      periodEnd: '2026-11-14',
      results: [{ userId: 'emp-1', ok: true, state: 'paid', weeks: [approvedWeek('2026-11-01', [OLD])], hours: 2 }],
      paidUserIds: ['emp-1'],
    })
    const { panel } = await openPaycheck({ '2026-11-01': [approvedWeek('2026-11-01', [OLD])], '2026-11-08': [approvedWeek('2026-11-08', [PLAIN])] })
    expect(text(panel.querySelector('td[data-standing]'))).toBe('Week 1: approved · Week 2: approved')
    fireEvent.click(within(panel).getByRole('button', { name: 'Mark paid' }))
    expect(text(panel)).toContain(
      'Mark Nov 1 - Nov 14 as paid for Lisa Reyes (2.00 hours)? After this nobody can reopen or change these two weeks. This cannot be undone. A correction goes in a later week.',
    )
    fireEvent.click(within(panel).getByRole('button', { name: 'Mark as paid' }))
    await waitFor(() => expect(markPayrollPaidRequest).toHaveBeenCalledWith({ userIds: ['emp-1'], periodStart: '2026-11-01' }))
    await waitFor(() => expect(text(panel)).toContain('Marked Nov 1 - Nov 14 as paid for Lisa Reyes.'))
    expect(onEntryChange).toHaveBeenCalledWith({
      lock: expect.objectContaining({ userId: 'emp-1', weekStart: '2026-11-01', status: 'paid' }),
    })
  })

  it('a person with a week still open is not offered Mark paid and is named in the "everyone" confirm as left out', async () => {
    const { panel } = await openPaycheck({ '2026-11-01': [approvedWeek('2026-11-01', [OLD])], '2026-11-08': [] })
    expect(text(panel.querySelector('td[data-standing]'))).toBe('Week 1: approved · Week 2: not approved')
    expect(within(panel).getByRole('button', { name: 'Mark paid' })).toBeDisabled()
    expect(within(panel).getByRole('button', { name: 'Mark everyone approved as paid' })).toBeDisabled()
    expect(within(panel).getByText(/Mark paid becomes available for a person when both weeks of the pay period have ended and every week they worked is approved/)).toBeInTheDocument()
  })

  it('"Mark everyone approved as paid" names who is paid and who is left out, and why', async () => {
    const second = { id: 'emp-2', name: 'Allison Park', role: 'Bookkeeper', billRate: 80 } as unknown as Employee
    vi.mocked(fetchPayrollWeekRequest).mockImplementation(async (week) => ({
      ...state(
        week === '2026-11-01'
          ? [approvedWeek('2026-11-01', [OLD]), { ...approvedWeek('2026-11-01', [timer('a1', 3, { employeeId: 'emp-2' })]), userId: 'emp-2', id: 'pwa-2' }]
          : [approvedWeek('2026-11-08', [PLAIN])],
      ),
      weekStart: week,
    }))
    const bookkeeperTwo = timer('a1', 3, { employeeId: 'emp-2' })
    const bookkeeperTwoLater = timer('a2', 10, { employeeId: 'emp-2' })
    render(
      <PayrollReviewSection
        employees={[...employees, second]}
        inactiveEmployees={[]}
        clients={clients}
        checklists={[]}
        entries={[OLD, PLAIN, bookkeeperTwo, bookkeeperTwoLater]}
        submissions={[]}
        today="2026-11-19"
        onEntryChange={onEntryChange}
        ownerName="Brittany Smith"
      />,
    )
    const section = await screen.findByRole('region', { name: 'Payroll review' })
    await waitFor(() => expect(section.querySelector('.payroll-review-approval')).not.toBeNull())
    fireEvent.click(within(section).getByRole('button', { name: 'Paycheck totals' }))
    const panel = await within(section).findByLabelText('Paycheck totals')
    await waitFor(() => expect(within(panel).getByRole('button', { name: 'Mark everyone approved as paid' })).toBeEnabled())
    fireEvent.click(within(panel).getByRole('button', { name: 'Mark everyone approved as paid' }))
    expect(text(panel)).toContain('Mark Nov 1 - Nov 14 as paid for Lisa Reyes?')
    expect(text(panel)).toContain('Left out: Allison Park (week 2 not approved); Owners\' own time is not included.')
  })

  it('both buttons stay disabled until the pay period has ended, and the page says when', async () => {
    vi.mocked(fetchPayrollWeekRequest).mockImplementation(async (week) => ({
      ...state([approvedWeek(week, week === '2026-11-01' ? [OLD] : [PLAIN])]),
      weekStart: week,
    }))
    render(
      <PayrollReviewSection
        employees={employees}
        inactiveEmployees={[]}
        clients={clients}
        checklists={[]}
        entries={lisaWeeks}
        submissions={[]}
        today="2026-11-12"
        ownerName="Brittany Smith"
      />,
    )
    const section = await screen.findByRole('region', { name: 'Payroll review' })
    await waitFor(() => expect(section.querySelector('.payroll-review-approval')).not.toBeNull())
    fireEvent.click(within(section).getByRole('button', { name: 'Paycheck totals' }))
    const panel = await within(section).findByLabelText('Paycheck totals')
    expect(within(panel).getByText('You can mark this pay period paid after Saturday, Nov 14, when both weeks have ended.')).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'Mark paid' })).toBeDisabled()
    expect(within(panel).getByRole('button', { name: 'Mark everyone approved as paid' })).toBeDisabled()
  })

  it('with one person picked the button is named for that person, not "everyone"', async () => {
    vi.mocked(fetchPayrollWeekRequest).mockImplementation(async (week) => ({ ...state([approvedWeek(week, [PLAIN])]), weekStart: week }))
    render(
      <PayrollReviewSection
        employees={employees}
        inactiveEmployees={[]}
        clients={clients}
        checklists={[]}
        entries={lisaWeeks}
        submissions={[]}
        today="2026-11-19"
        ownerName="Brittany Smith"
      />,
    )
    const section = await screen.findByRole('region', { name: 'Payroll review' })
    fireEvent.change(within(section).getByLabelText('Person'), { target: { value: 'emp-1' } })
    fireEvent.click(within(section).getByRole('button', { name: 'Paycheck totals' }))
    const panel = await within(section).findByLabelText('Paycheck totals')
    expect(await within(panel).findByRole('button', { name: 'Mark Lisa Reyes paid' })).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'Mark everyone approved as paid' })).toBeNull()
  })

  it('a server without the paid marker shows the old table, with no status and no button', async () => {
    vi.mocked(fetchPayrollWeekRequest).mockImplementation(async (week) => ({ ...state([], { paid: false }), weekStart: week }))
    render(
      <PayrollReviewSection
        employees={employees}
        inactiveEmployees={[]}
        clients={clients}
        checklists={[]}
        entries={lisaWeeks}
        submissions={[]}
        today="2026-11-19"
        ownerName="Brittany Smith"
      />,
    )
    const section = await screen.findByRole('region', { name: 'Payroll review' })
    await waitFor(() => expect(section.querySelector('.payroll-review-approval')).not.toBeNull())
    fireEvent.click(within(section).getByRole('button', { name: 'Paycheck totals' }))
    const panel = await within(section).findByLabelText('Paycheck totals')
    expect(within(panel).queryByRole('button', { name: 'Mark paid' })).toBeNull()
    expect(panel.querySelector('td[data-standing]')).toBeNull()
  })
})
