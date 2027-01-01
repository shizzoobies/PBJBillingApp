/**
 * featreq-50a059cd: the Billing tile's Invoice is the real invoice once it has
 * been sent. "If monthly plan, rate of monthly plan; if hourly plan should be
 * same as service value until invoices are sent, then it should pull actual
 * invoice amounts."
 */
import { describe, expect, it } from 'vitest'
import { buildClientRecap } from './client-recap.js'

const base = {
  plans: [],
  employees: [{ id: 'lisa', name: 'Lisa', role: 'Bookkeeper', billRate: 120 }],
  reimbursements: [],
  recurringReimbursements: [],
}

// 12h at Lisa's $120 = $1,440 service value in August.
const hourlyData = {
  ...base,
  clients: [{ id: 'c1', name: 'Clover', billingMode: 'hourly', hourlyRate: 100, planIds: [], assignedBookkeeperIds: ['lisa'] }],
  timeEntries: [
    { id: 't1', employeeId: 'lisa', clientId: 'c1', date: '2026-08-10', minutes: 720, billable: true },
  ],
}
const planData = {
  ...base,
  clients: [{ id: 'c1', name: 'Clover', billingMode: 'subscription', monthlyRate: 900, planIds: [], assignedBookkeeperIds: ['lisa'] }],
  timeEntries: [],
}

const opts = {
  clientId: 'c1',
  periodType: 'month',
  period: '2026-08',
  today: '2026-09-04',
  includeFinancials: true,
}

const invoice = (over = {}) => ({
  id: 'inv-1',
  clientId: 'c1',
  period: '2026-08',
  kind: 'monthly',
  status: 'sent',
  number: 12,
  sentAt: '2026-09-02T14:00:00.000Z',
  total: 1300,
  lineItems: [{ kind: 'hourly', amount: 1300 }],
  ...over,
})

