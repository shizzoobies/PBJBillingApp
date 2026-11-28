/** Types for the plain-JS `lib/payroll-week-lock.js` (the week lock's shared rules). Keep in sync with its exports. */

export type PayrollWeekStatus = 'open' | 'approved' | 'paid' | 'reopened'

export declare const LOCKED_STATUSES: PayrollWeekStatus[]
export declare const WEEK_CHANGED_MESSAGE: string
export declare const PAYROLL_UPDATING_MESSAGE: string
export declare const PAYROLL_BUSY_MESSAGE: string
export declare const REOPEN_NOT_APPROVED_MESSAGE: string
export declare const APPROVED_FOR_PAYROLL_LABEL: string
export declare const PAID_LABEL: string
export declare const WEEKS_APPROVED_ON_PAYROLL_REVIEW_MESSAGE: string
export declare const WEEKS_REVIEWED_ON_PAYROLL_REVIEW_MESSAGE: string
export declare const WEEKS_REOPENED_ON_PAYROLL_REVIEW_MESSAGE: string
export declare function longDayText(date: string): string
export declare function weekNotEndedMessage(weekStart: string): string
export declare function periodNotEndedMessage(periodEnd: string): string
export declare function periodHasEnded(periodEnd: string, today: string | undefined): boolean
export declare function approvedMessage(args: { ownerName: string; weekStart: string }): string
export declare function reopenedMessage(args: { ownerName: string; weekStart: string; reason: string }): string

export declare function weekKey(userId: string, weekStart: string): string
export declare function isLockedStatus(status: unknown): boolean
export declare function weekRangeText(weekStart: string): string
export declare function entryWeekKey(entry: { employeeId?: string; date?: string }): string
export declare function lastHistory(history: unknown, action: string): { action: string; by?: string; byName?: string; at?: string; reason?: string; totals?: unknown } | null

/** What the lock message and the page need about one locked week. */
export type LockInfo = {
  userId: string
  weekStart: string
  status: PayrollWeekStatus
  approvedBy: string | null
  approvedByName: string
  approvedAt: string | null
  paidAt: string | null
}
export declare function lockInfoOfRow(row: {
  userId: string
  weekStart: string
  status: PayrollWeekStatus
  approvedBy?: string | null
  approvedAt?: string | null
  history?: unknown
}): LockInfo
export declare function weekStateOfRow(row: {
  userId: string
  weekStart: string
  status: string
  approvedBy?: string | null
  approvedAt?: string | null
  history?: unknown
}): (Omit<LockInfo, 'status'> & { status: 'approved' | 'paid' | 'reopened'; reopenedByName: string; reopenedAt: string | null }) | null
export declare function lockedWeekMessage(info: Pick<LockInfo, 'weekStart' | 'status' | 'approvedByName' | 'approvedAt' | 'paidAt'>): string
export declare function lockedLabel(status: PayrollWeekStatus): string
export declare function reopenPaidMessage(info: { paidAt?: string | null } | null | undefined): string

export type ApproveTotals = { hours: number; costCents: number | null; billableCents: number | null; entries: number }
export type Refusal = { ok: false; status: number; error: string }
export declare function normalizeApproveInput(
  body: unknown,
): { ok: true; value: { userId: string; weekStart: string; signatures: Record<string, string>; totals: ApproveTotals } } | Refusal
export declare function normalizeReopenInput(
  body: unknown,
): { ok: true; value: { userId: string; weekStart: string; reason: string } } | Refusal
export declare function normalizePaidInput(
  body: unknown,
): { ok: true; value: { userIds: string[]; periodStart: string } } | Refusal

export type WeekOfPeriod = 'approved' | 'paid' | 'open' | 'no_time'
export declare function periodPaidEligibility(args: {
  rows: ReadonlyArray<{ status?: string } | null | undefined>
  hasTime: ReadonlyArray<boolean>
  today?: string
  periodEnd?: string
}): { state: 'paid' | 'ready' | 'not_ready' | 'no_time' | 'not_ended'; weeks: WeekOfPeriod[]; missing: number[] }
export declare function periodWeekStarts(periodStart: string): [string, string]

export declare function restoreLockedWeekEntries<T extends { id: string; employeeId: string; date: string }>(
  payload: readonly T[],
  stored: readonly T[],
  lockedKeys: ReadonlySet<string>,
): { entries: T[]; differed: Map<string, number>; invalid: string[] }
export declare function restoreLogLine(differed: ReadonlyMap<string, number>): string
