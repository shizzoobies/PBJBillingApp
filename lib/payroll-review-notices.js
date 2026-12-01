import { isWeekStart } from './payroll-week-approvals.js'

export const PAYROLL_TEST_EMPLOYEE_IDS = Object.freeze(['emp-230076a3', 'emp-f27bbd2b'])

export function isPayrollTestEmployee(id) {
  return PAYROLL_TEST_EMPLOYEE_IDS.includes(id)
}

export function isPayrollTestNotice(entry) {
  return entry.event === 'time_entry_manual' && isPayrollTestEmployee(entry.payload?.employeeId)
}

export function payrollReviewLink(week, person, entry) {
  const params = new URLSearchParams({ section: 'payroll' })
  if (isWeekStart(week)) params.set('week', week)
  if (person) params.set('person', person)
  if (entry) params.set('entry', entry)
  return '/time-approvals?' + params
}

/** Upgrade existing bell links that already identify the week and the entry. */
export function withPayrollReviewLink(notice) {
  if (notice.event !== 'time_entry_manual' || !notice.link?.startsWith('/time-approvals?')) {
    return notice
  }
  const week = new URLSearchParams(notice.link.split('?')[1]).get('week')
  const { employeeId, timeEntryId } = notice.payload ?? {}
  if (!isWeekStart(week) || !employeeId || !timeEntryId) return notice
  return { ...notice, link: payrollReviewLink(week, employeeId, timeEntryId) }
}
