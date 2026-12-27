import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { firmToday } from './firm-time.js'
import { isInternalAllocation } from './qbo-payroll-source.js'
import { addDaysIso, isRealDate, payPeriodOf } from './payroll-week-checks.js'
import {
  createQboProvider, openQboTokens, QboError, readQboConfig, sealQboTokens, validQboId,
} from './qbo-provider.js'

const previewLifetime = 10 * 60_000
const refreshSkew = 60_000
const dateKey = (employeeId, date) => JSON.stringify([employeeId, date])
const allocationKey = (employeeId, date, clientId, reason) => JSON.stringify([employeeId, date, clientId, clientId ? null : reason ?? null])
const allocationSortKey = ({ clientId, reason }) => JSON.stringify([clientId, reason ?? null])
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const sortBy = (key) => (a, b) => key(a).localeCompare(key(b))
const sourceFingerprint = (source) => hash([
  source.periodStart, source.periodEnd,
  [...source.people].sort(sortBy((person) => person.userId)).map((person) => [
    person.userId, person.name, person.active, person.eligibility, person.weeks, person.weekLocks, person.appHours,
    [...person.days].sort(sortBy((day) => day.date)).map((day) => [
      day.date, day.minutes, day.appHours,
      [...(day.allocations ?? [])].sort(sortBy(allocationSortKey)).map((row) => [
        row.clientId, row.minutes, row.appHours, row.reason,
      ]),
    ]),
  ]),
])
const changedPreview = () => new QboError('qbo_preview_changed', 'Payroll or QuickBooks changed. Review a new preview before sending.')
const remoteChange = () => new QboError('qbo_remote_changed', 'A matching time activity was added, removed, or edited in QuickBooks. Review it there before sending.')

function externalMapping(row) {
  return { employeeId: row.userId, qboEmployeeId: row.qboEmployeeId }
}

function mappingSnapshot(rows, localKey, remoteKey) {
  return JSON.stringify(rows.map((row) => JSON.stringify([row[localKey], row[remoteKey]])).sort())
}

function validMappingExpectation(rows, realmId, localKey, remoteKey) {
  return validQboId(realmId) && Array.isArray(rows) && rows.length <= 1000 &&
    rows.every((row) => typeof row?.[localKey] === 'string' && row[localKey].trim() && validQboId(row[remoteKey]))
}

function requireMappingSnapshot(existing, expected, localKey, remoteKey, kind) {
  if (mappingSnapshot(existing, localKey, remoteKey) !== mappingSnapshot(expected, localKey, remoteKey)) {
    throw changedMappings(kind)
  }
}

function changedMappings(kind) {
  const label = kind === 'employee' ? 'Employee' : 'Customer'
  return new QboError(`qbo_${kind}_mappings_changed`,
    `${label} mappings or the connected company changed. Reload the ${kind} directory before saving your changes.`)
}

function baseMarker(realmId, employeeId, date, clientId) {
  const day = 'PBJ payroll export ' + hash([realmId, employeeId, date]).slice(0, 32) + '/'
  return clientId === undefined ? day : day + hash(clientId).slice(0, 16) + '/'
}

function overlappingActivity(records, realmId, row, previous) {
  const prefix = baseMarker(realmId, row.employeeId, row.date)
  const owned = new Map([...previous.values()].filter((entry) => entry.providerId &&
    entry.employeeId === row.employeeId && entry.date === row.date).map((entry) => [entry.providerId, entry]))
  for (const record of records) {
    const stored = owned.get(record.Id)
    if (stored) {
      if (!exactStoredActivity(record, stored)) return true
      owned.delete(record.Id)
    } else if (record.EmployeeRef?.value === row.qboEmployeeId || String(record.Description ?? '').startsWith(prefix)) {
      return true
    }
  }
  return owned.size > 0
}

function exactActivity(row, target, marker) {
  return row?.NameOf === 'Employee' && row.EmployeeRef?.value === target.qboEmployeeId &&
    (isInternalAllocation(target) ? row.CustomerRef == null : row.CustomerRef?.value === target.qboCustomerId) &&
    row.TxnDate === target.date && row.Description === marker &&
    (row.BillableStatus === undefined || row.BillableStatus === 'NotBillable') &&
    (Number(row.Hours ?? 0) * 60 + Number(row.Minutes ?? 0)) === target.minutes &&
    validQboId(row.Id) && validQboId(row.SyncToken)
}

