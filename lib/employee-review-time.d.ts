export const EMPLOYEE_REVIEW: 'employee-work-review'
export function canLogEmployeeReview(user: { role?: string; id?: string } | null | undefined, employeeId: string): boolean
export function isEmployeeReview(entry: { category?: string } | null | undefined): boolean
