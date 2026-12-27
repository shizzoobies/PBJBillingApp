// @vitest-environment node
import { expect, it } from 'vitest'
import { buildQboPayrollSource, qboPayrollPeriod } from './qbo-payroll-source.js'

function approvedDays(periodStart, entries) {
  const period = qboPayrollPeriod(periodStart)
  return buildQboPayrollSource({
    period, today: '2026-12-01', entries,
    roster: [{ userId: 'staff', name: 'Example', active: true }],
    weeks: period.weekStarts.map(weekStart => ({ userId: 'staff', weekStart, status: 'approved' })),
  }).people[0].days
}

it('holds a full block on both sides of a payroll boundary even when its client is identical', () => {
  const entries = ['2026-11-14', '2026-11-15'].map(date => ({
    id: 'slice-' + date, date, employeeId: 'staff', clientId: 'a', minutes: 60,
    groupId: 'one-block', groupAllocation: 'full',
  }))
  for (const [period, date] of [['2026-11-01', entries[0].date], ['2026-11-15', entries[1].date]]) {
    expect(approvedDays(period, entries)).toEqual([{ date, appHours: 1, minutes: 60,
      allocations: [{ clientId: null, reason: 'full_cross_period', appHours: 1, minutes: 60 }] }])
  }
})

it('rounds recorded client shares to the exact payroll day with a stable tie break', () => {
  const entries = ['b', 'a'].map(clientId => ({
    id: clientId, clientId, employeeId: 'staff', date: '2026-11-04', minutes: 0.6,
    groupId: 'recorded-split', groupAllocation: 'custom',
  }))
  const expected = approvedDays('2026-11-01', entries)
  expect(expected[0].minutes).toBe(1)
  expect(expected[0].allocations.map(({ clientId, minutes }) => [clientId, minutes])).toEqual([['a', 1], ['b', 0]])
  expect(approvedDays('2026-11-01', [...entries].reverse())).toEqual(expected)
})

it('separates marked internal work from customer hours and unresolved time', () => {
  const entries = [
    { clientId: 'internal', minutes: 60 },
    { isAdministrative: true, minutes: 20 },
    { isAdministrative: true, minutes: 40 },
    { description: 'Training', billable: false, minutes: 30 },
  ].map((entry, index) => ({ ...entry, id: String(index), date: '2026-11-04', employeeId: 'staff' }))
  expect(approvedDays('2026-11-01', entries)[0].allocations).toEqual([
    { clientId: 'internal', minutes: 60, appHours: 1 },
    { clientId: null, reason: 'internal', minutes: 60, appHours: 1 },
    { clientId: null, reason: 'unassigned', minutes: 30, appHours: 0.5 },
  ])
  const group = entries.slice(2).map(entry => ({ ...entry, minutes: 30, groupId: 'shared', groupAllocation: 'full' }))
  expect(approvedDays('2026-11-01', group)[0].allocations).toEqual([
    { clientId: null, reason: 'full_multi_client', minutes: 30, appHours: 0.5 },
  ])
})