function exactStoredActivity(row, ledger) {
  return exactActivity(row, ledger, ledger.marker) && row.Id === ledger.providerId && row.SyncToken === ledger.syncToken
}

function intendedVersion(intent) {
  return intent.action === 'create' ? '0' : String(BigInt(intent.syncToken) + 1n)
}

function writePayload(date, intent) {
  const identity = { Id: intent.providerId, SyncToken: intent.syncToken }
  if (intent.action === 'delete') return identity
  return {
    ...(intent.action === 'update' ? { ...identity, sparse: true } : {}),
    TxnDate: date,
    NameOf: 'Employee',
    EmployeeRef: { value: intent.qboEmployeeId },
    ...(intent.qboCustomerId == null ? {} : { CustomerRef: { value: intent.qboCustomerId } }),
    Hours: Math.floor(intent.targetMinutes / 60),
    Minutes: intent.targetMinutes % 60,
    BillableStatus: 'NotBillable',
    Description: intent.marker,
  }
}

function intentMatches(intent, row) {
  return intent.action === row.action && intent.targetMinutes === row.minutes &&
    intent.qboEmployeeId === row.qboEmployeeId && intent.qboCustomerId === row.qboCustomerId
}

function finalLedger(entry, intent, activity) {
  return {
    ...entry, intent: null, minutes: intent.targetMinutes, qboEmployeeId: intent.qboEmployeeId,
    qboCustomerId: intent.qboCustomerId,
    providerId: activity?.Id ?? null, syncToken: activity?.SyncToken ?? null,
    marker: activity ? intent.marker : null,
  }
}

function getStatus(config, connection, now) {
  let reconnectRequired = Boolean(connection?.reconnectRequired)
  if (config && connection && !reconnectRequired) {
    try {
      const tokens = openQboTokens(config.key, connection.realmId, connection.encryptedTokens, config.environment)
      reconnectRequired = [tokens.refreshExpiresAt, tokens.refreshHardExpiresAt]
        .some((expiresAt) => expiresAt !== null && expiresAt <= now)
    } catch {
      reconnectRequired = true
    }
  }
  return {
    configured: Boolean(config),
    connected: Boolean(config && connection && !reconnectRequired),
    environment: config?.environment ?? 'sandbox',
    realmId: connection?.realmId ?? null,
    companyName: connection?.companyName ?? null,
    reconnectRequired,
  }
}