describe('Billing tile: Invoice', () => {
  it('stays the live figure, "Not invoiced yet", with no invoices', () => {
    const r = buildClientRecap(hourlyData, opts)
    expect(r.billing.invoice).toMatchObject({ amount: 1440, caption: 'Not invoiced yet', sentMonths: 0 })
    expect(r.billing.revenue).toBe(1440)
    expect(r.estimates.profit.serviceValueDelta).toBe(0)
  })

  it('shows a monthly plan client at its plan rate until the invoice goes out', () => {
    const r = buildClientRecap(planData, opts)
    expect(r.billing.invoice.amount).toBe(900)
    expect(r.billing.invoice.caption).toBe('Not invoiced yet')
  })

  it('pulls the actual amount for a plan client once sent', () => {
    const r = buildClientRecap(planData, { ...opts, invoices: [invoice({ total: 1000, lineItems: [{ kind: 'plan', amount: 1000 }] })] })
    expect(r.billing.invoice.amount).toBe(1000)
    expect(r.billing.invoice.caption).toBe('From invoice #12, sent September 2, 2026')
    expect(r.billing.revenue).toBe(1000)
  })

  it('pulls the actual amount for an hourly client once sent, and Over/Under follows it', () => {
    const r = buildClientRecap(hourlyData, { ...opts, invoices: [invoice()] })
    expect(r.billing.invoice.amount).toBe(1300)
    expect(r.estimates.profit.serviceValue).toBe(1440)
    expect(r.estimates.profit.serviceValueDelta).toBe(140) // service value 1,440 - invoice 1,300
    expect(r.estimates.profit.serviceValueDirection).toBe('over')
  })

  it('leaves reimbursements, prepayments and credit applied out of the invoice figure', () => {
    const r = buildClientRecap(hourlyData, {
      ...opts,
      invoices: [
        invoice({
          total: 1380,
          lineItems: [
            { kind: 'hourly', amount: 1300 },
            { kind: 'reimbursement', amount: 80 },
            { kind: 'prepayment', amount: 500 },
            { kind: 'account_credit', amount: -500 },
          ],
        }),
      ],
    })
    // 1,380 total - 80 reimbursed - 500 prepayment - (-500) credit = 1,300
    expect(r.billing.invoice.amount).toBe(1300)
  })

  it('counts sent, processing and paid invoices, and states the sent date on the firm calendar', () => {
    for (const status of ['sent', 'processing', 'paid']) {
      const r = buildClientRecap(hourlyData, { ...opts, invoices: [invoice({ status })] })
      expect(r.billing.invoice.amount).toBe(1300)
    }
    // 01:30 UTC on the 3rd is the evening of the 2nd in New York.
    const late = buildClientRecap(hourlyData, { ...opts, invoices: [invoice({ sentAt: '2026-09-03T01:30:00.000Z' })] })
    expect(late.billing.invoice.caption).toBe('From invoice #12, sent September 2, 2026')
  })

  it('ignores drafts, reviewed invoices, voids, retainers and other clients', () => {
    for (const odd of [
      { status: 'draft' },
      { status: 'reviewed' },
      { status: 'void' },
      { kind: 'retainer' },
      { clientId: 'someone-else' },
      { period: '2026-07' },
    ]) {
      const r = buildClientRecap(hourlyData, { ...opts, invoices: [invoice(odd)] })
      expect(r.billing.invoice.amount).toBe(1440)
      expect(r.billing.invoice.caption).toBe('Not invoiced yet')
    }
  })

  it('says how many months came from sent invoices over a quarter', () => {
    const q = { ...opts, periodType: 'quarter', period: '2026-Q3', today: '2026-10-04' }
    // On file since 2025, so all three months of the quarter are active
    // (featreq-8dffdff7). Without a start before July, an August invoice would
    // be the client's first evidence and July would not count at all.
    const longStanding = {
      ...planData,
      clients: [{ ...planData.clients[0], createdAt: '2025-01-15T15:00:00.000Z' }],
    }
    const none = buildClientRecap(longStanding, q)
    expect(none.billing.invoice).toMatchObject({ amount: 2700, caption: 'Not invoiced yet' })

    const one = buildClientRecap(longStanding, {
      ...q,
      invoices: [invoice({ total: 1000, lineItems: [{ kind: 'plan', amount: 1000 }] })],
    })
    // July and September live (900 + 900), August from the invoice.
    expect(one.billing.invoice.amount).toBe(2800)
    expect(one.estimates.profit.actualRevenue).toBe(2800)
    expect(one.billing.invoice.caption).toBe('1 of 3 months from sent invoices')

    const all = buildClientRecap(longStanding, {
      ...q,
      invoices: ['2026-07', '2026-08', '2026-09'].map((period, index) =>
        invoice({ id: `inv-${index}`, period, number: 10 + index, total: 1000, lineItems: [{ kind: 'plan', amount: 1000 }] }),
      ),
    })
    expect(all.billing.invoice.amount).toBe(3000)
    expect(all.billing.invoice.caption).toBe('From 3 sent invoices')
  })

  it('leaves a card fee out, so the tile does not change between Sent and Paid', () => {
    const fee = { kind: 'card-fee', amount: 39 }
    const sent = buildClientRecap(hourlyData, { ...opts, invoices: [invoice()] })
    const paid = buildClientRecap(hourlyData, {
      ...opts,
      invoices: [invoice({ status: 'paid', total: 1339, lineItems: [{ kind: 'hourly', amount: 1300 }, fee] })],
    })
    expect(sent.billing.invoice.amount).toBe(1300)
    expect(paid.billing.invoice.amount).toBe(1300)
  })

  it('omits the # when an invoice has no number, and names the latest send when there are several', () => {
    const noNumber = buildClientRecap(hourlyData, { ...opts, invoices: [invoice({ number: null })] })
    expect(noNumber.billing.invoice.caption).toBe('From invoice, sent September 2, 2026')
    const two = buildClientRecap(hourlyData, {
      ...opts,
      invoices: [
        invoice({ id: 'a', number: 12, sentAt: '2026-09-02T14:00:00.000Z', total: 700, lineItems: [{ kind: 'hourly', amount: 700 }] }),
        invoice({ id: 'b', number: 13, sentAt: '2026-09-03T14:00:00.000Z', total: 600, lineItems: [{ kind: 'hourly', amount: 600 }] }),
      ],
    })
    expect(two.billing.invoice.amount).toBe(1300)
    expect(two.billing.invoice.caption).toBe('From invoices #12, #13, sent September 3, 2026')
  })

  it('sorts invoice numbers numerically and counts the unnumbered ones', () => {
    const lines = [{ kind: 'hourly', amount: 100 }]
    const mk = (id, number) => invoice({ id, number, total: 100, lineItems: lines })
    const sorted = buildClientRecap(hourlyData, { ...opts, invoices: [mk('a', 10), mk('b', 9)] })
    expect(sorted.billing.invoice.caption).toMatch(/^From invoices #9, #10, sent/)
    const partial = buildClientRecap(hourlyData, { ...opts, invoices: [mk('a', 12), mk('b', null)] })
    expect(partial.billing.invoice.caption).toMatch(/^From invoices #12 and 1 more, sent/)
  })

  it("names the master's invoice for a sub billed on it, and keeps the live figure", () => {
    const sub = {
      ...hourlyData,
      clients: [
        { ...hourlyData.clients[0], billToClientId: 'm1' },
        { id: 'm1', name: 'KLC', isBillingMaster: true },
      ],
    }
    const masterInvoice = invoice({
      id: 'm-inv',
      clientId: 'm1',
      number: 40,
      total: 9000,
      lineItems: [{ kind: 'hourly', amount: 9000, sourceClientId: 'c1' }],
    })
    const r = buildClientRecap(sub, { ...opts, invoices: [masterInvoice] })
    expect(r.billing.invoice.amount).toBe(1440)
    expect(r.billing.invoice.caption).toBe("Billed on KLC's invoice #40 (live figure)")
  })

  it('is absent for staff, who get no billing at all', () => {
    const r = buildClientRecap(hourlyData, { ...opts, includeFinancials: false, invoices: [invoice()] })
    expect(r.billing).toBeNull()
  })
})

describe('Client Recap after invoice review', () => {
  const october = { ...opts, period: '2026-10', today: '2027-01-01',
    costRateVersions: [
      { userId: 'owner', effectiveDate: '2026-01-01', rate: 50 },
      { userId: 'lisa', effectiveDate: '2026-01-01', rate: 40 },
    ] }
  const data = {
    ...hourlyData,
    employees: [
      { id: 'owner', name: 'Owner', role: 'Owner', billRate: 125 },
      { id: 'lisa', name: 'Lisa', role: 'Bookkeeper', billRate: 75 },
    ],
    timeEntries: [
      { id: 't1', clientId: 'c1', employeeId: 'owner', date: '2026-10-10', minutes: 31.18, billable: true },
      { id: 't2', clientId: 'c1', employeeId: 'lisa', date: '2026-10-10', minutes: 12.72, billable: true },
    ],
  }
  const paid = invoice({
    period: '2026-10', status: 'paid', sentAt: '2026-11-01T22:06:00Z', total: 122.50,
    lineItems: [{ kind: 'hourly', amount: 93.75 }, { kind: 'hourly', amount: 18.75 }, { kind: 'recurring', amount: 10 }],
  })
  it('keeps recorded service value but uses final lines for the invoice and profit', () => {
    const r = buildClientRecap(data, { ...october, invoices: [paid] })
    expect(r.estimates.profit).toMatchObject({
      serviceValue: 80.75, serviceValueDelta: -31.75, actualRevenue: 112.50, actualProfit: 78.10,
    })
    expect(r.profitability).toMatchObject({ laborCost: 34.40, margin: 78.10, realizedRate: 153.76 })
    expect(r.projection).toMatchObject({ amount: 122.50, serviceAmount: 112.50, reimbursementsToDate: 10, serviceToDate: 80.75 })
    expect(r.projection.method).toContain('invoice #12')
    expect(buildClientRecap(data, { ...october, invoices: [paid], includeFinancials: false }).projection).toBeNull()
  })

  it('reconciles multiple invoices including zero balances, fees, credits and deferred amounts', () => {
    const credited = { ...paid, id: 'extra', number: 13, total: 0, lineItems: [
      { kind: 'hourly', amount: 50 }, { kind: 'prepayment', amount: 30 }, { kind: 'retainer_credit', amount: -80 },
    ] }
    const card = { ...paid, total: 125.50, lineItems: [...paid.lineItems, { kind: 'card-fee', amount: 3 }] }
    const r = buildClientRecap(data, { ...october, invoices: [card, credited] })
    expect(r.projection).toMatchObject({ amount: 125.50, serviceAmount: 162.50, reimbursementsToDate: 10,
      cardFeeTotal: 3, creditTotal: -80, prepaymentTotal: 30 })
    expect(r.estimates.profit.actualRevenue).toBe(162.50)
    expect(buildClientRecap(data, { ...october, invoices: [credited] }).projection.amount).toBe(0)
  })

  it('counts work pushed into a later invoice only once across the period', () => {
    const rolled = { ...paid, status: 'void', rolledIntoPeriod: '2026-11' }
    const next = { ...paid, id: 'nov', period: '2026-11', total: 130, lineItems: [
      { kind: 'hourly', carriedFromPeriod: '2026-10', amount: 100 }, { kind: 'hourly', amount: 30 },
    ] }
    for (const [periodType, period] of [['quarter', '2026-Q4'], ['year', '2026']]) {
      const r = buildClientRecap(data, { ...october, periodType, period, invoices: [rolled, next] })
      expect(r.billing.invoice.amount).toBe(130)
      expect(r.estimates.profit.actualRevenue).toBe(130)
      expect(r.estimates.profit.serviceValue).toBe(80.75)
    }
  })

  it('distinguishes unsent months from open projections and honors a sent zero fee', () => {
    const draft = buildClientRecap(data, { ...october, invoices: [{ ...paid, status: 'draft' }] })
    expect(draft.projection).toMatchObject({ calculated: true, amount: 80.75 })
    expect(draft.projection.method).toMatch(/Not invoiced yet/)
    expect(buildClientRecap(data, { ...october, today: '2026-10-16' }).projection.isEstimate).toBe(true)
    const free = buildClientRecap(data, { ...october, invoices: [{ ...paid, total: 0, lineItems: [] }] })
    expect(free.profitability.margin).toBe(-34.40)
    expect(free.projection.serviceAmount).toBe(0)
  })
})
