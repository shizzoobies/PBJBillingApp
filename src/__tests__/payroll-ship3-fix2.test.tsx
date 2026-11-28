import { render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  approveConfirmText,
  approvedStatusText,
  earlierWaitingWeekText,
  nobodyReadyText,
  notMarkedText,
  oldApprovalText,
  removedAfterApprovalText,
  reopenedLineText,
  reopenedStatusText,
  CHANGED_AFTER_APPROVAL_SENTENCE,
  PAYCHECK_STATUS_UNREADABLE_TEXT,
  UNDO_ENDED_NOTE,
  UNDO_ENDED_PAID_NOTE,
} from '../lib/payrollReviewText'
import { timerRefusedAdvice } from '../lib/timerStop'
import { ApiError, DEFAULT_FIRM_SETTINGS, type PayrollWeekLock, type WeeklySubmission } from '../lib/types'
import { InvalidSaveDateApiError, saveAppData } from '../lib/api'
import { TimeApprovalsPage } from '../pages/TimeApprovalsPage'
import type { AppContextValue } from '../AppContext'

/**
 * PAYROLL APPROVALS SHIP 3, fix round 2: the second code review's findings and the
 * second reader review's sentences. The store and route decisions live in
 * db/store-staleness.test.mjs and payroll-week-routes.test.ts; this file holds the
 * page's half and the wording of the states she and her team will reach.
 */

let contextValue: AppContextValue
vi.mock('../lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('../lib/api')>()
  return {
    ...original,
    fetchRateVersions: vi.fn(async () => ({ billRateVersions: [], costRateVersions: [] })),
    fetchPayrollWeekRequest: vi.fn(async () => null),
  }
})
vi.mock('../AppContext', () => ({ useAppContext: () => contextValue }))

afterEach(() => {
  vi.unstubAllGlobals()
})

const src = (file: string) => readFileSync(resolve(__dirname, file), 'utf8').replace(/\r\n/g, '\n')

describe('C1: a save refused for an unreadable time date reaches the page and is not retried', () => {
  it('the server maps PayrollWeekError in the PUT catch, before the generic 500', () => {
    const server = src('../../server.js')
    const at = server.indexOf('if (error instanceof PayrollWeekError) {\n            console.warn(`[bulk-save] REFUSED unreadable time entry date')
    expect(at, 'the PUT catch no longer maps PayrollWeekError').toBeGreaterThan(-1)
    const tail = server.slice(at, at + 400)
    expect(tail).toContain("sendJson(response, error.status ?? 400, { error: 'invalid_save_date', message: error.message })")
    expect(at).toBeLessThan(server.indexOf("error: 'bulk_save_failed'", at))
  })

  it('saveAppData throws the latched class for that 400 and a plain ApiError for any other 400', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'invalid_save_date', message: 'A time entry in this save has a date that is not a real day.' }), { status: 400 })),
    )
    const refused = await saveAppData({} as never).catch((caught) => caught)
    expect(refused).toBeInstanceOf(InvalidSaveDateApiError)
    expect(refused.message).toBe('A time entry in this save has a date that is not a real day.')
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'something else' }), { status: 400 })))
    const other = await saveAppData({} as never).catch((caught) => caught)
    expect(other).toBeInstanceOf(ApiError)
    expect(other).not.toBeInstanceOf(InvalidSaveDateApiError)
  })

  it('the tab latches it like a stale tab (a notice with Reload) and does not fall through to the retry', () => {
    const app = src('../App.tsx')
    const at = app.indexOf('if (error instanceof InvalidSaveDateApiError) {')
    expect(at).toBeGreaterThan(app.indexOf('if (error instanceof ClientHasHistoryApiError) {'))
    const branch = app.slice(at, app.indexOf('return', at) + 10)
    expect(branch).toContain('staleWorkspaceRef.current = true')
    expect(branch).toContain("setStaleWorkspaceTitle('A time entry could not be saved')")
    expect(branch).toContain('return')
  })
})

