// @vitest-environment node
import { expect, it, vi } from 'vitest'
import { createQboStates, handleQboRoute } from './qbo-routes.js'
import { handleQboReviewPage } from './qbo-review-pages.js'
import { QboError } from './qbo-provider.js'

const owner = { user: { id: 'review-owner', role: 'owner' }, sessionId: 'review-session' }
function exchange(path, extras = {}) {
  const url = new URL(path, 'http://localhost:4173')
  const response = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() }
  return {
    pathname: url.pathname, url, response, request: { method: 'GET', headers: {} },
    requireSession: async () => owner, isCrossSiteOrigin: () => false, isJsonContentType: () => true,
    readJsonBody: async () => ({}), sendJson: vi.fn(), service: {}, states: createQboStates(), ...extras,
  }
}
it('binds single-use consent to the initiating owner session and expires it in ten minutes', () => {
  let now = 3000
  const states = createQboStates(() => now)
  const old = states.issue(owner)
  const fresh = states.issue(owner)
  expect(states.consume(old, owner)).toBe(false)
  expect(states.consume(fresh, { ...owner, sessionId: 'other-session' })).toBe(false)
  expect(states.consume(fresh, owner)).toBe(true)
  expect(states.consume(fresh, owner)).toBe(false)
  const expired = states.issue(owner)
  now += 600000
  expect(states.consume(expired, owner)).toBe(false)
})
it('redeems a valid owner callback once and immediately strips its query string', async () => {
  const states = createQboStates()
  const connect = vi.fn()
  const ctx = exchange('/api/qbo/callback?state=' + states.issue(owner) + '&realmId=123&code=sample', { states, service: { connect } })
  await handleQboRoute(ctx)
  expect(ctx.response.writeHead).toHaveBeenCalledWith(303, { Location: '/settings?qbo=connected#quickbooks' })
  await handleQboRoute(ctx)
  expect(connect).toHaveBeenCalledTimes(1)
  expect(ctx.response.writeHead).toHaveBeenLastCalledWith(303, { Location: '/settings?qbo=error#quickbooks' })
  expect(ctx.response.setHeader).toHaveBeenCalledWith('Referrer-Policy', 'no-referrer')
})
it('refuses staff, preview and cross-site writes before contacting the provider', async () => {
  const send = vi.fn()
  for (const extra of [
    { requireSession: async () => ({ ...owner, user: { ...owner.user, role: 'employee' } }) },
    { request: { method: 'POST', headers: { 'x-preview-mode': '1' } } },
    { isCrossSiteOrigin: () => true }, { isJsonContentType: () => false },
  ]) {
    const ctx = exchange('/api/qbo/send', { request: { method: 'POST', headers: {} }, service: { send }, ...extra })
    await handleQboRoute(ctx)
    expect(ctx.sendJson.mock.calls[0][1]).toBe(403)
  }
  expect(send).not.toHaveBeenCalled()
})
it('refuses callback and provider-assisted reads during maintenance', async () => {
  for (const path of ['/api/qbo/callback', '/api/qbo/employees', '/api/qbo/customers', '/api/qbo/preview']) {
    const ctx = exchange(path, { maintenance: true })
    await handleQboRoute(ctx)
    expect(ctx.sendJson.mock.calls[0][1]).toBe(503)
  }
})
it('lists customer choices and accepts the owner\'s reviewed customer mappings', async () => {
  const mappings = [{ clientId: 'local-client', qboCustomerId: '102' }]
  const choices = { realmId: '123', customers: [{ id: '102', name: 'Example', active: true }], clients: [], mappings: [] }
  const service = { customers: vi.fn().mockResolvedValue(choices), saveCustomerMappings: vi.fn().mockResolvedValue({ mappings }) }
  const list = exchange('/api/qbo/customers', { service })
  await handleQboRoute(list)
  expect(list.sendJson.mock.calls[0].slice(1, 3)).toEqual([200, choices])
  const save = exchange('/api/qbo/customer-mappings', { service, request: { method: 'PUT', headers: {} }, readJsonBody: async () => ({ mappings, expectedMappings: [], expectedRealmId: choices.realmId }) })
  await handleQboRoute(save)
  expect(service.saveCustomerMappings).toHaveBeenCalledWith(mappings, [], '123')
  expect(save.sendJson.mock.calls[0].slice(1, 3)).toEqual([200, { mappings }])
})
it.each([['/api/qbo/customers', 'GET'], ['/api/qbo/customer-mappings', 'PUT']])('guards %s before accessing customer information', async (path, method) => {
  const service = { customers: vi.fn(), saveCustomerMappings: vi.fn() }
  const cases = [
    [{ requireSession: async () => null }, null],
    [{ requireSession: async () => ({ ...owner, user: { ...owner.user, role: 'employee' } }) }, 403],
    [{ request: { method, headers: { 'x-preview-as': 'other' } } }, 403],
    [{ request: { method: 'POST', headers: {} } }, 405],
    [{ maintenance: true }, 503],
  ]
  if (method === 'PUT') cases.push([{ isCrossSiteOrigin: () => true }, 403], [{ isJsonContentType: () => false }, 403])
  for (const [extra, status] of cases) {
    const ctx = exchange(path, { service, request: { method, headers: {} }, ...extra })
    expect(await handleQboRoute(ctx)).toBe(true)
    if (status === null) expect(ctx.sendJson).not.toHaveBeenCalled()
    else expect(ctx.sendJson.mock.calls[0][1]).toBe(status)
  }
  expect(service.customers).not.toHaveBeenCalled()
  expect(service.saveCustomerMappings).not.toHaveBeenCalled()
})
it('keeps the provider error code and the owner action in the browser response', async () => {
  const ctx = exchange('/api/qbo/preview', { service: { preview() {
    throw new QboError('qbo_reconnect', 'Reconnect the same company before disconnecting.')
  } } })
  await handleQboRoute(ctx)
  expect(ctx.sendJson.mock.calls[0][2]).toEqual({ error: 'qbo_reconnect', message: 'Reconnect the same company before disconnecting.' })
})
it('serves the correct policy draft only in a local sandbox', async () => {
  for (const [path, title] of [['/legal/terms', 'Terms of Use'], ['/legal/privacy', 'Privacy Policy']]) {
    const ctx = exchange(path, { env: { QBO_ENVIRONMENT: 'sandbox' } })
    expect(await handleQboReviewPage(ctx)).toBe(true)
    const html = ctx.response.end.mock.calls[0][0]
    expect(html).toContain('<h1>' + title + '</h1>')
    expect(html).toContain('Draft for firm review')
    expect(html).not.toContain('Notes for the build')
    expect(await handleQboReviewPage({ ...ctx, env: { ...ctx.env, NODE_ENV: 'production' } })).toBe(false)
  }
})
