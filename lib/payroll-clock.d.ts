/** Types for the plain-JS `lib/payroll-clock.js` (the readers moved out of src/lib/payrollClock.ts). Keep in sync with its exports. */

export type ClockSession = { startAt: string; endAt: string }

export type ClockEntry = {
  minutes: number
  sessions?: ClockSession[]
  startAt?: string
  endAt?: string
  groupId?: string
  groupAllocation?: 'even' | 'custom' | 'full' | string
  clientId?: string | null
  entryMethod?: 'timer' | 'manual' | string
}

export type ClockSpans = {
  spans: ClockSession[]
  firstStart?: string
  lastStop?: string
  clockMinutes: number
}

export type SplitBlock = {
  mode: 'even' | 'custom' | 'full'
  shares: number
  clients: number
  minutes: number
  uniform: boolean
}

export type HowLogged = 'manual' | 'timer_edited' | 'timer' | 'timer_unread' | 'no_clock'

export declare function formatHoursMinutes(minutes: number): string
export declare function clockSpansOf(entry: Pick<ClockEntry, 'sessions' | 'startAt' | 'endAt'>): ClockSpans
export declare function buildSplitBlocks(entries: ReadonlyArray<ClockEntry>): Map<string, SplitBlock>
export declare const CLOCK_TOLERANCE_MINUTES: number
export declare function clockMismatchNote(entry: ClockEntry, blocks: ReadonlyMap<string, SplitBlock>, clock: ClockSpans): string
export declare function clockMismatchShortNote(entry: ClockEntry, blocks: ReadonlyMap<string, SplitBlock>, clock: ClockSpans): string
export declare const CLOCK_EDITS_READABLE_FROM: string
export declare const CLOCK_EDITS_READABLE_FROM_TEXT: string
export declare function howLogged(entry: Pick<ClockEntry, 'entryMethod'>, clock: ClockSpans): HowLogged