export function createQboService({ store, env = process.env, fetchImpl = fetch, clock = Date.now }) {
  const config = readQboConfig(env)
  const provider = config ? createQboProvider(config, fetchImpl, clock) : null
  const tokenKey = config && createHmac('sha256', config.key).update('pbj-qbo-' + config.environment + '-preview-v1').digest()

  function requireConfiguration() {
    if (!provider) throw new QboError('qbo_disabled', 'QuickBooks is not configured.', 503)
  }

  async function requireConnection(repo) {
    const connection = await repo.getConnection()
    if (!connection) throw new QboError('qbo_disconnected', 'Connect the QuickBooks company before continuing.')
    if (getStatus(config, connection, clock()).reconnectRequired) {
      throw new QboError('qbo_reconnect', 'Reconnect QuickBooks to continue.')
    }
    return connection
  }

  function withConnection(repo, connection) {
    let tokens = openQboTokens(config.key, connection.realmId, connection.encryptedTokens, config.environment)
    async function requireReconnect() {
      await repo.putConnection({ ...connection, reconnectRequired: true })
      throw new QboError('qbo_reconnect', 'Reconnect QuickBooks to continue.')
    }
    async function refresh() {
      try {
        tokens = await provider.refresh(tokens)
      } catch (error) {
        if (['qbo_reconnect', 'qbo_unauthorized'].includes(error.code)) return requireReconnect()
        throw error
      }
      connection = { ...connection, encryptedTokens: sealQboTokens(config.key, connection.realmId, tokens, config.environment) }
      await repo.putConnection(connection)
    }
    return async (call) => {
      if (tokens.accessExpiresAt <= clock() + refreshSkew) await refresh()
      try {
        return await call(connection.realmId, tokens)
      } catch (error) {
        if (error.code !== 'qbo_unauthorized') throw error
        await refresh()
        try {
          return await call(connection.realmId, tokens)
        } catch (retried) {
          if (retried.code === 'qbo_unauthorized') return requireReconnect()
          throw retried
        }
      }
    }
  }

  function sign(value) {
    const body = Buffer.from(JSON.stringify(value)).toString('base64url')
    return body + '.' + createHmac('sha256', tokenKey).update(body).digest('base64url')
  }

  function verifyPreview(token, ownerId, realmId, periodStart) {
    try {
      if (typeof token !== 'string' || token.length > 2048) throw new Error()
      const [body, signature, extra] = token.split('.')
      if (!body || !signature || extra !== undefined) throw new Error()
      const actual = Buffer.from(signature, 'base64url')
      const expected = createHmac('sha256', tokenKey).update(body).digest()
      if (actual.length !== expected.length || actual.toString('base64url') !== signature ||
          !timingSafeEqual(actual, expected)) throw new Error()
      const value = JSON.parse(Buffer.from(body, 'base64url'))
      if (value.ownerId !== ownerId || value.realmId !== realmId || value.periodStart !== periodStart ||
          !Number.isFinite(value.expiresAt) || value.expiresAt <= clock()) throw new Error()
      return value.fingerprint
    } catch {
      throw changedPreview()
    }
  }

  async function sourceOf(repo, periodStart) {
    if (!isRealDate(periodStart) || periodStart < '0001-01-01' || payPeriodOf(periodStart).start !== periodStart) {
      throw new QboError('qbo_bad_period', 'Choose the start of a two-week payroll period.', 400)
    }
    const source = await (repo.getQboPayrollSource
      ? repo.getQboPayrollSource(periodStart)
      : store.getQboPayrollSource(periodStart))
    if (!source || source.periodStart !== periodStart || source.periodEnd !== addDaysIso(periodStart, 13)) {
      throw new QboError('qbo_bad_period', 'Choose a valid two-week pay period.', 400)
    }
    return source
  }

  async function verifyRemote(repo, entry, call, onDate) {
    const pending = entry.intent
    if (pending?.action === 'create') {
      const hits = (await onDate(entry.date)).filter((record) => record.Description === pending.marker)
      if (hits.length === 0) return entry
      if (hits.length !== 1 || hits[0].SyncToken !== intendedVersion(pending) ||
          !exactActivity(hits[0], { ...entry, qboEmployeeId: pending.qboEmployeeId,
            qboCustomerId: pending.qboCustomerId, minutes: pending.targetMinutes }, pending.marker)) {
        throw remoteChange()
      }
      const result = finalLedger(entry, pending, hits[0])
      await repo.putLedger(result)
      return result
    }
    if (!entry.providerId) return entry
    const record = await call((realm, tokens) => provider.activity(realm, tokens, entry.providerId))
    if (pending?.action === 'delete' && !record) {
      const result = finalLedger(entry, pending, null)
      await repo.putLedger(result)
      return result
    }
    if (pending?.action === 'update' && record?.SyncToken === intendedVersion(pending) &&
        exactActivity(record, { ...entry, qboEmployeeId: pending.qboEmployeeId,
          qboCustomerId: pending.qboCustomerId, minutes: pending.targetMinutes }, pending.marker)) {
      const result = finalLedger(entry, pending, record)
      await repo.putLedger(result)
      return result
    }
    if (!exactStoredActivity(record, entry)) throw remoteChange()
    return entry
  }

  async function makePlan(repo, connection, call, periodStart) {
    const realmId = connection.realmId
    const source = await sourceOf(repo, periodStart)
    const sourceHash = sourceFingerprint(source)
    const mappings = new Map((await repo.listMappings(realmId)).map((row) => [row.userId, row.qboEmployeeId]))
    const customerMappings = new Map((await repo.listCustomerMappings(realmId)).map((row) => [row.clientId, row.qboCustomerId]))
    const mappingCounts = new Map()
    for (const id of customerMappings.values()) mappingCounts.set(id, (mappingCounts.get(id) ?? 0) + 1)
    const clients = new Map((await store.listQboClients()).map((row) => [row.clientId, row]))
    const ledger = await repo.listLedger(realmId, periodStart)
    if (config.environment !== 'sandbox' && ledger.some(entry => entry.intent)) {
      throw new QboError('qbo_pending_review', 'An earlier export is pending. Ask Alex to check it before previewing this period.')
    }
    const legacyEntries = ledger.filter((entry) => !entry.clientId && !isInternalAllocation(entry) && (entry.providerId || entry.intent))
    const legacyDays = new Set(legacyEntries
      .map((entry) => dateKey(entry.employeeId, entry.date)))
    const cachedDays = new Map()
    const onDate = (date) => {
      if (!cachedDays.has(date)) cachedDays.set(date, call((realm, tokens) => provider.activitiesOn(realm, tokens, date)))
      return cachedDays.get(date)
    }
    const previous = new Map()
    const remoteConflicts = new Set()
    for (const entry of ledger) {
      if (!entry.clientId && !isInternalAllocation(entry)) continue
      const key = allocationKey(entry.employeeId, entry.date, entry.clientId, entry.reason)
      if (legacyDays.has(dateKey(entry.employeeId, entry.date))) {
        previous.set(key, entry)
        continue
      }
      try { previous.set(key, await verifyRemote(repo, entry, call, onDate)) } catch (error) {
        if (error.code !== 'qbo_remote_changed') throw error
        previous.set(key, entry)
        remoteConflicts.add(key)
      }
    }
    const activeQboEmployees = new Set(source.people.some((person) => mappings.has(person.userId) && person.days.length) || previous.size
      ? (await call((realm, tokens) => provider.employees(realm, tokens))).filter((employee) => employee.active).map((employee) => employee.id)
      : [])
    const people = new Map(source.people.map((person) => [person.userId, person]))
    const days = new Map()
    for (const person of source.people) {
      for (const day of person.days) {
        const allocations = day.allocations?.length ? day.allocations : [{ clientId: null, minutes: day.minutes, appHours: day.appHours }]
        if (allocations.some(({ minutes }) => !Number.isSafeInteger(minutes) || minutes < 0) ||
            new Set(allocations.map(({ clientId, reason }) => allocationKey(person.userId, day.date, clientId, reason))).size !== allocations.length ||
            allocations.reduce((sum, row) => sum + row.minutes, 0) !== day.minutes) {
          throw new QboError('qbo_invalid_allocations', 'Payroll returned incomplete client totals. Refresh the preview before sending.')
        }
        for (const row of allocations) {
          const key = allocationKey(person.userId, day.date, row.clientId, row.reason)
          if (mappings.has(person.userId) || previous.has(key)) {
            days.set(key, { ...row, date: day.date, employeeId: person.userId })
          }
        }
      }
    }
    for (const [key, entry] of previous) {
      if (!days.has(key) && (entry.providerId || entry.intent)) {
        days.set(key, { employeeId: entry.employeeId, clientId: entry.clientId, reason: entry.reason, date: entry.date, minutes: 0, appHours: 0 })
      }
    }
    for (const entry of legacyEntries) {
      if (![...days.values()].some((day) => day.employeeId === entry.employeeId && day.date === entry.date)) {
        const key = allocationKey(entry.employeeId, entry.date, null)
        days.set(key, { employeeId: entry.employeeId, clientId: null, date: entry.date, minutes: 0, appHours: 0 })
      }
    }
    const activeCustomers = new Set([...days.values()].some((day) => customerMappings.has(day.clientId))
      ? (await call((realm, tokens) => provider.customers(realm, tokens))).filter((customer) => customer.active).map(({ id }) => id)
      : [])

    const skipped = source.people.filter((person) => !mappings.has(person.userId) && person.appHours > 0)
      .map(({ userId, name, appHours }) => ({
        employeeId: userId, name, appHours, reason: 'No confirmed QuickBooks employee mapping.',
      }))
    const issues = source.people.filter((person) =>
      mappings.has(person.userId) && ['not_ready', 'not_ended'].includes(person.eligibility))
      .map((person) => {
        const notEnded = person.eligibility === 'not_ended'
        const weekStarts = person.weeks.flatMap((week, index) =>
          week === 'open' ? [addDaysIso(periodStart, index * 7)] : [])
        return {
          code: 'qbo_payroll_not_ready', employeeId: person.userId, name: person.name,
          date: notEnded ? source.periodEnd : weekStarts[0] ?? periodStart, weekStarts,
          message: notEnded ? `${person.name} has a pay period that has not ended.`
            : `Approve each week with time for ${person.name} before sending.`,
        }
      })
    const plannedRows = []
    const ended = firmToday(new Date(clock())) > source.periodEnd
    for (const [key, day] of [...days.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const person = people.get(day.employeeId)
      const entry = previous.get(key)
      const client = clients.get(day.clientId)
      const qboEmployeeId = mappings.get(day.employeeId) ?? entry?.qboEmployeeId ?? null
      const mappedCustomer = customerMappings.get(day.clientId) ?? null
      const legacyDay = legacyDays.has(dateKey(day.employeeId, day.date))
      const qboCustomerId = legacyDay ? null : day.minutes === 0 && entry?.providerId ? entry.qboCustomerId : mappedCustomer
      const clientName = client?.name ?? (day.clientId ? 'Former client'
        : isInternalAllocation(day) ? 'Internal time (no customer)'
        : day.reason === 'full_cross_period' ? 'Shared time across pay periods'
        : day.reason === 'full_multi_client' ? 'Shared time without a client split' : 'Unassigned time')
      const weekIndex = day.date < addDaysIso(periodStart, 7) ? 0 : 1
      const weekLock = person?.weekLocks?.[weekIndex]
      let action = entry?.providerId
        ? day.minutes === 0 ? 'delete' : day.minutes === entry.minutes && qboCustomerId === entry.qboCustomerId ? 'unchanged' : 'update'
        : day.minutes > 0 ? 'create' : 'unchanged'
      let issue
      if (legacyDay) {
        issue = new QboError('qbo_legacy_day', 'An earlier full-day QuickBooks export was sent or staged without a customer. Ask Alex to reconcile the QuickBooks activity and local export history before sending this date.')
      } else if (remoteConflicts.has(key)) issue = remoteChange()
      else if ((entry?.providerId || entry?.intent) && !mappings.has(day.employeeId)) {
        issue = new QboError('qbo_employee_unmapped', 'This day was already staged or sent. Restore its employee mapping before sending.')
      } else if (entry?.providerId && entry.qboEmployeeId !== qboEmployeeId) {
        issue = new QboError('qbo_mapping_changed', 'This day was sent to a different employee in QuickBooks. Review the mapping before sending.')
      } else if (entry?.intent && (!intentMatches(entry.intent, { action, minutes: day.minutes, qboEmployeeId, qboCustomerId }) || entry.intent.reconcileOnly)) {
        issue = new QboError('qbo_pending_intent', 'A previous QuickBooks write still needs verification. Review this time activity in QuickBooks before sending.')
      } else if (day.reason === 'full_cross_period') {
        issue = new QboError('qbo_full_cross_period', 'Parts of one shared time entry are in different pay periods. Confirm its work date and correct the entries before sending.')
      } else if (day.reason === 'full_multi_client') {
        issue = new QboError('qbo_full_multi_client', 'This shared time has no recorded payroll split by client. Resolve the client allocation before sending.')
      } else if (!day.clientId && !isInternalAllocation(day) && (day.minutes > 0 || day.appHours > 0)) {
        issue = new QboError('qbo_client_unassigned', 'Assign this time to a client before sending.')
      } else if (day.clientId && (!client?.active || !validQboId(mappedCustomer) ||
                 mappingCounts.get(mappedCustomer) !== 1 || !activeCustomers.has(mappedCustomer))) {
        issue = new QboError('qbo_customer_unmapped', 'Match this active client to a unique active QuickBooks customer before sending.')
      } else if (action !== 'unchanged') {
        if (weekLock === 'paid' || person?.eligibility === 'paid') {
          issue = new QboError('qbo_paid_changed', 'This paid week is held. QuickBooks time will not be rewritten.')
        } else if (!person?.active || !ended || weekLock !== 'approved' ||
                   !['ready', 'no_time'].includes(person.eligibility)) {
          issue = new QboError('qbo_payroll_not_ready', 'This employee’s pay period must be ended and approved before sending.')
        } else if (!mappings.has(day.employeeId) || !activeQboEmployees.has(qboEmployeeId)) {
          issue = new QboError('qbo_employee_unmapped', 'Match this person to an active QuickBooks employee before sending.')
        }
      }
      if (!issue && (action !== 'unchanged' || entry?.providerId)) {
        const sameDay = await onDate(day.date)
        if (overlappingActivity(sameDay, realmId, { ...day, qboEmployeeId }, previous)) issue = remoteChange()
      }
      if (issue) {
        issues.push({ code: issue.code, message: issue.message, employeeId: day.employeeId, name: person?.name, date: day.date,
          clientId: day.clientId, clientName })
        action = 'held'
      }
      plannedRows.push({ row: { ...day, name: person?.name ?? 'Former employee', clientName, qboEmployeeId, qboCustomerId, action }, entry })
    }
    const rows = plannedRows.map(({ row }) => row)
    const fingerprint = hash([sourceHash, issues, skipped, plannedRows.map(({ row, entry }) => [
      row, entry?.providerId, entry?.syncToken, entry?.marker, entry?.qboCustomerId, entry?.intent,
    ])])
    return { periodStart, periodEnd: source.periodEnd, sourceHash, issues, skipped, rows, plannedRows, fingerprint, previous }
  }

  async function applyRow(repo, realmId, call, plan, row, entry) {
    const base = entry ?? {
      realmId, periodStart: plan.periodStart, employeeId: row.employeeId, date: row.date,
      clientId: row.clientId, qboEmployeeId: row.qboEmployeeId, qboCustomerId: row.qboCustomerId,
      ...(isInternalAllocation(row) ? { reason: 'internal' } : {}),
      minutes: 0, providerId: null, syncToken: null, marker: null,
    }
    const id = randomUUID()
    const intent = base.intent ?? {
      action: row.action, requestId: id, targetMinutes: row.minutes, qboEmployeeId: row.qboEmployeeId,
      qboCustomerId: row.qboCustomerId,
      providerId: base.providerId, syncToken: base.syncToken,
      marker: baseMarker(realmId, row.employeeId, row.date, row.clientId) + id,
    }
    // Check before staging a new intent as well as immediately before the provider
    // call. An already staged request must keep its ID even when a response is lost.
    if (sourceFingerprint(await sourceOf(repo, plan.periodStart)) !== plan.sourceHash) throw changedPreview()
    if (!base.intent) await repo.putLedger({ ...base, intent })
    let activity
    let dispatched = false
    try {
      activity = await call(async (realm, tokens) => {
        const sameDay = await provider.activitiesOn(realm, tokens, row.date)
        if (overlappingActivity(sameDay, realm, row, plan.previous)) throw remoteChange()
        if (sourceFingerprint(await sourceOf(repo, plan.periodStart)) !== plan.sourceHash) throw changedPreview()
        dispatched = true
        return provider.mutate(realm, tokens, intent.action, intent.requestId, writePayload(row.date, intent))
      })
    } catch (error) {
      if (!dispatched) {
        if (!base.intent) await repo.putLedger({ ...base, intent: null })
        throw error
      }
      if (error.code === 'qbo_preview_changed') {
        throw error
      } else if (error.code === 'qbo_duplicate_request') {
        // An Intuit duplicate response may omit the original body. Resolve by the
        // unique operation marker and version, never by counting matching hours.
        const recovered = await verifyRemote(repo, { ...base, intent }, call, (date) =>
          call((realm, tokens) => provider.activitiesOn(realm, tokens, date)))
        if (!recovered.intent) return recovered
        await repo.putLedger({ ...base, intent: { ...intent, reconcileOnly: true } })
      } else if (error.code === 'qbo_refused' && !base.intent) {
        // A first request refused with a definitive response did not apply.
        await repo.putLedger({ ...base, intent: null })
        throw error
      } else if (['qbo_remote_changed', 'qbo_missing_activity'].includes(error.code)) {
        throw remoteChange()
      } else if (error.code === 'qbo_reconnect') {
        throw error
      }
      throw new QboError('qbo_unconfirmed', 'QuickBooks did not confirm this change. Refresh the preview before retrying. Earlier confirmed days stay recorded.')
    }
    if (intent.action !== 'delete' &&
        (!exactActivity(activity, row, intent.marker) || activity.SyncToken !== intendedVersion(intent))) {
      throw new QboError('qbo_unconfirmed', 'QuickBooks did not confirm the expected time activity. Refresh the preview before retrying.')
    }
    if (intent.action !== 'delete') {
      const confirmed = await call((realm, tokens) => provider.activity(realm, tokens, activity.Id))
      if (!exactActivity(confirmed, row, intent.marker) || confirmed.SyncToken !== activity.SyncToken) {
        throw new QboError('qbo_unconfirmed', 'QuickBooks did not confirm the saved employee, customer, and hours. Refresh the preview before retrying.')
      }
    }
    const result = finalLedger(base, intent, intent.action === 'delete' ? null : activity)
    await repo.putLedger(result)
    return result
  }

  return {
    async status() {
      return config ? store.withQboLock(async (repo) => getStatus(config, await repo.getConnection(), clock()))
        : { ...getStatus(null, null, clock()), environment: env.NODE_ENV === 'production' ? 'production' : 'sandbox' }
    },
    authorizationUrl(state) {
      requireConfiguration()
      return provider.authorizationUrl(state)
    },
    async connect(code, realmId) {
      requireConfiguration()
      if (!validQboId(realmId)) throw new QboError('qbo_bad_realm', 'QuickBooks supplied an invalid company identifier.', 400)
      return store.withQboLock(async (repo) => {
        const existing = await repo.getConnection()
        if (existing && existing.realmId !== realmId) {
          throw new QboError('qbo_realm_changed', 'Disconnect the existing QuickBooks company before connecting a different company.')
        }
        const tokens = await provider.exchange(code)
        const companyName = await provider.company(realmId, tokens)
        const connection = {
          realmId, companyName, encryptedTokens: sealQboTokens(config.key, realmId, tokens, config.environment), reconnectRequired: false,
        }
        await repo.putConnection(connection)
        return getStatus(config, connection, clock())
      })
    },
    async disconnect() {
      requireConfiguration()
      return store.withQboLock(async (repo) => {
        const connection = await repo.getConnection()
        if (connection) {
          let tokens
          try { tokens = openQboTokens(config.key, connection.realmId, connection.encryptedTokens, config.environment) } catch {
            throw new QboError('qbo_reconnect', 'Reconnect this QuickBooks company before disconnecting so its access can be revoked.')
          }
          try { await provider.revoke(tokens) } catch (error) {
            if (error.code !== 'qbo_reconnect') throw error
          }
          await repo.putConnection(null)
        }
        return getStatus(config, null, clock())
      })
    },
    async employees() {
      requireConfiguration()
      return store.withQboLock(async (repo) => {
        const connection = await requireConnection(repo)
        const call = withConnection(repo, connection)
        const employees = await call((realm, tokens) => provider.employees(realm, tokens))
        const people = await store.listQboPeople()
        const mappings = (await repo.listMappings(connection.realmId)).map(externalMapping)
        return { realmId: connection.realmId, employees, people, mappings }
      })
    },
    async saveMappings(rows, expectedMappings, expectedRealmId) {
      requireConfiguration()
      if (!Array.isArray(rows) || rows.length > 1000 ||
          !validMappingExpectation(expectedMappings, expectedRealmId, 'employeeId', 'qboEmployeeId')) {
        throw new QboError('qbo_bad_mapping', 'Provide valid employee mappings and the loaded directory.', 400)
      }
      return store.withQboLock(async (repo) => {
        const connection = await requireConnection(repo)
        if (connection.realmId !== expectedRealmId) throw changedMappings('employee')
        const existing = await repo.listMappings(connection.realmId)
        requireMappingSnapshot(existing.map(externalMapping), expectedMappings, 'employeeId', 'qboEmployeeId', 'employee')
        const call = withConnection(repo, connection)
        const current = new Map(existing.map((row) => [row.userId, row.qboEmployeeId]))
        const localPeople = new Set((await store.listQboPeople()).filter((person) => person.active).map((person) => person.userId))
        const remotePeople = new Set((await call((realm, tokens) => provider.employees(realm, tokens)))
          .filter((person) => person.active).map((person) => person.id))
        const localSeen = new Set()
        const remoteSeen = new Set()
        const mappings = rows.map((row) => {
          const { employeeId, qboEmployeeId } = row ?? {}
          const unchanged = current.has(employeeId) && current.get(employeeId) === qboEmployeeId
          if ((!unchanged && (!localPeople.has(employeeId) || !remotePeople.has(qboEmployeeId))) ||
              localSeen.has(employeeId) || remoteSeen.has(qboEmployeeId)) {
            throw new QboError('qbo_bad_mapping', 'Each active person must match a different active QuickBooks employee.', 400)
          }
          localSeen.add(employeeId)
          remoteSeen.add(qboEmployeeId)
          return { userId: employeeId, qboEmployeeId }
        })
        await repo.replaceMappings(connection.realmId, mappings)
        return { mappings: mappings.map(externalMapping) }
      })
    },
    async customers() {
      requireConfiguration()
      return store.withQboLock(async (repo) => {
        const connection = await requireConnection(repo)
        const call = withConnection(repo, connection)
        const customers = await call((realm, tokens) => provider.customers(realm, tokens))
        const clients = await store.listQboClients()
        const mappings = (await repo.listCustomerMappings(connection.realmId))
          .map(({ clientId, qboCustomerId }) => ({ clientId, qboCustomerId }))
        return { realmId: connection.realmId, customers, clients, mappings }
      })
    },
    async saveCustomerMappings(rows, expectedMappings, expectedRealmId) {
      requireConfiguration()
      const invalid = () => new QboError('qbo_bad_customer_mapping',
        'Each active client must match a different active QuickBooks customer.', 400)
      if (!Array.isArray(rows) || rows.length > 1000 ||
          !validMappingExpectation(expectedMappings, expectedRealmId, 'clientId', 'qboCustomerId')) throw invalid()
      return store.withQboLock(async (repo) => {
        const connection = await requireConnection(repo)
        if (connection.realmId !== expectedRealmId) throw changedMappings('customer')
        const existing = await repo.listCustomerMappings(connection.realmId)
        requireMappingSnapshot(existing, expectedMappings, 'clientId', 'qboCustomerId', 'customer')
        const call = withConnection(repo, connection)
        const current = new Map(existing.map(({ clientId, qboCustomerId }) => [clientId, qboCustomerId]))
        const clients = new Set((await store.listQboClients()).filter(({ active }) => active).map(({ clientId }) => clientId))
        const customers = new Set((await call((realm, tokens) => provider.customers(realm, tokens)))
          .filter(({ active }) => active).map(({ id }) => id))
        const localSeen = new Set()
        const remoteSeen = new Set()
        const mappings = rows.map((row) => {
          const { clientId, qboCustomerId } = row ?? {}
          if (typeof clientId !== 'string' || !clientId.trim() || !validQboId(qboCustomerId) ||
              (current.get(clientId) !== qboCustomerId && (!clients.has(clientId) || !customers.has(qboCustomerId))) ||
              localSeen.has(clientId) || remoteSeen.has(qboCustomerId)) throw invalid()
          localSeen.add(clientId)
          remoteSeen.add(qboCustomerId)
          return { clientId, qboCustomerId }
        })
        await repo.replaceCustomerMappings(connection.realmId, mappings)
        return { mappings }
      })
    },
    async preview(periodStart, ownerId = '') {
      requireConfiguration()
      return store.withQboLock(async (repo) => {
        const connection = await requireConnection(repo)
        const call = withConnection(repo, connection)
        const plan = await makePlan(repo, connection, call, periodStart)
        const ready = config.environment === 'sandbox' && plan.issues.length === 0 && plan.rows.some((row) => ['create', 'update', 'delete'].includes(row.action))
        const previewToken = ready ? sign({
          ownerId, realmId: connection.realmId, periodStart, fingerprint: plan.fingerprint, expiresAt: clock() + previewLifetime,
        }) : null
        return { periodStart, periodEnd: plan.periodEnd, previewToken, ready, issues: plan.issues, skipped: plan.skipped, rows: plan.rows }
      })
    },
    async send(periodStart, previewToken, ownerId = '') {
      requireConfiguration()
      if (config.environment !== 'sandbox') throw new QboError('qbo_preview_only', 'Production is preview only. No hours were sent.', 403)
      return store.withQboLock(async (repo) => {
        const connection = await requireConnection(repo)
        const fingerprint = verifyPreview(previewToken, ownerId, connection.realmId, periodStart)
        const call = withConnection(repo, connection)
        const plan = await makePlan(repo, connection, call, periodStart)
        if (plan.fingerprint !== fingerprint || plan.issues.length) throw changedPreview()
        const result = { created: 0, updated: 0, deleted: 0, unchanged: 0 }
        const counts = { create: 'created', update: 'updated', delete: 'deleted' }
        const writes = plan.plannedRows.filter(({ row }) => row.action !== 'unchanged')
        result.unchanged = plan.plannedRows.length - writes.length
        // Reduce previously sent time first. An interrupted reassignment then
        // leaves hours temporarily missing instead of counting them twice.
        const direction = ({ row, entry }) => Math.sign(row.minutes - (entry?.minutes ?? 0))
        writes.sort((a, b) => direction(a) - direction(b))
        for (const { row, entry } of writes) {
          const saved = await applyRow(repo, connection.realmId, call, plan, row, entry)
          plan.previous.set(allocationKey(row.employeeId, row.date, row.clientId, row.reason), saved)
          result[counts[row.action]]++
        }
        return result
      })
    },
  }
}
