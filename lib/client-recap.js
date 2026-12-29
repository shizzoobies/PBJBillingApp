/**
 * Client Recap assembler (Client Recap page).
 *
 * Pure + deterministic: `data` is an appDataStore.read() snapshot, all dates
 * (today) are passed in, and financial gating is explicit. The caller
 * (server.js) enforces per-client access (visibleClientIdSet) and sets
 * `includeFinancials = role === 'owner'` — when false, NO revenue, margin, or
 * sales-tax dollar figures are included in the result at all (defense in depth,
 * not just hidden in the UI).
 */

import { billingAsOf } from './client-billing-history.js'
import { assignedTeamIds } from './data-scope.js'
import { buildInvoiceRecap } from './invoice-recap.js'
import { dateOnlyInZone } from './firm-time.js'
import { formatCoverageDate } from './expense-coverage.js'
import { ESTIMATE_TIERS, RECAP_TIER_ESTIMATE_FIELD, estimatedMonthlyInvoice } from './hourly-estimate.js'
import { RECAP_STAFF_TIERS, recapStaffTier } from './staff-tiers.js'
import {
  PER_EMPLOYEE_BILLING_START,
  buildInvoiceLines,
  getBillingPeriodLabel,
  isInBillingPeriod,
} from './invoice-lines.js'
// THE rate resolver — the pin that applied in a given month, and the rate that
// applied under it. A multi-month recap is the surface this exists for.
import { isEmployeeReview } from './employee-review-time.js'
import { billRateAt, costRateFor, latestCostRate, ratePeriodAsOf } from './rate-history.js'
import {
  displayHours,
  laborCost,
  personPeriodCost,
  sumDisplayHours,
  sumPersonCosts,
} from './payroll-cost.js'
import { monthsInPeriodType, periodLabel, periodRange, previousPeriod } from './periods.js'

const hoursOf = (entry) => Number(entry?.minutes || 0) / 60
/**
 * Money and ratios to two decimals.
 *
 * The `=== 0` branch is not defensive noise: `Math.round` hands back -0 for
 * anything in [-0.5, 0), and `Intl` renders that as "-$0.00" — which is exactly
 * what the Profitability panel's Actual column would print for a client whose
 * revenue and labor cost cancel to a fraction of a cent. Normalized away here
 * for the same reason `roundToCent` normalizes it in lib/payroll-cost.js.
 */
const round2 = (n) => {
  const hundredths = Math.round(n * 100)
  return hundredths === 0 ? 0 : hundredths / 100
}
/**
 * Hours for DISPLAY, rounded exactly the way `personPeriodCost` rounds the
 * hours it multiplies — an hours figure printed here must be the same figure
 * the labor cost beside it was priced from, or the recap stops reconciling by
 * hand. `round2` still handles money and ratios, which have no such contract.
 */
const hours2 = (hours) => displayHours(hours * 60)
const inRange = (date, start, end) => typeof date === 'string' && date >= start && date <= end
const isNumber = (n) => typeof n === 'number' && Number.isFinite(n)

/**
 * The role tier mapping lives in `lib/staff-tiers.js` now and is re-exported
 * here so every existing reader of `client-recap` keeps working unchanged.
 *
 * It moved when the invoice redesign needed the SAME tiers to group an
 * invoice's hours lines by role. This module cannot be the home any more: it
 * imports `buildInvoiceLines` from `./invoice-lines.js`, so invoice-lines
 * importing back would be a cycle. Copying the switch would have been worse —
 * two mappings that agree today and drift the first time a staff role is
 * added. See `lib/staff-tiers.js` for why the four names are what they are.
 */
export { RECAP_STAFF_TIERS, recapStaffTier }

const tierRank = (tier) => {
  const index = RECAP_STAFF_TIERS.indexOf(tier)
  return index === -1 ? RECAP_STAFF_TIERS.length : index
}

/**
 * Tier -> the client field holding that tier's ESTIMATED monthly hours.
 *
 * The same three tiers as {@link RECAP_STAFF_TIERS}, which is the whole point:
 * the planning fields the owner already fills in on a client map one-for-one
 * onto the tiers the recap already groups people into, so estimated and actual
 * hours can be put side by side without inventing a second grouping.
 *
 * 'Other' is deliberately absent — there is no estimate field for a person
 * whose role was never set, and inventing one would be a guess. Their actual
 * hours still show, against "No estimate set".
 *
 * The store already folds the legacy single `estimatedMonthlyHours` into
 * `estimatedBookkeeperHours` on read (db/store.js), so only these three are
 * read here.
 */
// The two constants live in lib/hourly-estimate.js (the one estimated-invoice
// helper); re-exported so every reader of the recap keeps working.
export { RECAP_TIER_ESTIMATE_FIELD, ESTIMATE_TIERS }

/**
 * Where the estimates live, said once. The Time & hours table prints this when
 * a client has none, and the (owner-only) estimates payload repeats it, so the
 * two can never point at different screens.
 */
export const WHERE_TO_SET_ESTIMATES = 'Client page → Estimated monthly hours'

/**
 * Which way a variance runs. `null` when there is nothing to compare against —
 * NEVER 'over' by default, because a missing estimate is not a zero estimate.
 */
function varianceDirection(delta) {
  if (delta == null) return null
  if (delta > 0) return 'over'
  if (delta < 0) return 'under'
  return 'on'
}

