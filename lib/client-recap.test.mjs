import { describe, expect, it } from 'vitest'
import { buildClientRecap, buildMasterRecap } from './client-recap.js'

const data = {
  clients: [
    { id: 'c1', name: 'Clover', billingMode: 'hourly', hourlyRate: 100, planIds: [] },
    // On file since 2025, so a whole quarter of it counts once the quarter is over
    // (featreq-8dffdff7 counts only the months a client was active).
    { id: 'c2', name: 'Northstar', billingMode: 'subscription', monthlyRate: 500, planIds: ['p1'], createdAt: '2025-01-15T15:00:00.000Z' },
  ],
  plans: [{ id: 'p1', name: 'Core' }],
  employees: [
    { id: 'e1', name: 'Avery', role: 'Bookkeeper' },
    { id: 'e2', name: 'Jordan', role: 'Accountant' },
  ],
  timeEntries: [
    { employeeId: 'e1', clientId: 'c1', date: '2026-08-12', minutes: 600, billable: true },
    { employeeId: 'e2', clientId: 'c1', date: '2026-08-13', minutes: 300, billable: true },
    { employeeId: 'e1', clientId: 'c1', date: '2026-08-14', minutes: 60, billable: false },
    { employeeId: 'e1', clientId: 'c1', date: '2026-07-10', minutes: 120, billable: true }, // prior month
    { employeeId: 'e1', clientId: 'c2', date: '2026-08-01', minutes: 120, billable: true },
  ],
  checklists: [
    { id: 'k1', title: 'Monthly Sales Tax - CD', clientId: 'c1', assigneeId: 'e1', dueDate: '2026-08-20', items: [{ done: false }] },
    { id: 'k2', title: 'Bank rec', clientId: 'c1', assigneeId: 'e1', dueDate: '2026-08-10', items: [{ done: true }] },
    { id: 'k3', title: 'July task', clientId: 'c1', assigneeId: 'e1', dueDate: '2026-07-05', items: [{ done: false }] },
  ],
  reimbursements: [
    { id: 'r1', clientId: 'c1', date: '2026-08-05', description: 'Filing fee', amount: 50 },
    { id: 'r2', clientId: 'c1', date: '2026-07-01', description: 'Old', amount: 999 },
  ],
}

const ownerOpts = {
  clientId: 'c1',
  periodType: 'month',
  period: '2026-08',
  today: '2026-08-25',
  includeFinancials: true,
  costRateVersions: [
    { userId: 'e1', effectiveDate: '1970-01-01', rate: 30 },
    { userId: 'e2', effectiveDate: '1970-01-01', rate: 50 },
  ],
  salesTaxRecord: { taxableSales: 1000, taxCollected: 80, taxOwed: 80, notes: 'filed', updatedAt: '2026-08-21T00:00:00Z' },
}

describe('Client Recap after offboarding', () => {
  const former = { id: 'former', name: 'Morgan', role: 'Accountant', billRate: 170 }
  const after = {
    clients: [{ id: 'c1', name: 'Clover', billingMode: 'hourly', hourlyRate: 90, estimatedAccountantHours: 2 }],
    employees: [],
    inactiveEmployees: [{ ...former, inactiveAt: '2026-08-18T10:00:00Z' }],
    timeEntries: [{ employeeId: former.id, clientId: 'c1', date: '2026-08-10', minutes: 90, billable: true }],
    checklists: [{ clientId: 'c1', assigneeId: former.id, dueDate: '2026-08-10', items: [{ done: true }] }],
  }
  const options = {
    ...ownerOpts,
    costRateVersions: [{ userId: former.id, effectiveDate: '2026-01-01', rate: 35 }],
    billRateVersions: [{ userId: former.id, effectivePeriod: '2026-01', rate: 160 }],
  }

  it('keeps the original name, role, logged rate, estimate, and completed work on the owner report', () => {
    const before = buildClientRecap({ ...after, employees: [former], inactiveEmployees: [] }, options)
    const recap = buildClientRecap(after, options)
    expect(recap.time.byStaff).toEqual([{ name: 'Morgan', tier: 'Accountant', hours: 1.5, billableHours: 1.5 }])
    expect(recap.tasks.dueThisPeriod[0].assignee).toBe('Morgan')
    expect(recap.estimates.byTier).toMatchObject([{
      tier: 'Accountant', actualHours: 1.5, estimatedCost: 70, actualCost: 52.5, serviceValue: 240,
    }])
    expect(recap.estimates.profit.estimatedRevenue).toBe(320)
    expect(recap).toEqual(before)
    expect(after.employees).toEqual([])
  })

  it('uses the current team for estimates and the original accountant for actuals', () => {
    const recap = buildClientRecap({
      ...after,
      employees: [{ id: 'new', name: 'Riley', role: 'Accountant' }],
      clients: [{ ...after.clients[0], assignedBookkeeperIds: ['new'] }],
    }, { ...options, costRateVersions: [...options.costRateVersions,
      { userId: 'new', effectiveDate: '2026-01-01', rate: 45 }] })
    expect(recap.estimates.byTier).toMatchObject([{
      tier: 'Accountant', people: ['Morgan'], estimatedCost: 90, actualCost: 52.5,
    }])
  })

  it('keeps former staff information out of the non-owner response', () => {
    const staff = { ...options, includeFinancials: false }
    expect(buildClientRecap(after, staff)).toEqual(buildClientRecap({ ...after, inactiveEmployees: [] }, staff))
  })
})

