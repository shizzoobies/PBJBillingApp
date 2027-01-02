/**
 * PROPOSAL PRICING — the catalog math behind every proposal
 * (featreq-311473e2 / featreq-ef18a38e, docs/plans/proposals-2026-09.md §4).
 *
 * Pure: same inputs, same answer, no clock and no I/O. The AI never computes a
 * price — every dollar a proposal, its letter, or its PDF shows comes out of
 * `priceProposal`, which is why the intake chat and the letter validator are
 * handed its lines rather than asked to multiply anything.
 *
 * One formula shape for every catalog row:
 *   count x factor x role rate x multiplier
 * plus two explicit blocks that do not fit it (payroll, sales tax) and flat
 * rows whose amount is typed per proposal (her sheet's blanks).
 */

import { cleanFeeWording } from './engagement-fee-wording.js'
import { cleanEngagementDetails } from './engagement-details.js'

export const PROPOSAL_GROUPS = Object.freeze([
  'Monthly',
  'Reconciliations',
  'AR',
  'AP',
  'Payroll',
  'Sales tax',
  'Reports',
  'Additional reports',
  'Annual and one-time',
  'Clean-up',
  // Last, and never part of the monthly fee: QuickBooks plans billed at her
  // cost (featreq-a69a3cc0).
  'Software',
])

/** The groups whose lines add up to the monthly fee - spelled out, so a group
 *  added to PROPOSAL_GROUPS later never joins the fee by position. */
export const MONTHLY_GROUPS = Object.freeze([
  'Monthly',
  'Reconciliations',
  'AR',
  'AP',
  'Payroll',
  'Sales tax',
  'Reports',
  'Additional reports',
])
export const ANNUAL_GROUP = 'Annual and one-time'
export const CLEANUP_GROUP = 'Clean-up'
export const SOFTWARE_GROUP = 'Software'

export const PROPOSAL_TIERS = Object.freeze(['Basic', 'Classes', 'Advance'])
export const PROPOSAL_ROLES = Object.freeze(['bookkeeper', 'accountant', 'controller'])
export const PROPOSAL_PRICING_KINDS = Object.freeze(['formula', 'flat', 'payroll', 'sales-tax', 'software'])
export const PROPOSAL_MULTIPLIERS = Object.freeze([
  'none',
  'weekly-x4',
  'quarterly-div3',
  'yearly-div12',
  'per-cleanup-month',
  'per-report',
  'per-form',
  /** Like per-form, but reads ONLY the selection's typed quantity - no fallback
   *  to any input. Used by Budget/Forecast so a return's forms count cannot
   *  leak into them (review I2). */
  'per-count',
])
/** Only rows in the Annual and one-time group carry one; it splits that group's total. */
export const PROPOSAL_CADENCES = Object.freeze(['annual', 'one-time'])
export const PAYROLL_RUNS = Object.freeze(['weekly', 'biweekly', 'monthly'])
/** The catalog input a per-employee software plan reads when no count is typed. */
const SOFTWARE_EMPLOYEES_KEY = 'employees'
/** What a software row's per-unit amount is charged per. */
export const SOFTWARE_UNITS = Object.freeze(['none', 'employee', 'contractor'])

/** Her payroll block: bonus = A x .13 x H, taxes T = A x .5. */
export const PAYROLL_BONUS_FACTOR = 0.13
export const PAYROLL_TAX_FACTOR = 0.5
/** The sales-tax block's D. Its `inputKey` is the state count (E). */
export const SALES_TAX_AMOUNT_KEY = 'salesTaxReviewAmount'

const DEFAULT_INPUTS = [
  { key: 'transactions', label: 'Transactions', help: 'X - transactions per month in their books' },
  { key: 'balanceSheetAccounts', label: 'Balance sheet accounts', help: 'Y' },
  { key: 'plAccounts', label: 'Profit and loss accounts', help: 'W' },
  { key: 'totalAccounts', label: 'Total accounts', help: 'Z' },
  { key: 'invoicesPerWeekAR', label: 'Customer invoices per week', help: 'F - accounts receivable' },
  { key: 'invoicesPerWeekAP', label: 'Vendor bills per week', help: 'G - accounts payable' },
  { key: 'employees', label: 'Employees', help: 'I - people on payroll' },
  { key: 'salesTaxReviewAmount', label: 'Sales tax review amount', help: 'D - dollars per sales tax review' },
  { key: 'states', label: 'Sales tax states', help: 'E - states they file in' },
  { key: 'cleanupMonths', label: 'Months of clean-up', help: 'How many months of books need clean-up' },
  { key: 'reportsNeeded', label: 'Reports needed', help: 'How many reports they want' },
  { key: 'forms', label: 'Forms', help: 'Forms on an individual return' },
  { key: 'accountsNeedingAttention', label: 'Accounts needing detailed attention', help: 'Clean-up' },
  { key: 'chartAccountsToClean', label: 'Chart of accounts entries to clean', help: 'Clean-up' },
  { key: 'clientCallHours', label: 'Client call hours', help: 'Hours of client calls per month' },
]

