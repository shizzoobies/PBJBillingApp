import { cleanFeeWording, defaultFeeWording } from './engagement-fee-wording.js'
import { describe, expect, it } from 'vitest'
import { defaultProposalPricing, priceProposal } from './proposal-pricing.js'
import { summarizeEngagement, eligibleExtras, templateWarnings } from './engagement-summary.js'
import { snapshotAdditionalServices } from './engagement-details.js'
import { assembleEngagement } from './engagement-assemble.js'
import { engagementValues } from './engagement-values.js'
import { buildEngagementDocuments } from './engagement-documents.js'
import { fillTemplate, placeholdersFor } from './letter-template.js'

const catalog = defaultProposalPricing()
const inputs = { transactions: 120, balanceSheetAccounts: 4, cleanupMonths: 14, employees: 4, clientCallHours: 1, totalAccounts: 37, states: 1 }
const selections = [
  {serviceId:'monthly-weekly-transactions-classes'},
  {serviceId:'reconciliations'},
  {serviceId:'reports-monthly-basic'},
  {serviceId:'payroll', payrollRun:'biweekly', includeBonus:true},
  {serviceId:'payroll-setup',flatAmount:220},
  {serviceId:'client-call'},
  {serviceId:'sales-tax-quarterly', override:65},
  {serviceId:'business-return',flatAmount:1200},
  {serviceId:'cleanup-transactions-basic'},
  {serviceId:'cleanup-reconciliations'},
  {serviceId:'ar-collections', included:true},
  {serviceId:'software-qbo-plus'},
]
const engagementDetails = {
  checkingAccounts:2, savingsAccounts:0, creditCards:1, loanAccounts:1, tracking:'both',
  reports:['Balance sheet','Profit and loss'], cleanupStart:'2025-01', cleanupEnd:'2026-02', taxYear:2025,
  adHocBookkeeper:85, adHocAccountant:135, adHocController:160, additionalServiceIds:['budget','ap-pay-invoices'],
}
const snapshot = priceProposal({ catalog, inputs, selections })

const figures = {
  ...snapshot, inputs, engagementDetails,
  lines:snapshot.lines.map(l => ({...l,...selections.find(s => s.serviceId === l.serviceId)})),
  additionalServices:snapshotAdditionalServices(engagementDetails.additionalServiceIds,catalog.services),
}
const summary = patch => summarizeEngagement({...figures,engagementDetails:{...engagementDetails,...patch}}, 350)
describe('fee wording for new drafts', () => {
  const feeWording = { ...defaultFeeWording, sentence: 'We charge {{fee}}.', monthly: 'Monthly total of {{amount}} includes',
    annual: 'Annual charge for {{service}} is {{amount}}.', retainer: 'Deposit of {{amount}}.' }
  it('uses the saved wording and amounts from the draft, never the current firm settings', () => {
    const firmSettings = { proposalPricing: { feeWording } }
    const legacy = engagementValues({ snapshot: figures, firmSettings })
    expect(legacy.fee_sentence).toBe('Our recurring fee is $1,740.00 per month.')
    expect(legacy.fee_breakdown).toContain('Monthly service total: $1,740.00.')
    const current = engagementValues({ snapshot: { ...figures, feeWording }, engagement: { retainerAmount: 350 } })
    expect(current.fee_sentence).toBe('We charge $1,740.00 per month.')
    expect(current.fee_breakdown).toContain('1. Deposit of $350.00.')
    expect(current.fee_breakdown).toContain('Monthly total of $1,740.00 includes')
    expect(current.fee_breakdown).toMatch(/Annual charge for .+ is \$1,200\.00\./)
    expect(current.fee_breakdown).not.toContain('{{')
    expect(engagementValues({ snapshot: { totals: { annual: 80 }, feeWording } }).fee_sentence).toBe('We charge $80.00 per year.')
    expect(engagementValues({ snapshot: { feeWording } }).fee_sentence).toBe('')
  })

  it('rejects fixed prices, unrecognized fields and dropped or repeated values', () => {
    expect(cleanFeeWording(feeWording)).toEqual(feeWording)
    for (const sentence of ['', '{{fee}} {{fee}}', '{{amount}}', '{{fee}} $98', '{{fee}} {{client_name}}', '<i>{{fee}}</i>', 'a'.repeat(321) + '{{fee}}']) {
      expect(cleanFeeWording({ ...feeWording, sentence })).toBeNull()
    }
    expect(cleanFeeWording({ ...feeWording, annual: 'Annual fee of {{amount}}.' })).toBeNull()
  })
})