describe('buildClientRecap — owner', () => {
  const r = buildClientRecap(data, ownerOpts)

  it('totals hours for the period only, with prior-period delta and by-staff', () => {
    expect(r.time.totalHours).toBe(16) // 10 + 5 + 1
    expect(r.time.billableHours).toBe(15)
    expect(r.time.priorHours).toBe(2)
    expect(r.time.deltaHours).toBe(14)
    expect(r.time.byStaff.find((s) => s.name === 'Avery').hours).toBe(11)
    expect(r.time.byStaff.find((s) => s.name === 'Jordan').hours).toBe(5)
  })

  it('buckets tasks due in the period (excluding July)', () => {
    expect(r.tasks.dueCount).toBe(2)
    expect(r.tasks.completedCount).toBe(1)
    expect(r.tasks.overdueCount).toBe(1) // sales tax due 08-20, not done, past today
  })

  it('detects sales-tax filing status + includes figures for the owner', () => {
    expect(r.salesTax.status).toBe('overdue')
    expect(r.salesTax.taskTitle).toBe('Monthly Sales Tax - CD')
    expect(r.salesTax.figures.taxCollected).toBe(80)
  })

  it('computes hourly revenue, reimbursements, realization and margin', () => {
    expect(r.billing.revenue).toBe(1500) // 15 billable h * 100
    expect(r.billing.reimbursementTotal).toBe(50) // July reimbursement excluded
    expect(r.profitability.realizedRate).toBeCloseTo(93.75, 2) // 1500 / 16
    expect(r.profitability.margin).toBe(920) // 1500 - (11*30 + 5*50)
    expect(r.profitability.laborCost).toBe(580)
  })
})

describe('buildClientRecap — staff (no financials)', () => {
  const r = buildClientRecap(data, { ...ownerOpts, includeFinancials: false, costRateVersions: [] })

  it('omits all financial data but keeps operational data', () => {
    expect(r.billing).toBeNull()
    expect(r.profitability).toBeNull()
    expect(r.salesTax.figures).toBeNull()
    // Operational data still present:
    expect(r.time.totalHours).toBe(16)
    expect(r.salesTax.status).toBe('overdue')
    expect(r.tasks.dueCount).toBe(2)
  })
})

describe('buildClientRecap — subscription + quarterly', () => {
  it('bills the monthly rate across the months in the period', () => {
    const r = buildClientRecap(data, {
      clientId: 'c2',
      periodType: 'quarter',
      period: '2026-Q3',
      today: '2026-09-30',
      includeFinancials: true,
      costRateVersions: [],
    })
    expect(r.billing.revenue).toBe(1500) // 500/mo * 3 months
    expect(r.billing.planNames).toEqual(['Core'])
    // e1 has no cost rate, so e1's time carries no labor cost — margin is the
    // full fee, not a withheld "—". See the profitability comment in
    // client-recap.js: no rate means no cost, not cost unknown.
    expect(r.profitability.laborCost).toBe(0)
    expect(r.profitability.margin).toBe(1500)
  })
})

/**
 * featreq-7c8f64d7 — labor cost is the PRINTED hours × the rate.
 *
 * The recap prints per-person hours at two decimals and a single client-level
 * labor cost. Under the owner's rule those two have to line up: pricing each
 * person's printed hours and adding the results IS the labor cost, so she can
 * check the recap with the byStaff list and a calculator.
 */