/** Mon–Fri days in an inclusive yyyy-mm-dd range. UTC, so no DST can shift it. */
function businessDaysBetween(startIso, endIso) {
  if (typeof startIso !== 'string' || typeof endIso !== 'string' || endIso < startIso) return 0
  const asUtc = (iso) => {
    const [y, m, d] = iso.split('-').map(Number)
    return Date.UTC(y, m - 1, d)
  }
  const last = asUtc(endIso)
  const cursor = new Date(asUtc(startIso))
  let count = 0
  for (let guard = 0; guard < 400 && cursor.getTime() <= last; guard += 1) {
    const day = cursor.getUTCDay()
    if (day !== 0 && day !== 6) count += 1
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return count
}

/**
 * The YYYY-MM months a recap range covers — one for a month period, three for a
 * quarter. The invoice builder works a month at a time, so revenue is summed
 * per month rather than approximated by a rate times a month count.
 */
function monthsInRange(start, end) {
  const months = []
  let year = Number(String(start).slice(0, 4))
  let month = Number(String(start).slice(5, 7))
  const last = String(end).slice(0, 7)
  for (let guard = 0; guard < 24; guard += 1) {
    const key = `${year}-${String(month).padStart(2, '0')}`
    months.push(key)
    if (key >= last) break
    month += 1
    if (month > 12) { month = 1; year += 1 }
  }
  return months
}

/** The YYYY-MM months a recap for `periodType` / `period` covers (the server loads invoices for these). */
export function recapMonths(periodType, period) {
  const { start, end } = periodRange(periodType, period)
  return monthsInRange(start, end)
}

const MONTH_KEY = /^\d{4}-\d{2}$/
/**
 * The firm-calendar month (`YYYY-MM`) of a stored timestamp. A bare
 * `YYYY-MM-DD` is already a local day and is read as written; an instant is
 * converted on the FIRM's calendar, never sliced as UTC (an evening-Eastern
 * instant is the next UTC day, and on the last of a month the next month).
 */
function monthOfStamp(value) {
  if (typeof value !== 'string' || value === '') return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value.slice(0, 7)
  const day = dateOnlyInZone(new Date(value))
  return day ? day.slice(0, 7) : null
}

/**
 * WHICH MONTHS OF A RECAP RANGE THE CLIENT WAS ACTIVE IN (featreq-8dffdff7).
 *
 * "The client started in August, but the aggregate of data pulls as if the
 * client was active all year." A quarter or a year used to multiply every
 * per-month planning figure (estimated hours, estimated cost, plan revenue) by
 * the CALENDAR months of the period, and priced a plan client's fee for every
 * month without a sent invoice - including months before the client existed and
 * months that have not started yet.
 *
 * THE RULE (one place; the manifest states it in words):
 *   - start = the EARLIEST month with evidence of the client: its first time
 *     entry (billable or not), its earliest non-void monthly invoice period
 *     (its own, or a billing master's invoice carrying its lines), its first
 *     recorded reimbursement (by its date), its earliest engagement signing (only when `data.engagements` is loaded - the bulk read
 *     does not carry engagements, so in practice this term is absent and the
 *     client's creation month covers it, because signing creates the client),
 *     and the month the client row was created. `createdAt` ALONE is useless -
 *     every imported client was created on 2026-08-14 while its time goes back
 *     to January - which is why it is one term of a minimum and never the rule.
 *   - end = the current firm-day month: a month that has not started yet never
 *     counts, and the current month counts IN FULL (the monthly view compares a
 *     full month's estimate against a month in progress the same way). An
 *     INACTIVE client is also capped at its last month with evidence (last time
 *     entry, invoice period or reimbursement) - there is no inactive date to read.
 *   - A month WITH evidence is active by definition, so the end is never earlier
 *     than the last evidence month in the range: nothing real is ever dropped,
 *     only empty months before the start or not yet begun.
 *   - No evidence at all -> every month of the range counts (the old behavior).
 *   - A MONTH view only applies the start: one month before the client's first
 *     evidence is "not active"; any other month is unchanged.
 *
 * Months between start and end with no evidence still count - a quiet month is
 * still a month the client was a client.
 *
 * @param {object} args
 * @param {object} args.client
 * @param {Array<object>} [args.timeEntries]  every time entry (filtered here)
 * @param {Array<object>} [args.invoices]     any invoices - filtered to this client's
 *                                            own and to masters' invoices carrying its lines.
 *                                            Full invoices or the store's narrow evidence rows
 *                                            ({ clientId, period, kind, status, sourceClientIds })
 * @param {Array<object>} [args.reimbursements]  recorded reimbursements (by date) - evidence too
 * @param {Array<object>} [args.engagements]
 * @param {string[]} args.rangeMonths         the recap range's YYYY-MM months, in order
 * @param {'month'|'quarter'|'year'} args.periodType
 * @param {string} args.today                 firm-day yyyy-mm-dd
 * @returns {{ activeMonths: string[], clientSince: string|null, lastActiveMonth: string|null,
 *   uncountedMonths: { beforeStart: string[], notYetBegun: string[], afterLastActivity: string[] } }}
 */
export function clientActiveMonths({
  client,
  timeEntries = [],
  invoices = [],
  reimbursements = [],
  engagements = [],
  rangeMonths,
  periodType,
  today,
}) {
  const clientId = client?.id
  const evidence = []
  for (const entry of timeEntries ?? []) {
    if (entry?.clientId !== clientId) continue
    const month = typeof entry.date === 'string' ? entry.date.slice(0, 7) : null
    if (month && MONTH_KEY.test(month)) evidence.push(month)
  }
  // A RECORDED reimbursement is evidence too: a filing fee paid for the client
  // in July means July had something to bill, even with no time logged and a
  // client row created in August (the owner's invoice estimate must not drop
  // that month's row).
  for (const reimbursement of reimbursements ?? []) {
    if (reimbursement?.clientId !== clientId) continue
    const month = typeof reimbursement.date === 'string' ? reimbursement.date.slice(0, 7) : null
    if (month && MONTH_KEY.test(month)) evidence.push(month)
  }
  for (const invoice of invoices ?? []) {
    if (!invoice || invoice.status === 'void') continue
    if ((invoice.kind ?? 'monthly') !== 'monthly') continue
    const own = invoice.clientId === clientId
    // A full stored invoice carries `lineItems`; the store's narrow evidence
    // row (listInvoiceEvidence) carries `sourceClientIds` instead.
    const carried =
      !own &&
      ((Array.isArray(invoice.lineItems) &&
        invoice.lineItems.some((line) => line?.sourceClientId === clientId)) ||
        (Array.isArray(invoice.sourceClientIds) && invoice.sourceClientIds.includes(clientId)))
    if ((own || carried) && MONTH_KEY.test(String(invoice.period ?? ''))) {
      evidence.push(invoice.period)
    }
  }
  const sorted = [...evidence].sort()
  const firstEvidence = sorted[0] ?? null
  const lastEvidence = sorted[sorted.length - 1] ?? null

  const startTerms = [firstEvidence]
  for (const engagement of engagements ?? []) {
    if (engagement?.clientId === clientId) startTerms.push(monthOfStamp(engagement.signedAt))
  }
  startTerms.push(monthOfStamp(client?.createdAt))
  const clientSince = startTerms.filter((m) => m && MONTH_KEY.test(m)).sort()[0] ?? null

  const months = Array.isArray(rangeMonths) ? rangeMonths : []
  const todayMonth = MONTH_KEY.test(String(today ?? '').slice(0, 7))
    ? String(today).slice(0, 7)
    : null
  /**
   * WHY each left-out month was left out, so the page can say it in the
   * right words: a long-standing client's yearly view in November is missing
   * December because December has not begun, not because the client was idle.
   */
  const uncounted = (active) => {
    const reasons = { beforeStart: [], notYetBegun: [], afterLastActivity: [] }
    for (const month of months) {
      if (active.includes(month)) continue
      if (clientSince !== null && month < clientSince) reasons.beforeStart.push(month)
      else if (todayMonth !== null && month > todayMonth) reasons.notYetBegun.push(month)
      else reasons.afterLastActivity.push(month)
    }
    return reasons
  }
  if (clientSince === null) {
    return {
      activeMonths: [...months],
      clientSince: null,
      lastActiveMonth: lastEvidence,
      uncountedMonths: uncounted(months),
    }
  }
  if (periodType === 'month') {
    const active = months.filter((month) => month >= clientSince)
    return {
      activeMonths: active,
      clientSince,
      lastActiveMonth: lastEvidence,
      uncountedMonths: uncounted(active),
    }
  }
  let end = todayMonth ?? months[months.length - 1] ?? ''
  if ((client?.lifecycleStage ?? 'active') === 'inactive' && lastEvidence) end = lastEvidence
  if (lastEvidence && lastEvidence > end) end = lastEvidence
  const active = months.filter((month) => month >= clientSince && month <= end)
  return {
    activeMonths: active,
    clientSince,
    lastActiveMonth: lastEvidence,
    uncountedMonths: uncounted(active),
  }
}

/**
 * Sum figures that are allowed to be MISSING.
 *
 * `null` means "there is nothing to state" — no estimate was set, no rate was
 * resolved — and it is not zero. A roll-up of four companies where three have
 * estimates should report those three rather than black the panel out (the same
 * call this file already makes for a cost rate nobody set), so nulls are
 * skipped and the answer is null only when every contributor was null. Which
 * subs came up short is reported alongside, so the shortfall is stated rather
 * than hidden — exactly what `unestimatedRoles` does one level down.
 */
const sumPresent = (values, add) => {
  const present = values.filter(isNumber)
  return present.length === 0 ? null : add(present)
}
const sumMoney = (values) => sumPresent(values, (v) => round2(v.reduce((s, n) => s + n, 0)))
const sumHours = (values) => sumPresent(values, sumDisplayHours)

/**
 * The BILLING MASTER's recap: its subs' recaps added up.
 *
 * KLC's master row holds no time, no checklists and no estimates of its own —
 * "no data entered or collected but shows data for the 4 combined", in
 * Brittany's words. So there is nothing here to compute FROM. Every figure
 * below is the sum of figures `buildClientRecap` already produced for the subs,
 * which is the ONE MONEY CALCULATOR RULE applied at this level: the roll-up
 * adds, it never re-derives from rows. Re-pricing the subs' entries here would
 * be a second implementation of the firm's cost arithmetic, and the whole point
 * of the rule is that there is only one.
 *
 * Per-sub recaps are untouched. The page shows each sub, then this.
 *
 * @param {object} args
 * @param {object} args.master        the billing-master client row
 * @param {Array<object>} [args.subRecaps]  each sub's `buildClientRecap` result,
 *   all for the SAME period, in the order they should read
 * @returns {object|null} null when there are no subs — a master with none is
 *   misconfigured, and the caller says so rather than printing a page of zeros
 */
export function buildMasterRecap({ master, subRecaps = [] }) {
  const subs = (Array.isArray(subRecaps) ? subRecaps : []).filter(Boolean)
  if (!master || subs.length === 0) return null

  const first = subs[0]
  const subLabel = (sub) => sub.client?.name ?? sub.client?.id ?? ''
  // ACTIVE MONTHS PER COMPANY (featreq-8dffdff7). Each sub's estimates are
  // already scaled by its OWN active months, so the roll-up adds them as they
  // stand. The master's own count is the widest of them (the months at least
  // one company was active), and the page says estimates are scaled per company.
  const subMonths = (sub) => (isNumber(sub.monthsInPeriod) ? sub.monthsInPeriod : 0)
  const masterMonthsInPeriod = Math.max(0, ...subs.map(subMonths))
  const calendarMonthsInPeriod = first.calendarMonthsInPeriod ?? first.monthsInPeriod
  const masterActiveMonths = [
    ...new Set(subs.flatMap((sub) => sub.activeMonths ?? [])),
  ].sort()
  const subSinces = subs.map((sub) => sub.clientSince).filter((m) => typeof m === 'string').sort()
  /** True when every company counted the same months - one wording fits all. */
  const activeMonthsUniform = subs.every(
    (sub) => (sub.activeMonths ?? []).join(',') === (first.activeMonths ?? []).join(','),
  )

  // ---- Time & hours ----
  //
  // byStaff merges by PERSON: one bookkeeper working three of the four
  // companies is one person on the master's list, with her hours added. Hours
  // are added as whole hundredths (`sumDisplayHours`), so the master's total is
  // literally the rows added up — the same contract the per-client table has.
  const staffByName = new Map()
  for (const recap of subs) {
    for (const row of recap.time?.byStaff ?? []) {
      const existing = staffByName.get(row.name)
      if (existing) {
        existing.hours.push(row.hours)
        existing.billableHours.push(row.billableHours)
      } else {
        staffByName.set(row.name, {
          name: row.name,
          tier: row.tier,
          hours: [row.hours],
          billableHours: [row.billableHours],
        })
      }
    }
  }
  const byStaff = [...staffByName.values()]
    .map((row) => ({
      name: row.name,
      tier: row.tier,
      hours: sumDisplayHours(row.hours),
      billableHours: sumDisplayHours(row.billableHours),
    }))
    .sort((a, b) => tierRank(a.tier) - tierRank(b.tier) || a.name.localeCompare(b.name))

  // byRole merges by TIER, which is the grain an estimate is set at. A tier no
  // sub reports simply does not appear.
  const roleByTier = new Map()
  for (const recap of subs) {
    for (const row of recap.time?.byRole ?? []) {
      if (!roleByTier.has(row.tier)) {
        roleByTier.set(row.tier, { tier: row.tier, people: [], estimated: [], actual: [] })
      }
      const merged = roleByTier.get(row.tier)
      for (const person of row.people ?? []) {
        if (!merged.people.includes(person)) merged.people.push(person)
      }
      merged.estimated.push(row.estimatedHours)
      merged.actual.push(row.actualHours)
    }
  }
  const byRole = [...roleByTier.values()]
    .sort((a, b) => tierRank(a.tier) - tierRank(b.tier))
    .map((row) => {
      const estimatedHours = sumHours(row.estimated)
      const actualHours = sumHours(row.actual) ?? 0
      const deltaHours =
        estimatedHours === null ? null : sumDisplayHours([actualHours, -estimatedHours])
      return {
        tier: row.tier,
        people: row.people.sort((a, b) => a.localeCompare(b)),
        estimatedHours,
        actualHours,
        deltaHours,
        direction: varianceDirection(deltaHours),
      }
    })
  const roleEstimatedTotal = sumHours(byRole.map((row) => row.estimatedHours))
  const roleActualTotal = sumDisplayHours(byRole.map((row) => row.actualHours))
  const roleDeltaTotal =
    roleEstimatedTotal === null ? null : sumDisplayHours([roleActualTotal, -roleEstimatedTotal])
  const roleTotals = {
    estimatedHours: roleEstimatedTotal,
    actualHours: roleActualTotal,
    deltaHours: roleDeltaTotal,
    direction: varianceDirection(roleDeltaTotal),
  }

  // Financials roll up only when EVERY sub carried them. A staff payload that
  // silently reported three companies' money because the fourth was redacted
  // would be a worse leak than the one the redaction exists to prevent.
  const includeFinancials = subs.every((sub) => sub.includeFinancials)
  const estimatesVisible = subs.every((sub) => sub.time?.estimatesVisible)

  const totalHours = sumDisplayHours(subs.map((sub) => sub.time?.totalHours))
  const priorHours = sumDisplayHours(subs.map((sub) => sub.time?.priorHours))

  const dueThisPeriod = subs
    .flatMap((sub) =>
      (sub.tasks?.dueThisPeriod ?? []).map((task) => ({ ...task, client: subLabel(sub) })),
    )
    .sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0))

  const recap = {
    client: { id: master.id, name: master.name, billingMode: master.billingMode ?? null },
    /** What tells the page this is the roll-up and not a fifth company. */
    isBillingMaster: true,
    /** The subs behind every figure, in order — the page lists them, then this. */
    subs: subs.map((sub) => ({
      id: sub.client?.id ?? null,
      name: subLabel(sub),
      // Each company's own active months, so the page can say who counted what.
      monthsInPeriod: sub.monthsInPeriod ?? null,
      activeMonths: sub.activeMonths ?? [],
      clientSince: sub.clientSince ?? null,
    })),
    periodType: first.periodType,
    period: first.period,
    periodLabel: first.periodLabel,
    range: first.range,
    /** The widest of the companies' active-month counts (each scaled its own). */
    monthsInPeriod: masterMonthsInPeriod,
    calendarMonthsInPeriod,
    /** Months at least one company was active in. */
    activeMonths: masterActiveMonths,
    activeInPeriod: masterActiveMonths.length > 0,
    /** The earliest company's first month on record. */
    clientSince: subSinces[0] ?? null,
    /** False when the companies counted different months - captions say "per company". */
    activeMonthsUniform,
    /** The period lies after the current month for every company (all share one range). */
    periodNotStarted: subs.every((sub) => sub.periodNotStarted === true),
    includeFinancials,
    time: {
      totalHours,
      billableHours: sumDisplayHours(subs.map((sub) => sub.time?.billableHours)),
      adminHours: sumDisplayHours(subs.map((sub) => sub.time?.adminHours)),
      priorHours,
      deltaHours: sumDisplayHours([totalHours, -priorHours]),
      byStaff,
      byRole,
      roleTotals,
      estimatesVisible,
      hasEstimate: estimatesVisible && byRole.some((row) => row.estimatedHours !== null),
      unestimatedRoles: estimatesVisible
        ? byRole
            .filter((row) => row.estimatedHours === null && row.actualHours > 0)
            .map((row) => row.tier)
        : [],
      whereToSetEstimates: WHERE_TO_SET_ESTIMATES,
    },
    tasks: {
      dueThisPeriod,
      dueCount: dueThisPeriod.length,
      completedCount: dueThisPeriod.filter((task) => task.done).length,
      overdueCount: dueThisPeriod.filter((task) => task.overdue).length,
      openCount: dueThisPeriod.filter((task) => !task.done).length,
    },
    /**
     * NOT rolled up. Sales tax is a filing per company with its own status and
     * its own due date; four of them do not add into one, and there is no
     * honest single status to print. The per-sub recaps carry theirs.
     */
    salesTax: null,
    billing: null,
    profitability: null,
    estimates: null,
    /**
     * NOT rolled up in v1. A projection carries a BASIS — actual, hourly,
     * plan, too_early — and four subs can be on four different ones, so a
     * summed amount would need a method sentence describing a mixture. The
     * master's real projected invoice is a question worth answering properly
     * rather than approximating here.
     */
    projection: null,
  }

  if (!includeFinancials) return recap

  if (subs.every((sub) => sub.employeeReview)) {
    const review = subs.map((sub) => sub.employeeReview)
    recap.employeeReview = {
      minutes: review.reduce((sum, row) => sum + row.minutes, 0),
      knownCost: round2(review.reduce((sum, row) => sum + row.knownCost, 0)),
      unratedMinutes: review.reduce((sum, row) => sum + row.unratedMinutes, 0),
      count: review.reduce((sum, row) => sum + row.count, 0),
    }
  }
  // ---- Billing (owner only) ----
  //
  // A master has no billing machinery of its own — no mode, no rate — so those
  // fields are null rather than a copy of some sub's.
  recap.billing = {
    billingMode: null,
    hourlyRate: null,
    monthlyRate: null,
    monthsInPeriod: masterMonthsInPeriod,
    planNames: [
      ...new Set(subs.flatMap((sub) => sub.billing?.planNames ?? [])),
    ],
    revenue: sumMoney(subs.map((sub) => sub.billing?.revenue)) ?? 0,
    // Tagged with the company, because "Filing fee — $50" four times over says
    // nothing on a combined page.
    reimbursements: subs.flatMap((sub) =>
      (sub.billing?.reimbursements ?? []).map((item) => ({ ...item, client: subLabel(sub) })),
    ),
    reimbursementTotal: sumMoney(subs.map((sub) => sub.billing?.reimbursementTotal)) ?? 0,
  }

  // ---- Profitability (owner only) ----
  const rolledLaborCost = sumMoney(subs.map((sub) => sub.profitability?.laborCost)) ?? 0
  recap.profitability = {
    // The one ratio here, taken from the two ROLLED-UP figures rather than from
    // anybody's rows — the same formula a sub uses, over summed inputs.
    realizedRate: totalHours > 0 ? round2(recap.billing.revenue / totalHours) : null,
    laborCost: rolledLaborCost,
    margin: sumMoney(subs.map((sub) => sub.profitability?.margin)) ?? 0,
  }

  // ---- Estimated vs. actual (owner only) ----
  const costByTier = new Map()
  for (const sub of subs) {
    for (const row of sub.estimates?.byTier ?? []) {
      if (!costByTier.has(row.tier)) {
        costByTier.set(row.tier, { estimated: [], actual: [], serviceValue: [] })
      }
      costByTier.get(row.tier).estimated.push(row.estimatedCost)
      costByTier.get(row.tier).actual.push(row.actualCost)
      costByTier.get(row.tier).serviceValue.push(row.serviceValue)
    }
  }
  const byTier = byRole.map((row) => {
    const costs = costByTier.get(row.tier) ?? { estimated: [], actual: [], serviceValue: [] }
    return {
      ...row,
      // A RATE cannot be rolled up: averaging four companies' resolved rates
      // would invent a fifth number nobody pays. The costs beside it are real
      // sums; the rate that produced them is a per-company fact.
      costRate: null,
      costRateBasis: null,
      costRatePeopleCount: 0,
      estimatedCost: sumMoney(costs.estimated),
      actualCost: sumMoney(costs.actual) ?? 0,
      // Real sums too: each company's hours at its own rates, added.
      serviceValue: sumMoney(costs.serviceValue) ?? 0,
    }
  }).map((row) => {
    // Same derivation as a sub's rows: subtraction of two already-summed
    // figures, not a re-computation from anybody's entries.
    const costDelta =
      row.estimatedCost === null ? null : round2(row.actualCost - row.estimatedCost)
    return { ...row, costDelta, costDirection: varianceDirection(costDelta) }
  })

  const estimatedRevenue = sumMoney(subs.map((sub) => sub.estimates?.profit?.estimatedRevenue))
  const estimatedCost = sumMoney(subs.map((sub) => sub.estimates?.profit?.estimatedCost))
  const estimatedProfit = sumMoney(subs.map((sub) => sub.estimates?.profit?.estimatedProfit))
  const actualProfit = recap.profitability.margin
  const profitDelta =
    estimatedProfit === null ? null : round2(actualProfit - estimatedProfit)

  const masterCostDelta =
    estimatedCost === null ? null : round2(recap.profitability.laborCost - estimatedCost)
  const masterRevenueDelta =
    estimatedRevenue === null ? null : round2(recap.billing.revenue - estimatedRevenue)
  // Service value rolls up like revenue does: the subs' figures added, then
  // compared with the combined invoice revenue.
  const masterServiceValue = sumMoney(subs.map((sub) => sub.estimates?.profit?.serviceValue)) ?? 0
  const masterServiceValueDelta = round2(masterServiceValue - recap.billing.revenue)

  recap.estimates = {
    hasEstimate: subs.some((sub) => sub.estimates?.hasEstimate),
    monthsInPeriod: masterMonthsInPeriod,
    whereToSet: WHERE_TO_SET_ESTIMATES,
    /** Subs with nothing planned — why the roll-up's estimate can run short. */
    unestimatedSubs: subs.filter((sub) => !sub.estimates?.hasEstimate).map(subLabel),
    byTier,
    cost: {
      estimated: estimatedCost,
      actual: recap.profitability.laborCost,
      delta: masterCostDelta,
      direction: varianceDirection(masterCostDelta),
    },
    hours: {
      estimated: roleTotals.estimatedHours,
      actual: roleTotals.actualHours,
      delta: roleTotals.deltaHours,
      direction: roleTotals.direction,
    },
    profit: {
      estimatedRevenue,
      estimatedCost,
      estimatedProfit,
      actualRevenue: recap.billing.revenue,
      actualCost: recap.profitability.laborCost,
      actualProfit,
      delta: profitDelta,
      direction: varianceDirection(profitDelta),
      revenueDelta: masterRevenueDelta,
      revenueDirection: varianceDirection(masterRevenueDelta),
      serviceValue: masterServiceValue,
      serviceValueDelta: masterServiceValueDelta,
      serviceValueDirection: varianceDirection(masterServiceValueDelta),
    },
  }

  return recap
}