// [id, group, name, tier, pricing, inputKey, factor, role, multiplier, cadence]
const SEED_ROWS = [
  ['monthly-weekly-transactions-basic', 'Monthly', 'Weekly transactions', 'Basic', 'formula', 'transactions', 0.07, 'bookkeeper', 'none'],
  ['monthly-weekly-transactions-classes', 'Monthly', 'Weekly transactions', 'Classes', 'formula', 'transactions', 0.1, 'bookkeeper', 'none'],
  ['monthly-weekly-transactions-advance', 'Monthly', 'Weekly transactions', 'Advance', 'formula', 'transactions', 0.13, 'bookkeeper', 'none'],
  ['monthly-monthly-transactions-basic', 'Monthly', 'Monthly transactions', 'Basic', 'formula', 'transactions', 0.03, 'bookkeeper', 'none'],
  ['monthly-monthly-transactions-classes', 'Monthly', 'Monthly transactions', 'Classes', 'formula', 'transactions', 0.05, 'bookkeeper', 'none'],
  ['monthly-monthly-transactions-advance', 'Monthly', 'Monthly transactions', 'Advance', 'formula', 'transactions', 0.07, 'bookkeeper', 'none'],
  ['reconciliations', 'Reconciliations', 'Reconciliations', null, 'formula', 'balanceSheetAccounts', 0.25, 'bookkeeper', 'none'],
  ['ar-prepare-invoices', 'AR', 'Prepare invoices', null, 'formula', 'invoicesPerWeekAR', 0.13, 'accountant', 'none'],
  ['ar-send-invoices', 'AR', 'Send invoices', null, 'formula', 'invoicesPerWeekAR', 0.03, 'bookkeeper', 'none'],
  ['ar-follow-up', 'AR', 'Follow up with clients', null, 'formula', 'invoicesPerWeekAR', 0.03, 'bookkeeper', 'none'],
  ['ar-collections', 'AR', 'Support with collections', null, 'formula', 'invoicesPerWeekAR', 0.01, 'bookkeeper', 'none'],
  ['ap-enter-invoices', 'AP', 'Enter invoices', null, 'formula', 'invoicesPerWeekAP', 0.05, 'bookkeeper', 'none'],
  ['ap-pay-invoices', 'AP', 'Pay invoices', null, 'formula', 'invoicesPerWeekAP', 0.03, 'controller', 'none'],
  ['ap-contact-vendors', 'AP', 'Contact vendors', null, 'formula', 'invoicesPerWeekAP', 0.01, 'controller', 'none'],
  ['payroll', 'Payroll', 'Payroll', null, 'payroll', 'employees', 0.05, 'accountant', 'none'],
  ['sales-tax-monthly', 'Sales tax', 'File sales tax monthly', null, 'sales-tax', 'states', 0, null, 'none'],
  ['sales-tax-quarterly', 'Sales tax', 'File sales tax quarterly', null, 'sales-tax', 'states', 0, null, 'quarterly-div3'],
  ['sales-tax-yearly', 'Sales tax', 'File sales tax yearly', null, 'sales-tax', 'states', 0, null, 'yearly-div12'],
  ['reports-monthly-basic', 'Reports', 'Monthly reports', 'Basic', 'formula', 'totalAccounts', 0.03, 'accountant', 'none'],
  ['reports-monthly-advance', 'Reports', 'Monthly reports', 'Advance', 'formula', 'totalAccounts', 0.05, 'accountant', 'none'],
  ['reports-quarterly-basic', 'Reports', 'Quarterly reports', 'Basic', 'formula', 'totalAccounts', 0.03, 'accountant', 'quarterly-div3'],
  ['reports-quarterly-advance', 'Reports', 'Quarterly reports', 'Advance', 'formula', 'totalAccounts', 0.05, 'accountant', 'quarterly-div3'],
  ['reports-needed-basic', 'Reports', 'Reports needed', 'Basic', 'formula', 'totalAccounts', 0.03, 'accountant', 'per-report'],
  ['reports-needed-advance', 'Reports', 'Reports needed', 'Advance', 'formula', 'totalAccounts', 0.05, 'accountant', 'per-report'],
  ['budget-vs-actual', 'Additional reports', 'Budget vs actual', null, 'formula', 'plAccounts', 0.05, 'controller', 'none'],
  ['cash-flow-weekly', 'Additional reports', 'Cash flow weekly', null, 'formula', 'totalAccounts', 0.05, 'controller', 'weekly-x4'],
  ['cash-flow-monthly', 'Additional reports', 'Cash flow monthly', null, 'formula', 'totalAccounts', 0.05, 'controller', 'none'],
  ['kpi-reports', 'Additional reports', 'KPI reports', null, 'formula', 'totalAccounts', 0.07, 'controller', 'none'],
  ['client-call', 'Additional reports', 'Client call', null, 'formula', 'clientCallHours', 1, 'controller', 'none'],
  ['budget', 'Annual and one-time', 'Budget', null, 'formula', 'plAccounts', 0.05, 'controller', 'per-count', 'annual'],
  ['forecast', 'Annual and one-time', 'Forecast', null, 'formula', 'totalAccounts', 0.05, 'controller', 'per-count', 'annual'],
  ['payroll-setup', 'Annual and one-time', 'Payroll setup', null, 'flat', null, 0, null, 'none', 'one-time'],
  ['business-return', 'Annual and one-time', 'Business return', null, 'flat', null, 0, null, 'none', 'annual'],
  ['individual-return', 'Annual and one-time', 'Individual return', null, 'flat', null, 0, null, 'none', 'annual'],
  ['individual-return-multiple-forms', 'Annual and one-time', 'Individual return with multiple forms', null, 'flat', 'forms', 0, null, 'per-form', 'annual'],
  ['cleanup-transactions-basic', 'Clean-up', 'Monthly transactions', 'Basic', 'formula', 'transactions', 0.03, 'bookkeeper', 'per-cleanup-month'],
  ['cleanup-transactions-classes', 'Clean-up', 'Monthly transactions', 'Classes', 'formula', 'transactions', 0.05, 'bookkeeper', 'per-cleanup-month'],
  ['cleanup-transactions-advance', 'Clean-up', 'Monthly transactions', 'Advance', 'formula', 'transactions', 0.07, 'bookkeeper', 'per-cleanup-month'],
  ['cleanup-reconciliations', 'Clean-up', 'Reconciliations', null, 'formula', 'balanceSheetAccounts', 0.25, 'bookkeeper', 'per-cleanup-month'],
  ['cleanup-accounts-attention', 'Clean-up', 'Accounts needing detailed attention', null, 'formula', 'accountsNeedingAttention', 0.13, 'controller', 'per-cleanup-month'],
  ['cleanup-chart-of-accounts', 'Clean-up', 'Chart of accounts clean-up', null, 'formula', 'chartAccountsToClean', 0.07, 'accountant', 'none'],
]

// [id, name, basePrice, unitPrice, unitsIncluded, unit] - the QuickBooks prices
// Brittany listed (featreq-a69a3cc0), billed at cost. Prices change when
// QuickBooks raises them; she edits the row in Settings > Proposal pricing.
const SOFTWARE_SEED_ROWS = [
  ['software-qbo-advanced', 'QBO Advanced', 238, 0, 0, 'none'],
  ['software-qbo-plus', 'QBO Plus', 98, 0, 0, 'none'],
  ['software-qbo-essentials', 'QBO Essentials', 59.5, 0, 0, 'none'],
  ['software-qbo-simple-start', 'QBO Simple Start', 26.6, 0, 0, 'none'],
  ['software-qbo-ledger', 'QBO Ledger', 10, 0, 0, 'none'],
  ['software-workforce-elite', 'QBO Workforce Elite', 93.8, 14.45, 0, 'employee'],
  ['software-workforce-premium', 'QBO Workforce Premium', 61.6, 11.05, 0, 'employee'],
  ['software-workforce-payroll', 'QBO Workforce Payroll', 35, 5.95, 0, 'employee'],
  ['software-contractor-payments', 'Contractor Payments & 1099 filing', 17.5, 1.7, 20, 'contractor'],
  ['software-qb-time-elite', 'QB Time Elite', 40, 10.2, 0, 'employee'],
  ['software-qb-time-premium', 'QB Time Premium', 20, 8.5, 0, 'employee'],
  ['software-bill-pay-elite', 'QB Bill Pay Elite', 31.5, 0, 0, 'none'],
  ['software-bill-pay-premium', 'QB Bill Pay Premium', 10.5, 0, 0, 'none'],
  ['software-bill-pay-basic', 'QB Bill Pay Basic', 0, 0, 0, 'none'],
]

