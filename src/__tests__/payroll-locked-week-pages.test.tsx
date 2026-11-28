import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { TimeEntryRow } from '../pages/TimePage'
import { activeApprovalTab } from '../lib/approvalSections'
import { payrollLockFor } from '../lib/payrollLock'
import { isPayrollLockRefusal } from '../lib/timerStop'
import { ApiError, type Client, type Employee, type PayrollWeekLock, type TimeEntry } from '../lib/types'

/**
 * PAYROLL APPROVALS SHIP 3 (featreq-2f5e9874), what the person sees: a week that is
 * approved (or paid) reads "Approved for payroll" ("Paid") and offers no Edit,
 * Delete, Resume, Add time or Split; the server's 423 sentence, not the red "not
 * saved" alarm, is what a stale page prints.
 */

const OWNER_SENTENCE =
  'This week (Nov 8 - Nov 14) was approved for payroll by Brittany on Nov 16 and is locked. Ask an owner to reopen it.'
const CLIENTS = [{ id: 'client-1', name: 'Acme Dental' }] as Client[]
const EMPLOYEES = [{ id: 'emp-1', name: 'Lisa Reyes', role: 'Bookkeeper' }] as Employee[]
const ENTRY = {
  id: 'time-1',
  employeeId: 'emp-1',
  clientId: 'client-1',
  date: '2026-11-10',
  minutes: 60,
  description: 'Bank feed',
  billable: true,
  approvalStatus: 'pending',
  entryMethod: 'timer',
  startAt: '2026-11-10T14:00:07.000Z',
  endAt: '2026-11-10T15:00:07.000Z',
  sessions: [{ startAt: '2026-11-10T14:00:07.000Z', endAt: '2026-11-10T15:00:07.000Z' }],
} as TimeEntry
const LOCK: PayrollWeekLock = {
  userId: 'emp-1',
  weekStart: '2026-11-08',
  status: 'approved',
  approvedByName: 'Brittany Anderson',
  approvedAt: '2026-11-16T21:12:00.000Z',
  paidAt: null,
}

function renderRow(props: { payrollLock?: PayrollWeekLock | null; isOwner?: boolean; onUpdate?: never; onDelete?: never } = {}) {
  return render(
    <TimeEntryRow
      entry={ENTRY}
      clientLabel="Acme Dental"
      employeeLabel="Lisa Reyes"
      taskTitle={null}
      locked={false}
      payrollLock={props.payrollLock ?? null}
      timerRunning={false}
      employees={EMPLOYEES}
      clients={CLIENTS}
      checklists={[]}
      isOwner={props.isOwner ?? false}
      isHolding={false}
      onUpdate={props.onUpdate ?? vi.fn().mockResolvedValue(undefined)}
      onDelete={props.onDelete ?? vi.fn().mockResolvedValue(undefined)}
      onResume={vi.fn()}
      onSplitGroup={vi.fn()}
    />,
  )
}
const offered = () =>
  ['Edit', 'Delete', 'Split across clients', 'Resume', 'Add time'].filter((name) => screen.queryByRole('button', { name: new RegExp(`^${name}$`) }))

