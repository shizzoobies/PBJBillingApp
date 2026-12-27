import { expect, test } from 'vitest'
import { endedPeriod, practiceSnapshot, practiceBrief } from './practice-manager.js'
import { AppDataStore } from '../db/store.js'

function sample() {
  const client = { id: 'c', name: 'Sample Studio', monthlyRate: 450, billingMode: 'subscription', estimatedBookkeeperHours: 5 }
  const timeEntries = [7, 8, 9].map((h, i) => ({ id: String(i), employeeId: 'e', clientId: 'c', minutes: h * 60,
    date: ['2026-09-16', '2026-10-16', '2026-11-16'][i], billable: true, description: 'private note' }))
  return { data: { clients: [client], employees: [{ id: 'e', role: 'Bookkeeper', name: 'Sample' }],
    timeEntries, plans: [], recurringReimbursements: [], reimbursements: [], checklists: [] },
    today: '2026-12-10', approvals: [], invoices: [], comparisons: [], reviews: [],
    rates: { billRateVersions: [], costRateVersions: [{ userId: 'e', effectiveDate: '2026-01-01', rate: 42 }] } }
}

test('uses full recorded months, historical cost and the planned rate', () => {
  const input = sample()
  input.data.timeEntries.push({ ...input.data.timeEntries[0], date: '2026-12-01', minutes: 900 })
  input.rates.costRateVersions.push({ userId: 'e', effectiveDate: '2026-11-01', rate: 50 })
  const snapshot = practiceSnapshot(input)
  expect(snapshot.months).toEqual(['2026-09', '2026-10', '2026-11'])
  expect(snapshot.clients[0]).toMatchObject({ hours: 24, revenue: 1350, cost: 1080, margin: 270, review: true,
    proposal: { proposed: 720, fee: 450, delta: 270, rate: 90 } })
  expect(input.data.clients[0].monthlyRate).toBe(450)
  expect(practiceBrief(snapshot, { focus: 'pricing' }).potentialMonthlyFees).toBe(270)
  expect(JSON.stringify(snapshot)).not.toContain('private note')
})

test('partial coverage, missing estimates, hourly billing and one-off spikes never suggest a new fee', () => {
  for (const mutate of [
    s => s.data.timeEntries.pop(),
    s => { s.data.clients[0].estimatedBookkeeperHours = null },
    s => { s.data.clients[0].billingMode = 'hourly' },
    s => { s.data.timeEntries[0].minutes = 60; s.data.timeEntries[1].minutes = 60 },
    s => { s.data.timeEntries[0].minutes = 30; s.data.timeEntries[1].minutes = 330; s.data.timeEntries[2].minutes = 330 },
  ]) {
    const input = sample()
    mutate(input)
    const c = practiceSnapshot(input).clients[0]
    expect(c.proposal).toBeNull()
    expect(c.hold).toBeTruthy()
  }
})

test('scope tracks added services and known growth, without treating missing numbers as zero', () => {
  const input = sample()
  input.data.clients[0].estimatedBookkeeperHours = 10
  input.rates.costRateVersions = []
  input.comparisons.push({ clientId: 'c', prior: null, current: 45, before: [],
    after: [{ serviceId: 'new', name: 'Reconciliation' }] })
  const c = practiceSnapshot(input).clients[0]
  expect(c).toMatchObject({ review: true, margin: null, incomplete: true, grew: false, scope: { added: ['Reconciliation'] } })
  input.comparisons[0].prior = 0
  expect(practiceSnapshot(input).clients[0].grew).toBe(true)
})

test('payroll mirrors rejections and approvals for the last completed period', () => {
  const input = sample()
  const { weekStarts } = endedPeriod(input.today)
  expect(weekStarts).toEqual(['2026-11-15','2026-11-22'])
  const person = () => practiceSnapshot(input).payroll.people[0]
  expect(person().weeks[0].status).toBe('Missing submission')
  input.data.weeklySubmissions = [{ userId: 'e', weekStart: weekStarts[0], status: 'rejected' }]
  expect(person().weeks[0].status).toBe('Awaiting resubmission')
  expect(person().weeks[0].flags).toContain('Long day')
  input.approvals = [{ userId: 'e', weekStart: weekStarts[0], status: 'approved' }]
  expect(person().state).toBe('ready')
  input.approvals = weekStarts.map(weekStart => ({ userId: 'e', weekStart, status: 'paid' }))
  expect(person().state).toBe('paid')
  expect(practiceBrief(practiceSnapshot(input), { focus: 'payroll' })).not.toHaveProperty('clients')
})

test('briefing excludes closed and distant deadlines and bounds chat context', () => {
  const input = sample()
  const task = { dueDate: '2026-12-09', title: 'Draft', items: [{ done: false }] }
  input.data.checklists = [task, { ...task, deletedAt: input.today }, { ...task, items: [{done:true}] }, { ...task, dueDate:'2026-12-18' }]
  const snapshot = practiceSnapshot(input)
  expect(snapshot.tasks).toHaveLength(1)
  snapshot.clients = Array(40).fill(snapshot.clients[0])
  expect(practiceBrief(snapshot).overdueTasks).toBe(1)
  expect(practiceBrief(snapshot, { focus: 'scope' }).clients).toHaveLength(16)
  expect(practiceBrief(snapshot, { focus: 'scope', client: 'unknown' }).clients).toEqual([])
})

test('saved comparison projection uses the most recent row only', async () => {
  const pool = { query: async sql => {
    expect(sql).toMatch(/select distinct on[\s\S]*sequence desc/i)
    return { rows: [{ clientId: 'c', prior: 0, current_count: 42, note: 'private' }, { clientId: 'c', prior: 53 }] }
  } }
  expect(await AppDataStore.prototype.listPracticeScopes.call({ pool })).toEqual([
    { clientId: 'c', prior: 0, current: 42, before: [], after: [] },
  ])
})
