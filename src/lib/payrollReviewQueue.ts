import { isRealDate, lastCompletedWeekStart, sundayOf } from '../../lib/payroll-week-checks.js'
import { isPayrollTestEmployee } from '../../lib/payroll-review-notices.js'
import type { Employee, PayrollWeekLock, TimeEntry, WeeklySubmission } from './types'

type ReviewWeek = {
  weekStart: string
  employee: Employee
  pendingEntries: number
  submitted: boolean
  reopened: boolean
}

export function weeksToReview({
  employees,
  entries,
  submissions,
  locks,
  today,
}: {
  employees: Employee[]
  entries: TimeEntry[]
  submissions: WeeklySubmission[]
  locks: PayrollWeekLock[]
  today: string
}): ReviewWeek[] {
  const roster = new Map(employees.filter((member) => !isPayrollTestEmployee(member.id))
    .map((member) => [member.id, member]))
  const lastFinishedWeek = lastCompletedWeekStart(today)
  const weekKey = (id: string, week: string) => id + '/' + week
  const lockByWeek = new Map(locks.map((lock) => [weekKey(lock.userId, lock.weekStart), lock.status]))
  const review = new Map<string, ReviewWeek>()

  const weekFor = (id: string, weekStart: string) => {
    const employee = roster.get(id)
    const key = weekKey(id, weekStart)
    const status = lockByWeek.get(key)
    if (!employee || weekStart > lastFinishedWeek || status === 'approved' || status === 'paid') return
    const existing = review.get(key)
    if (existing) return existing
    const row = { weekStart, employee, pendingEntries: 0, submitted: false, reopened: status === 'reopened' }
    review.set(key, row)
    return row
  }

  for (const entry of entries) {
    if (entry.approvalStatus !== 'pending' || !(entry.clientId || entry.isAdministrative) || !isRealDate(entry.date)) continue
    const row = weekFor(entry.employeeId, sundayOf(entry.date))
    if (row) row.pendingEntries += 1
  }
  for (const submission of submissions) {
    if (submission.status !== 'pending' || !isRealDate(submission.weekStart)) continue
    const row = weekFor(submission.userId, submission.weekStart)
    if (row) row.submitted = true
  }
  for (const lock of locks) {
    if (lock.status === 'reopened') weekFor(lock.userId, lock.weekStart)
  }

  return [...review.values()].sort((a, b) =>
    b.weekStart.localeCompare(a.weekStart) || a.employee.name.localeCompare(b.employee.name),
  )
}
