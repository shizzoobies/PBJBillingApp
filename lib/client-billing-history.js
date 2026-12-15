// Client Recap pricing only. Never use a historical rate to rewrite an invoice.
export const periodPattern = /^20\d\d-(0[1-9]|1[0-2])$/
const modes = new Set(['hourly', 'subscription', 'annual'])
const amount = (value) => Number.isFinite(Number(value)) ? Number(value) : 0

function terms(client) {
  return {
    billingMode: client.billingMode,
    hourlyRate: amount(client.hourlyRate),
    monthlyRate: amount(client.monthlyRate ?? client.customMonthlyFee),
    annualRate: amount(client.annualRate),
    annualBillingMonth: Number(client.annualBillingMonth) || 1,
  }
}

// UI hints are commands for this save only. Never store them in a client row.
export function takeBillingEdits(clients, fallback) {
  const edits = new Map()
  for (const client of Array.isArray(clients) ? clients : []) {
    if (!client || typeof client !== 'object') continue
    const month = client.billingChangeMonth
    const valid = typeof month === 'string' && periodPattern.test(month)
    edits.set(client.id, { month: valid ? month : fallback })
    delete client.billingChangeMonth
    delete client.canConfirmPreviousHourly
  }
  return edits
}

export function billingChanges(previous, clients, edits) {
  const changes = []
  const byId = new Map((Array.isArray(previous) ? previous : []).filter(Boolean).map((c) => [c.id, c]))
  for (const client of Array.isArray(clients) ? clients : []) {
    const before = byId.get(client?.id)
    const edit = edits.get(client?.id)
    if (!edit || !modes.has(before?.billingMode) || !modes.has(client?.billingMode)) continue
    const prior = terms(before)
    const next = terms(client)
    if (JSON.stringify(prior) !== JSON.stringify(next)) {
      changes.push({ clientId: client.id, month: edit.month, prior, next })
    }
  }
  return changes
}

export function monthlyFeeChange(client, monthlyRate, month) {
  if (!client || monthlyRate == null) return []
  return billingChanges([client], [{ ...client, monthlyRate }], new Map([[client.id, {month}]]))
}

// This is available only when the first known terms are monthly. A client
// who has a recorded conversion already has an hourly starting point.
export function canConfirmHourly(client, history) {
  return Boolean(client?.billingMode === 'subscription' && client.hourlyRatePeriod &&
    !client.isBillingMaster && (!history.length || history[0].prior.billingMode === 'subscription'))
}

export function previousHourlyBaseline(client, history, month) {
  if (typeof month !== 'string' || !periodPattern.test(month) || !canConfirmHourly(client, history) ||
      history.some(row => row.month < month)) return null
  const next = terms(history[0]?.prior ?? client)
  return { clientId: client.id, month, prior: { ...next, billingMode: 'hourly' }, next, baseline: true }
}

// Each change applies until the next effective month. A correction within
// one month replaces that month's terms without losing earlier months.
export function billingAsOf(client, history, month) {
  if (!history?.length) return client
  let change
  for (const row of history) {
    if (row.month <= month && (!change || row.month >= change.month)) change = row
  }
  return { ...client, ...(change ? change.next : history[0].prior) }
}

// The client row also drives new invoice drafts. Do not replace its current
// terms with an older revision. A confirmed baseline never edits that row.
export class BillingMonthConflict extends Error {}

export function checkBillingMonths(history, changes) {
  if (!changes.length) return
  const latest = new Map()
  for (const row of history) {
    if (row.month > (latest.get(row.clientId) ?? '')) latest.set(row.clientId, row.month)
  }
  for (const row of changes) {
    const month = latest.get(row.clientId)
    if (month && row.month < month) {
      throw new BillingMonthConflict(`Billing already changed in ${month}. Choose that billing month or a later one before changing the rate or billing type.`)
    }
  }
}

export async function persistBillingChanges(db, changes) {
  const ids = changes.filter(row => !row.baseline).map(row => row.clientId)
  if (ids.length) {
    const { rows } = await db.query(
      `select client_id as "clientId", max(effective_period) as month
       from client_billing_history where client_id = any($1::text[]) group by client_id`, [ids])
    checkBillingMonths(rows, changes)
  }
  for (const row of changes) {
    await db.query(
      `insert into client_billing_history (client_id, effective_period, prior_terms, next_terms, baseline)
       values ($1, $2, $3::jsonb, $4::jsonb, $5)`,
      [row.clientId, row.month, JSON.stringify(row.prior), JSON.stringify(row.next), row.baseline === true],
    )
  }
}

export async function lockBillingClient(db, clientId) {
  const { rows } = await db.query(
    `select id, billing_mode as "billingMode", hourly_rate as "hourlyRate", hourly_rate_period as "hourlyRatePeriod",
            coalesce(monthly_rate, custom_monthly_fee) as "monthlyRate", annual_rate as "annualRate",
            annual_billing_month as "annualBillingMonth", is_billing_master as "isBillingMaster"
     from clients where id = $1 for update`, [clientId])
  return rows[0]
}