describe('buildClientRecap — labor cost off the printed hours', () => {
  const costData = {
    clients: [{ id: 'c1', name: 'Clover', billingMode: 'hourly', hourlyRate: 100, planIds: [] }],
    plans: [],
    employees: [
      { id: 'e1', name: 'Avery', role: 'Bookkeeper' },
      { id: 'e2', name: 'Jordan', role: 'Accountant' },
    ],
    // Seconds-precision minutes, so round-then-multiply and the old
    // multiply-then-round land on different pennies.
    timeEntries: [
      { employeeId: 'e1', clientId: 'c1', date: '2026-08-12', minutes: 613.4, billable: true },
      { employeeId: 'e2', clientId: 'c1', date: '2026-08-13', minutes: 487.9, billable: true },
    ],
    checklists: [],
    reimbursements: [],
  }
  const r = buildClientRecap(costData, {
    clientId: 'c1',
    periodType: 'month',
    period: '2026-08',
    today: '2026-08-25',
    includeFinancials: true,
    costRateVersions: [
      { userId: 'e1', effectiveDate: '1970-01-01', rate: 22.5 },
      { userId: 'e2', effectiveDate: '1970-01-01', rate: 31.75 },
    ],
  })

  it('prices each person at the hours the recap prints for them', () => {
    const avery = r.time.byStaff.find((s) => s.name === 'Avery')
    const jordan = r.time.byStaff.find((s) => s.name === 'Jordan')
    expect(avery.hours).toBe(10.22) // 613.4 min
    expect(jordan.hours).toBe(8.13) // 487.9 min
    // 10.22 × 22.5 = 229.95; 8.13 × 31.75 = 258.13 (258.1275, cent-rounded).
    expect(r.profitability.laborCost).toBe(229.95 + 258.13)
  })

  it('adds up from the byStaff rows a reader can see', () => {
    const rates = { Avery: 22.5, Jordan: 31.75 }
    const byHand = r.time.byStaff.reduce(
      (sum, s) => sum + Math.round(s.hours * rates[s.name] * 100),
      0,
    )
    expect(r.profitability.laborCost).toBe(byHand / 100)
  })

  it('is NOT the old exact-seconds figure — that is the send-back, twice over', () => {
    // (613.4/60)×22.5 + (487.9/60)×31.75, each cent-rounded, was $488.21.
    expect(r.profitability.laborCost).toBe(488.08)
    expect(r.profitability.laborCost).not.toBe(488.21)
  })

  /**
   * The hours TOTAL on the card is the sum of the byStaff rows under it. This
   * fixture separates the two: 10.22 + 8.13 = 18.35, while the raw 1101.3
   * minutes round to 18.36. The list is what she adds up.
   */
  it('totals the byStaff rows rather than rounding the seconds behind them', () => {
    expect(r.time.totalHours).toBe(18.35)
    expect(r.time.totalHours).toBe(
      r.time.byStaff.reduce((sum, s) => sum + Math.round(s.hours * 100), 0) / 100,
    )
    expect(r.time.billableHours).toBe(18.35)
  })

  it('subtracts vs-prior exactly, so Total − prior lands on the delta printed', () => {
    // All three sit on the same card; if the delta were rounded from the raw
    // seconds it would not equal the subtraction the reader can do by eye.
    expect(r.time.deltaHours).toBe(
      Math.round((r.time.totalHours - r.time.priorHours) * 100) / 100,
    )
  })
})

/**
 * ITEM 1, second half: "on the client recap it needs to keep everyone in the
 * same order month to month — so CFO hours, Accountant, Bookkeeper."
 *
 * The list used to sort by hours descending, so it reshuffled every month as
 * workload moved. Now it is tier then name, and the tier mapping is the one in
 * `recapStaffTier`: Owner -> CFO, Accountant -> Accountant, Bookkeeper ->
 * Bookkeeper, anything else -> Other, last.
 */
