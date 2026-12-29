import type { PricedLine, ProposalGroup, ProposalCadence, ProposalService, ProposalSelection } from './proposal-pricing.js'

export type ScopeLine = Pick<PricedLine, 'name' | 'group' | 'cadence' | 'tier' | 'amount' | 'flag' | 'role' | 'hours' | 'count' | 'included'> & { catalogServiceId?: string }
export type OriginalScopeLine = ScopeLine & { serviceId: string }
export type ScopeOriginal = { sourceId: string; lines: OriginalScopeLine[] }
export const SCOPE_FREQUENCIES: readonly ['Monthly', 'Annual', 'One time', 'Cleanup', 'Software']
export type ScopeFrequency = typeof SCOPE_FREQUENCIES[number]
export function scopeFrequency(line: Pick<ScopeLine, 'group' | 'cadence'>): ScopeFrequency
export function scopeFrequencyFields(frequency: ScopeFrequency): { group: ProposalGroup; cadence: ProposalCadence | null }
export function originalScopeLines(lines: unknown): OriginalScopeLine[] | null
export function includedScopeServiceIds(original: OriginalScopeLine[] | undefined, selections: ProposalSelection[], catalog: ProposalService[]): Set<string>
export function scopeComparison(original: OriginalScopeLine[], revised: PricedLine[]): Array<{
  before?: OriginalScopeLine; after?: PricedLine; status: 'Unchanged' | 'Changed' | 'Removed' | 'Added'
}>
