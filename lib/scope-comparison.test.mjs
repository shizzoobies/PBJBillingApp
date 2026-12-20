import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseScopeComparison } from './scope-comparison.js'

const id = '3c370775-514e-438f-90b9-4b744ad09ae2'
const serviceId = 'scope:' + id
const side = {
  date: '2024-02-29', prospect: { company: 'Test', addressLine2: 'Suite 4', notes: 'Private note' },
  inputs: { transactions: 0, salesTaxReviewAmount: 12.50, clientCallHours: 1.5, formerInput: 3 },
  selections: [
    { serviceId, scopeLine: { name: 'Custom', group: 'Annual and one-time', cadence: 'one-time', amount: 24.50 } },
    { serviceId: 'payroll', quantity: 1, payrollRun: 'weekly', includeBonus: true, override: 120.35 },
    { serviceId: 'tax-review', includeReview: false },
  ],
  lines: [
    { serviceId: 'tax-review', name: 'Sales tax review', frequency: 'Monthly', amount: null },
    { serviceId: 'payroll', name: 'Payroll', frequency: 'Monthly', amount: 120.35 },
    { serviceId, name: 'Custom', frequency: 'One time', amount: 24.5 },
  ],
}
const valid = { id, previousId: null, sourceId: null, original: side, current: side, note: '' }

describe('scope comparison snapshots', () => {
  it('rejects empty comparisons and conflicting override amounts', () => {
    const blank = { ...side, selections: [], lines: [], inputs: {} }
    expect(() => parseScopeComparison({ ...valid, current: blank, original: blank })).toThrow(/Enter a count/)
    expect(parseScopeComparison({ ...valid, current: blank }).current.lines).toEqual([])
    const current = { ...side, lines: side.lines.map(line => line.serviceId === 'payroll' ? { ...line, amount: 0 } : line) }
    expect(() => parseScopeComparison({ ...valid, current })).toThrow(/fee and override/)
  })

  it('keeps typed values, unknown prices, custom lines, retired input keys and explicit zero separate', () => {
    const comparison = parseScopeComparison(valid)
    const sorted = { ...side, selections: [side.selections[2], side.selections[1], side.selections[0]] }
    expect(comparison).toMatchObject({ ...valid, original: sorted, current: sorted })
    expect(comparison.original.prospect.city).toBe('')
    expect(comparison.current.inputs).not.toHaveProperty('employees')
  })

  it('recognizes the tier labels on earlier originals and keeps the fixed fee', () => {
    const scopeLine = { ...side.selections[0].scopeLine, tier: 'Basic' }
    const original = { ...side, selections: [{ serviceId: 'scope:1', scopeLine }],
      lines: [{ ...side.lines[2], serviceId: 'scope:1', name: 'Custom (Basic)' }] }
    expect(parseScopeComparison({ ...valid, original }).original).toMatchObject(original)
  })

  it.each([
    { id: 'no' }, { previousId: '' }, { sourceId: 8 }, { note: 'a'.repeat(2001) }, { note: '\0' },
    { clientId: 'another' }, { actorId: 'employee' }, { createdAt: '2026-01-01' }, { original: null },
  ])('rejects invalid or forged request fields %j', bad => {
    expect(() => parseScopeComparison({ ...valid, ...bad })).toThrow(expect.objectContaining({ statusCode: 400 }))
  })

  it.each([
    { date: '2026-02-29' }, { date: '0000-01-01' }, { prospect: { name: 'unknown' } },
    { prospect: { notes: 'a'.repeat(4001) } }, { prospect: { company: '\ud800' } },
    { inputs: { transactions: 2.4 } }, { inputs: { transactions: -1 } }, { inputs: { employees: '2' } },
    { inputs: { orders: 1e10 } }, { inputs: { money: Infinity } }, { inputs: { constructor: 3 } },
    { selections: [] }, { lines: [] }, { selections: Array(201).fill(side.selections[0]), lines: Array(201).fill(side.lines[2]) },
    { selections: [side.selections[0], ...side.selections.slice(0, 2)] },
    { inputs: { transactions: { toString: null } } },
    { selections: [{ serviceId: 'payroll', quantity: { toString: null } }, ...side.selections.slice(1)] },
    { selections: [{ serviceId: 'bad id' }, ...side.selections.slice(1)] },
    { selections: [{ serviceId: 'scope:not-valid', scopeLine: side.selections[0].scopeLine }, ...side.selections.slice(1)] },
    { selections: [side.selections[0], { serviceId: 'payroll', includeBonus: 'true' }, side.selections[2]] },
    { selections: [side.selections[0], { serviceId: 'payroll', payrollRun: 'daily' }, side.selections[2]] },
    { lines: [side.lines[1], ...side.lines.slice(1)] },
    ...[{ name: '' }, { amount: 2.001 }, { frequency: 'Weekly' }, { amount: -1 }, { serviceId: 'unrelated' }]
      .map(bad => ({ lines: [{ ...side.lines[0], ...bad }, ...side.lines.slice(1)] })),
    { lines: [...side.lines.slice(0, 2), { ...side.lines[2], amount: 100 }] },
  ])('rejects an invalid side #%# without silently dropping fields', bad => {
    expect(() => parseScopeComparison({ ...valid, current: { ...side, ...bad } })).toThrow(expect.objectContaining({ statusCode: 400 }))
  })
})

it('protects both methods against staff, previews and cross-site requests, with no proposal or billing writes', () => {
  const source = readFileSync('server.js', 'utf8')
  const route = source.slice(source.indexOf('const comparisonMatch ='), source.indexOf('const scopeBaselineMatch ='))
  for (const guard of ['requireSession(request, response)', "session.user.role !== 'owner'", "request.headers['x-preview-mode']",
    "request.headers['x-preview-as']", 'isCrossSiteOrigin(request)', "'Cache-Control': 'no-store'", "request.method !== 'GET'",
    "request.method !== 'POST'", 'isJsonContentType(request)']) {
    expect(route).toContain(guard)
    expect(route.indexOf(guard)).toBeLessThan(route.indexOf('appDataStore.getClientScopeComparisons'))
  }
  expect(route).toContain('appDataStore.saveClientScopeComparison(clientId, await readJsonBody(request), session.user.id)')
  expect(route).toContain('sendJson(response, 200, { comparisons }, privateHeaders)')
  expect(route).not.toMatch(/createProposal|startClientRequote|appDataStore\.write|broadcastDataChanged/)
})
