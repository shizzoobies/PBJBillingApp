/** Types for the plain-JS `lib/payroll-week-holds.js` (what holds Approve week). Keep in sync with its exports. */

import type { CheckEntry } from './payroll-week-checks.js'
import type { EntryMark, MarkPartners } from './payroll-week-approvals.js'

export declare const HOLDING_FLAG_KINDS: string[]
export declare const NON_HOLDING_LOOK_KINDS: string[]

export declare function markPartnersOf(pool: readonly CheckEntry[]): (entryId: string) => MarkPartners

export type WeekHold = { kind: string; count: number; entryIds: string[]; sentence: string; person?: string }

export declare function approveWeekHolds(args?: {
  entries?: readonly CheckEntry[]
  neighbors?: readonly CheckEntry[]
  blockEntries?: readonly CheckEntry[]
  marks?: Record<string, EntryMark>
  personName?: string
  clientName?: (id: string) => string
  personNameOf?: (id: string) => string
}): { holds: WeekHold[]; held: boolean; otherMarks: number; otherMarkWords: string }

export declare function holdsSentence(holds: readonly WeekHold[], options?: { also?: boolean }): string
