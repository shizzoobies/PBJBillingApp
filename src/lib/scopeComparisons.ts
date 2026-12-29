import { dateOnlyInZone } from '../../lib/firm-time.js'
import { cleanProposalProspect, isNoChargeLine, PROPOSAL_TIERS } from '../../lib/proposal-pricing.js'
import { scopeFrequency, scopeFrequencyFields } from '../../lib/proposal-scope.js'
import type { ClientScopeBaseline } from './api'
import type { Client, Proposal, ProposalSelection, ProposalService } from './types'
import type { ScopeFee, ScopeSide } from '../components/ScopeEstimateFields'

export type ComparisonDraft = {
  sourceId: string | null
  original: ScopeSide
  current: ScopeSide
  note: string
}
export type ComparisonInput = ComparisonDraft & { id: string; previousId: string | null }
export type SavedComparison = ComparisonInput & { clientId: string; actorId: string; createdAt: string }

export function blankScope(client: Client): ScopeSide {
  return { prospect: cleanProposalProspect({ company: client.name }), date: '', inputs: {}, selections: [], lines: [] }
}

// Source amounts are evidence. Never reconstruct them with today's hourly rates.
export function originalSide(client: Client, baseline?: ClientScopeBaseline | null, accepted?: Proposal, services: ProposalService[] = []): ScopeSide {
  const side = blankScope(client)
  const proposal = baseline ? undefined : accepted
  const acceptedAt = proposal?.acceptedAt
  side.date = baseline?.proposalDate ?? (acceptedAt && acceptedAt.length !== 10 ? dateOnlyInZone(new Date(acceptedAt)) : acceptedAt) ?? ''
  if (proposal) {
    side.inputs = { ...proposal.inputs }
    side.prospect = cleanProposalProspect(proposal.prospect)
    // Comparisons retain string contact fields only.
    delete side.prospect.engagementDetails
  }
  const selections = new Map(proposal?.selections?.map(s => [s.serviceId, s]))
  const rows = baseline?.lines ?? proposal?.pricingSnapshot?.lines ?? []
  const reserved = new Set([...rows.map(row => row.serviceId), ...selections.keys()])
  let manualId = 1
  for (const row of rows) {
    while (reserved.has('scope:' + manualId)) manualId++
    const serviceId = row.serviceId || 'scope:' + manualId++
    const frequency = scopeFrequency(row)
    const name = row.tier ? row.name + ' (' + row.tier + ')' : row.name
    const amount = row.amount > 0 || isNoChargeLine(row) ? row.amount : null
    const selection = selections.get(serviceId)
    const manual = !serviceId.startsWith('scope:') && !!row.serviceId
      ? { serviceId }
      : { serviceId, scopeLine: { ...scopeFrequencyFields(frequency), tier: null, name, amount: amount ?? 0, flag: null } }
    side.selections.push(selection ?? manual)
    side.lines.push({ serviceId, name, frequency, amount })
    selections.delete(serviceId)
  }
  // Some early proposals have selections but lack a complete price snapshot.
  for (const service of selections.values()) {
    side.selections.push(service)
    const item = services.find(s => s.id === service.serviceId)
    const label = item?.tier ? item.name + ' (' + item.tier + ')' : item?.name
    // A flat amount can be a unit price. Without a snapshot there is no
    // evidence of the original extended price or billing frequency.
    side.lines.push({ serviceId: service.serviceId, name: service.scopeLine?.name || label || service.serviceId,
      frequency: service.scopeLine ? scopeFrequency(service.scopeLine) : '',
      amount: service.scopeLine?.amount ?? service.override ?? null })
  }
  return side
}

export function feeTotal(lines: ScopeFee[], frequency: ScopeFee['frequency']) {
  const included = lines.filter(line => line.frequency === frequency)
  if (included.some(line => line.amount == null)) return null
  return included.reduce((sum, line) => sum + Math.round((line.amount ?? 0) * 100), 0) / 100
}

export function serviceOptions(selection?: ProposalSelection) {
  if (!selection) return ''
  return [
    selection.quantity != null && 'Qty ' + selection.quantity,
    selection.payrollRun,
    selection.includeBonus && 'Bonus',
    selection.includeReview && 'Review',
    selection.flatAmount != null && 'Flat $' + selection.flatAmount.toFixed(2),
    selection.override != null && 'Override $' + selection.override.toFixed(2),
  ].filter(Boolean).join(' · ')
}

export function compareServices(a: ScopeSide, b: ScopeSide) {
  // Prefer exact IDs. Only pair unmatched tiers using the saved labels and
  // frequency. A later catalog rename must never rewrite yesterday's result.
  const beforeIds = new Set(a.lines.map(s => s.serviceId))
  const afterIds = new Set(b.lines.map(s => s.serviceId))
  const groups = new Map<string, string>()
  for (const { serviceId, name, frequency } of [...a.lines, ...b.lines]) {
    if (serviceId.startsWith('scope:') || (beforeIds.has(serviceId) && afterIds.has(serviceId))) continue
    const suffix = PROPOSAL_TIERS.map(tier => ' (' + tier + ')').find(text => name.endsWith(text))
    if (suffix) groups.set(serviceId, frequency + '::' + name.slice(0, -suffix.length))
  }
  const ambiguous = new Set<string>()
  for (const side of [a, b]) {
    const seen = new Set<string>()
    for (const line of side.lines) {
      const group = groups.get(line.serviceId)
      if (!group) continue
      if (seen.has(group)) ambiguous.add(group)
      seen.add(group)
    }
  }
  const index = (side: ScopeSide) => {
    const opts = new Map(side.selections.map(s => [s.serviceId, serviceOptions(s)]))
    return new Map(side.lines.map(s => {
      const group = groups.get(s.serviceId)
      const id = group && !ambiguous.has(group) ? group : s.serviceId
      return [id, { ...s, options: opts.get(s.serviceId) ?? '' }] as const
    }))
  }
  const before = index(a)
  const after = index(b)
  return Array.from(new Set([...before.keys(), ...after.keys()]), id => {
    const old = before.get(id)
    const next = after.get(id)
    const status = !old ? 'Added' : !next ? 'Removed'
      : old.serviceId !== next.serviceId || old.amount !== next.amount || old.frequency !== next.frequency || old.name !== next.name || old.options !== next.options
        ? 'Changed' : 'Unchanged'
    return { id, old, next, status }
  })
}
