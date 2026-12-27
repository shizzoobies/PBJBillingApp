import { buildClientRecap } from './client-recap.js'
import { isEmployeeReview } from './employee-review-time.js'
import { pastDueInvoice } from './invoice-overdue.js'
import { shiftPeriod } from './periods.js'
import { costRateFor } from './rate-history.js'
import { addDaysIso, dayFlags, entryFlags, payPeriodOf } from './payroll-week-checks.js'
import { periodPaidEligibility } from './payroll-week-lock.js'
import { payrollHoursOf } from './payroll-week-approvals.js'
import { payrollReviewLink, isPayrollTestEmployee } from './payroll-review-notices.js'

const round = n => Math.round(n * 100) / 100
const sum = numbers => round(numbers.reduce((a, b) => a + b, 0))
const nameOrder = (a, b) => a.name.localeCompare(b.name)
export const endedPeriod = today => payPeriodOf(addDaysIso(payPeriodOf(today).start, -1))

function payroll(data, approvals, period, today) {
  const employees = [...data.employees, ...(data.inactiveEmployees ?? [])]
  const people = []
  for (const person of employees) {
    if (isPayrollTestEmployee(person.id)) continue
    const mine = data.timeEntries.filter(entry => entry.employeeId === person.id &&
      entry.date >= period.start && entry.date <= period.end)
    const locks = period.weekStarts.map(start => approvals.find(row => row.userId === person.id && row.weekStart === start))
    if (!mine.length && !locks.some(Boolean) && (person.inactiveAt || person.role === 'Owner')) continue
    const weeks = period.weekStarts.map((start, index) => {
      const entries = mine.filter(entry => entry.date >= start && entry.date <= addDaysIso(start, 6))
      const submission = data.weeklySubmissions?.find(s => s.userId === person.id && s.weekStart === start)
      const flags = new Set()
      for (const list of entryFlags(entries).values()) {
        for (const flag of list) {
          if (['possible_duplicate', 'overlap', 'sent_back', 'long_entry'].includes(flag.kind)) flags.add(flag.label)
        }
      }
      for (const day of new Set(entries.map(entry => entry.date))) {
        if (dayFlags(payrollHoursOf(entries.filter(entry => entry.date === day))).length) flags.add('Long day')
      }
      const lock = locks[index]?.status
      const status = lock === 'paid' ? 'Paid' : lock === 'approved' ? 'Approved' :
        submission?.status === 'rejected' ? 'Awaiting resubmission' : !entries.length ? 'No time' :
        !submission && person.role !== 'Owner' ? 'Missing submission' : 'Needs approval'
      return { start, status, hours: payrollHoursOf(entries), flags: [...flags],
        href: payrollReviewLink(start, person.id), hasTime: entries.length > 0 }
    })
    const { state } = periodPaidEligibility({ rows: locks, hasTime: weeks.map(w => w.hasTime), today, periodEnd: period.end })
    people.push({ name: person.name, id: person.id, state, weeks, hours: payrollHoursOf(mine) })
  }
  const order = ['not_ready', 'no_time', 'ready', 'paid']
  people.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || nameOrder(a, b))
  return { start: period.start, end: period.end, people }
}

function scopeChanges(saved) {
  if (!saved) return null
  const original = new Set(saved.before.map(item => item.serviceId))
  return { prior: saved.prior, current: saved.current,
    added: saved.after.filter(item => !original.has(item.serviceId)).map(item => item.name) }
}

function analyzeClient(data, client, months, today, rates, invoices, saved) {
  const entries = data.timeEntries.filter(entry => entry.clientId === client.id && !isEmployeeReview(entry))
  const bills = invoices.filter(bill => bill.clientId === client.id || bill.clientId === client.billToClientId)
  const history = months.map(month => {
    const worked = entries.filter(row => row.date.slice(0, 7) === month)
    if (!worked.length) return null
    const recap = buildClientRecap(data, { clientId: client.id, period: month, periodType: 'month', today,
      includeFinancials: true, ...rates, activityInvoices: bills, invoices: bills.filter(b => b.period === month) })
    const incomplete = worked.some(row => row.minutes > 0 && costRateFor(rates.costRateVersions, row.employeeId, row.date) == null)
    return { month, hours: recap.time.totalHours, estimate: recap.estimates.hours.estimated,
      revenue: recap.billing.revenue, cost: recap.profitability.laborCost, incomplete,
      mode: recap.billing.billingMode, fee: recap.billing.monthlyRate }
  })
  const observed = history.filter(Boolean)
  const hours = sum(observed.map(row => row.hours))
  const revenue = sum(observed.map(row => row.revenue))
  const cost = sum(observed.map(row => row.cost))
  const incomplete = observed.some(row => row.incomplete)
  const scope = scopeChanges(saved)
  const above = observed.filter(row => row.estimate > 0 && row.hours > row.estimate).length
  const grew = scope?.prior != null && scope.current != null && scope.current > scope.prior
  const review = above >= 2 || Boolean(scope?.added.length) || grew
  const fee = client.billingMode === 'subscription' ? client.monthlyRate : null
  const estimate = observed[0]?.estimate
  let hold = ''
  if (!(fee > 0)) hold = 'Only positive monthly fees qualify.'
  else if (observed.length !== 3) hold = 'Needs three months with time.'
  else if (!(estimate > 0) || observed.some(row => row.estimate !== estimate)) hold = 'Check the monthly hours estimate.'
  else if (observed.some(row => row.mode !== 'subscription' || row.fee !== fee || row.revenue !== fee)) hold = 'Billing changed or includes other services.'
  else if (above < 2 || hours <= 3 * estimate) hold = 'No sustained overrun.'
  const proposed = hold ? null : round(fee * hours / (3 * estimate))
  const proposal = proposed > fee ? { fee, proposed, delta: round(proposed - fee), hours: round(hours / 3),
    estimate, rate: round(fee / estimate) } : null
  return { id: client.id, name: client.name, history, observed: observed.length, hours, revenue, cost, incomplete,
    rate: hours > 0 ? round(revenue / hours) : null, margin: incomplete || !hours ? null : round(revenue - cost),
    above, grew, review, scope, proposal, hold }
}