describe('buildClientRecap — fixed staff order', () => {
  const staff = [
    { id: 'cfo', name: 'Zara Owner', role: 'Owner' },
    { id: 'acct-b', name: 'Brenda Accountant', role: 'Accountant' },
    { id: 'acct-a', name: 'Adrian Accountant', role: 'Accountant' },
    { id: 'book', name: 'Casey Bookkeeper', role: 'Bookkeeper' },
    { id: 'unset', name: 'Alex Nobody' },
  ]
  const EXPECTED = [
    'Zara Owner',
    'Adrian Accountant',
    'Brenda Accountant',
    'Casey Bookkeeper',
    'Alex Nobody',
  ]

  /** Everyone logs time in `month`, with the hours deliberately reordered. */
  const monthOf = (month, minutesEach) => ({
    ...data,
    employees: staff,
    timeEntries: staff.map((s, index) => ({
      employeeId: s.id,
      clientId: 'c1',
      date: `${month}-05`,
      minutes: minutesEach[index],
      billable: true,
    })),
  })

  const order = (snapshot, period) =>
    buildClientRecap(snapshot, { ...ownerOpts, period, costRateVersions: [] }).time.byStaff.map(
      (row) => row.name,
    )

  it('lists CFO tier, then Accountant, then Bookkeeper, then unmapped', () => {
    expect(order(monthOf('2026-08', [60, 600, 30, 900, 45]), '2026-08')).toEqual(EXPECTED)
  })

  it('sorts by name inside a tier, not by hours', () => {
    const rows = buildClientRecap(monthOf('2026-08', [60, 600, 30, 900, 45]), {
      ...ownerOpts,
      costRateVersions: [],
    }).time.byStaff
    const accountants = rows.filter((row) => row.tier === 'Accountant')
    // Brenda logged 600 min to Adrian's 30 and still comes second.
    expect(accountants.map((row) => row.name)).toEqual(['Adrian Accountant', 'Brenda Accountant'])
  })

  it('produces the SAME order in two different months of different data', () => {
    const august = order(monthOf('2026-08', [60, 600, 30, 900, 45]), '2026-08')
    // September: every workload swapped, one person barely there.
    const september = order(monthOf('2026-09', [900, 15, 720, 5, 480]), '2026-09')
    expect(september).toEqual(august)
    expect(september).toEqual(EXPECTED)
  })

  it('tags every row with its tier so the page never has to guess', () => {
    const rows = buildClientRecap(monthOf('2026-08', [60, 600, 30, 900, 45]), {
      ...ownerOpts,
      costRateVersions: [],
    }).time.byStaff
    expect(rows.map((row) => row.tier)).toEqual([
      'CFO',
      'Accountant',
      'Accountant',
      'Bookkeeper',
      'Other',
    ])
  })

  it('omits a tier nobody logged time in, and the rest keep their order', () => {
    // Only the owner and the bookkeeper worked — no Accountant row appears, and
    // no zero placeholder is invented for one.
    const snapshot = {
      ...data,
      employees: staff,
      timeEntries: [
        { employeeId: 'book', clientId: 'c1', date: '2026-08-05', minutes: 300, billable: true },
        { employeeId: 'cfo', clientId: 'c1', date: '2026-08-06', minutes: 60, billable: true },
      ],
    }
    const rows = buildClientRecap(snapshot, { ...ownerOpts, costRateVersions: [] }).time.byStaff
    expect(rows.map((row) => row.name)).toEqual(['Zara Owner', 'Casey Bookkeeper'])
    expect(rows.some((row) => row.tier === 'Accountant')).toBe(false)
  })

  it('reports hours at two decimals, not one', () => {
    // 1213.2833 minutes = 20.2214h — the figure the owner disputed. One decimal
    // gave 20.2 and there was no second digit for the page to print.
    const snapshot = {
      ...data,
      employees: staff,
      timeEntries: [
        {
          employeeId: 'cfo',
          clientId: 'c1',
          date: '2026-08-05',
          minutes: 1213.2833,
          billable: true,
        },
      ],
    }
    const r = buildClientRecap(snapshot, { ...ownerOpts, costRateVersions: [] })
    expect(r.time.byStaff[0].hours).toBe(20.22)
    expect(r.time.totalHours).toBe(20.22)
  })
})

/**
 * featreq-926862e2 rework — the Time & hours section is now
 * ESTIMATE | ACTUAL | OVER/UNDER per role, with a Total row, and the four stat
 * tiles it replaced are gone.
 *
 * The contract the owner checks with a pen: every row subtracts, and the Total
 * row is the rows added up. The fixture is built so the naive implementations
 * fail — 613.4 + 487.9 minutes is 18.36h if you round the raw sum, and 18.35h
 * if you add the two printed rows, which is what she does.
 */
