import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Link } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { payrollReviewLink } from '../../lib/payroll-review-notices.js'
import type { AppContextValue } from '../AppContext'
import type { Employee, PayrollWeekLock, TimeEntry, WeeklySubmission } from '../lib/types'
import { TimeApprovalsPage } from '../pages/TimeApprovalsPage'

const owner: Employee = { id: 'emp-patrice', name: 'Brittany Owner', role: 'Owner' }
const lisa: Employee = { id: 'emp-lisa', name: 'Lisa Chen', role: 'Bookkeeper' }
const former: Employee = { id: 'emp-former', name: 'Sam Former', role: 'Bookkeeper', inactiveAt: '2026-11-18' }
const testEmployees: Employee[] = [
  { id: 'emp-230076a3', name: 'Brittany Accountington', role: 'Accountant' },
  { id: 'emp-f27bbd2b', name: 'Brittany Bookkeepington', role: 'Bookkeeper' },
]
const CURRENT = '2026-11-22'
const RECENT = '2026-11-15'
const EARLIER = '2026-11-08'

function entry(id: string, employeeId: string, date: string): TimeEntry {
  return {
    id, employeeId, date, clientId: 'sample-client', minutes: 25,
    entryMethod: 'manual', approvalStatus: 'pending', billable: false, description: id,
  }
}

function submission(userId: string, weekStart: string): WeeklySubmission {
  return { id: userId + weekStart, userId, weekStart, status: 'pending', submittedAt: '2026-11-22T00:00:00Z' }
}

function lock(userId: string, weekStart: string, status: PayrollWeekLock['status']): PayrollWeekLock {
  return { userId, weekStart, status, approvedByName: owner.name, approvedAt: null, paidAt: null }
}

let context: AppContextValue
vi.mock('../AppContext', () => ({ useAppContext: () => context }))
vi.mock('../lib/api', () => ({
  fetchRateVersions: vi.fn(async () => ({ billRateVersions: [], costRateVersions: [] })),
  fetchPayrollWeekRequest: vi.fn(async () => null),
}))

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date('2026-11-26T12:00:00Z'))
  context = {
    ownerMode: true,
    previewMode: false,
    sessionUser: owner,
    lockTimesheet: vi.fn().mockResolvedValue(undefined),
    data: {
      employees: [lisa, owner, ...testEmployees],
      inactiveEmployees: [former],
      clients: [{ id: 'sample-client', name: 'Sample client' }],
      checklists: [],
      timeEntries: [
        entry('Lisa earlier', lisa.id, '2026-11-09'),
        entry('Lisa recently', lisa.id, '2026-11-17'),
        entry('Lisa current', lisa.id, '2026-11-23'),
        entry('Former employee work', former.id, '2026-11-16'),
        entry('Owner work', owner.id, '2026-11-18'),
        ...testEmployees.map((member) => entry('Test work for ' + member.name, member.id, '2026-11-17')),
      ],
      weeklySubmissions: [
        submission(lisa.id, RECENT),
        submission(lisa.id, CURRENT),
        ...testEmployees.map((member) => submission(member.id, RECENT)),
      ],
      payrollWeekLocks: [lock(lisa.id, RECENT, 'paid'), lock(owner.id, RECENT, 'reopened')],
      timesheetLocks: [],
    },
  } as unknown as AppContextValue
})

afterEach(() => vi.useRealTimers())

function openPage(path = '/time-approvals') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Link to={payrollReviewLink(CURRENT, lisa.id, 'Lisa current')}>Manual entry alert</Link>
      <TimeApprovalsPage />
    </MemoryRouter>,
  )
}

describe('Payroll review clarification', () => {
  it('counts finished person-weeks and preserves former staff and real owner work', () => {
    openPage()
    const queue = screen.getByRole('region', { name: 'Weeks to review' })
    expect(within(queue).getAllByRole('link')).toHaveLength(3)
    expect(screen.getByRole('tab', { name: /Payroll review/ })).toHaveTextContent('3')
    expect(within(queue).getByText('Reopened · 1 pending entry')).toBeInTheDocument()
    expect(within(queue).getByRole('link', { name: /Sam Former/ })).toBeInTheDocument()
    expect(within(queue).getAllByRole('link', { name: /Lisa Chen/ })).toHaveLength(1)
    expect(within(queue).queryByText(/Accountington|Bookkeepington/)).toBeNull()

    const lisaWeek = within(queue).getByRole('link', { name: /Lisa Chen/ })
    expect(lisaWeek).toHaveAttribute('href', payrollReviewLink(EARLIER, lisa.id))
    fireEvent.click(lisaWeek)
    const review = screen.getByRole('region', { name: 'Payroll review' })
    expect(review).toHaveFocus()
    expect(within(review).getByRole('combobox', { name: 'Person' })).toHaveValue(lisa.id)
    expect(within(review).getByText('Lisa earlier')).toBeInTheDocument()
    fireEvent.click(within(review).getByRole('button', { name: 'Next week' }))
    expect(within(review).getByText('Lisa recently')).toBeInTheDocument()
    fireEvent.click(lisaWeek)
    expect(screen.getByText('Lisa earlier')).toBeInTheDocument()
  })

  it('opens a second same-page alert on the exact person, week and entry even in the current week', () => {
    openPage(payrollReviewLink(EARLIER, lisa.id, 'Lisa earlier'))
    expect(screen.getByText('Lisa earlier').closest('tr')).toHaveFocus()
    fireEvent.click(screen.getByRole('link', { name: 'Manual entry alert' }))
    expect(screen.getByText('Lisa current').closest('tr')).toHaveFocus()
    expect(screen.queryByText('Lisa earlier')).toBeNull()
    const person = screen.getByRole('combobox', { name: 'Person' })
    expect(person).toHaveValue(lisa.id)
    expect(within(person).getByRole('option', { name: owner.name })).toBeInTheDocument()
    for (const member of testEmployees) {
      expect(within(person).queryByRole('option', { name: member.name })).toBeNull()
    }
  })

  it('filters test accounts from weekly records and month-lock actions', async () => {
    openPage('/time-approvals?section=weekly')
    const record = screen.getByRole('region', { name: 'Weekly submissions' })
    expect(within(record).getAllByRole('link')).toHaveLength(2)
    expect(within(record).getAllByRole('link')[0]).toHaveAttribute('href', payrollReviewLink(RECENT, lisa.id))
    expect(within(record).queryByText(/Accountington|Bookkeepington/)).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: /Timesheet locks/ }))
    expect(screen.getByRole('tab', { name: /Timesheet locks/ })).toHaveTextContent('2')
    fireEvent.click(screen.getByRole('button', { name: 'Lock all' }))
    await vi.waitFor(() => expect(context.lockTimesheet).toHaveBeenCalledTimes(2))
    expect(vi.mocked(context.lockTimesheet).mock.calls.map(([id]) => id)).toEqual([lisa.id, owner.id])
  })
})