describe('C3: the Weekly submissions record does not call a reopened week approved', () => {
  const submission = (over: Partial<WeeklySubmission>): WeeklySubmission =>
    ({ id: 'ws-1', userId: 'emp-1', weekStart: '2026-11-08', submittedAt: '2026-11-15T14:00:00.000Z', status: 'approved', ...over }) as WeeklySubmission
  const lock = (over: Partial<PayrollWeekLock>): PayrollWeekLock => ({
    userId: 'emp-1',
    weekStart: '2026-11-08',
    status: 'approved',
    approvedByName: 'Brittany Anderson',
    approvedAt: '2026-11-16T21:12:00.000Z',
    paidAt: null,
    ...over,
  })
  function renderRecord(submissions: WeeklySubmission[], locks: PayrollWeekLock[]) {
    contextValue = {
      ownerMode: true,
      previewMode: false,
      firmSettings: DEFAULT_FIRM_SETTINGS,
      sessionUser: { id: 'emp-owner', role: 'owner' },
      data: {
        employees: [{ id: 'emp-1', name: 'Lisa Reyes', role: 'Bookkeeper' }],
        inactiveEmployees: [],
        timeEntries: [],
        clients: [],
        checklists: [],
        weeklySubmissions: submissions,
        timesheetLocks: [],
        payrollWeekLocks: locks,
      },
    } as unknown as AppContextValue
    return render(
      <MemoryRouter initialEntries={['/time-approvals?section=weekly']}>
        <TimeApprovalsPage />
      </MemoryRouter>,
    )
  }

  it('says reopened, with the day, and that it waits to be approved again', () => {
    renderRecord([submission({})], [lock({ status: 'reopened', reopenedByName: 'Brittany Anderson', reopenedAt: '2026-11-18T15:00:00.000Z' })])
    const record = screen.getByRole('region', { name: 'Weekly submissions' })
    expect(record.textContent).toContain('reopened Nov 18, waiting to be approved again')
    expect(record.textContent).not.toContain('approved for payroll')
  })

  it('approved and paid weeks read as before, and an old-tab approval says it was never locked', () => {
    renderRecord(
      [submission({}), submission({ id: 'ws-2', userId: 'emp-1', weekStart: '2026-11-01' }), submission({ id: 'ws-3', userId: 'emp-1', weekStart: '2026-10-25' })],
      [lock({}), lock({ weekStart: '2026-11-01', status: 'paid', paidAt: '2026-11-20T15:00:00.000Z' })],
    )
    const text = screen.getByRole('region', { name: 'Weekly submissions' }).textContent ?? ''
    expect(text).toContain('approved for payroll')
    expect(text).toContain('paid')
    expect(text).toContain(oldApprovalText())
    expect(oldApprovalText()).toBe('approved on the old tab; never locked, so it can still be changed')
  })

  it('B7: every row links to Payroll review on ITS week, and the subtitle says where each thing is done', () => {
    renderRecord([submission({})], [])
    const link = screen.getByRole('link', { name: 'Open this week on Payroll review' })
    expect(link.getAttribute('href')).toBe('/time-approvals?section=payroll&week=2026-11-08')
    const subtitle = screen.getByRole('region', { name: 'Weekly submissions' }).textContent ?? ''
    expect(subtitle).toContain('A record of who submitted which week. Weeks are approved and reopened on Payroll review; to send something back, send back the entry there.')
    expect(subtitle).toContain('To move an entry to another person, edit it on the Time page (reopen the week first if it is approved).')
    expect(subtitle).toContain("In an approved week, Billable and Ad hoc can still be changed in the invoice's Hours this period panel.")
  })

  it('every other consumer of payrollWeekLocks treats the reopened state as not locked', () => {
    // payrollLockFor ignores it, the Timesheet and Time pages name it, the submit plan and diagnostics skip it as a gate only.
    expect(src('../lib/payrollLock.ts')).toContain("lock.status !== 'reopened'")
    expect(src('../pages/TimesheetPage.tsx')).toContain("payrollLock.status === 'reopened'")
    expect(src('../pages/TimePage.tsx')).toContain("lock.status === 'reopened'")
    expect(src('../pages/TimePage.tsx')).toContain('{submission?.status === \'approved\' && !reopenedWeek ? (')
  })
})

describe('C4: the owner\'s own tab replaces the locked row with the reopened one', () => {
  it('the Reopen handler hands the page a lock with status reopened (the App filter-and-add then replaces the row)', () => {
    const section = src('../components/PayrollReviewSection.tsx')
    const at = section.indexOf('const answer = await reopenPayrollWeekRequest(')
    const handler = section.slice(at, at + 1400)
    expect(handler).toContain("status: 'reopened'")
    expect(handler).toContain('reopenedByName:')
    expect(handler).not.toContain('onEntryChange?.({ unlock:')
  })
})

