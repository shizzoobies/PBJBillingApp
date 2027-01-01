import { describe, expect, it } from 'vitest'
import { buildClientRecap } from './client-recap.js'
import { buildInvoiceEstimate } from './invoice-estimate.js'
import { billingAsOf, billingChanges, monthlyFeeChange, previousHourlyBaseline, takeBillingEdits } from './client-billing-history.js'

const hourly = { id: 'c', name: 'Sample', billingMode: 'hourly', hourlyRate: 80, planIds: [], lifecycleStage: 'active' }
const monthly = { ...hourly, billingMode: 'subscription', monthlyRate: 450 }
const data = {
  clients: [monthly],
  employees: [{ id: 'staff', name: 'Sam', role: 'Bookkeeper', billRate: 80 }],
  timeEntries: [{ id: 'one', employeeId: 'staff', clientId: 'c', minutes: 60, date: '2026-11-10', billable: true }],
  plans: [], reimbursements: [], recurringReimbursements: [],
  clientBillingHistory: [{clientId: 'c', month: '2026-12', prior: hourly, next: monthly}],
}
const options = {clientId: 'c', periodType: 'month', period: '2026-11', today: '2026-12-15', includeFinancials: true}
const recap = (opts = {}, workspace = data) => buildClientRecap(workspace, {...options, ...opts})

describe('Client Recap billing changes', () => {
  it('preserves an earlier hourly month, including the owner projection', () => {
    expect(recap().billing).toMatchObject({ billingMode: 'hourly', revenue: 80, invoice: {amount: 80} })
    expect(recap({period:'2026-12'}).billing).toMatchObject({ billingMode:'subscription', revenue:450 })
    expect(buildInvoiceEstimate({data, period:'2026-11',today:options.today}).serviceTotal).toBe(80)
    expect(recap({includeFinancials:false}).billing).toBeNull()
  })
  it.each([['quarter','2026-Q4'],['year','2026']])('prices active months separately by %s', (periodType,period) => {
    const result = recap({periodType,period})
    expect(result.client.billingMode).toBe('mixed')
    expect(result.billing).toMatchObject({revenue:530,hourlyRate:null,monthlyRate:null,invoice:{amount:530}})
    const invoices = [{id:'sent',clientId:'c',kind:'monthly',status:'sent',period:'2026-11',total:65,lineItems:[{kind:'hourly',amount:65}]}]
    const invoiced = recap({periodType,period,invoices})
    expect(invoiced.billing).toMatchObject({revenue:515,invoice:{amount:515}})
    expect(invoiced.estimates.profit.actualRevenue).toBe(515)
  })
  it('resolves multiple changes and same-month corrections, including over a year boundary', () => {
    const history = [...data.clientBillingHistory,
      {month:'2026-12',prior:monthly,next:{...monthly, monthlyRate:510}},
      {month:'2027-01',prior:monthly,next:hourly}]
    expect(billingAsOf(hourly,history,'2026-11').billingMode).toBe('hourly')
    expect(billingAsOf(hourly,history,'2026-12').monthlyRate).toBe(510)
    expect(billingAsOf(hourly,history,'2027-01').billingMode).toBe('hourly')
  })
  it('never reports a partial estimate when one of the hourly roles lacks a rate', () => {
    const workspace = {
      ...data,
      clients: [{ ...monthly, estimatedAccountantHours: 3 }],
      clientBillingHistory: [{ ...data.clientBillingHistory[0], prior: { ...hourly, hourlyRate: 0 } }],
    }
    const opts = { periodType: 'year', period: '2026' }
    expect(recap(opts, workspace).estimates.profit.estimatedRevenue).toBeNull()
    expect(recap(opts, { ...workspace, clientBillingHistory: data.clientBillingHistory }).estimates.profit.estimatedRevenue).toBe(690)
  })
  it('resolves legacy monthly fees and keeps the first monthly baseline before later revisions', () => {
    const client = { ...monthly, monthlyRate: undefined, customMonthlyFee: 320, hourlyRatePeriod: '2026-06' }
    const changes = monthlyFeeChange(client, 500, '2027-01')
    expect(changes[0].prior.monthlyRate).toBe(320)
    expect(previousHourlyBaseline(client, changes, '2027-02')).toBeNull()
    expect(previousHourlyBaseline(client, changes, '2026-13')).toBeNull()
    const baseline = previousHourlyBaseline(client, changes, '2026-12')
    const history = [baseline, ...changes]
    expect(billingAsOf(client, history, '2026-11').billingMode).toBe('hourly')
    expect(billingAsOf(client, history, '2026-12').monthlyRate).toBe(320)
    expect(billingAsOf(client, history, '2027-01').monthlyRate).toBe(500)
    expect(previousHourlyBaseline(client, history, '2026-10')).toBeNull()
  })
  it('does not accept malformed or forged terms or invalid confirmation periods', () => {
    const edit = {...monthly, billingChangeMonth:'2026-13', canConfirmPreviousHourly:true}
    const hints = takeBillingEdits([edit], '2026-12')
    expect(edit).not.toHaveProperty('canConfirmPreviousHourly')
    expect(billingChanges([{...monthly,hourlyRatePeriod:'2026-08'}], [edit], hints)).toEqual([])
    expect(billingChanges([hourly], [edit], hints)[0].month).toBe('2026-12')
  })
})