/** The seed software rows, sorted from `firstSortOrder` on. */
function softwareSeedServices(firstSortOrder) {
  return SOFTWARE_SEED_ROWS.map(([id, name, basePrice, unitPrice, unitsIncluded, unit], index) => ({
    id,
    group: SOFTWARE_GROUP,
    name,
    tier: null,
    pricing: 'software',
    inputKey: null,
    factor: 0,
    role: null,
    multiplier: 'none',
    cadence: null,
    active: true,
    sortOrder: firstSortOrder + index,
    defaultAmount: null,
    defaultQuantity: null,
    basePrice,
    unitPrice,
    unitsIncluded,
    unit,
  }))
}

/**
 * A fresh copy of the seed catalog: her sheet, row for row, with her confirmed
 * role rates (spec §9: they are not the team's bill rates). Always a new
 * object, so no caller can mutate the seed.
 *
 * The seed rates are the ones Brittany CONFIRMED on 2026-09-25 (tracker
 * featreq-311473e2, answer 1): Bookkeeper $75, Accountant $115, Controller
 * $125. They were $0 until the first proposal priced at $0.00 (2026-10-02);
 * production has no stored catalog, so it reads this seed with no data write.
 */
export function defaultProposalPricing() {
  return {
    rates: { bookkeeper: 75, accountant: 115, controller: 125 },
    inputs: DEFAULT_INPUTS.map((input) => ({ ...input, defaultValue: null })),
    // The Software rows are in the seed, so a catalog read from nothing already
    // has them; a STORED catalog that predates them is topped up by
    // `sanitizeProposalPricing` (once, then this flag says it was done).
    softwareSeeded: true,
    services: [
      ...SEED_ROWS.map(
        ([id, group, name, tier, pricing, inputKey, factor, role, multiplier, cadence], index) => ({
          id,
          group,
          name,
          tier,
          pricing,
          inputKey,
          factor,
          role,
          multiplier,
          cadence: group === ANNUAL_GROUP ? (cadence ?? 'annual') : null,
          active: true,
          sortOrder: index + 1,
          // Standard values (featreq-311473e2 pt 2) - always present, always
          // null in the seed ("no invented numbers - she sets them"). Both
          // fields exist on every row regardless of pricing/multiplier, but
          // `proposalSelectionDefaults` below only READS `defaultAmount` for a
          // 'flat' row and `defaultQuantity` for a 'per-count' one - a value
          // left over on a row that no longer matches never seeds anything.
          defaultAmount: null,
          defaultQuantity: null,
        }),
      ),
      ...softwareSeedServices(SEED_ROWS.length + 1),
    ],
  }
}

/** Recursively Object.freeze an object graph (arrays and plain objects only). */
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value)) deepFreeze(child)
  }
  return value
}

/**
 * Frozen deep: `DEFAULT_PROPOSAL_PRICING.services[0].factor = 99` throws in
 * strict mode rather than silently succeeding. `defaultProposalPricing()`
 * itself always builds fresh, unfrozen objects, so callers still get a
 * mutable copy to edit.
 */
export const DEFAULT_PROPOSAL_PRICING = deepFreeze(defaultProposalPricing())

/** Round to cents at the line, so a total is always the sum of what is shown.
 *  Goes through toPrecision first to clear the floating-point noise (e.g.
 *  2.055 * 100 = 205.49999999999997) that made a plain Math.round misround
 *  half cents at some magnitudes. */
export function roundCents(value) {
  return Math.round(Number((Number(value) * 100).toPrecision(12))) / 100
}

