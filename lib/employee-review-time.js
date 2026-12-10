// The existing time-entry work type keeps review hours on the owner's timesheet.
export const EMPLOYEE_REVIEW = 'employee-work-review'

export function canLogEmployeeReview(user, employeeId) {
  return user?.role === 'owner' && user.id === 'emp-patrice' && employeeId === user.id
}

export function isEmployeeReview(entry) {
  return entry?.category === EMPLOYEE_REVIEW
}

// Payroll still needs the hours. Other owner views receive only the payroll
// fields, without the client, private description, task or manual-entry reason.
export function payrollOnlyReviewEntry(entry) {
  if (!isEmployeeReview(entry)) return entry
  const { id, employeeId, date, minutes, approvalStatus, entryMethod, startAt, endAt, sessions, createdAt } = entry
  return { id, employeeId, date, minutes, approvalStatus, entryMethod, startAt, endAt, sessions, createdAt,
    payrollOnly: true, clientId: '', isAdministrative: true, isAdhoc: false, billable: false, taskId: null, category: 'General', description: 'Internal work' }
}

// Dedicated time endpoints own these rows. Bulk workspace saves preserve the
// stored copy, including when a browser did not receive the private entries.
export function restoreEmployeeReviewTime(incoming, stored, validClientIds) {
  const ids = new Set(stored.map((row) => row.id))
  return [
    ...incoming.filter((row) => !isEmployeeReview(row) && !ids.has(row.id)),
    ...stored.filter((row) => validClientIds.has(row.clientId)),
  ]
}