describe('buildClientRecap — the role table adds up', () => {
  const roleData = {
    clients: [
      {
        id: 'c1',
        name: 'Clover',
        billingMode: 'hourly',
        hourlyRate: 100,
        planIds: [],
        estimatedBookkeeperHours: 10,
        estimatedAccountantHours: 8,
      },
    ],
    plans: [],
    employees: [
      { id: 'e1', name: 'Avery', role: 'Bookkeeper' },
      { id: 'e2', name: 'Jordan', role: 'Accountant' },
    ],
    timeEntries: [
      { employeeId: 'e1', clientId: 'c1', date: '2026-08-12', minutes: 613.4, billable: true },
      { employeeId: 'e2', clientId: 'c1', date: '2026-08-13', minutes: 487.9, billable: true },
    ],
    checklists: [],
    reimbursements: [],
  }
  const opts = {
    clientId: 'c1',
    periodType: 'month',
    period: '2026-08',
    today: '2026-08-25',
    includeFinancials: true,
    costRateVersions: [],
  }
  const r = buildClientRecap(roleData, opts)
  const row = (tier) => r.time.byRole.find((entry) => entry.tier === tier)

  it('names each role by the people who filled it, in the fixed tier order', () => {
    expect(r.time.byRole.map((entry) => entry.tier)).toEqual(['Accountant', 'Bookkeeper'])
    expect(row('Accountant').people).toEqual(['Jordan'])
    expect(row('Bookkeeper').people).toEqual(['Avery'])
  })

  it('puts the estimate beside the actual, with a signed over/under per row', () => {
    expect(row('Bookkeeper')).toMatchObject({
      estimatedHours: 10,
      actualHours: 10.22,
      deltaHours: 0.22,
      direction: 'over',
    })
    expect(row('Accountant')).toMatchObject({
      estimatedHours: 8,
      actualHours: 8.13,
      deltaHours: 0.13,
      direction: 'over',
    })
  })

  it('subtracts every row exactly: over/under IS actual − estimate as printed', () => {
    for (const entry of r.time.byRole) {
      expect(entry.deltaHours).toBe(
        Math.round(entry.actualHours * 100 - entry.estimatedHours * 100) / 100,
      )
    }
  })

  it('totals the rows, and the Total over/under is the sum of the row over/unders', () => {
    const sum = (key) =>
      r.time.byRole.reduce((acc, entry) => acc + Math.round(entry[key] * 100), 0) / 100
    expect(r.time.roleTotals.estimatedHours).toBe(sum('estimatedHours')) // 18
    expect(r.time.roleTotals.actualHours).toBe(sum('actualHours')) // 18.35
    expect(r.time.roleTotals.deltaHours).toBe(sum('deltaHours')) // 0.35
    expect(r.time.roleTotals.deltaHours).toBe(0.35)
    expect(r.time.roleTotals.direction).toBe('over')
  })

  it('totals the DISPLAYED rows, not the raw seconds behind them', () => {
    // 1101.3 minutes rounds to 18.36h; the two printed rows add to 18.35h.
    expect(r.time.roleTotals.actualHours).toBe(18.35)
    // And it is the same total the by-staff list and the estimates panel report.
    expect(r.time.roleTotals.actualHours).toBe(r.time.totalHours)
    expect(r.estimates.hours.actual).toBe(r.time.totalHours)
    expect(r.estimates.hours.delta).toBe(r.time.roleTotals.deltaHours)
  })

  it('mirrors the same rows into the owner-only priced payload', () => {
    expect(r.estimates.byTier.map((entry) => entry.tier)).toEqual(
      r.time.byRole.map((entry) => entry.tier),
    )
    for (const entry of r.estimates.byTier) {
      expect(entry).toMatchObject(row(entry.tier))
    }
  })

  it('multiplies the MONTHLY estimate by twelve for a yearly recap', () => {
    // A client on file since 2025, viewed once the year is over: all twelve months
    // count (featreq-8dffdff7 trims only months before the start or not yet begun).
    const y = buildClientRecap(
      { ...roleData, clients: [{ ...roleData.clients[0], createdAt: '2025-01-15T15:00:00.000Z' }] },
      { ...opts, periodType: 'year', period: '2026', today: '2026-12-31' },
    )
    expect(y.monthsInPeriod).toBe(12)
    expect(y.periodLabel).toBe('2026')
    expect(y.range).toEqual({ start: '2026-01-01', end: '2026-12-31' })
    expect(y.time.byRole.find((entry) => entry.tier === 'Bookkeeper').estimatedHours).toBe(120)
    expect(y.time.byRole.find((entry) => entry.tier === 'Accountant').estimatedHours).toBe(96)
    expect(y.time.roleTotals.estimatedHours).toBe(216)
    // The August hours are inside 2026, so the actual side is unchanged and the
    // year is badly under its plan.
    expect(y.time.roleTotals.actualHours).toBe(18.35)
    expect(y.time.roleTotals.deltaHours).toBe(-197.65)
    expect(y.time.roleTotals.direction).toBe('under')
    // A year-shaped period gets no end-of-MONTH projection.
    expect(y.projection).toBeNull()
  })

  it('gives an unestimated role no variance of its own, and says why', () => {
    // Someone whose staff role was never set lands in 'Other', which has no
    // estimate field. Their hours are real and still count toward the Total.
    const withOther = {
      ...roleData,
      employees: [...roleData.employees, { id: 'e3', name: 'Sam' }],
      timeEntries: [
        ...roleData.timeEntries,
        { employeeId: 'e3', clientId: 'c1', date: '2026-08-14', minutes: 120, billable: true },
      ],
    }
    const o = buildClientRecap(withOther, opts)
    const other = o.time.byRole.find((entry) => entry.tier === 'Other')
    expect(other.estimatedHours).toBeNull()
    expect(other.deltaHours).toBeNull()
    expect(other.direction).toBeNull()
    expect(other.actualHours).toBe(2)
    // Unplanned work IS over plan, so the Total counts it — and the payload
    // names the role so the page can print the reason.
    expect(o.time.roleTotals.actualHours).toBe(20.35)
    expect(o.time.roleTotals.deltaHours).toBe(2.35)
    expect(o.time.unestimatedRoles).toEqual(['Other'])
  })

  it('shows a role that was estimated but never worked, at zero actual', () => {
    // The CFO estimate is set and the owner logged nothing: this is the row
    // that catches "we planned eight hours of CFO time and did none of it".
    const cfo = buildClientRecap(
      {
        ...roleData,
        clients: [{ ...roleData.clients[0], estimatedCfoHours: 8 }],
      },
      opts,
    )
    const cfoRow = cfo.time.byRole.find((entry) => entry.tier === 'CFO')
    expect(cfoRow.people).toEqual([])
    expect(cfoRow.actualHours).toBe(0)
    expect(cfoRow.deltaHours).toBe(-8)
    expect(cfoRow.direction).toBe('under')
  })

  it('reports no estimate at all rather than a column of zeros', () => {
    const bare = buildClientRecap(
      { ...roleData, clients: [{ ...roleData.clients[0], estimatedBookkeeperHours: undefined, estimatedAccountantHours: undefined }] },
      opts,
    )
    expect(bare.time.hasEstimate).toBe(false)
    expect(bare.time.roleTotals.estimatedHours).toBeNull()
    expect(bare.time.roleTotals.deltaHours).toBeNull()
    expect(bare.time.roleTotals.direction).toBeNull()
    expect(bare.time.byRole.every((entry) => entry.estimatedHours === null)).toBe(true)
    expect(bare.time.whereToSetEstimates).toMatch(/Estimated monthly hours/)
  })

  /**
   * Staff get the TABLE but not the PLAN.
   *
   * Hours worked are operational; how many hours the firm intended to spend on
   * a client is planning data set on the Client page, which staff do not
   * manage — the same call the Board's scoping makes. So a staff payload keeps
   * the rows, the order and the actual hours (identical to the owner's, so the
   * two can never disagree) and em-dashes the estimate and over/under columns.
   */
  describe('staff see the actual column and none of the plan', () => {
    const staff = buildClientRecap(roleData, { ...opts, includeFinancials: false, costRateVersions: [] })

    it('keeps the same rows, in the same order, with the same actual hours', () => {
      expect(staff.time.byRole.map((entry) => entry.tier)).toEqual(['Accountant', 'Bookkeeper'])
      expect(staff.time.byRole.map((entry) => entry.actualHours)).toEqual([8.13, 10.22])
      expect(staff.time.roleTotals.actualHours).toBe(18.35)
      expect(staff.time.totalHours).toBe(18.35)
    })

    it('carries NO estimated hours and NO variance anywhere in the payload', () => {
      for (const entry of staff.time.byRole) {
        expect(entry.estimatedHours).toBeNull()
        expect(entry.deltaHours).toBeNull()
        expect(entry.direction).toBeNull()
      }
      expect(staff.time.roleTotals.estimatedHours).toBeNull()
      expect(staff.time.roleTotals.deltaHours).toBeNull()
      expect(staff.time.roleTotals.direction).toBeNull()
      expect(staff.estimates).toBeNull()
      // The owner's own numbers, checked against the same fixture, so this test
      // fails if the redaction is ever quietly dropped.
      expect(r.time.roleTotals.estimatedHours).toBe(18)
    })

    it('says the estimates are HIDDEN, not absent — the page must not offer to set them', () => {
      expect(staff.time.estimatesVisible).toBe(false)
      expect(staff.time.hasEstimate).toBe(false)
      expect(staff.time.unestimatedRoles).toEqual([])
      // The owner, on the very same client, does have estimates on file.
      expect(r.time.estimatesVisible).toBe(true)
      expect(r.time.hasEstimate).toBe(true)
    })

    it('drops a role that was estimated but never worked — nothing is left to say', () => {
      const cfo = buildClientRecap(
        { ...roleData, clients: [{ ...roleData.clients[0], estimatedCfoHours: 8 }] },
        { ...opts, includeFinancials: false, costRateVersions: [] },
      )
      expect(cfo.time.byRole.some((entry) => entry.tier === 'CFO')).toBe(false)
      // It carried 0.00 actual hours, so dropping it moves no total.
      expect(cfo.time.roleTotals.actualHours).toBe(18.35)
    })

    it('leaks no cost, rate or profit figure', () => {
      expect(JSON.stringify(staff)).not.toMatch(/costRate|laborCost|estimatedCost|margin/i)
    })
  })
})

