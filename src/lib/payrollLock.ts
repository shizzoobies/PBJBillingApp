import { sundayOf } from '../../lib/payroll-week-checks.js'
import type { PayrollWeekLock, TimeEntry } from './types'

/**
 * The week of this entry, if it is locked for payroll (approved or paid): the
 * derived list the workspace read hands the page (`data.payrollWeekLocks`).
 * READ ONLY: no page writes that list, and the server refuses a change to a
 * locked week whatever a page shows (payroll approvals ship 3).
 */
export function payrollLockFor(
  locks: readonly PayrollWeekLock[],
  entry: Pick<TimeEntry, 'employeeId' | 'date'>,
): PayrollWeekLock | null {
  if (locks.length === 0 || typeof entry.date !== 'string') return null
  try {
    const weekStart = sundayOf(entry.date.slice(0, 10))
    // A reopened week is not locked: only approved and paid weeks refuse changes.
    return locks.find((lock) => lock.userId === entry.employeeId && lock.weekStart === weekStart && lock.status !== 'reopened') ?? null
  } catch {
    return null
  }
}

/** True when a date (yyyy-mm-dd) of this person falls in a week locked for payroll. */
export function isPayrollLockedDate(locks: readonly PayrollWeekLock[], employeeId: string, date: string): boolean {
  return payrollLockFor(locks, { employeeId, date }) !== null
}