export function practiceSnapshot({ data, today, approvals, rates, invoices, comparisons, reviews }) {
  const period = endedPeriod(today)
  const months = [-3, -2, -1].map(offset => shiftPeriod('month', today.slice(0, 7), offset))
  const active = data.clients.filter(c => !c.archivedAt && !c.deletedAt && !c.isBillingMaster && (c.lifecycleStage ?? 'active') === 'active')
  const byId = new Map(data.clients.map(c => [c.id, c.name]))
  const saved = new Map(comparisons.map(c => [c.clientId, c]))
  const clients = active.map(c => analyzeClient(data, c, months, today, rates, invoices, saved.get(c.id)))
    .sort((a, b) => (a.rate ?? Infinity) - (b.rate ?? Infinity) || nameOrder(a, b))
  const byDate = (a, b) => a.due.localeCompare(b.due)
  const tasks = data.checklists.filter(c => !c.deletedAt && c.dueDate && c.dueDate <= addDaysIso(today, 7) &&
    (!c.items?.length || c.items.some(item => !item.done)))
    .map(c => ({ title: c.title, client: byId.get(c.clientId), due: c.dueDate, id: c.id })).sort(byDate)
  const overdue = invoices.filter(bill => pastDueInvoice(bill, today)).map(bill => ({
    name: byId.get(bill.clientId) ?? 'Former client', number: bill.number, period: bill.period, due: bill.dueDate, id: bill.id,
  })).sort(byDate)
  return { today, months, clients, tasks, overdue, reviews, payroll: payroll(data, approvals, period, today) }
}

export async function readPractice(store, today, loadRates) {
  const period = endedPeriod(today)
  const [workspace, rates, invoices, comparisons, roster, history, weeks] = await Promise.all([
    store.read(), loadRates(), store.listInvoices(), store.listPracticeScopes(), store.getClientScopeReviewRoster(today),
    store.listBillingHistory(), Promise.all(period.weekStarts.map(start => store.listPayrollWeekApprovals(start))),
  ])
  return practiceSnapshot({ data: { ...workspace, clientBillingHistory: history }, today, approvals: weeks.flat(),
    rates, invoices, comparisons, reviews: roster.reviews })
}

// Only bounded, selected fields go to the existing owner chat. Labels are data.
export function practiceBrief(snapshot, input = {}) {
  const { clients, tasks, today, months, payroll, overdue, reviews } = snapshot
  const focus = ['profitability', 'scope', 'pricing', 'payroll'].includes(input.focus) ? input.focus : 'today'
  const ask = typeof input.client === 'string' ? input.client.trim().toLowerCase().slice(0, 160) : ''
  const candidates = clients.filter(c => ask ? c.name.toLowerCase().includes(ask) :
    focus === 'scope' ? c.review : focus === 'pricing' ? c.proposal : c.hours > 0)
  const overview = { focus, today, months, pastDueInvoices: overdue.length, reviewsDue: reviews.length,
    overdueTasks: tasks.filter(t => t.due < today).length, openPayroll: payroll.people.filter(p => p.state === 'not_ready').length,
    scopeReviews: clients.filter(c => c.review).length, potentialMonthlyFees: sum(clients.map(c => c.proposal?.delta ?? 0)) }
  if (focus === 'today') overview.nextDeadlines = tasks.slice(0, 8).map(({ title, client, due }) => ({ title, client, due }))
  if (focus === 'today' || focus === 'payroll') {
    overview.payroll = { start: payroll.start, end: payroll.end, people: payroll.people.slice(0, 30).map(p => ({
      name: p.name, hours: p.hours, state: p.state, weeks: p.weeks.map(({ status, hours, flags }) => ({ status, hours, flags })),
    })) }
  }
  if (focus !== 'payroll') {
    overview.matchCount = candidates.length
    overview.clients = candidates.slice(0, focus === 'today' ? 5 : 16).map(c => ({
      name: c.name, monthsWithTime: c.observed, hours: c.hours, serviceRevenue: c.revenue, realizedHourly: c.rate,
      laborMargin: c.margin, incompleteCosts: c.incomplete, overEstimateMonths: c.above,
      transactionGrowth: c.grew, addedServiceCount: c.scope?.added.length, monthlyFeeScenario: c.proposal, reasonHeld: c.hold,
    }))
  }
  return overview
}