describe('buildClientRecap — sales-tax edge cases', () => {
  it('reports not_started when there is no tax task in the period', () => {
    const r = buildClientRecap(data, { ...ownerOpts, period: '2026-09' })
    expect(r.salesTax.status).toBe('not_started')
  })

  it('reports done when the tax task is complete', () => {
    const done = {
      ...data,
      checklists: [{ id: 'k1', title: 'Sales Tax', clientId: 'c1', assigneeId: 'e1', dueDate: '2026-08-20', items: [{ done: true }] }],
    }
    expect(buildClientRecap(done, ownerOpts).salesTax.status).toBe('done')
  })
})

/**
 * The KLC billing master's recap: "recap at each sub and then master level".
 *
 * The contract under test is that this ADDS and never recomputes — a master
 * holds no time of its own, so every figure has to be traceable to a sub recap
 * that already exists. Each assertion is therefore written against the SUB
 * recaps rather than against a hand-computed constant: if the per-client math
 * ever changes, these must move with it rather than pinning an old answer.
 */
describe('buildMasterRecap', () => {
  const master = { id: 'm1', name: 'KLC Master' }
  const sub = (clientId, over = {}) =>
    buildClientRecap(data, { ...ownerOpts, clientId, ...over })

  const clover = sub('c1')
  const northstar = sub('c2')
  const rolled = buildMasterRecap({ master, subRecaps: [clover, northstar] })

  it('is the master, and names the subs behind it', () => {
    expect(rolled.client).toEqual({ id: 'm1', name: 'KLC Master', billingMode: null })
    expect(rolled.isBillingMaster).toBe(true)
    expect(rolled.subs.map(({ id, name }) => ({ id, name }))).toEqual([
      { id: 'c1', name: 'Clover' },
      { id: 'c2', name: 'Northstar' },
    ])
    expect(rolled.period).toBe('2026-08')
    expect(rolled.periodLabel).toBe(clover.periodLabel)
  })

  it('sums billed revenue and reimbursements', () => {
    expect(rolled.billing.revenue).toBe(clover.billing.revenue + northstar.billing.revenue)
    expect(rolled.billing.reimbursementTotal).toBe(
      clover.billing.reimbursementTotal + northstar.billing.reimbursementTotal,
    )
    // A master has no billing machinery of its own.
    expect(rolled.billing.billingMode).toBeNull()
    expect(rolled.billing.hourlyRate).toBeNull()
    // Each reimbursement says which company it belongs to.
    expect(rolled.billing.reimbursements[0].client).toBe('Clover')
  })

  it('adds the subs’ service values and compares the sum with the combined invoice', () => {
    // featreq-6c27b7c5: the Billing tiles on a master are real sums too.
    const summed = Math.round(
      (clover.estimates.profit.serviceValue + northstar.estimates.profit.serviceValue) * 100,
    ) / 100
    expect(rolled.estimates.profit.serviceValue).toBe(summed)
    expect(rolled.estimates.profit.serviceValueDelta).toBe(
      Math.round((summed - rolled.billing.revenue) * 100) / 100,
    )
    for (const row of rolled.estimates.byTier) {
      expect(typeof row.serviceValue).toBe('number')
    }
    expect(
      Math.round(rolled.estimates.byTier.reduce((sum, row) => sum + row.serviceValue, 0) * 100) / 100,
    ).toBe(rolled.estimates.profit.serviceValue)
  })

  it('sums labor cost and margin', () => {
    expect(rolled.profitability.laborCost).toBe(
      clover.profitability.laborCost + northstar.profitability.laborCost,
    )
    expect(rolled.profitability.margin).toBe(
      clover.profitability.margin + northstar.profitability.margin,
    )
  })

  it('sums hours, and merges a person who works more than one company', () => {
    expect(rolled.time.totalHours).toBe(clover.time.totalHours + northstar.time.totalHours)
    expect(rolled.time.billableHours).toBe(
      clover.time.billableHours + northstar.time.billableHours,
    )
    // Avery logged 11h on Clover and 2h on Northstar — one person, 13 hours.
    const avery = rolled.time.byStaff.filter((row) => row.name === 'Avery')
    expect(avery).toHaveLength(1)
    expect(avery[0].hours).toBe(13)
    expect(rolled.time.roleTotals.actualHours).toBe(rolled.time.totalHours)
  })

  it('sums the estimate side, and says which subs had nothing planned', () => {
    const estimated = buildClientRecap(
      {
        ...data,
        clients: data.clients.map((c) =>
          c.id === 'c1' ? { ...c, estimatedBookkeeperHours: 8 } : c,
        ),
      },
      ownerOpts,
    )
    const withPlan = buildMasterRecap({ master, subRecaps: [estimated, northstar] })
    expect(withPlan.estimates.hasEstimate).toBe(true)
    expect(withPlan.estimates.hours.estimated).toBe(estimated.estimates.hours.estimated)
    expect(withPlan.estimates.unestimatedSubs).toEqual(['Northstar'])
    expect(withPlan.estimates.profit.actualRevenue).toBe(withPlan.billing.revenue)
    // A rate cannot be rolled up; the costs beside it still are.
    expect(withPlan.estimates.byTier.every((row) => row.costRate === null)).toBe(true)
  })

  it('sums the task counts and tags each task with its company', () => {
    expect(rolled.tasks.dueCount).toBe(clover.tasks.dueCount + northstar.tasks.dueCount)
    expect(rolled.tasks.overdueCount).toBe(
      clover.tasks.overdueCount + northstar.tasks.overdueCount,
    )
    expect(rolled.tasks.dueThisPeriod[0].client).toBe('Clover')
  })

  // A staff payload that reported three companies' money because the fourth
  // was redacted would be a worse leak than the redaction prevents.
  it('withholds every financial section unless EVERY sub carried one', () => {
    const staffSub = sub('c2', { includeFinancials: false, costRateVersions: [] })
    const mixed = buildMasterRecap({ master, subRecaps: [clover, staffSub] })
    expect(mixed.includeFinancials).toBe(false)
    expect(mixed.billing).toBeNull()
    expect(mixed.profitability).toBeNull()
    expect(mixed.estimates).toBeNull()
    // The operational side still rolls up.
    expect(mixed.time.totalHours).toBe(clover.time.totalHours + staffSub.time.totalHours)
  })

  it('rolls up nothing that cannot honestly be added', () => {
    expect(rolled.salesTax).toBeNull()
    expect(rolled.projection).toBeNull()
  })

  it('returns null for a master with no subs — that is misconfiguration, not a zero', () => {
    expect(buildMasterRecap({ master, subRecaps: [] })).toBeNull()
    expect(buildMasterRecap({ master: null, subRecaps: [clover] })).toBeNull()
  })
})
