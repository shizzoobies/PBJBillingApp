import { describe, expect, it } from 'vitest'
import { cleanEngagementDetails, snapshotAdditionalServices } from './engagement-details.js'
import { applyProposalPatch, cleanProposalProspect } from './proposal-pricing.js'

describe('proposal engagement details', () => {
  it('keeps explicit zero counts, cents and independently supplied dates without inventing missing values', () => {
    const details = {
      checkingAccounts: 1, savingsAccounts: 0, loanAccounts: 3, creditCards: 2, reconciliationLimit: 9999,
      tracking: 'none', transactionFrequency: 'daily', cleanupStart: '2025-01', cleanupEnd: '2026-02',
      cleanupAccounts: 0, adHocAccountant: 150.05, adHocBookkeeper: 100, adHocController: 99999.99,
    }
    expect(cleanEngagementDetails(details)).toEqual(details)
    expect(cleanEngagementDetails({ taxYear: 2025 })).toEqual({ taxYear: 2025 })
    expect(cleanProposalProspect({})).not.toHaveProperty('engagementDetails')
    expect(cleanEngagementDetails(null)).toEqual({})
  })

  it('drops invalid or unknown fields instead of coercing, rounding, or clamping them', () => {
    expect(cleanEngagementDetails({
      transactionFrequency: 'fortnightly', tracking: 'yes', checkingAccounts: null, savingsAccounts: '',
      loanAccounts: 10000, creditCards: false, cleanupStart: '2024-00', cleanupEnd: '2025-13', taxYear: 123,
      reconciliationLimit: 2.5, cleanupAccounts: -1, adHocController: 0, adHocAccountant: 1.125,
      adHocBookkeeper: Infinity, additionalServices: [{ name: 'Untrusted' }], rates: { controller: 500 },
    })).toEqual({})
  })

  it('keeps plain labels and valid IDs in order without accepting template or formatting controls', () => {
    const details = cleanEngagementDetails({
      reports: [' P&L ', 'P&L', 'Line\nbreak', '{{fee}}', '**bold**', '__test__', '[u]', '<u>', 'x\u202e', 'Age by date', 'x'.repeat(121)],
      additionalServiceIds: ['ar-follow-up', 'ar-follow-up', ['ar'], 'X', 'a/b', 'sales-tax-monthly'],
    })
    expect(details).toEqual({ reports: ['P&L', 'Age by date'], additionalServiceIds: ['ar-follow-up', 'sales-tax-monthly'] })
    expect(cleanEngagementDetails({ reports: Array.from({ length: 31 }, (_, i) => String(i)) }).reports).toHaveLength(30)
    expect(cleanEngagementDetails({ additionalServiceIds: Array.from({ length: 101 }, (_, i) => 'a' + i) }).additionalServiceIds).toHaveLength(100)
  })

  it('only freezes the chosen active catalog labels, excluding retired, untrusted and unknown names', () => {
    const service = { active: true, group: 'AR', name: 'Follow up', rate: 200, id: 'one' }
    const rows = [service, { ...service, id: 'two', active: false }, { ...service, id: 'three', name: '{{fee}}' }, { ...service, id: 'four' }]
    const frozen = snapshotAdditionalServices(['one', 'two', 'three', 'unknown'], rows)
    service.name = 'Renamed later'
    expect(frozen).toEqual([{ serviceId: 'one', name: 'Follow up', group: 'AR' }])
  })

  it('keeps owner details through intake chat contact edits', () => {
    const engagementDetails = { checkingAccounts: 2, tracking: 'class' }
    const patch = { prospect: { company: 'Garden Supplies', engagementDetails: 'untrusted' } }
    const result = applyProposalPatch({ prospect: { engagementDetails } }, patch, [])
    expect(result.prospect).toMatchObject({ company: 'Garden Supplies', engagementDetails })
  })
})