/** "$1,234.50" — the one money format the formula strings and the letter use. */
export function formatProposalMoney(amount) {
  return `$${roundCents(amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

/** "$75/hr", or "$72.50/hr" when the rate has cents. */
function formatRate(rate) {
  return `${Number.isInteger(rate) ? `$${rate}` : formatProposalMoney(rate)}/hr`
}

/** A finite, non-negative number, or 0. Only numbers and numeric strings are
 *  valid input types - a boolean or an array silently coerces with `Number()`
 *  (`Number(true) === 1`), which used to read as a real count. */
function count(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return 0
  const n = Number(value)
  return value !== '' && Number.isFinite(n) && n >= 0 ? n : 0
}

/** True when a value was actually supplied but is not a type `count()` accepts
 *  (a boolean, an array, an object) - the line should flag 'invalid-input'
 *  rather than silently pricing it as 0. */
function isInvalidCount(value) {
  return (
    value !== null &&
    value !== undefined &&
    value !== '' &&
    typeof value !== 'number' &&
    typeof value !== 'string'
  )
}

/** A finite, non-negative number, or null when the field is absent or junk. */
function optionalAmount(value) {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : null
}

/** The per-row count behind a per-* multiplier: the typed quantity wins, else the input. */
function perCount(selection, values, key) {
  const typed = optionalAmount(selection?.quantity)
  return typed ?? count(values[key])
}

function multiplierOf(service, selection, values) {
  switch (service.multiplier) {
    case 'weekly-x4':
      return { factor: 4, text: ' x 4 weeks', flag: null, count: null }
    case 'quarterly-div3':
      return { factor: 1 / 3, text: ' / 3', flag: null, count: null }
    case 'yearly-div12':
      return { factor: 1 / 12, text: ' / 12', flag: null, count: null }
    case 'per-cleanup-month': {
      const n = perCount(selection, values, 'cleanupMonths')
      return { factor: n, text: ` x ${n} clean-up months`, flag: null, count: n }
    }
    case 'per-report': {
      const n = perCount(selection, values, 'reportsNeeded')
      return { factor: n, text: ` x ${n} reports`, flag: null, count: n }
    }
    case 'per-form': {
      const n = perCount(selection, values, 'forms')
      return { factor: n, text: ` x ${n} forms`, flag: null, count: n }
    }
    case 'per-count': {
      // Unlike the per-* multipliers above, this one never falls back to an
      // input - her "__" blank is typed per proposal, not read off the
      // individual-return forms count (review I2).
      const typed = optionalAmount(selection?.quantity)
      if (typed === null) return { factor: 0, text: ' x 0 (no count typed)', flag: 'needs-count', count: null }
      return { factor: typed, text: ` x ${typed}`, flag: null, count: typed }
    }
    default:
      return { factor: 1, text: '', flag: null, count: null }
  }
}

/**
 * A software line (featreq-a69a3cc0): the plan's base price plus a per-unit
 * amount for each unit past the ones the base already includes - at cost, no
 * markup. Employees come from the selection's typed quantity, else the
 * proposal's employee count; contractors come ONLY from the typed quantity
 * (blank = the base alone, and the formula says so), so a payroll headcount
 * never bills contractors.
 *
 * Two ways a software line is NOT priced, like every other kind: a plan whose
 * base price was never set (null: a row she added and has not priced) is
 * 'no-rate', and a per-employee plan with no employee count anywhere is
 * 'needs-count'. Only an explicit $0 base (Bill Pay Basic) is "No charge".
 */
function priceSoftwareLine(service, selection, values, inputsByKey) {
  const rawBase = optionalAmount(service.basePrice)
  const basePrice = rawBase ?? 0
  const unitPrice = count(service.unitPrice)
  const unitsIncluded = count(service.unitsIncluded)
  const unit = SOFTWARE_UNITS.includes(service.unit) ? service.unit : 'none'
  const figures = { basePrice: rawBase, unitPrice, unitsIncluded, unit }
  if (rawBase === null) {
    return {
      amount: 0,
      formula: 'No price set for this plan - not yet priced',
      flag: 'no-rate',
      ...figures,
    }
  }
  if (unit === 'none') {
    return {
      amount: roundCents(basePrice),
      formula: `${formatProposalMoney(basePrice)} per month, at cost`,
      flag: null,
      ...figures,
    }
  }
  const typed = optionalAmount(selection?.quantity)
  if (unit === 'contractor' && typed === null) {
    // Blank is the base alone, by design - but visibly so.
    return {
      amount: roundCents(basePrice),
      formula: `${formatProposalMoney(basePrice)} (no contractor count), at cost`,
      flag: null,
      ...figures,
    }
  }
  const employeesRaw = values[SOFTWARE_EMPLOYEES_KEY]
  const employeesGiven =
    inputsByKey.has(SOFTWARE_EMPLOYEES_KEY) &&
    employeesRaw !== null &&
    employeesRaw !== undefined &&
    employeesRaw !== ''
  if (unit === 'employee' && typed === null && !employeesGiven) {
    return {
      amount: 0,
      formula: 'Needs an employee count - not yet priced',
      flag: 'needs-count',
      ...figures,
    }
  }
  const units = typed ?? count(employeesRaw)
  const extra = Math.max(0, units - unitsIncluded)
  const amount = roundCents(basePrice + unitPrice * extra)
  const noun = unit === 'employee' ? 'employees' : 'contractors'
  const counted = unitsIncluded > 0 && extra > 0 ? `${extra} additional ${noun}` : `${extra} ${noun}`
  return {
    amount,
    formula: `${formatProposalMoney(basePrice)} + ${counted} x ${formatProposalMoney(unitPrice)} = ${formatProposalMoney(amount)}, at cost`,
    flag: null,
    ...figures,
  }
}

function priceLine(service, selection, { rates, values, inputsByKey }) {
  if (service.pricing === 'software') return priceSoftwareLine(service, selection, values, inputsByKey)
  const needsInput = service.pricing === 'formula' || service.pricing === 'payroll' || service.pricing === 'sales-tax'
  const inputMissing = service.inputKey ? !inputsByKey.has(service.inputKey) : needsInput
  if (inputMissing) {
    return {
      amount: 0,
      formula: service.inputKey
        ? `No input named "${service.inputKey}" in the catalog - this line prices at $0.00`
        : `This line names no input - this line prices at $0.00`,
      flag: 'unknown-input',
    }
  }
  const multiplier = multiplierOf(service, selection, values)
  // The count the line is priced per (see `count` on priceProposal's lines): the
  // employees for payroll, the states for sales tax, else the per-* multiplier's count.
  const lineCount =
    service.pricing === 'payroll' || service.pricing === 'sales-tax'
      ? count(values[service.inputKey])
      : multiplier.count
  const rate = service.role ? count(rates[service.role]) : 0
  // A line that multiplies by a role rate never prices silently at $0.00: a
  // rate that is not above zero is "Not yet priced" until it is set. Only the
  // formula and payroll kinds use the role rate - a sales-tax block prices as
  // review x states and a flat row is typed, so neither is ever flagged here,
  // whatever role the row carries.
  const usesRate = service.pricing === 'formula' || service.pricing === 'payroll'
  if (usesRate && !(rate > 0)) {
    return {
      amount: 0,
      formula: service.role
        ? `No ${service.role} rate set - not yet priced`
        : 'This row names no role - pick one under Settings > Proposal pricing',
      flag: 'no-rate',
      count: lineCount,
    }
  }
  const factor = count(service.factor)

  if (service.pricing === 'flat') {
    const rawTyped = selection?.flatAmount
    const typed = count(rawTyped)
    const amount = roundCents(typed * multiplier.factor)
    const formula = multiplier.text
      ? `${formatProposalMoney(typed)}${multiplier.text} = ${formatProposalMoney(amount)}`
      : `Flat ${formatProposalMoney(amount)}`
    return { amount, formula, flag: isInvalidCount(rawTyped) ? 'invalid-input' : multiplier.flag, count: lineCount }
  }

  if (service.pricing === 'payroll') {
    const rawEmployees = values[service.inputKey]
    const employees = count(rawEmployees)
    const hours = rate * factor * employees
    const taxes = rate * PAYROLL_TAX_FACTOR
    const run = PAYROLL_RUNS.includes(selection?.payrollRun) ? selection.payrollRun : 'monthly'
    const runs = run === 'weekly' ? 4 : run === 'biweekly' ? 2 : 1
    const bonus = selection?.includeBonus === true ? rate * PAYROLL_BONUS_FACTOR * hours : 0
    const amount = roundCents(hours * runs + taxes + bonus)
    const label = run === 'biweekly' ? 'bi-weekly' : run
    const formula =
      `${employees} employees, run ${label}: (${formatRate(rate)} x ${factor} x ${employees})` +
      `${runs === 1 ? '' : ` x ${runs}`} + taxes ${formatRate(rate)} x ${PAYROLL_TAX_FACTOR}` +
      `${bonus ? ` + bonus ${formatRate(rate)} x ${PAYROLL_BONUS_FACTOR} x ${formatProposalMoney(hours)}` : ''}` +
      ` = ${formatProposalMoney(amount)}`
    return { amount, formula, flag: isInvalidCount(rawEmployees) ? 'invalid-input' : null, count: lineCount }
  }

  if (service.pricing === 'sales-tax') {
    const rawReview = values[SALES_TAX_AMOUNT_KEY]
    const rawStates = values[service.inputKey]
    const review = count(rawReview)
    const states = count(rawStates)
    const file = review * states * multiplier.factor
    const withReview = selection?.includeReview === true
    const amount = roundCents(file + (withReview ? review : 0))
    const formula =
      `${formatProposalMoney(review)} x ${states} states${multiplier.text}` +
      `${withReview ? ` + review ${formatProposalMoney(review)}` : ''} = ${formatProposalMoney(amount)}`
    const invalid = isInvalidCount(rawReview) || isInvalidCount(rawStates)
    return { amount, formula, flag: invalid ? 'invalid-input' : multiplier.flag, count: lineCount }
  }

  const rawN = values[service.inputKey]
  const n = count(rawN)
  const label = inputsByKey.get(service.inputKey)?.label ?? service.inputKey
  const amount = roundCents(n * factor * rate * multiplier.factor)
  const formula =
    `${n} ${String(label).toLowerCase()} x ${factor} x ${formatRate(rate)}` +
    `${multiplier.text} = ${formatProposalMoney(amount)}`
  return { amount, formula, flag: isInvalidCount(rawN) ? 'invalid-input' : multiplier.flag, count: lineCount }
}

/** Hours to two decimals, the same rounding as money. */
const roundHours = (value) => roundCents(value)

/**
 * Who does a line's work, and how many hours a month it takes
 * (docs/plans/engagements-2026-10.md 2A: the engagement's "estimated hours by team").
 *
 *  - formula: the row's role; hours = count x factor x multiplier - exactly the
 *    hours the amount prices at the role rate (`count x factor x rate x multiplier`).
 *  - payroll: the row's role; hours = factor x employees x runs per month, plus the
 *    taxes block's half hour (PAYROLL_TAX_FACTOR, priced at the rate). The bonus is
 *    NOT counted: it multiplies the rate by a dollar figure, so it is no hours basis.
 *  - sales-tax: the row's role (none in the seed); hours null - the block is priced in
 *    dollars (review amount x states), not hours.
 *  - flat and software: role and hours null.
 *
 * Hours describe the work, not the price: an `override` changes the amount only. A
 * line whose input the catalog lacks has null hours; a missing rate does not matter
 * (the hours are known even while the line is "Not yet priced").
 */
function lineEffort(service, selection, { values, inputsByKey }) {
  if (service.pricing === 'flat' || service.pricing === 'software') return { role: null, hours: null }
  const role = PROPOSAL_ROLES.includes(service.role) ? service.role : null
  if (service.pricing === 'sales-tax') return { role, hours: null }
  if (!service.inputKey || !inputsByKey.has(service.inputKey)) return { role, hours: null }
  const factor = count(service.factor)
  const n = count(values[service.inputKey])
  if (service.pricing === 'payroll') {
    const run = PAYROLL_RUNS.includes(selection?.payrollRun) ? selection.payrollRun : 'monthly'
    const runs = run === 'weekly' ? 4 : run === 'biweekly' ? 2 : 1
    return { role, hours: roundHours(factor * n * runs + PAYROLL_TAX_FACTOR) }
  }
  return { role, hours: roundHours(n * factor * multiplierOf(service, selection, values).factor) }
}

const emptyHoursByRole = () => ({ bookkeeper: 0, accountant: 0, controller: 0 })

/**
 * Estimated monthly hours by role: the `hours` of every line in a MONTHLY group
 * (clean-up and annual work is not monthly), summed per role, two decimals.
 * Always all three roles.
 */
export function hoursByRoleOf(lines) {
  const sums = emptyHoursByRole()
  for (const line of Array.isArray(lines) ? lines : []) {
    if (!line || !MONTHLY_GROUPS.includes(line.group)) continue
    if (!PROPOSAL_ROLES.includes(line.role)) continue
    const hours = Number(line.hours)
    if (typeof line.hours !== 'number' || !Number.isFinite(hours) || hours <= 0) continue
    sums[line.role] += hours
  }
  for (const role of PROPOSAL_ROLES) sums[role] = roundHours(sums[role])
  return sums
}

/**
 * A stored snapshot's hours by role, never throwing: its own `hoursByRole`, else the
 * sum of its lines' `hours` (a snapshot priced before hours existed has none, so it
 * reads as zeros). Numbers are cleaned; all three roles are always there.
 */
export function snapshotHoursByRole(snapshot) {
  const stored = snapshot?.hoursByRole ?? snapshot?.totals?.hoursByRole
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
    const out = emptyHoursByRole()
    for (const role of PROPOSAL_ROLES) {
      const n = Number(stored[role])
      out[role] = Number.isFinite(n) && n > 0 ? roundHours(n) : 0
    }
    return out
  }
  return hoursByRoleOf(snapshot?.lines)
}

/**
 * Price a proposal.
 *
 * `selections` name catalog rows by id. A row that is missing or inactive
 * never prices. An `override` replaces the amount and keeps the computed one
 * beside it, so the estimate can show both.
 *
 * `softwareLocks` (see `softwareLocksOf`) pins a software row's base price,
 * per-unit price, included count and unit to the figures a SENT proposal carries,
 * so a QuickBooks price change in the catalog never moves a price she sent.
 *
 * Every line also says who does the work and how long it takes (`role`, `hours`: see
 * `lineEffort`), and `hoursByRole` sums the monthly lines' hours per role. `count` is
 * the number the line is priced PER, so a letter can quote it without reading the
 * formula text: the clean-up months, reports or forms of a per-* line (a per-count
 * line's typed count, null when none was typed), the employees of a payroll line,
 * the states of a sales-tax line; null for every other line (a plain formula line,
 * a flat row without a per-* multiplier, software, a retired or unknown-input line). It sits
 * BESIDE `totals`, not inside it: `totals` stays money only, so every reader that
 * walks the totals as dollar figures (the letter's allowed figures) is unchanged.
 *
 * @returns {{ lines: object[], totals: { monthly: number, annual: number, oneTime: number, cleanup: number, software: number }, hoursByRole: { bookkeeper: number, accountant: number, controller: number } }}
 */
export function priceProposal({ catalog, rates, inputs, selections, softwareLocks } = {}) {
  const services = Array.isArray(catalog?.services) ? catalog.services : []
  const byId = new Map(services.map((service) => [service.id, service]))
  const inputsByKey = new Map(
    (Array.isArray(catalog?.inputs) ? catalog.inputs : []).map((input) => [input.key, input]),
  )
  const values = inputs && typeof inputs === 'object' ? inputs : {}
  const effectiveRates = rates ?? catalog?.rates
  const safeRates = effectiveRates && typeof effectiveRates === 'object' ? effectiveRates : {}

  // Dedupe by serviceId, last selection wins - a repeated add (a double
  // submit, two chat turns naming the same row) should price once, not
  // double the line (review I4).
  const dedupedSelections = new Map()
  for (const selection of Array.isArray(selections) ? selections : []) {
    dedupedSelections.set(selection?.serviceId, selection)
  }

  const lines = []
  for (const selection of dedupedSelections.values()) {
    const scoped = SCOPE_LINE_ID.test(selection?.serviceId) && normalizeScopeLine(selection.scopeLine)
    if (scoped) {
      lines.push({ ...scoped, serviceId: selection.serviceId, computedAmount: scoped.amount,
        formula: 'Entered scope fee', sortOrder: -1 })
      continue
    }
    const service = byId.get(selection?.serviceId)
    if (!service || service.active !== true) {
      // A row the catalog retired (or never had) does not vanish from a
      // proposal that already selected it - it prices at $0.00, flagged so
      // the letter and the list can call it out instead of quietly dropping it.
      lines.push({
        serviceId: selection?.serviceId ?? null,
        group: service?.group ?? null,
        name: service?.name ?? selection?.serviceId ?? 'Retired service',
        tier: service?.tier ?? null,
        cadence: service?.cadence ?? null,
        amount: 0,
        computedAmount: 0,
        formula: 'This service is retired - priced at $0.00',
        flag: 'retired',
        role: null,
        hours: null,
        count: null,
        sortOrder: Number(service?.sortOrder) || 0,
      })
      continue
    }
    const lock = service.pricing === 'software' ? softwareLocks?.[service.id] : null
    const priced = priceLine(lock ? { ...service, ...lock } : service, selection, {
      rates: safeRates,
      values,
      inputsByKey,
    })
    const effort = lineEffort(service, selection, { values, inputsByKey })
    const override = optionalAmount(selection.override)
    // Inclusion waives only the fee. Keep the underlying inputs, override and effort.
    const included = selection.included === true && service.pricing !== 'software' && service.group !== SOFTWARE_GROUP
    lines.push({
      serviceId: service.id,
      group: service.group,
      name: service.name,
      tier: service.tier ?? null,
      cadence: service.cadence ?? null,
      ...(included ? { included: true } : {}),
      amount: included ? 0 : override === null ? priced.amount : roundCents(override),
      computedAmount: priced.amount,
      formula: included
        ? 'Included at no additional charge'
        : override === null
          ? priced.formula
          : `${priced.formula} (price set to ${formatProposalMoney(override)})`,
      flag: included ? null : priced.flag,
      role: effort.role,
      hours: effort.hours,
      count: typeof priced.count === 'number' ? priced.count : null,
      ...(service.pricing === 'software'
        ? {
            basePrice: priced.basePrice,
            unitPrice: priced.unitPrice,
            unitsIncluded: priced.unitsIncluded,
            unit: priced.unit,
          }
        : {}),
      sortOrder: Number(service.sortOrder) || 0,
    })
  }
  lines.sort((a, b) => a.sortOrder - b.sortOrder)

  const sum = (keep) => roundCents(lines.filter(keep).reduce((total, line) => total + line.amount, 0))
  const totals = {
    monthly: sum((line) => MONTHLY_GROUPS.includes(line.group)),
    annual: sum((line) => line.group === ANNUAL_GROUP && line.cadence !== 'one-time'),
    oneTime: sum((line) => line.group === ANNUAL_GROUP && line.cadence === 'one-time'),
    cleanup: sum((line) => line.group === CLEANUP_GROUP),
    software: sum((line) => line.group === SOFTWARE_GROUP),
  }
  const priced = lines.map(({ sortOrder: _sortOrder, ...line }) => line)
  return { lines: priced, totals, hoursByRole: hoursByRoleOf(priced) }
}

/**
 * The figures a priced snapshot's software lines were priced with, by service
 * id - what `priceProposal` takes as `softwareLocks` when a SENT proposal is
 * re-priced after an edit. Lines without the figures (an old snapshot) lock
 * nothing.
 */
export function softwareLocksOf(lines) {
  const locks = {}
  for (const line of Array.isArray(lines) ? lines : []) {
    if (line?.group !== SOFTWARE_GROUP || typeof line.serviceId !== 'string') continue
    if (typeof line.basePrice !== 'number' || typeof line.unitPrice !== 'number') continue
    locks[line.serviceId] = {
      basePrice: line.basePrice,
      unitPrice: line.unitPrice,
      unitsIncluded: typeof line.unitsIncluded === 'number' ? line.unitsIncluded : 0,
      // The unit too: a plan changing from None to Per employee must not
      // reprice a proposal that was sent on the old terms.
      unit: SOFTWARE_UNITS.includes(line.unit) ? line.unit : 'none',
    }
  }
  return locks
}

/** Only a free software plan or a deliberately included service resolves a zero fee. */
export function isNoChargeLine(line) {
  return !line?.flag && (line?.group === SOFTWARE_GROUP
    ? !(Number(line.amount) > 0)
    : line?.included === true && line.amount === 0)
}

/** What Accept answers while a proposal has a line that is not yet priced. */
export const PROPOSAL_NOT_PRICED_MESSAGE =
  'Some lines are not yet priced - price them on the Estimate tab first.'

/**
 * The lines of a priced snapshot that are not a price yet: at or below $0 and not
 * an included service or free plan - a role rate left at zero, a count only asked on a
 * call (a questionnaire draft's starter line before the call), a retired row. The
 * Estimate tab reads each as "Not yet priced"; the Proposals list reads a draft
 * with some as "Partly priced" (none priced: "Not yet priced"), and Accept
 * refuses while there are any, so a partial total is never taken for the quote.
 */
export function unpricedProposalLines(snapshot) {
  const lines = Array.isArray(snapshot?.lines) ? snapshot.lines : []
  return lines.filter((line) => line && !(Number(line.amount) > 0) && !isNoChargeLine(line))
}

/** Her own rows are capped at 300; the seed Software rows get room on top. */
const MAX_SERVICES = 300 + SOFTWARE_SEED_ROWS.length
const INPUT_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9]{0,40}$/
// A colon is outside the catalog service ID alphabet, so historical lines can never
// be replaced by a catalog row, even one with the same name.
export const SCOPE_LINE_ID = /^scope:[1-9]\d{0,2}$/

export function normalizeScopeLine(raw) {
  if (!raw || typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > 240 || raw.name.includes('\0') ||
      !Number.isFinite(raw.amount) || raw.amount < 0 || raw.amount > 1e9 ||
      !PROPOSAL_GROUPS.includes(raw.group) || ![null, undefined, 'annual', 'one-time'].includes(raw.cadence)) return null
  const line = {
    ...(typeof raw.catalogServiceId === 'string' && SERVICE_ID_PATTERN.test(raw.catalogServiceId) ? { catalogServiceId: raw.catalogServiceId } : {}),
    name: raw.name.trim(), group: raw.group, cadence: raw.cadence ?? null,
    tier: PROPOSAL_TIERS.includes(raw.tier) ? raw.tier : null,
    amount: Math.round(raw.amount * 100) / 100,
    ...(raw.included === true && raw.amount === 0 && !raw.flag && raw.group !== SOFTWARE_GROUP ? { included: true } : {}),
    flag: ['unknown-input', 'needs-count', 'invalid-input', 'no-rate', 'retired'].includes(raw.flag) ? raw.flag : null,
    role: PROPOSAL_ROLES.includes(raw.role) ? raw.role : null,
    hours: Number.isFinite(raw.hours) && raw.hours >= 0 ? raw.hours : null,
    count: Number.isFinite(raw.count) && raw.count >= 0 ? raw.count : null,
  }
  return line
}

const SERVICE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/

function clampNumber(value, min, max, fallback) {
  if (value === null || value === undefined || value === '') return fallback
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(Math.max(n, min), max)
}

/** A software base price: null when absent or junk, else clamped to [0, 1e6]. */
function optionalSoftwarePrice(value) {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'number' && typeof value !== 'string') return null
  const n = Number(value)
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), 1e6) : null
}

function cleanText(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

/** A finite value in [0, max], or null when absent/invalid - the shape every
 *  optional "standard value" field uses (an input's `defaultValue`, a
 *  service's `defaultAmount` / `defaultQuantity`). Unlike `clampNumber`, an
 *  out-of-range or junk value becomes null rather than some invented
 *  fallback - "seed = null everywhere" (featreq-311473e2 pt 2). Unlike
 *  `optionalAmount`, only a real number or a non-blank numeric STRING is
 *  accepted - `optionalAmount`'s bare `Number(value)` would otherwise let a
 *  boolean or an array quietly coerce into a number (`Number(true) === 1`). */
function optionalClamp(value, max) {
  let n = null
  if (typeof value === 'number') {
    n = value
  } else if (typeof value === 'string' && value.trim() !== '') {
    n = Number(value)
  }
  return n !== null && Number.isFinite(n) && n >= 0 ? Math.min(n, max) : null
}

/**
 * Validate an owner-edited catalog (spec §4.1). Mirrors `sanitizeClientDefaults`
 * in db/store.js: only well-typed values survive and nothing throws. Rates clamp
 * to [0, 1e6], factors to [0, 100], enums are checked, strings are capped,
 * unknown keys are dropped, service ids are unique (the first wins), and a row
 * whose input is not in the catalog is saved INACTIVE rather than refusing the
 * whole save.
 *
 * Anything that is not an object (a first read, a null column) is the seed.
 */
export function sanitizeProposalPricing(raw) {
  const seed = defaultProposalPricing()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return seed

  const rates = {}
  for (const role of PROPOSAL_ROLES) {
    rates[role] = clampNumber(raw.rates?.[role], 0, 1e6, seed.rates[role])
  }

  const seenKeys = new Set()
  const cleanedInputs = (Array.isArray(raw.inputs) ? raw.inputs : [])
    .filter((input) => input && typeof input === 'object')
    .map((input) => ({
      key: typeof input.key === 'string' ? input.key.trim() : '',
      label: cleanText(input.label, 80),
      help: cleanText(input.help, 200),
      defaultValue: optionalClamp(input.defaultValue, 1e6),
    }))
    .filter((input) => {
      if (!INPUT_KEY_PATTERN.test(input.key) || seenKeys.has(input.key)) return false
      seenKeys.add(input.key)
      return true
    })
    .map((input) => ({ ...input, label: input.label || input.key }))
    .slice(0, 60)
  const inputs = cleanedInputs.length > 0 ? cleanedInputs : seed.inputs
  const inputKeys = new Set(inputs.map((input) => input.key))

  const seenIds = new Set()
  const cleanedServices = (Array.isArray(raw.services) ? raw.services : [])
    .filter((service) => service && typeof service === 'object')
    .map((service, index) => {
      const id = typeof service.id === 'string' ? service.id.trim() : ''
      const listedGroup = PROPOSAL_GROUPS.includes(service.group) ? service.group : null
      const name = cleanText(service.name, 120)
      if (!SERVICE_ID_PATTERN.test(id) || seenIds.has(id) || !listedGroup || !name) return null
      seenIds.add(id)
      // The software kind and the Software group are one thing: a row in
      // either is both, so a software row can never land in the monthly fee.
      const isSoftware = service.pricing === 'software' || listedGroup === SOFTWARE_GROUP
      const group = isSoftware ? SOFTWARE_GROUP : listedGroup
      const pricing = isSoftware
        ? 'software'
        : PROPOSAL_PRICING_KINDS.includes(service.pricing)
          ? service.pricing
          : 'formula'
      const inputKey =
        !isSoftware && typeof service.inputKey === 'string' && service.inputKey.trim()
          ? service.inputKey.trim()
          : null
      // Every kind but a plain flat amount reads a count; a row that names no
      // input, or one the catalog does not have, cannot price and is retired.
      // A software row reads no named input (its employee count is fixed).
      const inputOk = inputKey ? inputKeys.has(inputKey) : pricing === 'flat' || isSoftware
      return {
        id,
        group,
        name,
        tier: PROPOSAL_TIERS.includes(service.tier) ? service.tier : null,
        pricing,
        inputKey,
        factor: clampNumber(service.factor, 0, 100, 0),
        role: PROPOSAL_ROLES.includes(service.role) ? service.role : null,
        multiplier: PROPOSAL_MULTIPLIERS.includes(service.multiplier) ? service.multiplier : 'none',
        cadence:
          group === ANNUAL_GROUP
            ? PROPOSAL_CADENCES.includes(service.cadence)
              ? service.cadence
              : 'annual'
            : null,
        active: service.active !== false && inputOk,
        sortOrder: clampNumber(service.sortOrder, 0, 1e6, index + 1),
        defaultAmount: optionalClamp(service.defaultAmount, 1e6),
        defaultQuantity: optionalClamp(service.defaultQuantity, 1e6),
        ...(isSoftware
          ? {
              // null until she sets it: an unpriced row is "Not yet priced",
              // never a silent $0 ("No charge" is an explicit 0).
              basePrice: optionalSoftwarePrice(service.basePrice),
              unitPrice: clampNumber(service.unitPrice, 0, 1e6, 0),
              unitsIncluded: Math.floor(clampNumber(service.unitsIncluded, 0, 1e6, 0)),
              unit: SOFTWARE_UNITS.includes(service.unit) ? service.unit : 'none',
            }
          : {}),
      }
    })
    .filter(Boolean)
  const services = Array.isArray(raw.services) ? cleanedServices : seed.services

  // A catalog stored before the Software section existed gets the seed rows
  // appended - once. After that the flag is set (it is saved with her next
  // edit), so a row she retires or deletes stays that way. Done BEFORE the
  // cap, and the cap leaves room for the seed rows, so a catalog near 300 rows
  // never loses a software row to a later save.
  if (raw.softwareSeeded !== true) {
    const have = new Set(services.map((service) => service.id))
    const firstSortOrder = services.reduce((max, service) => Math.max(max, service.sortOrder), 0) + 1
    const missing = softwareSeedServices(firstSortOrder).filter((service) => !have.has(service.id))
    services.push(...missing.map((service, index) => ({ ...service, sortOrder: firstSortOrder + index })))
  }
  if (services.length > MAX_SERVICES) services.length = MAX_SERVICES

  const feeWording = cleanFeeWording(raw.feeWording)
  return { rates, inputs, services, softwareSeeded: true, ...(feeWording ? { feeWording } : {}) }
}

/**
 * The prospect card plus optional, separately validated letter details. The title and address
 * (featreq-8f139178) come from the questionnaire; Accept hands them to the new
 * client and its primary contact.
 */
export function cleanProposalProspect(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const engagementDetails = cleanEngagementDetails(src.engagementDetails)
  return {
    company: cleanText(src.company, 200),
    contactName: cleanText(src.contactName, 200),
    title: cleanText(src.title, 200),
    email: cleanText(src.email, 320),
    phone: cleanText(src.phone, 60),
    addressLine1: cleanText(src.addressLine1, 200),
    addressLine2: cleanText(src.addressLine2, 200),
    city: cleanText(src.city, 200),
    state: cleanText(src.state, 60),
    postalCode: cleanText(src.postalCode, 20),
    notes: cleanText(src.notes, 4000),
    ...(Object.keys(engagementDetails).length ? { engagementDetails } : {}),
  }
}

/**
 * The counts she collected: finite, non-negative, capped at 1e9. With
 * `allowedKeys`, only the catalog's own inputs survive.
 */
export function cleanProposalInputs(raw, allowedKeys = null) {
  const allowed = allowedKeys ? new Set(allowedKeys) : null
  const out = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [key, value] of Object.entries(raw)) {
    if (!INPUT_KEY_PATTERN.test(key)) continue
    if (allowed && !allowed.has(key)) continue
    if (value === null || value === undefined || value === '') continue
    const n = Number(value)
    if (!Number.isFinite(n) || n < 0) continue
    out[key] = Math.min(n, 1e9)
  }
  return out
}

/**
 * The rows she picked. One entry per service (the last one wins), numbers
 * finite and non-negative, the payroll run an enum, the two flags real
 * booleans. A field that is absent stays absent.
 */
export function cleanProposalSelections(raw) {
  const byId = new Map()
  for (const entry of Array.isArray(raw) ? raw : []) {
    if (!entry || typeof entry !== 'object') continue
    const serviceId = typeof entry.serviceId === 'string' ? entry.serviceId.trim() : ''
    if (SCOPE_LINE_ID.test(serviceId)) {
      const scopeLine = normalizeScopeLine(entry.scopeLine)
      if (scopeLine) byId.set(serviceId, { serviceId, scopeLine })
      continue
    }
    if (!SERVICE_ID_PATTERN.test(serviceId)) continue
    const selection = { serviceId }
    if (entry.included === true) selection.included = true
    for (const field of ['quantity', 'flatAmount', 'override']) {
      const n = optionalAmount(entry[field])
      if (n !== null) selection[field] = Math.min(n, 1e9)
    }
    if (PAYROLL_RUNS.includes(entry.payrollRun)) selection.payrollRun = entry.payrollRun
    if (typeof entry.includeBonus === 'boolean') selection.includeBonus = entry.includeBonus
    if (typeof entry.includeReview === 'boolean') selection.includeReview = entry.includeReview
    byId.delete(serviceId)
    byId.set(serviceId, selection)
  }
  return [...byId.values()].slice(0, 200)
}

/** Cap on `prospect.notes` after a chat patch appends to it - matches
 *  `cleanProposalProspect`'s own cap so the two never disagree. */
const PROSPECT_NOTES_CHARS = 4000

/**
 * A brand-new selection's starting typed figure(s): the row's standard
 * amount and/or count from Settings > Proposal pricing, when it has one
 * (featreq-311473e2 pt 2). `applyProposalPatch` below (a chat turn adding a
 * row) and the editor's service picker (`selectService` in
 * src/lib/proposals.ts) both start a FIRST-TIME selection here instead of
 * empty; a RE-pick of a row already selected keeps what it already had.
 * Only reads the field the row's CURRENT pricing/multiplier actually uses
 * - a `defaultAmount` left over on a row that is no longer 'flat', or a
 * `defaultQuantity` on one no longer 'per-count', seeds nothing.
 */
export function proposalSelectionDefaults(service) {
  const defaults = {}
  if (service?.pricing === 'flat' && typeof service?.defaultAmount === 'number') {
    defaults.flatAmount = service.defaultAmount
  }
  if (service?.multiplier === 'per-count' && typeof service?.defaultQuantity === 'number') {
    defaults.quantity = service.defaultQuantity
  }
  return defaults
}

/**
 * Apply a VALIDATED chat patch (see `validateProposalPatch` in
 * lib/assistant.js) to a proposal's editable fields. Pure: returns the next
 * prospect / inputs / selections and never touches status, letter or email.
 *
 * Every prospect field REPLACES except `notes`, which APPENDS (a chat patch
 * must never erase what she already wrote in the notes) - existing text plus
 * a newline plus the new text, trimmed and capped, and never appended twice
 * when the new text is already there.
 *
 * Adding one tier of a tiered row replaces its siblings (same group + name),
 * but ONLY when both the added row's tier and the sibling's tier are
 * non-null - two tierless rows sharing a group + name are different services
 * and both stay selected.
 */
export function applyProposalPatch(current, patch, services) {
  const catalog = Array.isArray(services) ? services : []
  const byId = new Map(catalog.map((service) => [service.id, service]))
  const prospect = { ...cleanProposalProspect(current?.prospect) }
  for (const [field, value] of Object.entries(patch?.prospect ?? {})) {
    if (field === 'engagementDetails' || typeof value !== 'string' || !Object.hasOwn(prospect, field)) continue
    if (field === 'notes') {
      const addition = value.trim()
      const existing = prospect.notes
      if (addition && !existing.includes(addition)) {
        // The model sometimes hands back the existing notes plus the new
        // sentence rather than just the new sentence (spec says it should
        // send only what she said THIS turn) - when the addition already
        // contains the existing text, store the addition as-is instead of
        // appending it onto the existing text a second time.
        const next = addition.includes(existing.trim())
          ? addition
          : existing
            ? `${existing}\n${addition}`
            : addition
        prospect.notes = next.slice(0, PROSPECT_NOTES_CHARS)
      }
    } else {
      prospect[field] = value
    }
  }
  const inputs = { ...(current?.inputs ?? {}), ...(patch?.inputs ?? {}) }

  let selections = Array.isArray(current?.selections) ? [...current.selections] : []
  const remove = new Set(patch?.selections?.remove ?? [])
  selections = selections.filter((selection) => !remove.has(selection.serviceId))
  for (const add of patch?.selections?.add ?? []) {
    const service = byId.get(add.serviceId)
    if (!service) continue
    const siblingIds = new Set([
      service.id,
      ...(service.tier !== null
        ? catalog
            .filter((row) => row.group === service.group && row.name === service.name && row.tier !== null)
            .map((row) => row.id)
        : []),
    ])
    const previous = selections.find((selection) => selection.serviceId === add.serviceId)
    selections = selections.filter((selection) => !siblingIds.has(selection.serviceId))
    // A first-time add (no `previous`) starts from the row's standard
    // amount/count rather than empty; a re-add keeps what was already
    // typed (featreq-311473e2 pt 2).
    const base = previous ?? proposalSelectionDefaults(service)
    // Only an explicit editor action can grant or revoke inclusion.
    selections.push({ ...base, ...add, included: base.included })
  }
  return {
    prospect: cleanProposalProspect(prospect),
    inputs: cleanProposalInputs(inputs),
    selections: cleanProposalSelections(selections),
  }
}
