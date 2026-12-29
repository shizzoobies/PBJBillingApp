import { describe, expect, it } from 'vitest'
import { AppDataStore } from '../db/store.js'
import { staleLetterFigures } from './assistant.js'
import { engagementValues, skippedEngagementLines } from './engagement-values.js'
import {
  applyProposalPatch, cleanProposalSelections, defaultProposalPricing, isNoChargeLine,
  priceProposal, unpricedProposalLines,
} from './proposal-pricing.js'
import { originalScopeLines } from './proposal-scope.js'
import { splitPartWords } from './proposal-split.js'

const catalog = defaultProposalPricing()
const ar = { serviceId: 'ar-collections' }
const included = { ...ar, included: true }
const monthly = { serviceId: 'monthly-weekly-transactions-basic' }
const price = (selections, count = 0) => priceProposal({
  catalog, inputs: { transactions: 100, invoicesPerWeekAR: count }, selections: cleanProposalSelections(selections),
})

describe('explicit proposal inclusion', () => {
  it('keeps blank, zero override and non-boolean flags unresolved', () => {
    for (const selection of [ar, { ...ar, override: 0 }, { ...ar, included: 'true' }, { ...ar, included: 1 }]) {
      expect(unpricedProposalLines(price([monthly, selection])).map(line => line.name)).toEqual(['Support with collections'])
    }
    const snapshot = price([monthly, included])
    expect(unpricedProposalLines(snapshot)).toEqual([])
    expect(snapshot.totals).toEqual(price([monthly]).totals)
    expect(snapshot.lines[1]).toMatchObject({ included: true, amount: 0, flag: null })
  })

  it('waives the fee without losing the normal price, saved override or effort', () => {
    const normal = price([ar], 20)
    const [waived] = cleanProposalSelections([{ ...included, override: 71 }])
    const snapshot = price([waived], 20)
    expect(snapshot.hoursByRole).toEqual(normal.hoursByRole)
    expect(snapshot.hoursByRole.bookkeeper).toBeGreaterThan(0)
    expect(snapshot.lines[0].computedAmount).toBe(normal.lines[0].amount)
    expect(snapshot.totals.monthly).toBe(0)
    expect(staleLetterFigures('Our fee is $71.00.', snapshot)).toEqual(['$71.00'])
    expect(price([{ ...waived, included: false }], 20).totals.monthly).toBe(71)
    expect(splitPartWords({ pricingSnapshot: snapshot })).toBe('Included at no additional charge')
  })

  it('fills zero fee placeholders only for explicitly included groups', () => {
    const snapshot = price([included, { serviceId: 'cleanup-transactions-basic', included: true }])
    expect(engagementValues({ snapshot })).toMatchObject({
      monthly_fee: 'no additional charge', cleanup_fee: 'no additional charge', annual_fee: '',
    })
    expect(engagementValues({ snapshot: price([included, { serviceId: 'ar-send-invoices' }]) }).monthly_fee).toBe('')
    expect(engagementValues({ snapshot: price([ar]) }).monthly_fee).toBe('')
  })

  it('does not forgive a retired service or waive a paid software price', () => {
    const snapshot = price(['retired-service', 'software-bill-pay-premium', 'software-bill-pay-basic']
      .map(serviceId => ({ serviceId, included: true })))
    expect(unpricedProposalLines(snapshot).map(line => line.flag)).toEqual(['retired'])
    expect(snapshot.totals.software).toBeGreaterThan(0)
    expect(snapshot.lines.some(line => line.included)).toBe(false)
    expect(isNoChargeLine({ ...included, amount: 0, flag: 'retired' })).toBe(false)
    expect(isNoChargeLine({ ...included, amount: -1 })).toBe(false)
  })

  it('does not let a chat patch grant or cancel inclusion', () => {
    const patch = (selections, entry) => applyProposalPatch({ selections }, { selections: { add: [entry] } }, catalog.services)
    expect(patch([], included).selections).toEqual([ar])
    expect(patch([included], { ...ar, included: false }).selections).toEqual([included])
  })

  it('carries the choice into original scope and drops it when a new fee is set', () => {
    const [scopeLine] = originalScopeLines(price([included]).lines)
    const selected = { serviceId: 'scope:1', scopeLine }
    expect(isNoChargeLine(price([selected]).lines[0])).toBe(true)
    const edited = price([{ ...selected, scopeLine: { ...scopeLine, amount: 55 } }])
    expect(edited.lines[0].included).toBeUndefined()
    expect(edited.totals.monthly).toBe(55)
  })

  it('round-trips Postgres JSON and keeps both monthly and one-time services in the engagement', async () => {
    const store = Object.create(AppDataStore.prototype)
    store.getFirmSettings = async () => ({ proposalPricing: catalog })
    store.getProposal = async () => ({ id: 'test', status: 'draft', prospect: {}, inputs: { transactions: 100 }, selections: [] })
    store.pool = { query: async (sql, [id, prospect, inputs, selections, snapshot]) => {
      expect(sql).toContain('selections = $4::jsonb')
      expect(sql).toContain('pricing_snapshot = $5::jsonb')
      return { rows: [{ id, status: 'draft', prospect, inputs, selections, pricing_snapshot: snapshot }] }
    } }
    const selections = [monthly, included, { serviceId: 'payroll-setup', included: true }]
    const saved = await store.updateProposal('test', { selections })
    expect(saved.selections).toEqual(selections)
    const snapshot = store._engagementFigures(saved, {}, null)
    expect(skippedEngagementLines(snapshot)).toEqual([])
    const values = engagementValues({ snapshot })
    expect(values.services_monthly).toContain('Support with collections (included at no additional charge)')
    expect(values.services_annual).toContain('Payroll setup (included at no additional charge)')
    expect(snapshot.totals).toEqual(price([monthly]).totals)
  })
})
