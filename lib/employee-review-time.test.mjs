import { describe, expect, it } from 'vitest'
import { buildClientRecap, buildMasterRecap } from './client-recap.js'
import { buildInvoiceLines, timeBreakdownLines } from './invoice-lines.js'
import { classifySplitTarget } from './group-allocation.js'
import { entrySignature } from './payroll-week-approvals.js'
import { EMPLOYEE_REVIEW, canLogEmployeeReview, payrollOnlyReviewEntry, restoreEmployeeReviewTime } from './employee-review-time.js'
import { timeSummary } from './firm-analytics.js'

const owner = { id: 'emp-patrice', role: 'owner' }
const client = { id: 'a', name: 'Client A', billingMode: 'hourly', hourlyRate: 100 }
const options = { clientId: 'a', period: '2026-12', periodType: 'month', today: '2026-12-31', includeFinancials: true,
  costRateVersions: [{ userId: owner.id, effectiveDate: '2026-12-05', rate: 45 }, { userId: owner.id, effectiveDate: '2026-12-10', rate: 60 }] }
const ordinary = { id: 'ordinary', employeeId: 'staff', clientId: 'a', date: '2026-12-01', minutes: 60, billable: true }
const review = { id: 'r0', employeeId: owner.id, clientId: 'a', date: '2026-12-01', minutes: 60,
  category: EMPLOYEE_REVIEW, taskLabel: 'Employee work review', billable: false, description: 'private text', manualReason: 'private reason' }
const data = { clients: [client], employees: [{id: owner.id, name: 'Owner'}, {id:'staff',name:'Staff'}], timeEntries: [ordinary] }
const rows = [review, { ...review, id:'r1', date:'2026-12-06', minutes:30 }, { ...review, id:'r2', date:'2026-12-11', minutes:15 },
  { ...review, id:'other-month', date:'2026-11-29' }, { ...review, id:'another-client', clientId:'b' }]

describe('Private employee work review hours', () => {
  it('requires Brittany, acting as owner and logging her own hours', () => {
    expect(canLogEmployeeReview(owner, owner.id)).toBe(true)
    expect(canLogEmployeeReview(owner, 'someone-else')).toBe(false)
    expect(canLogEmployeeReview({ id: owner.id, role: 'employee' },owner.id)).toBe(false)
    expect(canLogEmployeeReview({ id:'alex',role:'owner' },'alex')).toBe(false)
  })
  it('does not alter any ordinary recap field, previous month, active months, labor cost or staff totals', () => {
    const workspace = { ...data, timeEntries:[...rows, ordinary] }
    expect(buildClientRecap(workspace,options)).toEqual(buildClientRecap(data,options))
    const { employeeReview, ...regular } = buildClientRecap(workspace,{...options,includeEmployeeReview:true})
    expect(regular).toEqual(buildClientRecap(data,options))
    expect(employeeReview).toEqual({count:3, minutes:105, knownCost:37.5, unratedMinutes:60})
    expect(buildClientRecap(workspace,{...options,includeFinancials:false,includeEmployeeReview:true})).not.toHaveProperty('employeeReview')
    const subRecaps = ['a','b'].map((id) => buildClientRecap({...workspace,clients:[client,{...client,id:'b'}]},{...options,clientId:id,includeEmployeeReview:true}))
    expect(buildMasterRecap({master:{id:'master',name:'Master'},subRecaps}).employeeReview).toEqual({count:4,minutes:165, knownCost:37.5,unratedMinutes:120})
  })
  it('respects a zero pay rate, distinguishes all missing rates, and omits other clients', () => {
    const recap = (versions) => buildClientRecap({...data,timeEntries:[review]}, {...options,costRateVersions:versions,includeEmployeeReview:true}).employeeReview
    expect(recap([])).toEqual({count:1,minutes:60,knownCost:0,unratedMinutes:60})
    expect(recap([{userId:owner.id,effectiveDate:'2026-01-01',rate:0}])).toEqual({count:1,minutes:60,knownCost:0,unratedMinutes:0})
  })
  it('never bills, prints private details, splits, or includes employee reviews in shared analytics', () => {
    const opts={client,billingPeriod:'2026-12'}
    expect(buildInvoiceLines({...opts,entries:[ordinary,{...review,billable:true,isAdhoc:true}]})).toEqual(buildInvoiceLines({...opts,entries:[ordinary]}))
    expect(timeBreakdownLines({entries:[review],mode:'entry'})).toEqual([])
    expect(classifySplitTarget(review)).toBe('unsplittable')
    const period={from:'2026-12-01',to:'2026-12-31'}
    expect(timeSummary({...data,timeEntries:[ordinary,review]},period)).toEqual(timeSummary(data,period))
  })
  it('shares hours for payroll without the private fields and keeps approval signatures identical', () => {
    const safe = payrollOnlyReviewEntry(review)
    expect(safe).toMatchObject({ id:review.id,employeeId:owner.id,minutes:60,clientId:'',category:'General',description:'Internal work' })
    expect(safe).not.toHaveProperty('manualReason')
    expect(safe).not.toHaveProperty('taskLabel')
    expect(entrySignature(safe)).toBe(entrySignature(review))
    expect(payrollOnlyReviewEntry(ordinary)).toBe(ordinary)
  })
  it('keeps authoritative review rows on stale, forged or payroll-only workspace saves', () => {
    expect(restoreEmployeeReviewTime([ordinary,payrollOnlyReviewEntry(review),{...review,id:'fake'}],[review],new Set(['a']))).toEqual([ordinary,review])
    expect(restoreEmployeeReviewTime([ordinary],[review],new Set(['a']))).toEqual([ordinary,review])
  })
})
