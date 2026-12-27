import { describe, expect, it, vi } from 'vitest'
import { createQboService } from './qbo-sync.js'
import { openQboTokens, readQboConfig } from './qbo-provider.js'

const env = {
  QBO_ENVIRONMENT: 'sandbox', QBO_CLIENT_ID: 'synthetic-id', QBO_CLIENT_SECRET: 'synthetic-secret',
  QBO_TOKEN_ENC_KEY: '2f'.repeat(32),
}
const period = '2026-11-01'
const day = '2026-11-02'
const owner = 'owner-one'
const allocation = (clientId, minutes) => ({ clientId, minutes, appHours: minutes / 60 })

function fixture(runtime = env) {
  const state = {
    now: Date.parse('2026-12-03T12:00:00Z'), identity: 10, connection: null, activities: new Map(), operations: new Map(),
    mappings: [{ userId: 'a', qboEmployeeId: '101' }], ledger: new Map(), posts: [], mode: null, otherPeople: [],
    customerMappings: [{ clientId: 'a-client', qboCustomerId: '201' }, { clientId: 'z-client', qboCustomerId: '202' }],
    person: {
      userId: 'a', name: 'Synthetic person', active: true, appHours: 1.23,
      eligibility: 'ready', weeks: ['approved', 'no_time'], weekLocks: ['approved', 'approved'],
      days: [{ date: day, minutes: 74, appHours: 1.23 }],
    },
  }
  const source = () => structuredClone({ periodStart: period, periodEnd: '2026-11-14',
    people: [state.person, ...state.otherPeople].map((person) => ({
      ...person, days: person.days.map((row) => ({ ...row,
        allocations: row.allocations ?? [{ clientId: 'a-client', minutes: row.minutes, appHours: row.appHours }],
      })),
    })),
  })
  const repo = {
    getConnection: async () => structuredClone(state.connection),
    putConnection: async (record) => { state.connection = structuredClone(record) },
    listMappings: async (realmId) => {
      expect(realmId).toBe(state.connection.realmId)
      return structuredClone(state.mappings)
    },
    replaceMappings: async (_realmId, rows) => { state.mappings = structuredClone(rows) },
    listCustomerMappings: async () => structuredClone(state.customerMappings),
    replaceCustomerMappings: async (_realmId, rows) => { state.customerMappings = structuredClone(rows) },
    listLedger: async (realmId, start) => [...state.ledger.values()]
      .filter((row) => row.realmId === realmId && row.periodStart === start).map((row) => structuredClone(row)),
    putLedger: async (row) => {
      state.ledger.set(JSON.stringify([row.realmId, row.periodStart, row.employeeId, row.date, row.clientId]), structuredClone(row))
    },
    getQboPayrollSource: async () => source(),
  }
  const store = {
    withQboLock: (callback) => callback(repo),
    listQboPeople: async () => [{ userId: 'a', name: 'Synthetic person', active: true }],
    listQboClients: async () => [
      { clientId: 'a-client', name: 'Sample A', active: true },
      { clientId: 'z-client', name: 'Sample Z', active: true },
    ],
  }
  const result = (kind, record) => Response.json({ [kind]: record })
  const fault = (code) => Response.json({ Fault: { Error: [{ code, Message: 'sensitive provider data' }] } }, { status: 400 })
  const fetchImpl = vi.fn(async (raw, options) => {
    const url = new URL(raw)
    if (url.origin === 'https://oauth.platform.intuit.com') {
      expect(options.headers['x-include-refresh-token-hard-expires-in']).toBe('true')
      const form = new URLSearchParams(options.body)
      const refresh = form.get('grant_type') === 'refresh_token'
      if (state.mode === 'revoked') return Response.json({ error: 'invalid_grant' }, { status: 400 })
      return Response.json({
        access_token: refresh ? 'new-access' : 'initial-access', refresh_token: refresh ? 'new-refresh' : 'initial-refresh',
        expires_in: 3600, x_refresh_token_expires_in: 86400, x_refresh_token_hard_expires_in: 864_000,
      })
    }
    if (url.origin === 'https://developer.api.intuit.com') return new Response(null, { status: 200 })
    expect(url.origin).toBe(runtime.QBO_ENVIRONMENT === 'production' ? 'https://quickbooks.api.intuit.com' : 'https://sandbox-quickbooks.api.intuit.com')
    if (/\/companyinfo\/(123|456)$/.test(url.pathname)) return result('CompanyInfo', { CompanyName: 'Synthetic sandbox' })
    if (url.pathname.endsWith('/query')) {
      const query = url.searchParams.get('query')
      if (query.includes('from Employee')) return result('QueryResponse', { Employee: [
        { Id: '101', DisplayName: 'Synthetic QB person', Active: true },
      ] })
      if (query.includes('from Customer')) return result('QueryResponse', { Customer: [
        { Id: '201', DisplayName: 'Customer A', Active: true },
        { Id: '202', FullyQualifiedName: 'Parent:Customer Z', Active: true },
        { Id: '203', DisplayName: 'Inactive customer', Active: false },
      ] })
      const queriedDay = query.match(/TxnDate = '(\d{4}-\d{2}-\d{2})'/)?.[1]
      const records = [...state.activities.values()].filter((activity) => activity.TxnDate === queriedDay)
      return result('QueryResponse', { TimeActivity: records })
    }
    if (options.method === 'GET') {
      const record = state.activities.get(url.pathname.split('/').at(-1))
      return record ? result('TimeActivity', record) : fault('610')
    }
    const payload = JSON.parse(options.body)
    const requestId = url.searchParams.get('requestid')
    const operation = url.searchParams.get('operation') ?? (payload.Id ? 'update' : 'create')
    state.posts.push({ operation, requestId, payload })
    expect([...state.ledger.values()].some((row) => row.intent?.requestId === requestId)).toBe(true)
    if (state.mode === 'timeout-before' || state.mode === 'timeout-third' && state.posts.length === 3) {
      throw new Error('unconfirmed before request')
    }
    if (state.mode === 'duplicate-without-result') return fault('600')
    const old = state.activities.get(payload.Id)
    if (operation !== 'create' && (!old || old.SyncToken !== payload.SyncToken)) return fault('5010')
    const record = state.operations.get(requestId) ?? (operation === 'delete'
      ? { Id: payload.Id, status: 'Deleted' }
      : { ...old, ...payload, Id: payload.Id ?? String(state.identity++), SyncToken: old ? String(Number(old.SyncToken) + 1) : '0' })
    state.operations.set(requestId, record)
    if (operation === 'delete') state.activities.delete(payload.Id)
    else state.activities.set(record.Id, record)
    if (state.mode === 'bad-customer-readback') state.activities.set(record.Id, { ...record, CustomerRef: { value: '202' } })
    if (state.mode === 'timeout-after') throw new Error('unconfirmed after request')
    if (state.mode === 'reopen-after') {
      state.person.eligibility = 'not_ready'
      state.person.weekLocks = [null, 'approved']
    }
    if (state.mode === 'manual-after') {
      state.activities.set('999', { Id: '999', TxnDate: '2026-11-03', EmployeeRef: { value: '101' } })
    }
    return result('TimeActivity', record)
  })
  const service = createQboService({ store, env: runtime, fetchImpl, clock: () => state.now })
  return { state, service, fetchImpl }
}