/**
 * @param {object} data   appDataStore.read() snapshot
 * @param {object} opts
 * @param {string} opts.clientId
 * @param {'month'|'quarter'|'year'} opts.periodType
 * @param {string} opts.period         e.g. "2026-08", "2026-Q3" or "2026"
 * @param {string} opts.today          yyyy-mm-dd
 * @param {boolean} opts.includeFinancials
 * @param {Array} [opts.billRateVersions]  dated bill rates (lib/rate-history.js)
 * @param {Array} [opts.costRateVersions]  dated cost rates
 * @param {Array} [opts.invoices]  this client's stored invoices for the months in range (owner only);
 *                                 a SENT monthly one stands in for that month's live Invoice figure
 * @param {Array} [opts.activityInvoices]  invoices of ANY period, used only as evidence of
 *                                 when the client started (clientActiveMonths); never priced
 * @param {object|null} [opts.salesTaxRecord]
 */
export function buildClientRecap(workspace, opts) {
  const timeEntries = workspace.timeEntries ?? []
  // Offboarding removes people from the active roster, not from historical work.
  // Only owner recaps may resolve former staff. Active rows win duplicate IDs
  // in the report's lookup maps. Client assignments still drive planned rates.
  const data = {
    ...workspace,
    employees: opts.includeFinancials
      ? [...(workspace.inactiveEmployees ?? []), ...(workspace.employees ?? [])]
      : workspace.employees,
    timeEntries: timeEntries.filter((entry) => !isEmployeeReview(entry)),
  }
  const {
    clientId,
    periodType,
    period,
    today,
    includeFinancials,
    billRateVersions = [],
    costRateVersions = [],
    salesTaxRecord = null,
    invoices = [],
    activityInvoices = [],
  } = opts
  const currentClient = (data.clients ?? []).find((c) => c.id === clientId)
  if (!currentClient) return null
  const history = includeFinancials
    ? (data.clientBillingHistory ?? []).filter((row) => row.clientId === clientId)
    : []
  const atMonth = (month) => billingAsOf(currentClient, history, month)

  const { start, end } = periodRange(periodType, period)
  const prior = previousPeriod(periodType, period)
  const priorRange = periodRange(periodType, prior)
  // 1 / 3 / 12 — the CALENDAR months of the period. Owned by lib/periods.js so
  // the picker, the range and the estimate scaling can never disagree about
  // what a year is.
  const calendarMonthsInPeriod = monthsInPeriodType(periodType)
  const rangeMonths = monthsInRange(start, end)
  // The months the client was ACTIVE (featreq-8dffdff7) - see
  // clientActiveMonths for the rule. THIS count, not the calendar one, is what
  // turns the client's per-MONTH planning figures into this period's figure:
  // estimated hours, estimated cost, plan revenue and the invoice tile's months.
  // Actual hours, labor cost and service value come from the entries
  // themselves and need no scaling (a month before the start has none).
  const { activeMonths, clientSince, uncountedMonths } = clientActiveMonths({
    client: currentClient,
    timeEntries: data.timeEntries ?? [],
    reimbursements: data.reimbursements ?? [],
    // Every invoice the caller loaded for evidence (any period), plus the
    // range's own - so a recap called with only the range still counts them.
    invoices: [...activityInvoices, ...invoices],
    engagements: data.engagements ?? [],
    rangeMonths,
    periodType,
    today,
  })
  const client = atMonth(activeMonths[0] ?? rangeMonths[0])
  const mixedMode = activeMonths.some((month) => atMonth(month).billingMode !== client.billingMode)
  const recapMode = mixedMode ? 'mixed' : client.billingMode
  const activeMonthSet = new Set(activeMonths)
  const monthsInPeriod = activeMonths.length
  /**
   * NO ACTIVE MONTH -> NOTHING IS PLANNED. Estimates, expected revenue and
   * estimated cost are NULL, not zero, so no surface prints a variance against
   * a zero nobody planned, and the month-shaped projection is withheld too.
   */
  const activeInPeriod = activeMonths.length > 0
  // The whole period lies after the current firm month (the "next" arrow into
  // Q1 2027): it has not started yet, which is not the same as the client
  // being inactive, and the page says so in those words.
  const periodNotStarted =
    typeof today === 'string' && today.length >= 7 && String(start).slice(0, 7) > today.slice(0, 7)
  const employeeName = new Map((data.employees ?? []).map((e) => [e.id, e.name]))
  const employeeRole = new Map((data.employees ?? []).map((e) => [e.id, e.role]))

  // ---- Time & hours ----
  const entries = (data.timeEntries ?? []).filter(
    (e) => e.clientId === clientId && inRange(e.date, start, end),
  )
  const totalHours = entries.reduce((sum, e) => sum + hoursOf(e), 0)
  const billableHours = entries.reduce((sum, e) => sum + (e.billable ? hoursOf(e) : 0), 0)
  const adminHours = entries.reduce((sum, e) => sum + (e.isAdministrative ? hoursOf(e) : 0), 0)
  const priorHours = (data.timeEntries ?? [])
    .filter((e) => e.clientId === clientId && inRange(e.date, priorRange.start, priorRange.end))
    .reduce((sum, e) => sum + hoursOf(e), 0)

  const byStaffMap = new Map()
  for (const e of entries) {
    const b = byStaffMap.get(e.employeeId) || {
      name: employeeName.get(e.employeeId) || e.employeeId,
      tier: recapStaffTier(employeeRole.get(e.employeeId)),
      hours: 0,
      billableHours: 0,
    }
    b.hours += hoursOf(e)
    if (e.billable) b.billableHours += hoursOf(e)
    byStaffMap.set(e.employeeId, b)
  }
  /**
   * FIXED order: CFO tier, then Accountant, then Bookkeeper, then anything
   * unmapped — and by name inside a tier. It used to sort by hours descending,
   * which reshuffled the list every single month as workload moved around, and
   * that churn is exactly what the owner asked us to stop. Name is a stable tie
   * break (locale compare so it matches how the names read on screen), so two
   * different months of data produce the same sequence of people.
   */
  const byStaff = [...byStaffMap.values()]
    .map((b) => ({
      name: b.name,
      tier: b.tier,
      hours: hours2(b.hours),
      billableHours: hours2(b.billableHours),
    }))
    .sort((a, b) => tierRank(a.tier) - tierRank(b.tier) || a.name.localeCompare(b.name))

  // ---- Time & hours: ESTIMATE | ACTUAL | OVER/UNDER, per role ----
  //
  // The shape the firm owner drew over the printed recap: one row per role,
  // named by the people who fill it, with the plan beside the reality. It
  // replaced four stat tiles (total / billable / administrative / vs. prior)
  // that told her nothing she could act on.
  //
  // Rows are per ROLE and not per person because that is the grain an estimate
  // is set at — the client says "10 Bookkeeper hours", never "10 hours of
  // Lisa". Her markup writes a person's name on each row, and in practice a
  // role IS one person; when it is more than one, the row names all of them
  // rather than splitting a role estimate between people on a guess.
  //
  // HOW IT RECONCILES, which is the whole contract:
  //   - actual  = the SUM OF THE DISPLAYED byStaff ROWS in the role, added in
  //     whole hundredths (`sumDisplayHours`), so the role's actual is literally
  //     the people under it added up, and the Total is the roles added up —
  //     and equals `time.totalHours` by construction.
  //   - estimate = the per-month field × the months the client was ACTIVE in
  //     the period (featreq-8dffdff7; clientActiveMonths), at 2dp.
  //   - over/under = displayed actual − displayed estimate, so every row
  //     subtracts by hand. Because all three are exact hundredths, the Total's
  //     over/under is the sum of the rows' over/unders EXACTLY whenever every
  //     row has an estimate.
  // A role with NO estimate shows an em dash rather than a variance against a
  // zero nobody typed; its actual hours still count toward the Total, so the
  // Total's over/under can exceed the sum of the row variances. That is the
  // truthful answer — unplanned work is still over plan — and the page says so
  // in words when it happens.
  const staffByTier = new Map()
  for (const row of byStaff) {
    if (!staffByTier.has(row.tier)) staffByTier.set(row.tier, [])
    staffByTier.get(row.tier).push(row)
  }
  const byRole = []
  for (const tier of [...ESTIMATE_TIERS, 'Other']) {
    const field = RECAP_TIER_ESTIMATE_FIELD[tier]
    // Not active in the period: nothing was planned for it, so no role carries
    // an estimate (and a role nobody worked drops out of the table).
    const perMonth = activeInPeriod && field && isNumber(client[field]) ? client[field] : null
    const people = staffByTier.get(tier) ?? []
    // 'Other' has no estimate field, so it only appears when someone actually
    // logged time in it — never as an empty row. Same for an estimable role
    // that is neither estimated nor worked.
    if (perMonth === null && people.length === 0) continue
    const estimatedHours = perMonth === null ? null : round2(perMonth * monthsInPeriod)
    const actualHours = sumDisplayHours(people.map((p) => p.hours))
    const deltaHours =
      estimatedHours === null ? null : sumDisplayHours([actualHours, -estimatedHours])
    byRole.push({
      tier,
      people: people.map((p) => p.name),
      estimatedHours,
      actualHours,
      deltaHours,
      direction: varianceDirection(deltaHours),
    })
  }
  const hasEstimate = byRole.some((row) => row.estimatedHours !== null)
  const roleEstimatedTotal = hasEstimate
    ? sumDisplayHours(byRole.map((row) => row.estimatedHours))
    : null
  const roleActualTotal = sumDisplayHours(byRole.map((row) => row.actualHours))
  const roleDeltaTotal =
    roleEstimatedTotal === null ? null : sumDisplayHours([roleActualTotal, -roleEstimatedTotal])
  const roleTotals = {
    estimatedHours: roleEstimatedTotal,
    actualHours: roleActualTotal,
    deltaHours: roleDeltaTotal,
    direction: varianceDirection(roleDeltaTotal),
  }
  /** Roles carrying real hours against no plan — why the Total can out-run the rows. */
  const unestimatedRoles = byRole
    .filter((row) => row.estimatedHours === null && row.actualHours > 0)
    .map((row) => row.tier)

  /**
   * THE ESTIMATE SIDE IS OWNER-ONLY; the actual side is not.
   *
   * How many hours the firm planned to spend on a client is planning data — it
   * is set on the Client page, which staff do not manage — and it is the same
   * call the Board makes about what a staff member is scoped to see. Hours
   * WORKED are operational and stay visible to everyone, so a staff payload
   * gets the same table with the estimate and over/under columns em-dashed.
   *
   * Redacted rather than differently-computed: the rows, their order and their
   * actual hours are identical either way, so the two payloads can never
   * disagree about how much time a role took. A role that was estimated but
   * never worked has nothing left to say once its estimate is gone, so it drops
   * out of a staff payload — it carries 0.00 actual hours and therefore cannot
   * move any total.
   */
  const estimatesVisible = Boolean(includeFinancials)
  const publicRoleRows = estimatesVisible
    ? byRole
    : byRole
        .filter((row) => row.people.length > 0)
        .map((row) => ({ ...row, estimatedHours: null, deltaHours: null, direction: null }))
  const publicRoleTotals = estimatesVisible
    ? roleTotals
    : { ...roleTotals, estimatedHours: null, deltaHours: null, direction: null }

  // ---- Tasks & workflow ----
  const clientChecklists = (data.checklists ?? []).filter(
    (c) => c.clientId === clientId && !c.deletedAt,
  )
  const isComplete = (c) => (c.items ?? []).length > 0 && (c.items ?? []).every((i) => i.done)
  const dueThisPeriod = clientChecklists
    .filter((c) => inRange(c.dueDate, start, end))
    .map((c) => ({
      title: c.title || 'Untitled task',
      dueDate: c.dueDate,
      assignee: employeeName.get(c.assigneeId) || null,
      done: isComplete(c),
      overdue: !isComplete(c) && typeof c.dueDate === 'string' && c.dueDate < today,
    }))
    .sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0))
  const tasks = {
    dueThisPeriod,
    dueCount: dueThisPeriod.length,
    completedCount: dueThisPeriod.filter((t) => t.done).length,
    overdueCount: dueThisPeriod.filter((t) => t.overdue).length,
    openCount: dueThisPeriod.filter((t) => !t.done).length,
  }

  // ---- Sales tax: filing task status (everyone) ----
  //
  // MONTH-SHAPED, and only coherently answered for a month or a quarter. This
  // picks the LATEST tax task in the range and reports that one task's status,
  // which is a fair summary of one filing period and a poor one of twelve: a
  // yearly recap can have a dozen filings behind this single "done". Nothing
  // renders `salesTax` today; anyone who adds a panel for it should either
  // scope it to month/quarter or report the filings as a list. The sales-tax
  // FIGURES have the same shape problem and the PUT route refuses a yearly
  // period outright (server.js).
  const taxTask = clientChecklists
    .filter(
      (c) => /sales\s*tax/i.test(c.title || '') && inRange(c.dueDate, start, end),
    )
    .sort((a, b) => (a.dueDate < b.dueDate ? 1 : -1))[0]
  let taxStatus = 'not_started'
  if (taxTask) {
    taxStatus = isComplete(taxTask) ? 'done' : taxTask.dueDate < today ? 'overdue' : 'open'
  }
  const salesTax = {
    status: taxStatus,
    taskTitle: taxTask?.title ?? null,
    dueDate: taxTask?.dueDate ?? null,
    // Recorded dollar figures are financial — owner only.
    figures: includeFinancials
      ? {
          taxableSales: salesTaxRecord?.taxableSales ?? null,
          taxCollected: salesTaxRecord?.taxCollected ?? null,
          taxOwed: salesTaxRecord?.taxOwed ?? null,
          notes: salesTaxRecord?.notes ?? '',
          updatedAt: salesTaxRecord?.updatedAt ?? null,
        }
      : null,
  }

  const recap = {
    client: { id: client.id, name: client.name, billingMode: recapMode },
    periodType,
    period,
    periodLabel: periodLabel(periodType, period),
    range: { start, end },
    /**
     * What a per-month estimate is multiplied by for this period: the months
     * the client was ACTIVE in it (featreq-8dffdff7), at most 1 / 3 / 12.
     */
    monthsInPeriod,
    /** 1 / 3 / 12 — the period's calendar months, whatever the client did. */
    calendarMonthsInPeriod,
    /** The YYYY-MM months counted, in order (empty = not active in this period). */
    activeMonths,
    /** False when no month of the period counts (before the start, or not yet begun). */
    activeInPeriod: activeMonths.length > 0,
    /** The client's first month on record (YYYY-MM), or null with no evidence at all. */
    clientSince,
    /** The whole period lies after the current month - "hasn't started yet", not inactive. */
    periodNotStarted,
    /** The range's left-out months, by reason: before the start, not yet begun, after an inactive client's last activity. */
    uncountedMonths,
    includeFinancials: Boolean(includeFinancials),
    // Two decimals, not one: every hours figure the app reports is x.xx.
    //
    // Total and Billable are the SUM OF THE byStaff ROWS, not the rounding of
    // the raw seconds behind them — the two differ, and the one that has to be
    // right is the one she gets by adding the list. `deltaHours` subtracts the
    // two DISPLAYED figures for the same reason. adminHours has no row list of
    // its own, so it stays a straight rounding.
    //
    // billableHours, adminHours, priorHours and deltaHours are KEPT FOR API
    // CONSUMERS (the AI assistant reads this payload) but are no longer
    // rendered: the four stat tiles that printed them were replaced by the role
    // table below. Same for `profitability.realizedRate`. Do not delete them
    // just because `src/` has no reader — and do not assume a page shows them.
    time: {
      totalHours: sumDisplayHours(byStaff.map((s) => s.hours)),
      billableHours: sumDisplayHours(byStaff.map((s) => s.billableHours)),
      adminHours: hours2(adminHours),
      priorHours: hours2(priorHours),
      deltaHours: sumDisplayHours([
        sumDisplayHours(byStaff.map((s) => s.hours)),
        -hours2(priorHours),
      ]),
      byStaff,
      // The estimate/actual/over-under table the page now leads with. The
      // ACTUAL column is operational and goes to everyone; the estimate and
      // over/under columns are planning data and are em-dashed for staff.
      byRole: publicRoleRows,
      roleTotals: publicRoleTotals,
      /** False for staff: the estimate columns are dashes, not "none are set". */
      estimatesVisible,
      hasEstimate: estimatesVisible && hasEstimate,
      unestimatedRoles: estimatesVisible ? unestimatedRoles : [],
      whereToSetEstimates: WHERE_TO_SET_ESTIMATES,
    },
    tasks,
    salesTax,
    billing: null,
    profitability: null,
    // Estimated-vs-actual and the projected invoice are cost/profit surfaces,
    // so they are owner-only exactly like billing and profitability: absent
    // from a staff payload, not merely hidden by the page.
    estimates: null,
    projection: null,
  }

  if (!includeFinancials) return recap

  // ---- Billing (owner only) ----
  const isHourly = client.billingMode === 'hourly'
  const monthlyRate = typeof client.monthlyRate === 'number' ? client.monthlyRate : 0
  /**
   * Revenue comes from the SAME builder that produces the actual invoice, one
   * month at a time (a recap period may be a quarter), summing only the service
   * lines — reimbursements are reported separately below and would double-count.
   *
   * This used to be `billableHours * client.hourlyRate`, the legacy per-client
   * rate. Invoices have billed each employee's own rate since 2026-06, so on
   * July 2026 production data the two disagreed for 16 of 19 hourly clients, in
   * both directions. Profit is measured against this number, so for a MONTHLY
   * recap it is the invoice's number.
   *
   * OVER A QUARTER OR A YEAR EACH MONTH IS PRICED AT THE PIN THAT APPLIED IN
   * IT. `hourly_rate_history` records every time the owner moved this client
   * to current rates, so a client moved in March has January and February
   * priced at the old rates and this figure reconciles against the invoices
   * actually issued. That is the guarantee the rate history exists for; the
   * "today's rates" caption it replaces is gone from the page for hourly
   * clients. A MONTHLY recap is, as before, the invoice's number.
   *
   * Ad hoc lines count as service revenue at their DEFAULT — "invoice it" —
   * because this is built from live time data, not from the stored invoice, so
   * it cannot see a courtesy or omit the owner set on a particular draft. That
   * is the same thing it already does with any hand-edited line: this is what
   * the work is worth, not a copy of what was billed.
   *
   * RETAINERS ARE ABSENT FROM THIS NUMBER, and that is correct rather than an
   * oversight. A retainer invoice is money held on account, not service revenue
   * in the month it is paid; it is recognized through the monthly invoices it
   * later offsets, and those months are already counted here in full. The
   * exclusion needs no code because this reads live time data rather than stored
   * invoices: a retainer invoice has no time behind it, and a `retainer_credit`
   * line exists only on a stored invoice. Crediting the final invoice therefore
   * does not dent the revenue the recap reports for that month — the work was
   * still worth what it was worth.
   */
  //
  // ONLY THE ACTIVE MONTHS ARE PRICED (featreq-8dffdff7). A plan client's fee
  // is a line for every month the builder is asked about, so asking about the
  // months before the client started - or a December that has not begun -
  // billed it for months it never had. A month outside the active set
  // contributes nothing here and is left out of the Invoice tile's months. It
  // can hold no time and no invoice (both are evidence that make a month
  // active), so for an hourly client nothing changes.
  const countedMonths = rangeMonths.filter((month) => activeMonthSet.has(month))
  const liveRevenueByMonth = countedMonths.map((month) => {
    const client = atMonth(month)
    const built = buildInvoiceLines({
      client,
      entries: data.timeEntries ?? [],
      plans: data.plans ?? [],
      billingPeriod: month,
      employees: data.employees ?? [],
      defaultHourlyRate: Number(client.hourlyRate) || 0,
      billRateVersions,
      // THE PIN AS IT STOOD IN THAT MONTH, not today's. This one argument is
      // what turns a restatement into a reconciliation.
      ratePeriod: ratePeriodAsOf(client, month),
    })
    return built.lines
      .filter((line) => line.kind === 'plan' || line.kind === 'hourly' || line.kind === 'adhoc')
      // Rounded PER LINE, exactly as the draft generator does before the
      // amounts become an invoice — so it rounds where the invoice rounds.
      // One aggregated line hid the difference; ad hoc puts one line on the
      // invoice per piece of work, so the drift would grow with every one.
      .reduce((lineSum, line) => lineSum + round2(line.amount), 0)
  })
  const revenue = round2(liveRevenueByMonth.reduce((sum, month) => sum + month, 0))

  /**
   * THE INVOICE TILE (featreq-50a059cd). `revenue` above is rebuilt from live
   * time data every time and stays what Profitability measures against. The
   * Billing tile's Invoice figure is the live number only until the month's
   * invoice has GONE OUT; then it is what was actually billed: that invoice's
   * accounting total (total minus reimbursed expenses, prepayments and credit
   * applied - lib/invoice-recap.js, the same split the staff recap prints).
   *
   * Sent means sent / processing / paid (a past-due invoice is still Sent: past
   * due is derived); a draft, a reviewed invoice, a void and a retainer do not
   * count (buildInvoiceRecap's own rule). A card fee line (added by the payment
   * webhook) is a pass-through, not service revenue, so it is taken out: the
   * tile must not change between Sent and Paid. A sub billed on its master's
   * invoice has no invoice of its own and stays live, with a caption naming the
   * master's invoice.
   */
  const sentMonths = []
  const billedOnMonths = []
  const masterId = client.billToClientId || null
  const invoiceByMonth = countedMonths.map((month, index) => {
    const monthInvoices = invoices.filter((inv) => inv?.period === month)
    const rows = buildInvoiceRecap({
      invoices: monthInvoices.filter((inv) => inv.clientId === clientId),
      clients: data.clients ?? [],
      visibleClientIds: new Set([clientId]),
    })
    if (rows.length === 0) {
      if (masterId) {
        const masterRows = buildInvoiceRecap({
          invoices: monthInvoices.filter(
            (inv) =>
              inv.clientId === masterId &&
              (inv.lineItems ?? []).some((line) => line?.sourceClientId === clientId),
          ),
          clients: data.clients ?? [],
          visibleClientIds: new Set([masterId]),
        })
        if (masterRows.length > 0) billedOnMonths.push({ month, rows: masterRows })
      }
      return liveRevenueByMonth[index]
    }
    sentMonths.push({ month, rows })
    return rows.reduce((sum, row) => sum + row.accountingTotal, 0)
  })
  const numberLabel = (rows) => {
    const numbers = rows
      .map((row) => row.number)
      .filter((n) => n != null && n !== '')
      .sort((a, b) => Number(a) - Number(b) || String(a).localeCompare(String(b)))
    if (numbers.length === 0) return rows.length > 1 ? 'invoices' : 'invoice'
    const missing = rows.length - numbers.length
    const listed = numbers.map((n) => `#${n}`).join(', ')
    if (missing > 0) return `invoices ${listed} and ${missing} more`
    return `${numbers.length > 1 ? 'invoices' : 'invoice'} ${listed}`
  }
  const sentOn = (rows) => {
    const latest = rows
      .filter((row) => row.sentAt)
      .sort((a, b) => String(b.sentAt).localeCompare(String(a.sentAt)))[0]
    const day = latest ? dateOnlyInZone(new Date(latest.sentAt)) : null
    return day ? formatCoverageDate(day) : ''
  }
  const invoiceTile = {
    amount: round2(invoiceByMonth.reduce((sum, value) => sum + value, 0)),
    sentMonths: sentMonths.length,
    // The ACTIVE months only - "3 of 4 months from sent invoices" for a client
    // that started in August, never "3 of 12".
    months: countedMonths.length,
    caption: (() => {
      if (countedMonths.length === 0) {
        return periodNotStarted ? 'Period not started yet' : 'Not active in this period'
      }
      if (sentMonths.length === 0) {
        // PUSHED TO NEXT MONTH (featreq-40697310): this month's invoice was closed
        // into a later month's. The figure stays live (the work is billed there).
        if (rangeMonths.length === 1 && billedOnMonths.length === 0) {
          const pushed = invoices.find(
            (inv) =>
              inv?.clientId === clientId &&
              inv.period === rangeMonths[0] &&
              (inv.kind ?? 'monthly') === 'monthly' &&
              inv.status === 'void' &&
              typeof inv.rolledIntoPeriod === 'string' &&
              /^\d{4}-(0[1-9]|1[0-2])$/.test(inv.rolledIntoPeriod) &&
              !invoices.some(
                (other) =>
                  other?.clientId === clientId &&
                  other.period === rangeMonths[0] &&
                  (other.kind ?? 'monthly') === 'monthly' &&
                  other.status !== 'void',
              ),
          )
          if (pushed) return `Rolled into ${getBillingPeriodLabel(pushed.rolledIntoPeriod)}'s invoice`
        }
        if (billedOnMonths.length === 0) return 'Not invoiced yet'
        const masterName = (data.clients ?? []).find((c) => c.id === masterId)?.name ?? 'the master'
        const rows = billedOnMonths.flatMap((entry) => entry.rows)
        return countedMonths.length === 1
          ? `Billed on ${masterName}'s ${numberLabel(rows)} (live figure)`
          : `Billed on ${masterName}'s invoices (live figure)`
      }
      if (countedMonths.length === 1) {
        const sent = sentOn(sentMonths[0].rows)
        return `From ${numberLabel(sentMonths[0].rows)}${sent ? `, sent ${sent}` : ''}`
      }
      return sentMonths.length === countedMonths.length
        ? `From ${sentMonths.reduce((n, entry) => n + entry.rows.length, 0)} sent invoices`
        : `${sentMonths.length} of ${countedMonths.length} months from sent invoices`
    })(),
  }
  const planNames = (client.planIds ?? [])
    .map((id) => (data.plans ?? []).find((p) => p.id === id)?.name)
    .filter(Boolean)
  const reimbursements = (data.reimbursements ?? [])
    .filter((r) => r.clientId === clientId && inRange(r.date, start, end))
    .map((r) => ({ date: r.date, description: r.description, amount: Number(r.amount) || 0 }))
  const reimbursementTotal = round2(reimbursements.reduce((sum, r) => sum + r.amount, 0))
  recap.billing = {
    billingMode: recapMode,
    ...(history.length ? { hasBillingHistory: true } : {}),
    hourlyRate: !mixedMode && isHourly && !activeMonths.some(m => atMonth(m).hourlyRate !== client.hourlyRate)
      ? Number(client.hourlyRate) || 0 : null,
    monthlyRate: mixedMode || isHourly || activeMonths.some(m => atMonth(m).monthlyRate !== client.monthlyRate)
      ? null : monthlyRate,
    monthsInPeriod,
    planNames,
    revenue,
    invoice: invoiceTile,
    reimbursements,
    reimbursementTotal,
  }

  // ---- Profitability (owner only) ----
  /**
   * Actual labor cost comes from THE payroll cost rule (lib/payroll-cost.js):
   * per person, minutes summed exact, rounded to the two-decimal hours this
   * page prints, multiplied by the cost rate, and a full-mode group counted
   * once. This used to be a local `hours × rate` loop — a fourth implementation
   * of the firm's cost arithmetic that rounded in a different order from the
   * payroll report and double-counted a full-mode split. The number the owner
   * compares profit against has to be the number payroll pays.
   *
   * The dedup is a no-op HERE and that is not an accident worth hedging about:
   * a recap is scoped to ONE client, and a full-mode group puts exactly one
   * slice in each client's set. Pricing the byStaff hours by hand therefore
   * reproduces this figure — there is no split case where it wouldn't.
   */
  // The rate this person was PAID ON THE DAY they worked each entry. Keyed by
  // date rather than by period because a raise lands on a payday — and because
  // a recap that changed when somebody got a raise is exactly what this
  // feature was built to stop.
  const costRateOf = (employeeId, entryDate) =>
    costRateFor(costRateVersions, employeeId, entryDate)
  if (opts.includeEmployeeReview) {
    const rows = timeEntries.filter((entry) => isEmployeeReview(entry) && entry.employeeId === 'emp-patrice' &&
      entry.clientId === clientId && inRange(entry.date, start, end))
    recap.employeeReview = {
      minutes: rows.reduce((sum, row) => sum + row.minutes, 0),
      knownCost: laborCost(rows, costRateOf),
      unratedMinutes: rows.reduce((sum, row) => sum + (costRateOf(row.employeeId, row.date) === null ? row.minutes : 0), 0),
      count: rows.length,
    }
  }
  // An ESTIMATE has no entries and therefore no dates, so a tier's estimated
  // cost is priced at each person's CURRENT rate. Forecasting at a historical
  // rate would be forecasting the past.
  const latestCostRateOf = (employeeId) => latestCostRate(costRateVersions, employeeId)
  /**
   * NO COST RATE MEANS NO LABOR COST — not "cost unknowable".
   *
   * The recap used to withhold labor cost and margin entirely when ANY person
   * who logged time had no cost rate on file. That reads as caution and behaves
   * as a blackout: at the time the firm owner had no rate on file, and on August
   * 2026 production data she had logged time on 31 of the 34 clients with any —
   * so margin, and every plan-vs-actual profit built on it, would have been "—"
   * on 91% of her clients.
   *
   * Nothing here keys off ROLE, and that is deliberate (featreq-6fdd9e98): an
   * owner can now enter her own cost rate on the Team page, and when she has
   * one her hours are priced by the same rule as anyone else's. The rate on
   * file is the whole question; who holds it never was.
   *
   * A person with no rate simply contributes zero, which is what
   * `personPeriodCost` and the payroll report have always done. The recap was
   * the outlier; it now matches instead of carrying a second rule. The page
   * says so once, in plain words, wherever cost or profit appears — the answer
   * to "why is cost lower than I expected" is printed, not hidden.
   */
  const actualLaborCost = laborCost(entries, costRateOf)
  recap.profitability = {
    realizedRate: totalHours > 0 ? round2(revenue / totalHours) : null,
    laborCost: actualLaborCost,
    margin: round2(revenue - actualLaborCost),
  }

  // ---- Estimated vs. actual (owner only) ----
  //
  // The owner's ask: "Lisa had 10 estimated hours but worked 12" — and the same
  // comparison for profit — so overruns get caught instead of noticed in
  // hindsight. Estimates are per TIER on the client, not per person, so the
  // comparison is per tier; the per-person hours are already above in byStaff.
  //
  // Estimates are stated per MONTH. A quarterly or yearly recap multiplies them
  // by the months the client was ACTIVE in the period (featreq-8dffdff7: at
  // most three or twelve; a client that started in August counts from August,
  // and a month not yet begun never counts), which is the only reading that
  // lets a longer period be compared with anything.
  const employeeById = new Map((data.employees ?? []).map((e) => [e.id, e]))
  // The rate an ESTIMATE is priced at — this client's pin as it stands for the
  // period being looked at, through the same `billRateAt` chain the invoice
  // bills by (an unpinned client resolves at the period itself). An estimate
  // is a forecast of work not yet done, so the pin is the defensible price of
  // the plan. The period's FIRST ACTIVE month, so a client that started in
  // August is not priced at a January it never had (the range start when the
  // client was active all along, or not at all).
  const estimatePeriod = activeMonths[0] ?? String(start).slice(0, 7)
  const entriesByTier = new Map()
  for (const e of entries) {
    const tier = recapStaffTier(employeeRole.get(e.employeeId))
    if (!entriesByTier.has(tier)) entriesByTier.set(tier, [])
    entriesByTier.get(tier).push(e)
  }
  // TEAM, not visibility (2026-09-04 split). This prices an ESTIMATE from the
  // people PLANNED to do the work, which is the owner-picked team by
  // definition. Task assignees fall through to rule 2 below (whoever actually
  // logged time), where they belong — they are evidence of the real crew, not
  // of the plan.
  const assignedIds = assignedTeamIds(client)
  const tierOf = (employeeId) => recapStaffTier(employeeRole.get(employeeId))

  /**
   * The rate to price a TIER's estimate at.
   *
   * An estimate says "10 Bookkeeper hours", never "10 hours of Lisa", so a rate
   * has to be resolved from people. Most specific first:
   *
   *   1. the client's ASSIGNED team in that tier (lib/data-scope.js — the one
   *      source of assignment). These are the people planned to do the work, so
   *      their rate is the defensible price of the plan.
   *   2. failing that, whoever actually LOGGED time in that tier this period. A
   *      client with nobody formally assigned still has a real crew.
   *
   * Several people at different rates AVERAGE (plain mean): the estimate does
   * not say who takes which hour, so no weighting is defensible. The basis and
   * the head count ride along in the payload so the page can say which rule
   * produced the number and the owner can argue with it.
   *
   * Nobody with a rate -> null, and that tier's estimated cost is reported as
   * unavailable rather than $0.00 (same stance as personPeriodCost).
   */
  const resolveTierRate = (tier, rateOf) => {
    const mean = (ids) => {
      const rates = [...new Set(ids)].map(rateOf).filter(isNumber)
      if (rates.length === 0) return null
      return { rate: rates.reduce((sum, r) => sum + r, 0) / rates.length, peopleCount: rates.length }
    }
    const fromAssigned = mean(assignedIds.filter((id) => tierOf(id) === tier))
    if (fromAssigned) return { ...fromAssigned, basis: 'assigned' }
    const fromLogged = mean((entriesByTier.get(tier) ?? []).map((e) => e.employeeId))
    if (fromLogged) return { ...fromLogged, basis: 'logged' }
    return { rate: null, peopleCount: 0, basis: null }
  }

  /**
   * The hourly invoice a set of entries would produce over this period: billable
   * entries only, each person at their own bill rate, each month at the pin that
   * applied in it, summed line by line as the draft generator rounds. The same
   * call `revenue` makes, with the client forced hourly - so for an hourly
   * client, service value and revenue are one computation and meet by
   * construction (featreq-6c27b7c5).
   */
  const hourlyInvoiceValue = (periodEntries) =>
    round2(
      monthsInRange(start, end).reduce((sum, month) => {
        const client = atMonth(month)
        // Before per-person billing began (PER_EMPLOYEE_BILLING_START) an
        // hourly invoice priced every billable minute at the CLIENT's rate,
        // which a monthly or annual client does not have (it is 0). For those
        // clients the early months are priced at each person's bill rate for
        // that month - the rule every later month follows - so a 2026 yearly
        // recap does not show five months of free work. Hourly clients keep
        // the invoice's own rule, so service value and revenue still meet;
        // those months round once on the invoice and once per tier here, so
        // a tier's split can sit a cent from the whole.
        if (client.billingMode !== 'hourly' && month < PER_EMPLOYEE_BILLING_START) {
          const minutesByEmployee = new Map()
          for (const entry of periodEntries) {
            if (!entry.billable || !isInBillingPeriod(entry, month)) continue
            minutesByEmployee.set(
              entry.employeeId,
              (minutesByEmployee.get(entry.employeeId) ?? 0) + (Number(entry.minutes) || 0),
            )
          }
          const monthRatePeriod = ratePeriodAsOf(client, month)
          let monthSum = 0
          for (const [employeeId, minutes] of minutesByEmployee) {
            const rate = billRateAt(
              billRateVersions,
              employeeById.get(employeeId) ?? { id: employeeId },
              monthRatePeriod,
              month,
              client,
            )
            const hours = Math.round((minutes / 60) * 100) / 100
            monthSum += round2(hours * (Number.isFinite(rate) ? rate : Number(client.hourlyRate) || 0))
          }
          return sum + monthSum
        }
        const built = buildInvoiceLines({
          // Forced hourly, with a rate that is always a number: a file-backend
          // client can lack `hourlyRate` altogether, and `undefined` times
          // zero minutes is NaN, which would poison every sum above this.
          client: { ...client, billingMode: 'hourly', hourlyRate: Number(client.hourlyRate) || 0 },
          entries: periodEntries,
          plans: data.plans ?? [],
          billingPeriod: month,
          employees: data.employees ?? [],
          defaultHourlyRate: Number(client.hourlyRate) || 0,
          billRateVersions,
          ratePeriod: ratePeriodAsOf(client, month),
        })
        return (
          sum +
          built.lines
            .filter((line) => line.kind === 'hourly' || line.kind === 'adhoc')
            .reduce((lineSum, line) => lineSum + round2(line.amount), 0)
        )
      }, 0),
    )

  /**
   * The SAME rows the Time & hours table prints, priced.
   *
   * Hours, variance and row set are taken from `byRole` rather than recomputed,
   * so the two surfaces cannot drift: whatever "12.00h actual" means in the
   * table is the figure this cost is derived against.
   */
  const estimateTierRows = byRole.map((row) => {
    const tierEntries = entriesByTier.get(row.tier) ?? []
    const cost = resolveTierRate(row.tier, latestCostRateOf)
    // Same rule on BOTH sides of the comparison: a tier whose rate resolves to
    // null costs nothing rather than making the estimate unavailable. That is
    // typically the CFO tier, which the owner fills — but only while she has no
    // cost rate on file; once she sets one (featreq-6fdd9e98) the tier prices
    // like any other. `personPeriodCost` returns null for "no
    // rate" and `sumPersonCosts` adds it as zero — the shared calculator's
    // stance, kept intact here so the row and the total can never disagree.
    const estimatedCost =
      row.estimatedHours === null ? null : personPeriodCost(row.estimatedHours * 60, cost.rate)
    // SERVICE VALUE (featreq-6c27b7c5): the hourly invoice this role's work
    // would have produced - its BILLABLE hours priced exactly as invoicing
    // prices them (each person at their own rate, each month at its pin). Not
    // the estimate's averaged role rate: the entries say who worked, and an
    // hourly client's invoice IS this number, so the two must meet. Needs no
    // estimate; it is a fact about the hours worked.
    const serviceValue = hourlyInvoiceValue(
      entries.filter((entry) => tierOf(entry.employeeId) === row.tier),
    )
    return {
      ...row,
      costRate: cost.rate === null ? null : round2(cost.rate),
      costRateBasis: cost.basis,
      costRatePeopleCount: cost.peopleCount,
      estimatedCost,
      actualCost: laborCost(tierEntries, costRateOf),
      serviceValue,
    }
  }).map((row) => {
    // The cost OVER/UNDER, derived here so every surface says the same thing.
    // Null when there is no estimated cost — a variance against an estimate
    // nobody entered is not a number (same stance as deltaHours).
    const costDelta =
      row.estimatedCost === null ? null : round2(row.actualCost - row.estimatedCost)
    return { ...row, costDelta, costDirection: varianceDirection(costDelta) }
  })

  const estimatedTiers = estimateTierRows.filter((row) => row.estimatedHours !== null)
  const estimatedHoursTotal = roleTotals.estimatedHours
  // A rate-less tier contributes zero (sumPersonCosts skips nulls), so the only
  // reason estimated cost is unavailable is that there is no estimate at all.
  const estimatedCost = hasEstimate
    ? sumPersonCosts(estimatedTiers.map((row) => row.estimatedCost))
    : null

  /**
   * Expected revenue for the period — the top half of estimated profit.
   *
   * "Months" is the ACTIVE months throughout (featreq-8dffdff7), so a client
   * that started in August is not expected to have paid for January.
   *
   *   subscription -> the client's own monthly rate × months in the period. A
   *                   known, contracted number; no estimate needed for it.
   *   annual       -> the yearly fee spread evenly (annualRate ÷ 12 × months).
   *                   The INVOICE bills it once, in one month; smoothing is the
   *                   only way a single month's plan-vs-actual profit means
   *                   anything, and it is labelled on screen as a monthly share.
   *   hourly       -> the estimated hours priced at each tier's BILL rate,
   *                   resolved the same way the cost rate is and falling back to
   *                   the client's own hourly rate exactly as invoices do.
   *                   Estimated hours are treated as billable — that is what the
   *                   planning field is for.
   */
  let estimatedRevenue = null
  if (!activeInPeriod) {
    // Nothing planned for a period the client was not active in.
    estimatedRevenue = null
  } else if (history.length && monthsInPeriod > 1) {
    // No partial estimates: every active month must have a usable basis.
    const estimates = activeMonths.map((month) => {
      const terms = atMonth(month)
      if (terms.billingMode === 'subscription') return Number(terms.monthlyRate) || 0
      if (terms.billingMode === 'annual') return (Number(terms.annualRate) || 0) / 12
      if (!hasEstimate) return null
      const estimate = estimatedMonthlyInvoice({
        client: terms, employees: data.employees ?? [], billRateVersions, period: month, months: 1,
        loggedEmployeeIds: entries.filter(e => isInBillingPeriod(e, month)).map(e => e.employeeId),
      })
      return estimate.hasEstimate && !estimate.unrated.length ? estimate.total : null
    })
    estimatedRevenue = estimates.includes(null) ? null : round2(estimates.reduce((a, b) => a + b, 0))
  } else if (client.billingMode === 'subscription') {
    estimatedRevenue = round2(monthlyRate * monthsInPeriod)
  } else if (client.billingMode === 'annual') {
    estimatedRevenue = round2(((Number(client.annualRate) || 0) / 12) * monthsInPeriod)
  } else if (hasEstimate) {
    // The same helper the client page's Billing tab quotes (lib/hourly-estimate.js),
    // so the two can never disagree: the estimated hours at each role's bill rate.
    estimatedRevenue = estimatedMonthlyInvoice({
      client,
      employees: data.employees ?? [],
      billRateVersions,
      period: estimatePeriod,
      months: monthsInPeriod,
      loggedEmployeeIds: entries.map((e) => e.employeeId),
    }).total
  }

  const estimatedProfit =
    estimatedRevenue !== null && estimatedCost !== null
      ? round2(estimatedRevenue - estimatedCost)
      : null
  const actualProfit = recap.profitability.margin
  const profitDelta =
    estimatedProfit !== null && actualProfit !== null ? round2(actualProfit - estimatedProfit) : null

  // Actual - estimated, per her marked-up recap (featreq-926862e2 round two):
  // the roles table gained Cost Estimate | Actual | Over/Under in dollars, and
  // the Billing tiles an invoice comparison (now Service Value | Invoice,
  // featreq-6c27b7c5). Null estimate -> null delta, never a variance against zero.
  const costDeltaTotal = estimatedCost === null ? null : round2(actualLaborCost - estimatedCost)
  const revenueDelta = estimatedRevenue === null ? null : round2(revenue - estimatedRevenue)

  // The Billing tiles (featreq-6c27b7c5): Service Value | Invoice | Over/Under.
  // Service value is the tier rows' values added (the hourly invoice the
  // period's billable work would have produced); Invoice is the live service
  // revenue until a month's invoice has been sent, then that invoice's
  // fees (featreq-50a059cd; Profitability keeps the live revenue); Over/Under = service
  // value - invoice, so a positive figure means the work was worth more than
  // what was billed (the owner's convention: $100/hr, 12 hours against a
  // $1,000 invoice is $200 over). An hourly client lands on zero until its invoice is sent.
  const serviceValue = round2(estimateTierRows.reduce((sum, row) => sum + row.serviceValue, 0))
  const serviceValueDelta = round2(serviceValue - invoiceTile.amount)

  recap.estimates = {
    hasEstimate,
    /** The ACTIVE months the per-month estimates were multiplied by. */
    monthsInPeriod,
    /** Where to go set them, so "No estimate set" is actionable, not a dead end. */
    whereToSet: WHERE_TO_SET_ESTIMATES,
    byTier: estimateTierRows,
    /** The roles table's cost Total row — the same figures the tiers add to. */
    cost: {
      estimated: estimatedCost,
      actual: actualLaborCost,
      delta: costDeltaTotal,
      direction: varianceDirection(costDeltaTotal),
    },
    hours: {
      estimated: estimatedHoursTotal,
      // Every tier's actual, including any 'Other' time — the same figure as
      // time.totalHours and the table's Total row, so no two surfaces can
      // disagree about how many hours this period held.
      actual: roleTotals.actualHours,
      delta: roleTotals.deltaHours,
      direction: roleTotals.direction,
    },
    profit: {
      estimatedRevenue,
      estimatedCost,
      estimatedProfit,
      // The actual side is the SAME revenue and cost the Billing and
      // Profitability panels show — read from them rather than recomputed.
      actualRevenue: revenue,
      actualCost: recap.profitability.laborCost,
      actualProfit,
      delta: profitDelta,
      direction: varianceDirection(profitDelta),
      // Invoiced vs estimated service revenue. No tile shows it since
      // featreq-6c27b7c5; it stays for the estimated-profit caption and the AI
      // assistant. Reimbursements excluded from both, as the footnote states.
      revenueDelta,
      revenueDirection: varianceDirection(revenueDelta),
      // Service Value vs Invoice - the Billing tiles since featreq-6c27b7c5.
      serviceValue,
      serviceValueDelta,
      serviceValueDirection: varianceDirection(serviceValueDelta),
    },
  }

  // ---- Projected end-of-month invoice (owner only) ----
  //
  // An ESTIMATE, and labeled as one everywhere it appears. Quarterly and
  // yearly recaps get none: "projected end-of-month invoice" is a month-shaped
  // question, and stretching it over a quarter or a year would be a made-up
  // number wearing a real one's clothes.
  // A month the client was not active in (before its first activity) has no
  // projection: there is no plan figure to project for a month it did not have,
  // and the CSV and the owner's invoice estimate read this field too.
  if (periodType === 'month' && activeInPeriod) {
    const built = buildInvoiceLines({
      client,
      entries: data.timeEntries ?? [],
      plans: data.plans ?? [],
      billingPeriod: period,
      reimbursements: data.reimbursements ?? [],
      recurringReimbursements: data.recurringReimbursements ?? [],
      employees: data.employees ?? [],
      defaultHourlyRate: Number(client.hourlyRate) || 0,
      billRateVersions,
      ratePeriod: ratePeriodAsOf(client, period),
    })
    const serviceToDate = round2(
      built.lines
        .filter(
          (line) => line.kind === 'plan' || line.kind === 'hourly' || line.kind === 'adhoc',
        )
        // Per line, matching the draft generator — see the revenue figure above.
        .reduce((sum, line) => sum + round2(line.amount), 0),
    )
    // Everything that is not the service line: reimbursements and recurring
    // items. These are recorded facts, never extrapolated — a filing fee that
    // happened once does not happen 2.4 times because the month is 40% gone.
    // featreq-abd4b683: billable time logged by someone with no usable bill rate.
    // Their hours price at $0 on the lines above, so a figure built from
    // serviceToDate leaves them out; the owner's estimate row says so. Read off
    // the lines the invoice itself would carry (a person's hours line holds its
    // rate; an ad hoc line holds its amount and the id of the entry it prices,
    // whose minutes say whether there was any time at all) - never a second
    // pricing pass. A 0-minute entry is $0 with nothing unrated.
    const minutesByEntryId = new Map((data.timeEntries ?? []).map((entry) => [entry.id, Number(entry.minutes) || 0]))
    const hasUnratedHours = built.lines.some(
      (line) =>
        (line.kind === 'hourly' &&
          typeof line.rate === 'number' &&
          !(line.rate > 0) &&
          Number(line.hours) > 0) ||
        (line.kind === 'adhoc' &&
          !(Number(line.amount) > 0) &&
          (minutesByEntryId.get(line.entryId) ?? 0) > 0),
    )
    const extrasToDate = round2(built.total - serviceToDate)
    const hoursToDate = round2(built.billableMinutes / 60)
    const businessDaysInMonth = businessDaysBetween(start, end)
    const businessDaysElapsed = today < start ? 0 : businessDaysBetween(start, today < end ? today : end)
    const monthComplete = today > end
    const monthlyEstimate = estimatedMonthlyInvoice({
      client,
      employees: data.employees ?? [],
      billRateVersions,
      period,
      loggedEmployeeIds: entries.map((e) => e.employeeId),
    })
    // An estimate is only quotable when EVERY role with hours has a rate: a role
    // with hours and no rate would add a silent $0 and understate the total.
    const estimateUsable = monthlyEstimate.hasEstimate && monthlyEstimate.unrated.length === 0

    if (monthComplete) {
      recap.projection = {
        basis: 'actual',
        isEstimate: false,
        amount: round2(built.total),
        serviceAmount: serviceToDate,
        serviceToDate,
        hasUnratedHours,
        reimbursementsToDate: extrasToDate,
        hoursToDate,
        businessDaysElapsed,
        businessDaysInMonth,
        method: `${periodLabel(periodType, period)} is closed — this is the invoice as it stands, not a projection.`,
      }
    } else if (isHourly && (estimateUsable || serviceToDate > 0)) {
      // featreq-2ce41d5f: NOT amortized - hours are not spread evenly over the
      // business days. The month is projected at the estimated hours x the
      // role rates (the same helper the client page quotes), and the moment the
      // service value so far exceeds that, the service value takes over.
      // Without usable estimated hours there is no estimate to hold: the
      // service value so far is the whole answer.
      const usable = estimateUsable
      const estimateWins = usable && monthlyEstimate.total >= serviceToDate
      const projectedService = estimateWins ? monthlyEstimate.total : serviceToDate
      // The same four answers as a stable word, for callers that show the basis
      // without the sentence (the owner's invoice estimate rows).
      const estimateKind = estimateWins
        ? 'estimate'
        : usable
          ? 'service_so_far'
          : monthlyEstimate.hasEstimate
            ? 'no_rates'
            : 'no_estimate'
      const caption = estimateWins
        ? 'Estimated hours × rates'
        : usable
          ? 'Service value so far (above the estimate)'
          : monthlyEstimate.hasEstimate
            ? 'Service value so far (no hourly rates for the estimated hours)'
            : 'Service value so far (no estimated hours set)'
      recap.projection = {
        basis: 'hourly',
        estimateKind,
        isEstimate: true,
        amount: round2(projectedService + extrasToDate),
        serviceAmount: projectedService,
        // featreq-abd4b683: the hours logged so far priced as the invoice will
        // price them, whichever figure won above. The owner's Invoice Recap
        // estimate quotes this for an hourly client's CURRENT month; this page's
        // own card keeps serviceAmount (the 2026-10-28 rule).
        serviceToDate,
        hasUnratedHours,
        reimbursementsToDate: extrasToDate,
        hoursToDate,
        businessDaysElapsed,
        businessDaysInMonth,
        method: `Estimate — ${caption}. Reimbursements are only those already recorded.`,
      }
    } else if (isHourly) {
      recap.projection = {
        basis: 'too_early',
        estimateKind: monthlyEstimate.hasEstimate ? 'no_rates' : 'no_estimate',
        isEstimate: true,
        amount: null,
        serviceAmount: null,
        serviceToDate,
        hasUnratedHours,
        reimbursementsToDate: extrasToDate,
        hoursToDate,
        businessDaysElapsed,
        businessDaysInMonth,
        method: monthlyEstimate.hasEstimate
          ? 'The estimated hours have no hourly rate and nothing billable is booked yet — there is nothing to project from.'
          : 'No estimated hours are set and nothing billable is booked yet — there is nothing to project from.',
      }
    } else {
      recap.projection = {
        basis: 'plan',
        isEstimate: true,
        amount: round2(built.total),
        serviceAmount: serviceToDate,
        serviceToDate,
        hasUnratedHours,
        reimbursementsToDate: extrasToDate,
        hoursToDate,
        businessDaysElapsed,
        businessDaysInMonth,
        method:
          'Estimate — the plan amount is fixed and known; reimbursements are only those already recorded, and more may still land.',
      }
    }
  }

  return recap
}
