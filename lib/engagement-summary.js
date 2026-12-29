import { ANNUAL_GROUP, CLEANUP_GROUP, MONTHLY_GROUPS, SOFTWARE_GROUP, isNoChargeLine, formatProposalMoney } from './proposal-pricing.js'
import { cleanEngagementDetails, snapshotAdditionalServices } from './engagement-details.js'

const name = line => String(line?.name ?? '').replace(/[{}<>\r\n]/g, ' ').replace(/\s+/g, ' ').trim()
const unique = values => [...new Set(values.filter(Boolean))]
const sum = lines => lines.reduce((total, line) => total + Math.round(Number(line.amount) * 100), 0)
const fee = lines => !lines.length ? '' : sum(lines) ? formatProposalMoney(sum(lines) / 100) : 'no additional charge'
const priced = l => l && l.flag !== 'retired' && (l.amount > 0 || isNoChargeLine(l))
const label = line => name(line) + (line.included ? ' (included at no additional charge)' : '')
const bullets = phrases => unique(phrases).map(text => '• ' + text).join('\n')
const count = (n, singular) => n + ' ' + singular + (n === 1 ? '' : 's')
const isCall = l => l.group === 'Additional reports' && l.serviceId === 'client-call'
const isSetup = l => l.group === ANNUAL_GROUP && l.cadence === 'one-time' && l.serviceId === 'payroll-setup'
const isTax = l => /^(business-return|individual-return(?:-multiple-forms)?)$/.test(l.serviceId)
const dateLabel = month => new Date(month + '-01T12:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const monthIndex = month => Number(month.slice(0, 4)) * 12 + Number(month.slice(5))

// Substituting a different tier or frequency of the same work is not an extra service.
function originalLine(line) {
  return /^scope:\d+$/.test(line.serviceId) && line.catalogServiceId
    ? {...line, serviceId: line.catalogServiceId} : line
}
function family(line) {
  const id = line.serviceId || line.id || ''
  if (line.group === 'Monthly' && /transactions/.test(id)) return 'transactions'
  if (line.group === 'Sales tax') return 'sales-tax'
  if (/^individual-return/.test(id)) return 'individual-return'
  if (/^cash-flow-/.test(id)) return 'cash-flow'
  if (/^reports-(monthly|quarterly)-/.test(id)) return 'periodic-reports'
  return line.group + ':' + name(line).toLowerCase()
}

export function eligibleExtras(lines, services) {
  lines = lines.map(originalLine)
  const ids = new Set(lines.map(line => line.serviceId))
  const held = new Set(lines.map(family))
  const result = []
  const rows = services.some(l => l.id) ? snapshotAdditionalServices(services.map(l => l.id), services) : services
  for (const line of rows) {
    const serviceId = line.serviceId || line.id
    if (!serviceId || !name(line) || line.active === false || line.group === SOFTWARE_GROUP ||
        ids.has(serviceId) || held.has(family(line))) continue
    held.add(family(line))
    result.push({ serviceId, name: name(line), group: line.group })
  }
  return result
}

export function summarizeEngagement(snapshot = {}, retainer = null) {
  const details = cleanEngagementDetails(snapshot?.engagementDetails)
  const raw = Array.isArray(snapshot?.lines) ? snapshot.lines.filter(Boolean).map(originalLine) : []
  const lines = raw.filter(priced)
  const group = key => lines.filter(line => line.group === key)
  const inputs = snapshot?.inputs ?? {}
  const totals = snapshot?.totals ?? {}
  const warnings = []
  const monthly = lines.filter(l => MONTHLY_GROUPS.includes(l.group))
  const admin = monthly.filter(l => !isCall(l) && !['Payroll','Sales tax'].includes(l.group))
  const transactionLines = group('Monthly').filter(l => /transactions/.test(l.serviceId))
  const schedules = unique(transactionLines.map(l => /^monthly-(weekly|monthly)-/.exec(l.serviceId)?.[1]))
  const frequency = details.transactionFrequency ?? (schedules.length === 1 ? schedules[0] : '')
  const tracking = details.tracking ?? (transactionLines.some(l => l.tier === 'Classes' || l.serviceId?.endsWith('-classes')) ? 'class' : '')
  const accountFields = [['checkingAccounts','checking account'], ['savingsAccounts','savings account'], ['creditCards','credit card'], ['loanAccounts','loan account']]
  const accounts = accountFields.filter(([key]) => details[key] > 0).map(([key, title]) => count(details[key], title))
  const limit = details.reconciliationLimit ?? inputs.balanceSheetAccounts
  const reconciling = group('Reconciliations').length > 0
  const bookkeeping = []
  if (transactionLines.length) {
    if (!frequency) warnings.push('Choose one transaction schedule.')
    if (schedules.length > 1) warnings.push('The priced transaction schedules conflict. Choose one schedule in the estimate.')
    if (frequency) bookkeeping.push('Enter or accept transactions ' + frequency + '.')
    if (tracking && tracking !== 'none') bookkeeping.push('Track transactions by ' + (tracking === 'both' ? 'class and location' : tracking) + '.')
  }
  if (transactionLines.length || reconciling) {
    if (accounts.length) bookkeeping.push('Monitor ' + accounts.join(', ') + '.')
    else warnings.push('Specify the accounts being monitored, or review this wording manually.')
  }
  if (reconciling) {
    if (Number.isInteger(limit) && limit > 0) bookkeeping.push('Reconcile up to ' + count(limit, 'account') + ' each month. Additional accounts cost extra.')
    else warnings.push('Enter a reconciliation limit.')
  }
  const scheduledReports = group('Reports')
  if (scheduledReports.length && !details.reports?.length) warnings.push('Select the reports included in the engagement.')
  const reports = unique([...(scheduledReports.length ? details.reports ?? [] : []),
    ...group('Additional reports').filter(l => !isCall(l)).map(label)])
  if (scheduledReports.length && details.reports?.length) {
    const cadence = unique(scheduledReports.map(l => /^reports-(monthly|quarterly)-/.exec(l.serviceId)?.[1]))
    bookkeeping.push('Provide ' + (cadence.length === 1 ? cadence[0] + ' ' : '') + 'management reports: ' + details.reports.join(', ') + '.')
  }
  bookkeeping.push(...group('Additional reports').filter(l => !isCall(l)).map(label))
  const other = admin.filter(l => !transactionLines.includes(l) && !['Reports','Additional reports','Reconciliations'].includes(l.group))
  if (other.length) bookkeeping.push(...other.map(label))
  const bookReady = !warnings.length
  const monitored = accountFields.reduce((total,[key]) => total + (details[key] ?? 0), 0)
  if (reconciling && limit > 0 && monitored > limit) warnings.push('There are more monitored accounts than reconciliations included. Check the limit.')
  if (reconciling && details.reconciliationLimit && inputs.balanceSheetAccounts && details.reconciliationLimit !== inputs.balanceSheetAccounts) warnings.push('The reconciliation limit differs from the estimate. Confirm the agreed limit and price.')
  if (details.transactionFrequency && schedules.some(s => s !== frequency)) warnings.push('The letter schedule overrides the estimate. Confirm the agreed timing and price.')
  const cleanup = group(CLEANUP_GROUP)
  const start = details.cleanupStart
  const end = details.cleanupEnd
  const months = start && end ? monthIndex(end) - monthIndex(start) + 1 : 0
  const range = months > 0 ? dateLabel(start) + ' through ' + dateLabel(end) : ''
  const cleanupLines = []
  const cleanupCounts = cleanup.filter(l => /^(cleanup-transactions-|cleanup-reconciliations|cleanup-accounts-attention)/.test(l.serviceId))
    .map(l => l.count || inputs.cleanupMonths).filter(n => n > 0)
  const mismatch = cleanupCounts.some(n => n !== months) ||
    (!cleanupCounts.length && inputs.cleanupMonths > 0 && inputs.cleanupMonths !== months)
  if (cleanup.length) {
    if (!range) warnings.push('Enter a valid first and last clean-up month.')
    else if (mismatch) warnings.push('Clean-up dates do not match the months priced. Check the dates and the priced quantity.')
    else {
      cleanupLines.push('Clean up QuickBooks for ' + range + '.')
      if (cleanup.some(l => l.serviceId === 'cleanup-reconciliations')) {
        const n = details.cleanupAccounts ?? inputs.balanceSheetAccounts
        cleanupLines.push('Reconcile bank accounts for ' + count(months, 'month') + ', ' + range +
          (Number.isInteger(n) && n > 0 ? ', for up to ' + count(n, 'account') : '') + '.')
      }
      for (const l of cleanup) if (!/^cleanup-(transactions-|reconciliations)/.test(l.serviceId)) cleanupLines.push(label(l))
      if (details.taxYear) cleanupLines.push('Prepare reports for ' + details.taxYear + ' tax preparation.')
    }
  }
  const payroll = group('Payroll')
  const setup = lines.filter(isSetup)
  // A pricing formula can default to monthly. Only an explicit choice sets the schedule.
  const payrollRuns = unique(payroll.map(l => l.payrollRun))
  const payrollFrequency = payrollRuns.length === 1 && payroll.every(l => ['weekly','biweekly','monthly'].includes(l.payrollRun)) ? payrollRuns[0] : ''
  const payrollText = []
  if (setup.length) payrollText.push('Set up payroll and advise the client on the information needed for setup.')
  if (payroll.length) {
    if (!payrollFrequency) warnings.push('Confirm the payroll schedule on the proposal.')
    else payrollText.push('Process payroll ' + (payrollFrequency === 'biweekly' ? 'every two weeks' : payrollFrequency) + '.')
    if (payroll.some(l => l.includeBonus)) payrollText.push('Calculate monthly bonuses.')
  }
  const extraIds = details.additionalServiceIds ?? []
  const extraRows = Array.isArray(snapshot?.additionalServices) ? snapshot.additionalServices : []
  const extras = eligibleExtras(raw, extraRows.filter(l => l && extraIds.includes(l.serviceId)))
  if (extras.length !== extraIds.length) warnings.push('Review optional services. Some are already covered or unavailable.')
  const software = group(SOFTWARE_GROUP)
  const consulting = monthly.filter(isCall)
  const sales = group('Sales tax')
  const annual = group(ANNUAL_GROUP).filter(l => l.cadence !== 'one-time')
  const once = group(ANNUAL_GROUP).filter(l => l.cadence === 'one-time')
  const tax = annual.filter(isTax)
  const rates = [
    ['Bookkeeper', details.adHocBookkeeper],
    ['Accountant', details.adHocAccountant],
    ['Controller / CFO', details.adHocController],
  ]
  const money = amount => Number(amount) > 0 ? formatProposalMoney(Number(amount)) : ''
  const fullRates = rates.every(([,amount]) => amount)
  const adHoc = fullRates ? rates.map(([role,amount]) => role + ' ' + money(amount)).join(', ') : ''
  if (!fullRates) warnings.push('For ad-hoc minimums, enter all three client rates or leave that clause out.')
  if (cleanup.length && !details.taxYear) warnings.push('Add the tax year if clean-up includes tax preparation reports.')
  const buckets = { monthly, annual, oneTime: once, cleanup, software }
  const moved = lines.some(l => (l.serviceId === 'payroll-setup' && !isSetup(l)) ||
    (l.serviceId === 'client-call' && !isCall(l)) || (isTax(l) && !annual.includes(l)) ||
    (l.serviceId === 'payroll' && !payroll.includes(l)))
  if (moved) warnings.push('Check the service group or billing schedule. A standard service has been moved.')
  const validFees = !moved && Object.entries(buckets).every(([key, rows]) =>
    sum(rows) === Math.round((totals[key] ?? 0) * 100)) &&
    Object.values(buckets).flat().length === lines.length && raw.every(priced)
  if (!validFees && !moved) warnings.push('The itemized work does not match the priced totals. Check unpriced or retired services and refresh the estimate.')
  const breakdown = []
  const amountLine = (title, rows) => rows.length && breakdown.push(title + ': ' + fee(rows) + '.')
  const softwareItems = software.map(l => name(l) + ' (' + fee([l]) + ')').join(', ')
  if (money(retainer)) breakdown.push('Retainer: ' + money(retainer) + '.')
  if (software.length) breakdown.push('Software billed separately each month: ' + softwareItems + '.')
  if (monthly.length) {
    const parts = [['Bookkeeping and other monthly work', admin], ['Consulting', consulting],
      ['Payroll processing', payroll], ['Sales tax filing', sales]]
    const items = parts.filter(([,rows]) => rows.length).map(([title,rows]) => title + ': ' + fee(rows))
    breakdown.push('Monthly service total: ' + fee(monthly) + '. Included in this total:\n' + bullets(items))
  }
  amountLine('Clean-up, one time', cleanup)
  amountLine('Payroll setup, one time', setup)
  for (const l of once.filter(l => !isSetup(l))) amountLine(name(l) + ', one time', [l])
  for (const l of annual) amountLine(name(l) + ', per year', [l])
  if (adHoc) breakdown.push('Ad-hoc hourly minimums: ' + adHoc + '.')
  const values = {
    bookkeeping_scope: bookReady ? bullets(bookkeeping) : '',
    transaction_frequency: frequency && schedules.length <= 1 ? frequency : '',
    account_list: accounts.join(', '),
    tracking_method: tracking === 'both' ? 'class and location' : tracking,
    reconciliation_limit: Number.isInteger(limit) && limit > 0 ? String(limit) : '',
    report_list: reports.join(', '),
    cleanup_scope: bullets(cleanupLines),
    cleanup_range: range && !mismatch ? range : '',
    tax_year: details.taxYear ? String(details.taxYear) : '',
    payroll_scope: payroll.length && !payrollFrequency ? '' : bullets(payrollText),
    payroll_frequency: payrollFrequency === 'biweekly' ? 'every two weeks' : payrollFrequency,
    additional_services: extras.length ? 'These services are available on request for an additional fee. They are outside the agreed scope.\n' + bullets(extras.map(name)) : '',
    fee_breakdown: validFees ? breakdown.map((line,i) => (i+1) + '. ' + line).join('\n') : '',
    software_items: softwareItems,
    monthly_total: fee(monthly),
    bookkeeping_fee: fee(admin),
    consulting_fee: fee(consulting),
    payroll_fee: fee(payroll),
    payroll_setup_fee: fee(setup),
    sales_tax_fee: fee(sales),
    tax_fee: fee(tax),
    ad_hoc_rates: adHoc,
    ad_hoc_bookkeeper: money(details.adHocBookkeeper),
    ad_hoc_accountant: money(details.adHocAccountant),
    ad_hoc_controller: money(details.adHocController),
  }
  return { values, warnings }
}

export function templateWarnings(text = '') {
  const warnings = []
  if (/{{\s*fee_breakdown\s*}}/i.test(text) && /{{\s*(?:fee|fee_sentence|other_fees_sentence|monthly_fee|monthly_total|annual_fee|software_sentence|retainer_sentence|payroll_fee|consulting_fee|cleanup_fee|tax_fee|sales_tax_fee)\s*}}/i.test(text)) {
    warnings.push('Itemized fees already cover these amounts. Check for duplicated charges.')
  }
  if (/\$\s*(?:x+|_+|\?+)/i.test(text)) warnings.push('Replace unfinished dollar amounts before sending.')
  if (/\$\s*[0-9]/.test(text)) warnings.push('Check fixed dollar amounts against the proposal.')
  if (/\b(?:LLC|PLLC|Inc\.|Corporation)\b/i.test(text)) warnings.push('Check the business name. Use {{client_name}} for the recipient.')
  if (/\b(?:19|20)\d\d\b/.test(text)) warnings.push('Check fixed dates and years.')
  if (/(?:daily|weekly)\s*\/\s*(?:weekly|bi-?weekly|monthly)/i.test(text)) warnings.push('Choose one schedule or use the proposal schedule.')
  return warnings
}