describe('QuickBooks sandbox send coordinator', () => {
  it('maps active customers one to one and projects only safe customer fields', async () => {
    const { service } = fixture()
    await service.connect('test-code', '123')
    const { customers, mappings, realmId } = await service.customers()
    expect(customers).toContainEqual({ id: '202', name: 'Parent:Customer Z', active: true })
    await expect(service.saveCustomerMappings([
      { clientId: 'a-client', qboCustomerId: '201' }, { clientId: 'z-client', qboCustomerId: '201' },
    ], mappings, realmId)).rejects.toMatchObject({ code: 'qbo_bad_customer_mapping' })
    await expect(service.saveCustomerMappings([{ clientId: 'a-client', qboCustomerId: '' }], mappings, realmId))
      .rejects.toMatchObject({ code: 'qbo_bad_customer_mapping' })
    await expect(service.saveCustomerMappings([{ clientId: 'a-client', qboCustomerId: '203' }], mappings, realmId))
      .rejects.toMatchObject({ code: 'qbo_bad_customer_mapping' })
    expect(await service.saveCustomerMappings([{ clientId: 'z-client', qboCustomerId: '202' }], [...mappings].reverse(), realmId))
      .toEqual({ mappings: [{ clientId: 'z-client', qboCustomerId: '202' }] })
  })

  it('refuses to replace mappings from a stale owner tab before fetching provider data', async () => {
    const { service, state, fetchImpl } = fixture()
    await service.connect('test-code', '123')
    const { mappings: stale, realmId } = await service.customers()
    const saved = await service.saveCustomerMappings([{ clientId: 'a-client', qboCustomerId: '201' }], stale, realmId)
    const calls = fetchImpl.mock.calls.length
    await expect(service.saveCustomerMappings([{ clientId: 'z-client', qboCustomerId: '202' }], stale, realmId))
      .rejects.toMatchObject({ status: 409, code: 'qbo_customer_mappings_changed', message: expect.stringContaining('Reload') })
    expect(fetchImpl.mock.calls).toHaveLength(calls)
    expect(state.customerMappings).toEqual(saved.mappings)
    await expect(service.saveCustomerMappings(saved.mappings)).rejects.toMatchObject({ status: 400 })
  })

  it('compares employee mappings order independently and refuses an older directory', async () => {
    const { service, state, fetchImpl } = fixture()
    await service.connect('test-code', '123')
    state.mappings.push({ userId: 'former', qboEmployeeId: '102' })
    const { mappings, realmId } = await service.employees()
    const saved = await service.saveMappings(mappings.slice(0, 1), [...mappings].reverse(), realmId)
    const calls = fetchImpl.mock.calls.length
    await expect(service.saveMappings([], mappings, realmId))
      .rejects.toMatchObject({ status: 409, code: 'qbo_employee_mappings_changed' })
    expect(fetchImpl.mock.calls).toHaveLength(calls)
    expect((await service.employees()).mappings).toEqual(saved.mappings)
  })

  it('refuses both old mapping directories after changing realms even when IDs and pairs match', async () => {
    const { service, fetchImpl } = fixture()
    await service.connect('test-code', '123')
    const employees = await service.employees()
    const customers = await service.customers()
    await service.disconnect()
    await service.connect('new-test-code', '456')
    const nextEmployees = await service.employees()
    const nextCustomers = await service.customers()
    expect(nextEmployees).toMatchObject({ realmId: '456', employees: employees.employees, mappings: employees.mappings })
    expect(nextCustomers).toMatchObject({ realmId: '456', customers: customers.customers, mappings: customers.mappings })
    const calls = fetchImpl.mock.calls.length
    await expect(service.saveMappings([], employees.mappings, employees.realmId))
      .rejects.toMatchObject({ status: 409, code: 'qbo_employee_mappings_changed' })
    await expect(service.saveCustomerMappings([], customers.mappings, customers.realmId))
      .rejects.toMatchObject({ status: 409, code: 'qbo_customer_mappings_changed' })
    expect(fetchImpl.mock.calls).toHaveLength(calls)
  })

  it('sends separate nonbillable customer activities on one employee/day and recognizes both on later previews', async () => {
    const { state, service } = fixture()
    await service.connect('test-code', '123')
    state.person.days[0].allocations = [allocation('a-client', 43), allocation('z-client', 31)]
    const preview = await service.preview(period, owner)
    expect(preview.rows).toMatchObject([
      { clientId: 'a-client', qboCustomerId: '201', action: 'create' },
      { clientId: 'z-client', qboCustomerId: '202', action: 'create' },
    ])
    expect(await service.send(period, preview.previewToken, owner)).toMatchObject({ created: 2 })
    expect(state.posts.map(({ payload }) => [payload.CustomerRef.value, payload.BillableStatus, payload.Minutes]))
      .toEqual([['201', 'NotBillable', 43], ['202', 'NotBillable', 31]])
    await expect(service.send(period, preview.previewToken, owner)).rejects.toMatchObject({ code: 'qbo_preview_changed' })
    expect(await service.preview(period, owner)).toMatchObject({ ready: false,
      rows: [{ action: 'unchanged' }, { action: 'unchanged' }], issues: [] })
    state.activities.set('999', { Id: '999', TxnDate: day, EmployeeRef: { value: '101' }, CustomerRef: { value: '900' } })
    expect(await service.preview(period, owner)).toMatchObject({ ready: false,
      rows: [{ action: 'held' }, { action: 'held' }], issues: [{ code: 'qbo_remote_changed' }, { code: 'qbo_remote_changed' }] })
  })

  it('reassigns by deleting older hours before creating the replacement and safely retries an interruption', async () => {
    const { state, service } = fixture()
    await service.connect('test-code', '123')
    state.person.days[0].allocations = [allocation('z-client', 74)]
    const send = async () => service.send(period, (await service.preview(period, owner)).previewToken, owner)
    await send()
    state.person.days[0].allocations = [allocation('a-client', 74)]
    state.mode = 'timeout-third'
    await expect(send()).rejects.toMatchObject({ code: 'qbo_unconfirmed' })
    expect(state.posts.map(({ operation }) => operation)).toEqual(['create', 'delete', 'create'])
    expect(state.activities.size).toBe(0)
    state.mode = null
    expect(await send()).toMatchObject({ created: 1 })
    expect(state.posts[3]).toEqual(state.posts[2])
    expect([...state.activities.values()].map(({ CustomerRef }) => CustomerRef.value)).toEqual(['201'])
  })

  it('sends and updates internal hours without a customer alongside matched client work', async () => {
    const { service, state } = fixture()
    await service.connect('test-code', '123')
    const sourceDay = state.person.days[0]
    const internal = minutes => ({ ...allocation(null, minutes), reason: 'internal' })
    sourceDay.allocations = [allocation('a-client', 44), internal(30)]
    const send = async () => service.send(period, (await service.preview(period, owner)).previewToken, owner)
    expect(await send()).toMatchObject({ created: 2 })
    const blank = state.posts.find(({ payload }) => !Object.hasOwn(payload, 'CustomerRef'))
    expect(blank?.payload).toMatchObject({ Minutes: 30, BillableStatus: 'NotBillable' })
    expect(state.posts.find(({ payload }) => payload.CustomerRef)?.payload.CustomerRef.value).toBe('201')
    expect(await service.preview(period, owner)).toMatchObject({ ready: false, issues: [],
      rows: expect.arrayContaining([expect.objectContaining({ reason: 'internal', clientName: 'Internal time (no customer)', action: 'unchanged' })]) })
    sourceDay.allocations = [allocation('a-client', 54), internal(20)]
    expect(await send()).toMatchObject({ updated: 2 })
    sourceDay.allocations = [allocation('a-client', 74)]
    expect(await send()).toMatchObject({ deleted: 1, updated: 1 })
    expect([...state.activities.values()].map(row => row.CustomerRef?.value)).toEqual(['201'])
  })

  it('recovers internal hours after response loss and detects an unexpected customer', async () => {
    const { service, state } = fixture()
    await service.connect('test-code', '123')
    state.person.days[0].allocations = [{ ...allocation(null, 74), reason: 'internal' }]
    state.customerMappings = []
    const preview = await service.preview(period, owner)
    state.mode = 'timeout-after'
    await expect(service.send(period, preview.previewToken, owner)).rejects.toMatchObject({ code: 'qbo_unconfirmed' })
    state.mode = null
    expect(await service.preview(period, owner)).toMatchObject({ ready: false, issues: [], rows: [{ action: 'unchanged' }] })
    expect(state.posts).toHaveLength(1)
    const [id, record] = [...state.activities][0]
    state.activities.set(id, { ...record, CustomerRef: { value: '201' } })
    expect(await service.preview(period, owner)).toMatchObject({ ready: false, issues: [{ code: 'qbo_remote_changed' }] })
  })

  it('reduces the old allocation before increasing a sibling customer on the same day', async () => {
    const { state, service } = fixture()
    await service.connect('test-code', '123')
    state.person.days[0].allocations = [allocation('a-client', 24), allocation('z-client', 50)]
    const send = async () => service.send(period, (await service.preview(period, owner)).previewToken, owner)
    await send()
    state.person.days[0].allocations = [allocation('a-client', 48), allocation('z-client', 26)]
    expect(await send()).toMatchObject({ updated: 2 })
    expect(state.posts.slice(2).map(({ payload }) => [payload.CustomerRef.value, payload.Minutes]))
      .toEqual([['202', 26], ['201', 48]])
  })

  it('holds legacy completed or pending day totals without adopting them', async () => {
    for (const [providerId, intent] of [['111', null], [null, { action: 'create' }]]) {
      const { state, service } = fixture()
      await service.connect('test-code', '123')
      state.ledger.set('legacy', { realmId: '123', periodStart: period, employeeId: 'a', date: day, providerId, intent })
      const preview = await service.preview(period, owner)
      expect(preview).toMatchObject({ ready: false, previewToken: null, rows: [{ action: 'held', qboCustomerId: null }],
        issues: [{ code: 'qbo_legacy_day', message: expect.stringContaining('reconcile the QuickBooks activity and local export history') }] })
      expect(state.posts).toHaveLength(0)
      expect(state.ledger.get('legacy')).toMatchObject({ providerId, intent })
      state.person.days[0].allocations = [{ ...allocation(null, 74), reason: 'internal' }]
      expect(await service.preview(period, owner)).toMatchObject({ ready: false, issues: [{ code: 'qbo_legacy_day' }] })
    }
  })

  it('holds missing customer mappings, unassigned time and ambiguous shared hours', async () => {
    const { state, service } = fixture()
    await service.connect('test-code', '123')
    state.customerMappings = []
    state.person.days[0].allocations = [allocation('a-client', 40),
      { ...allocation(null, 15), reason: 'full_multi_client' },
      { ...allocation(null, 10), reason: 'full_cross_period' },
      { ...allocation(null, 9), reason: 'unassigned' }]
    const preview = await service.preview(period, owner)
    expect(preview.ready).toBe(false)
    expect(preview.issues.map(({ code }) => code)).toEqual(expect.arrayContaining([
      'qbo_customer_unmapped', 'qbo_full_multi_client', 'qbo_full_cross_period', 'qbo_client_unassigned',
    ]))
    expect(preview.rows.reduce((total, { minutes }) => total + minutes, 0)).toBe(74)
    expect(state.posts).toHaveLength(0)
  })

  it('rejects a stale preview after only the client allocation changes and holds a wrong customer readback', async () => {
    const { state, service } = fixture()
    await service.connect('test-code', '123')
    const original = await service.preview(period, owner)
    state.person.days[0].allocations = [allocation('z-client', 74)]
    await expect(service.send(period, original.previewToken, owner)).rejects.toMatchObject({ code: 'qbo_preview_changed' })
    state.person.days[0].allocations = [allocation('a-client', 74)]
    const next = await service.preview(period, owner)
    state.mode = 'bad-customer-readback'
    await expect(service.send(period, next.previewToken, owner)).rejects.toMatchObject({ code: 'qbo_unconfirmed' })
    expect(await service.preview(period, owner)).toMatchObject({ ready: false, issues: [{ code: 'qbo_remote_changed' }] })
    expect(state.posts).toHaveLength(1)
  })

  it('connects, refreshes one credential bundle, isolates tenants, and revokes without exposing secrets', async () => {
    const { state, service, fetchImpl } = fixture()
    const url = new URL(service.authorizationUrl('synthetic-state'))
    expect(url.searchParams.get('scope')).toBe('com.intuit.quickbooks.accounting')
    expect(url.searchParams.get('state')).toBe('synthetic-state')
    expect(await service.connect('test-code', '123')).toMatchObject({ connected: true, companyName: 'Synthetic sandbox' })
    expect(state.connection.encryptedTokens).not.toContain('initial-refresh')
    await expect(service.connect('wrong-realm', '456')).rejects.toMatchObject({ code: 'qbo_realm_changed' })
    state.now += 3610 * 1000
    expect(await service.employees()).toMatchObject({ employees: [{ id: '101', active: true }], mappings: [
      { employeeId: 'a', qboEmployeeId: '101' },
    ] })
    expect(openQboTokens(readQboConfig(env).key, '123', state.connection.encryptedTokens).refreshToken).toBe('new-refresh')
    await service.disconnect()
    expect(JSON.parse(fetchImpl.mock.calls.at(-1)[1].body)).toEqual({ token: 'new-refresh' })
    expect(await service.status()).toMatchObject({ connected: false, realmId: null })
  })

  it('preserves an unreadable connection until the same company reconnects and can be revoked', async () => {
    const { state, service } = fixture()
    await service.connect('test-code', '123')
    state.connection.encryptedTokens = 'unreadable'
    expect(await service.status()).toMatchObject({ connected: false, reconnectRequired: true })
    await expect(service.disconnect()).rejects.toMatchObject({
      code: 'qbo_reconnect', message: 'Reconnect this QuickBooks company before disconnecting so its access can be revoked.',
    })
    expect(state.connection.realmId).toBe('123')
    await service.connect('test-code-again', '123')
    expect(await service.disconnect()).toMatchObject({ connected: false, realmId: null })
  })

  it('previews without writing and binds approval to owner and current source', async () => {
    const { state, service } = fixture()
    await service.connect('test-code', '123')
    const preview = await service.preview(period, owner)
    expect(preview).toMatchObject({ ready: true, rows: [{ date: day, appHours: 1.23, minutes: 74, action: 'create' }] })
    expect(state.posts).toEqual([])
    await expect(service.send(period, preview.previewToken, 'owner-two')).rejects.toMatchObject({ code: 'qbo_preview_changed' })
    state.person.days[0].minutes = 75
    await expect(service.send(period, preview.previewToken, owner)).rejects.toMatchObject({ code: 'qbo_preview_changed' })
    expect(state.posts).toEqual([])
  })

  it('only sends the opt-in roster and lists an unmapped person as skipped', async () => {
    const { state, service } = fixture()
    await service.connect('test-code', '123')
    state.otherPeople = [{ ...state.person, userId: 'salary', name: 'Salaried owner' }]
    const preview = await service.preview(period, owner)
    expect(preview).toMatchObject({
      ready: true, issues: [], rows: [{ employeeId: 'a', action: 'create' }],
      skipped: [{ employeeId: 'salary', name: 'Salaried owner', appHours: 1.23 }],
    })
    expect(await service.send(period, preview.previewToken, owner)).toMatchObject({ created: 1 })
    expect(state.posts).toHaveLength(1)
    state.mappings = []
    expect(await service.preview(period, owner)).toMatchObject({
      ready: false, rows: [{ employeeId: 'a', action: 'held' }],
      issues: [{ employeeId: 'a', code: 'qbo_employee_unmapped' }],
    })
  })

  it('blocks all writes when a mapped person has an open week even with no exported daily rows', async () => {
    const { state, service } = fixture()
    await service.connect('test-code', '123')
    state.mappings.push({ userId: 'other', qboEmployeeId: '102' })
    state.otherPeople = [{ ...state.person, userId: 'other', name: 'Unapproved person', days: [],
      eligibility: 'not_ready', weeks: ['no_time', 'open'], weekLocks: [null, null] }]
    expect(await service.preview(period, owner)).toMatchObject({
      ready: false, previewToken: null, rows: [{ employeeId: 'a', action: 'create' }],
      issues: [{ employeeId: 'other', name: 'Unapproved person', code: 'qbo_payroll_not_ready',
        date: '2026-11-08', weekStarts: ['2026-11-08'] }],
    })
    expect(state.posts).toEqual([])
  })

  it('creates, updates with SyncToken, and removes only a reconciled approved row', async () => {
    const { state, service } = fixture()
    await service.connect('test-code', '123')
    const send = async () => service.send(period, (await service.preview(period, owner)).previewToken, owner)
    expect(await send()).toMatchObject({ created: 1 })
    expect(state.posts[0].payload).toMatchObject({ Hours: 1, Minutes: 14, TxnDate: day, BillableStatus: 'NotBillable' })
    expect(await service.preview(period, owner)).toMatchObject({ ready: false, rows: [{ action: 'unchanged' }] })
    state.person.days[0].minutes = 130
    expect(await send()).toMatchObject({ updated: 1 })
    expect(state.posts[1].payload).toMatchObject({ Id: '10', SyncToken: '0', sparse: true, Hours: 2, Minutes: 10 })
    state.person.days = []
    state.person.eligibility = 'no_time'
    state.person.weekLocks = [null, 'approved']
    expect(await service.preview(period, owner)).toMatchObject({ ready: false, rows: [{ action: 'held' }], issues: [{ code: 'qbo_payroll_not_ready' }] })
    state.person.weekLocks = ['approved', 'approved']
    expect(await send()).toMatchObject({ deleted: 1 })
    expect(state.posts[2].payload).toEqual({ Id: '10', SyncToken: '1' })
    expect(state.activities.size).toBe(0)
  })

  it('holds changed paid weeks and refuses to adopt external edits or manual time', async () => {
    const { state, service } = fixture()
    await service.connect('test-code', '123')
    const manual = { Id: '999', EmployeeRef: { value: '101' }, TxnDate: day }
    state.activities.set('999', manual)
    expect(await service.preview(period, owner)).toMatchObject({ ready: false, issues: [{ code: 'qbo_remote_changed' }] })
    state.activities.delete('999')
    await service.send(period, (await service.preview(period, owner)).previewToken, owner)
    state.person.eligibility = 'paid'
    state.person.weekLocks = ['paid', 'paid']
    state.person.days[0].minutes = 90
    expect(await service.preview(period, owner)).toMatchObject({ ready: false, issues: [{ code: 'qbo_paid_changed' }] })
    state.person.eligibility = 'ready'
    state.person.weekLocks = ['approved', 'approved']
    state.activities.set('999', manual)
    expect(await service.preview(period, owner)).toMatchObject({ ready: false, issues: [{ code: 'qbo_remote_changed' }] })
    state.activities.delete('999')
    state.activities.get('10').SyncToken = '1'
    expect(await service.preview(period, owner)).toMatchObject({ ready: false, issues: [{ code: 'qbo_remote_changed' }] })
    expect(state.posts).toHaveLength(1)
  })

  it('reconciles an accepted create after a lost response without sending it again', async () => {
    const { state, service } = fixture()
    await service.connect('test-code', '123')
    const preview = await service.preview(period, owner)
    state.mode = 'timeout-after'
    await expect(service.send(period, preview.previewToken, owner)).rejects.toMatchObject({ code: 'qbo_unconfirmed' })
    expect(await service.preview(period, owner)).toMatchObject({ ready: false, rows: [{ action: 'unchanged' }] })
    expect(state.posts).toHaveLength(1)
    expect([...state.ledger.values()][0]).toMatchObject({ providerId: '10', intent: null })
  })

  it('holds an unconfirmed record that a QuickBooks user subsequently edited', async () => {
    const { state, service } = fixture()
    await service.connect('test-code', '123')
    const preview = await service.preview(period, owner)
    state.mode = 'timeout-after'
    await expect(service.send(period, preview.previewToken, owner)).rejects.toMatchObject({ code: 'qbo_unconfirmed' })
    state.activities.get('10').SyncToken = '1'
    expect(await service.preview(period, owner)).toMatchObject({ ready: false, issues: [{ code: 'qbo_remote_changed' }] })
    expect([...state.ledger.values()][0]).toMatchObject({ providerId: null, intent: { action: 'create' } })
    expect(state.posts).toHaveLength(1)
  })
  it('keeps the same request ID on retry and stops if a duplicate cannot be matched', async () => {
    const { state, service } = fixture()
    await service.connect('test-code', '123')
    const preview = await service.preview(period, owner)
    state.mode = 'timeout-before'
    await expect(service.send(period, preview.previewToken, owner)).rejects.toMatchObject({ code: 'qbo_unconfirmed' })
    const retry = await service.preview(period, owner)
    state.mode = 'duplicate-without-result'
    await expect(service.send(period, retry.previewToken, owner)).rejects.toMatchObject({ code: 'qbo_unconfirmed' })
    expect(state.posts[1]).toEqual(state.posts[0])
    expect(await service.preview(period, owner)).toMatchObject({ ready: false, issues: [{ code: 'qbo_pending_intent' }] })
    expect(state.posts).toHaveLength(2)
  })

  it('records confirmed work and stops remaining writes if payroll is reopened mid-send', async () => {
    const { state, service } = fixture()
    await service.connect('test-code', '123')
    state.person.days.push({ date: '2026-11-03', minutes: 60, appHours: 1 })
    const preview = await service.preview(period, owner)
    state.mode = 'reopen-after'
    await expect(service.send(period, preview.previewToken, owner)).rejects.toMatchObject({ code: 'qbo_preview_changed' })
    expect(state.posts).toHaveLength(1)
    expect([...state.ledger.values()][0]).toMatchObject({ providerId: '10', intent: null })
    expect(await service.preview(period, owner)).toMatchObject({ ready: false, rows: [{ action: 'unchanged' }, { action: 'held' }] })
  })

  it('rechecks QuickBooks for manually added time before each write', async () => {
    const { state, service } = fixture()
    await service.connect('test-code', '123')
    state.person.days.push({ date: '2026-11-03', minutes: 60, appHours: 1 })
    const preview = await service.preview(period, owner)
    state.mode = 'manual-after'
    await expect(service.send(period, preview.previewToken, owner)).rejects.toMatchObject({ code: 'qbo_remote_changed' })
    expect(state.posts).toHaveLength(1)
    expect([...state.ledger.values()][1]).toMatchObject({ date: '2026-11-03', providerId: null, intent: null })
    expect(await service.preview(period, owner)).toMatchObject({ ready: false, rows: [{ action: 'unchanged' }, { action: 'held' }] })
  })
})