describe('B2: the Approve confirm', () => {
  const base = {
    person: 'Lisa',
    weekRange: 'Nov 8 - Nov 14',
    hours: '38.42',
    cost: '$864.45',
    billable: '$1,920.00',
    leavesOut: [] as string[],
    stillOnScreen: '',
    notSubmitted: false,
    noTime: false,
    told: true,
  }
  it('says she will not be asked to submit, and merges with no time', () => {
    expect(approveConfirmText({ ...base, notSubmitted: true })).toContain('Lisa has not submitted this week. Lisa will not be asked to once it is approved.')
    expect(approveConfirmText({ ...base, notSubmitted: true, noTime: true })).toContain(
      'Lisa has no time this week and has not submitted it. Approving it means no time can be added.',
    )
  })
  it('explains a missing rate in words instead of a bare dash, and leaves the figure when it is partial', () => {
    const none = approveConfirmText({ ...base, cost: '—', billable: '—' })
    expect(none).toContain('Hours 38.42 · Pay at cost: no cost rate on file · Billable: no bill rate on file.')
    const partial = approveConfirmText({ ...base, cost: '—', leavesOut: ['Pay at cost leaves out 1.00h with no cost rate on that day.'] })
    expect(partial).toContain('Pay at cost — · Billable $1,920.00.')
  })
  it('names where Billable and Ad hoc change, and who is told', () => {
    const text = approveConfirmText({ ...base, stillOnScreen: 'Still flagged on screen, but these do not stop approval: 1 long entry, 1 long day.' })
    expect(text).toContain('Still flagged on screen, but these do not stop approval: 1 long entry, 1 long day.')
    expect(text).toContain("Billable and Ad hoc can still be changed from the invoice's Hours this period panel. Lisa is told this week is approved.")
    expect(text).not.toContain('Only the invoice can still change')
  })
  it('a former team member: nobody is told (confirm, approve line, reopen line)', () => {
    expect(approveConfirmText({ ...base, told: false, former: true })).toContain('Nobody is told: Lisa is no longer on the team.')
    expect(approvedStatusText('Lisa', 'Nov 8 - Nov 14', false, true)).toBe("Approved Lisa's week of Nov 8 - Nov 14. Nobody was told: Lisa is no longer on the team.")
    expect(approvedStatusText('Lisa', 'Nov 8 - Nov 14', true)).toBe("Approved Lisa's week of Nov 8 - Nov 14. Lisa has been told.")
    expect(reopenedStatusText('Lisa', 'Nov 8 - Nov 14', false, true)).toContain('Nobody was told: Lisa is no longer on the team.')
  })
})

describe('B4: after Reopen', () => {
  it('the status line says who was told and what comes next; her own week is not "told"', () => {
    expect(reopenedStatusText('Lisa', 'Nov 8 - Nov 14', true)).toBe(
      "Reopened Lisa's week of Nov 8 - Nov 14. Lisa has been told and can change its time again. Approve the week again when it is right.",
    )
    expect(reopenedStatusText('Brittany', 'Nov 8 - Nov 14', false)).toBe(
      "Reopened Brittany's week of Nov 8 - Nov 14. Its time can be changed again. Approve the week again when it is right.",
    )
  })
  it('the reopened line on the week, and no period after a question mark or an exclamation mark', () => {
    const args = { by: 'Brittany', day: 'Nov 18', reason: 'A client call was missed.', approvedDay: 'Nov 16', hours: '38.42', person: 'Lisa' }
    expect(reopenedLineText(args)).toBe(
      'Reopened by Brittany on Nov 18: A client call was missed. It was approved on Nov 16 at 38.42 hours. Lisa can change its time again. Approve the week again to lock it.',
    )
    expect(reopenedLineText({ ...args, reason: 'Which client?' })).toContain('on Nov 18: Which client? It was approved')
    expect(reopenedLineText({ ...args, reason: 'Fix it!' })).toContain('on Nov 18: Fix it! It was approved')
  })
})