describe('proposal terms', () => {
  it('uses monitored accounts, tracking and only selected reports', () => {
    const { values, warnings } = summary()
    expect(warnings).toEqual([])
    expect(values.bookkeeping_scope).toContain('weekly')
    expect(values.bookkeeping_scope).toContain('class and location')
    expect(values.bookkeeping_scope).toContain('2 checking accounts, 1 credit card, 1 loan account')
    expect(values.bookkeeping_scope).toContain('monthly management reports: Balance sheet, Profit and loss')
    expect(values.bookkeeping_scope).toContain('up to 4 accounts')
    expect(values.bookkeeping_scope).toContain('Support with collections (included at no additional charge)')
    expect(summary({transactionFrequency:'daily'}).values.bookkeeping_scope).toContain('daily')
    expect(summary({reports:[]}).values.bookkeeping_scope).toBe('')
  })
  it('counts both endpoints, never assumes the tax year and flags disagreements', () => {
    expect(summary().values.cleanup_scope).toContain('14 months, January 2025 through February 2026')
    expect(summary().values.cleanup_scope).toContain('2025 tax preparation')
    expect(summary({taxYear:undefined}).values.cleanup_scope).not.toContain('tax preparation')
    for (const cleanupEnd of ['2024-01','2026-01',undefined]) {
      const {values,warnings} = summary({cleanupEnd})
      expect(warnings.length).toBeGreaterThan(0)
      expect(fillTemplate('{{cleanup_scope}}',values,placeholdersFor('engagement')).missing).toEqual(['cleanup_scope'])
    }
  })
  it('distinguishes payroll setup, processing, bonuses and absent work', () => {
    expect(summary().values.payroll_scope).toContain('every two weeks')
    expect(summary().values.payroll_scope).toContain('monthly bonuses')
    const payroll = lines => summarizeEngagement({lines}).values.payroll_scope
    expect(payroll(figures.lines.filter(l => l.serviceId==='payroll-setup'))).not.toContain('Process')
    expect(payroll(figures.lines.filter(l => l.serviceId==='payroll'))).not.toContain('Set up')
    expect(payroll([])).toBe('')
    const assumed = priceProposal({catalog,inputs,selections:[{serviceId:'payroll'}]})
    expect(assumed.lines[0].formula).toContain('run monthly')
    expect(payroll(assumed.lines)).toBe('')
    const moved = {serviceId:'payroll-setup',group:'Annual and one-time',cadence:'annual',amount:20}
    expect(summarizeEngagement({lines:[moved], totals:{annual:20}}).values.fee_breakdown).toBe('')
    expect(payroll([{group:'Payroll',amount:12}])).toBe('')
  })
  it('counts each service once, with setup outside monthly fees and no inferred rates', () => {
    const { values:v } = summary()
    expect(v.monthly_total).toBe('$1,740.00')
    expect(v.bookkeeping_fee).toBe('$1,102.65')
    for (const amount of ['350.00','98.00','447.35','65.00','220.00','125.00','1,200.00','4,830.00']) {
      expect(v.fee_breakdown.split('$'+amount)).toHaveLength(2)
    }
    expect(v.ad_hoc_rates).toContain('$85.00')
    expect(summary({adHocBookkeeper:undefined}).values.ad_hoc_rates).toBe('')
    expect(summarizeEngagement({...figures,totals:{...figures.totals,monthly:1}}).values.fee_breakdown).toBe('')
  })
  it('never offers existing work, sibling tiers or software as optional work', () => {
    const options = eligibleExtras(snapshot.lines,catalog.services).map(x => x.serviceId)
    for (const id of ['ar-collections','monthly-monthly-transactions-basic','software-qbo-advanced','sales-tax-yearly','reports-quarterly-basic']) expect(options).not.toContain(id)
    expect(summary().values.additional_services).toContain('Budget')
    expect(summary().values.additional_services).not.toContain('Payroll')
    const sections = [{key:'more',title:'Extras',body:'{{additional_services}}',active:true,trigger:{always:true}}]
    expect(assembleEngagement({sections,snapshot:figures}).sectionKeys).toEqual(['more'])
    expect(assembleEngagement({sections,snapshot}).sectionKeys).toEqual([])
  })
  it('retains the original service identity for requoted lines and triggers', () => {
    const lines = figures.lines.map((l,i) => ({...l,catalogServiceId:l.serviceId,serviceId:'scope:'+(i+1)}))
    const snapshot = {...figures,lines}
    expect(summarizeEngagement(snapshot).values).toEqual(summarizeEngagement(figures).values)
    expect(eligibleExtras(lines,catalog.services)).toEqual(eligibleExtras(figures.lines,catalog.services))
    const sections = [{key:'setup',body:'{{payroll_scope}}',trigger:{serviceIds:['payroll-setup']}}]
    expect(assembleEngagement({sections,snapshot}).sectionKeys).toEqual(['setup'])
  })
  it('flags sample text without flagging tokens', () => {
    expect(templateWarnings('Fiction LLC $XX $55.00 weekly/bi-weekly/monthly 2025')).toHaveLength(5)
    expect(templateWarnings('{{fee_sentence}} {{fee_breakdown}}')).toHaveLength(1)
    expect(templateWarnings('{{client_name}} {{payroll_scope}} {{fee_breakdown}}')).toEqual([])
  })
  it('uses the same saved figures in the documents and the proposal preview', async () => {
    const engagement = { figures, party:{company:'Fictional'}, retainerAmount:350,
      letterBody:'{{bookkeeping_scope}}\n\n{{payroll_scope}}\n\n{{fee_breakdown}}\n\n{{additional_services}}',
      emailBody:'The agreed fee is {{fee}}.' }
    const values = engagementValues({engagement,now:'2026-12-20T12:00:00Z'})
    let text
    const docs = await buildEngagementDocuments({engagement,values,buildPdf:async args => { text=args.bodyText;return Buffer.from('test') }})
    expect(docs.email.text).toContain('The agreed fee is $1,740.00 per month.')
    expect(text).toContain(summary().values.fee_breakdown)
    expect(text).toContain('Budget')
    expect(text).not.toContain('{{')
  })
})