it('connects and previews production with no time writes, including direct send attempts', async () => {
  const runtime = { ...env, NODE_ENV: 'production', QBO_ENVIRONMENT: 'production', DATABASE_URL: 'synthetic',
    APP_PUBLIC_URL: 'https://app.pbjsatime.com', QBO_REDIRECT_URI: 'https://app.pbjsatime.com/api/qbo/callback' }
  const { service, state, fetchImpl } = fixture(runtime)
  expect(new URL(service.authorizationUrl('state')).searchParams.get('redirect_uri')).toBe(runtime.QBO_REDIRECT_URI)
  expect(await service.connect('test-code', '123')).toMatchObject({ environment: 'production', connected: true })
  expect(() => openQboTokens(readQboConfig(env).key, '123', state.connection.encryptedTokens)).toThrow()
  const plan = await service.preview(period, owner)
  expect(plan).toMatchObject({ previewToken: null, ready: false, issues: [] })
  expect(plan.rows.some(row => row.action === 'create')).toBe(true)
  fetchImpl.mockClear()
  await expect(service.send(period, 'synthetic', owner)).rejects.toMatchObject({ code: 'qbo_preview_only', status: 403 })
  expect(fetchImpl).not.toHaveBeenCalled()
  expect(state.posts).toEqual([])
  expect(state.ledger.size).toBe(0)
  const pending = { realmId: '123', periodStart: period, employeeId: 'a', date: day, clientId: 'a-client', intent: { action: 'create' } }
  state.ledger.set('pending', pending)
  await expect(service.preview(period, owner)).rejects.toMatchObject({ code: 'qbo_pending_review' })
  expect([...state.ledger.values()]).toEqual([pending])
  await service.disconnect()
  expect(state.connection).toBeNull()
})