describe('B1, B5, B7, B9', () => {
  it('B1: a PAID week does not say to reopen it to put time back', () => {
    expect(UNDO_ENDED_NOTE).toContain('Reopen the week to put time back.')
    expect(UNDO_ENDED_PAID_NOTE).toBe('Undo ended when this week was paid. A paid week cannot be changed; put a correction in a later week.')
    expect(src('../components/PayrollReviewSection.tsx')).toContain('{paid ? UNDO_ENDED_PAID_NOTE : UNDO_ENDED_NOTE}')
  })
  it('B5: the words for statuses that could not be read, for nobody ready and for who was not marked', () => {
    expect(PAYCHECK_STATUS_UNREADABLE_TEXT).toBe("Could not read where each person's weeks stand. Reload to try again.")
    expect(nobodyReadyText(['Lisa (week 2 not approved)', 'Sam (weeks 1 and 2 not approved)'])).toBe(
      'Nobody is ready: Lisa (week 2 not approved); Sam (weeks 1 and 2 not approved).',
    )
    expect(notMarkedText(['Lisa (week 2 not approved)'])).toBe('Not marked: Lisa (week 2 not approved).')
    const section = src('../components/PayrollReviewSection.tsx')
    expect(section).toContain('could not tell where their weeks stand; reload')
    expect(section).not.toContain('status could not be read; reload')
  })
  it('B7: an earlier week names the person and the count, and the link sets the Person filter too', () => {
    expect(earlierWaitingWeekText('Nov 1', [{ name: 'Lisa', count: 2 }])).toBe('week of Nov 1 (Lisa: 2 entries)')
    expect(earlierWaitingWeekText('Nov 1', [{ name: 'Lisa', count: 1 }, { name: 'Sam', count: 3 }])).toBe('week of Nov 1 (Lisa: 1 entry, Sam: 3 entries)')
    const section = src('../components/PayrollReviewSection.tsx')
    expect(section).toContain('setPerson(item.people.length === 1 && item.people[0].id ? item.people[0].id : EVERYONE)')
  })
  it('B9: changed after approval, and an entry gone from a PAID week', () => {
    expect(CHANGED_AFTER_APPROVAL_SENTENCE).toBe('This entry no longer matches what was approved for payroll. Reopen the week to look at it, or tell Alex.')
    expect(removedAfterApprovalText(1)).toBe('1 entry that was approved for payroll is no longer in this week. Look at it before the week is paid.')
    expect(removedAfterApprovalText(2, true)).toBe('2 entries that were approved for payroll are no longer in this week, which has been paid. Tell Alex.')
  })
})

describe('B10: the employee side', () => {
  it('the timer sentence names the approver, and a paid week says the time goes in a later week', () => {
    const approved =
      "You can't add, change or delete time for Nov 8 - Nov 14: Brittany approved that week for payroll on Nov 16. If something is missing or wrong, tell Brittany; the week can be reopened."
    expect(timerRefusedAdvice(approved)).toBe('Your timer is still running. Note how long you worked, then press Cancel to stop it and tell Brittany.')
    const paid = "You can't add, change or delete time for Nov 8 - Nov 14: that week has been paid. If something is wrong, tell Brittany."
    expect(timerRefusedAdvice(paid)).toBe(
      'Your timer is still running. Note how long you worked, then press Cancel to stop it and tell Brittany so the time can go in a later week.',
    )
    expect(timerRefusedAdvice('x')).toContain('tell the owner who approved the week.')
  })
  // An owner's own timer: she can reopen the week herself, so she is not told to "tell the owner".
  it('an owner reading the owner sentence is told what SHE can do', () => {
    const approved = 'Time for Nov 8 - Nov 14 is approved for payroll (Brittany, Nov 16). Reopen the week on Payroll review to change it.'
    expect(timerRefusedAdvice(approved)).toBe(
      'Your timer is still running. Reopen the week on Payroll review and press Stop & log again, or press Cancel to discard the timer.',
    )
    const paid = 'Time for Nov 8 - Nov 14 was paid on Nov 20 and can no longer be changed. A correction goes in a later week.'
    expect(timerRefusedAdvice(paid)).toBe(
      'Your timer is still running. Note how long you worked, then press Cancel to stop it and log that time in a later week.',
    )
    expect(timerRefusedAdvice(approved)).not.toContain('tell the owner')
  })
  it('the Timesheet pill title names the approver', () => {
    const page = src('../pages/TimesheetPage.tsx')
    expect(page).toContain("const approverFirst = payrollLock?.approvedByName?.split(' ')[0] || 'the owner who approved it'")
    expect(page).toContain('tell ${approverFirst}; the week can be reopened.')
  })
})