describe('a week locked for payroll, on the Time page', () => {
  it('an ordinary week offers Edit, Split, Resume, Add time and Delete', () => {
    renderRow()
    expect(offered()).toEqual(['Edit', 'Delete', 'Split across clients', 'Resume', 'Add time'])
    expect(screen.queryByText('Approved for payroll')).toBeNull()
  })

  it('an approved week reads "Approved for payroll" and offers nothing that could change it, to staff and owners alike', () => {
    const view = renderRow({ payrollLock: LOCK })
    expect(screen.getByText('Approved for payroll')).toBeInTheDocument()
    expect(offered()).toEqual([])
    expect(screen.getByText(/so this time can't be changed\. If something is wrong, tell Brittany\./)).toBeInTheDocument()
    view.unmount()
    renderRow({ payrollLock: LOCK, isOwner: true })
    expect(offered()).toEqual([])
    expect(screen.getByText('This week is approved for payroll. Reopen it on Payroll review to change this time.')).toBeInTheDocument()
  })

  it('a paid week reads "Paid" and says where a correction goes', () => {
    renderRow({ payrollLock: { ...LOCK, status: 'paid', paidAt: '2026-11-20T15:00:00.000Z' } })
    expect(screen.getByText('Paid')).toBeInTheDocument()
    expect(offered()).toEqual([])
    expect(screen.getByText(/has been paid, so its time can't be changed\. If something is wrong, tell Brittany so the time can go in a later week\./)).toBeInTheDocument()
  })

  it("a stale page's Save or Delete prints the server's sentence, not \"the month may be locked\"", async () => {
    const refusal = new ApiError(423, OWNER_SENTENCE, 'payroll_week_locked')
    const onUpdate = vi.fn().mockRejectedValue(refusal) as never
    const onDelete = vi.fn().mockRejectedValue(refusal) as never
    renderRow({ onUpdate, onDelete })
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await screen.findByText(OWNER_SENTENCE)
    expect(screen.queryByText(/the month may be locked/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Save/ }))
    await waitFor(() => expect(onUpdate).toHaveBeenCalled())
    await screen.findAllByText(OWNER_SENTENCE)
    expect(screen.queryByText(/the month may be locked/)).toBeNull()
  })
})

describe('the rules the pages share', () => {
  it('finds the person-week an entry falls in, for that person only, and never throws', () => {
    expect(payrollLockFor([LOCK], { employeeId: 'emp-1', date: '2026-11-14' })).toBe(LOCK)
    expect(payrollLockFor([LOCK], { employeeId: 'emp-1', date: '2026-11-15' })).toBeNull()
    expect(payrollLockFor([LOCK], { employeeId: 'emp-2', date: '2026-11-10' })).toBeNull()
    expect(payrollLockFor([LOCK], { employeeId: 'emp-1', date: 'not a date' })).toBeNull()
    expect(payrollLockFor([], { employeeId: 'emp-1', date: '2026-11-10' })).toBeNull()
  })

  it('only the 423 payroll_week_locked answer is the lock refusal (so a running timer is never cleared by it)', () => {
    expect(isPayrollLockRefusal(new ApiError(423, OWNER_SENTENCE, 'payroll_week_locked'))).toBe(true)
    expect(isPayrollLockRefusal(new ApiError(423, 'This timesheet month is locked.'))).toBe(false)
    expect(isPayrollLockRefusal(new Error('x'))).toBe(false)
  })

  it('Time Approvals opens on Payroll review, and an old Approval queue link lands there too', () => {
    expect(activeApprovalTab(null, '')).toBe('payroll')
    expect(activeApprovalTab('queue', '')).toBe('payroll')
    expect(activeApprovalTab(null, '#approval-queue')).toBe('payroll')
    expect(activeApprovalTab('weekly', '')).toBe('weekly')
    expect(activeApprovalTab(null, '#timesheet-locks')).toBe('locks')
    // ?section= beats a hash.
    expect(activeApprovalTab('locks', '#weekly-submissions')).toBe('locks')
  })

  it('the Timesheet page shows the week as locked from the derived list, and the page never writes that list', () => {
    const source = readFileSync(resolve(__dirname, '../pages/TimesheetPage.tsx'), 'utf8').replace(/\r\n/g, '\n')
    expect(source).toContain('(data.payrollWeekLocks ?? []).find(')
    expect(source).toContain(': lockedLabel(payrollLock.status)}')
    expect(source).toContain("payrollLock.status === 'reopened'")
    // Nothing in the app writes `payrollWeekLocks` except the server's read and the owner's own approve/reopen/paid answers.
    const app = readFileSync(resolve(__dirname, '../App.tsx'), 'utf8').replace(/\r\n/g, '\n')
    const writers = [...app.matchAll(/payrollWeekLocks/g)].length
    expect(writers).toBeGreaterThan(0)
    expect(readFileSync(resolve(__dirname, '../pages/TimePage.tsx'), 'utf8')).not.toMatch(/payrollWeekLocks:/)
  })
})
