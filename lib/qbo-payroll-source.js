import { displayHours, duplicateFullSliceIds } from './payroll-cost.js'
import { payrollHoursOf } from './payroll-week-approvals.js'
import { isRealDate, payPeriodOf, sundayOf } from './payroll-week-checks.js'
import { periodPaidEligibility } from './payroll-week-lock.js'
import { isPayrollTestEmployee } from './payroll-review-notices.js'

export class QboPayrollStoreError extends Error {
  constructor(status, message) {
    super(message)
    this.name = 'QboPayrollStoreError'
    this.status = status
    this.statusCode = status
  }
}

export function qboPayrollPeriod(periodStart) {
  if (isRealDate(periodStart) && periodStart >= '0001-01-01') {
    const period = payPeriodOf(periodStart)
    if (period.start === periodStart && isRealDate(period.end)) return period
  }
  throw new QboPayrollStoreError(400, 'Choose the start of a two-week payroll period.')
}

export function qboPeople(rows) {
  return rows.filter((row) => row.userId && !isPayrollTestEmployee(row.userId))
    .map(({ userId, name, active }) => ({ userId, name, active: active === true }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.userId.localeCompare(b.userId))
}

const clientOf = (entry) => entry.isAdministrative === true ? null : entry.clientId || null
export const isInternalAllocation = (row) => row.clientId === null && row.reason === 'internal'
const clientOrder = (a, b) => a === b ? 0 : a === null ? 1 : b === null || a < b ? -1 : 1
const fullGroupKey = (entry) => JSON.stringify([entry.employeeId, entry.groupId])
const allocationOrder = (a, b) => clientOrder(a.clientId, b.clientId)
  || (a.reason ?? '').localeCompare(b.reason ?? '')

function allocateDay(entries, groups, minutes) {
  const shares = new Map()
  for (const entry of entries) {
    const group = entry.groupAllocation === 'full' ? groups.get(fullGroupKey(entry)) : null
    // A full split gives each client the entire block for billing. Its one
    // payroll block has no recorded customer allocation when clients differ.
    let reason = null
    if (group?.crossesPeriod) reason = 'full_cross_period'
    else if (group?.clients.size > 1) reason = 'full_multi_client'
    else if (entry.isAdministrative === true) reason = 'internal'
    else if (clientOf(entry) === null) reason = 'unassigned'
    const clientId = reason ? null : clientOf(entry)
    const key = JSON.stringify([clientId, reason])
    const hundredths = Math.round(displayHours(Number(entry.minutes) || 0) * 100)
    if (!shares.has(key)) shares.set(key, { clientId, reason, hundredths: 0 })
    shares.get(key).hundredths += hundredths
  }
  const rows = [...shares.values()].map(({ clientId, reason, hundredths }) => {
    const minuteTenths = hundredths * 6
    return { clientId, ...(reason ? { reason } : {}), appHours: hundredths / 100,
      minutes: Math.floor(minuteTenths / 10), remainder: minuteTenths % 10 }
  })
  const remaining = minutes - rows.reduce((sum, row) => sum + row.minutes, 0)
  if (remaining < 0 || remaining > rows.length) {
    throw new QboPayrollStoreError(409, 'The client allocations do not match the daily payroll total.')
  }
  rows.sort((a, b) => b.remainder - a.remainder || allocationOrder(a, b))
  for (const row of rows.slice(0, remaining)) row.minutes += 1
  return rows.sort(allocationOrder).map(({ remainder: _remainder, ...allocation }) => allocation)
}

/** Read one committed payroll snapshot using local client IDs for allocation. */
export function buildQboPayrollSource({ period, roster, entries, weeks, today }) {
  const entriesByPerson = new Map()
  const groups = new Map()
  for (const entry of entries) {
    const date = typeof entry.date === 'string' ? entry.date.slice(0, 10) : ''
    if (!isRealDate(date)) continue
    if (entry.groupAllocation === 'full' && entry.groupId) {
      const key = fullGroupKey(entry)
      if (!groups.has(key)) groups.set(key, { clients: new Set(), crossesPeriod: false })
      const group = groups.get(key)
      group.clients.add(JSON.stringify([clientOf(entry), entry.isAdministrative === true]))
      if (date < period.start || date > period.end) group.crossesPeriod = true
    }
    if (date < period.start || date > period.end) continue
    if (!entriesByPerson.has(entry.employeeId)) entriesByPerson.set(entry.employeeId, [])
    entriesByPerson.get(entry.employeeId).push({ ...entry, date })
  }
  const weeksByPerson = new Map(weeks.map((week) => [JSON.stringify([week.userId, week.weekStart]), week]))
  const people = qboPeople(roster).flatMap((person) => {
    // The workspace reads by day and entry ID descending. Preserve the same
    // winning slice if parts of a full split were moved across dates.
    const mine = (entriesByPerson.get(person.userId) ?? []).sort((a, b) =>
      b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
    const hasTime = new Set(mine.map((entry) => sundayOf(entry.date)))
    const rows = period.weekStarts.map((weekStart) => weeksByPerson.get(JSON.stringify([person.userId, weekStart])))
    if (!mine.length && rows.every((row) => !row)) return []
    const eligibility = periodPaidEligibility({
      rows, hasTime: period.weekStarts.map((weekStart) => hasTime.has(weekStart)), today, periodEnd: period.end,
    })
    const days = []
    if (eligibility.state === 'paid' || eligibility.state === 'ready') {
      const repeats = duplicateFullSliceIds(mine)
      const byDay = new Map()
      for (const entry of mine) {
        if (repeats.has(entry.id)) continue
        if (!byDay.has(entry.date)) byDay.set(entry.date, [])
        byDay.get(entry.date).push(entry)
      }
      for (const [date, dayEntries] of byDay) {
        const appHours = payrollHoursOf(dayEntries)
        const minutes = Math.round(appHours * 60)
        days.push({ date, appHours, minutes, allocations: allocateDay(dayEntries, groups, minutes) })
      }
      days.reverse()
    }
    const weekLocks = rows.map((row) => ['approved', 'paid'].includes(row?.status) ? row.status : null)
    return [{ ...person, eligibility: eligibility.state, weeks: eligibility.weeks, weekLocks,
      appHours: payrollHoursOf(mine), days }]
  })
  return { periodStart: period.start, periodEnd: period.end, people }
}
