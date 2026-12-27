import { createHash, randomBytes } from 'node:crypto'
import { QboError } from './qbo-provider.js'
import { QboPayrollStoreError } from './qbo-payroll-source.js'

const routeMethods = new Map([
  ['/api/qbo/status', 'GET'], ['/api/qbo/connect', 'POST'],
  ['/api/qbo/callback', 'GET'], ['/api/qbo/disconnect', 'POST'],
  ['/api/qbo/employees', 'GET'], ['/api/qbo/mappings', 'PUT'],
  ['/api/qbo/customers', 'GET'], ['/api/qbo/customer-mappings', 'PUT'],
  ['/api/qbo/preview', 'GET'], ['/api/qbo/send', 'POST'],
])

// A restart invalidates pending consent. The owner can then start a fresh connection.
export function createQboStates(now = Date.now) {
  const pending = new Map()
  const ownerSession = session => createHash('sha256').update(JSON.stringify([session.user.id, session.sessionId])).digest('hex')
  return {
    issue(session) {
      const key = ownerSession(session)
      const issuedAt = now()
      for (const [id, row] of pending) {
        if (row.expires <= issuedAt || row.key === key) pending.delete(id)
      }
      const state = randomBytes(32).toString('hex')
      pending.set(state, { key, expires: issuedAt + 10 * 60_000 })
      return state
    },
    consume(state, session) {
      const row = pending.get(state)
      if (!row || row.key !== ownerSession(session)) return false
      pending.delete(state)
      return row.expires > now()
    },
  }
}

function returnToSettings(response, outcome) {
  response.writeHead(303, { Location: '/settings?qbo=' + outcome + '#quickbooks' })
  response.end()
}

export async function handleQboRoute({ request, response, pathname, url, requireSession, isCrossSiteOrigin,
  isJsonContentType, readJsonBody, sendJson, maintenance, service, states }) {
  const expectedMethod = routeMethods.get(pathname)
  if (!expectedMethod) return false
  const reply = (status, payload) => sendJson(response, status, payload, { 'Cache-Control': 'private, no-store' })
  const fail = (status, error, message) => reply(status, { error, message })
  response.setHeader('Referrer-Policy', 'no-referrer')
  response.setHeader('Cache-Control', 'private, no-store')
  const session = await requireSession(request, response)
  if (!session) return true
  if (session.user.role !== 'owner' || request.headers['x-preview-mode'] || request.headers['x-preview-as'] || url.searchParams.has('previewAs')) {
    fail(403, 'qbo_owner_required', 'Only an owner outside preview can use QuickBooks.')
    return true
  }
  if (request.method !== expectedMethod) {
    response.setHeader('Allow', expectedMethod)
    fail(405, 'method_not_allowed', 'Method not allowed.')
    return true
  }
  if (maintenance && pathname !== '/api/qbo/status') {
    fail(503, 'maintenance', 'QuickBooks is paused during maintenance.')
    return true
  }
  const write = expectedMethod !== 'GET'
  if (write && (isCrossSiteOrigin(request) || !isJsonContentType(request))) {
    fail(403, 'qbo_request_refused', 'Use the QuickBooks controls in the app to make this change.')
    return true
  }
  try {
    let body = {}
    if (write) {
      try {
        body = await readJsonBody(request)
      } catch (error) {
        if (!response.destroyed) fail(error?.statusCode === 413 ? 413 : 400, 'invalid_body', 'Invalid request body.')
        return true
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        fail(400, 'invalid_body', 'A JSON object is required.')
        return true
      }
    }
    switch (pathname) {
      case '/api/qbo/status':
        reply(200, await service.status())
        break
      case '/api/qbo/connect':
        reply(200, { url: await service.authorizationUrl(states.issue(session)) })
        break
      case '/api/qbo/callback': {
        const params = url.searchParams
        if (!states.consume(params.get('state'), session)) {
          returnToSettings(response, 'error')
          break
        }
        if (params.has('error')) {
          returnToSettings(response, params.get('error') === 'access_denied' ? 'cancelled' : 'error')
          break
        }
        const code = params.get('code')
        const realm = params.get('realmId')
        if (!code || code.length > 4096 || !/^\d{1,32}$/.test(realm ?? '')) {
          returnToSettings(response, 'error')
          break
        }
        await service.connect(code, realm)
        returnToSettings(response, 'connected')
        break
      }
      case '/api/qbo/disconnect':
        await service.disconnect()
        reply(200, { disconnected: true })
        break
      case '/api/qbo/employees':
        reply(200, await service.employees())
        break
      case '/api/qbo/mappings':
        reply(200, await service.saveMappings(body.mappings, body.expectedMappings, body.expectedRealmId))
        break
      case '/api/qbo/customers':
        reply(200, await service.customers())
        break
      case '/api/qbo/customer-mappings':
        reply(200, await service.saveCustomerMappings(body.mappings, body.expectedMappings, body.expectedRealmId))
        break
      case '/api/qbo/preview':
        reply(200, await service.preview(url.searchParams.get('periodStart'), session.user.id))
        break
      case '/api/qbo/send':
        reply(200, await service.send(body.periodStart, body.previewToken, session.user.id))
        break
    }
  } catch (error) {
    if (pathname === '/api/qbo/callback') returnToSettings(response, 'error')
    else if (error instanceof QboError || error instanceof QboPayrollStoreError) fail(error.status, error.code ?? 'qbo_store_error', error.message)
    else fail(503, 'qbo_unavailable', 'QuickBooks is unavailable. Please try again.')
  }
  return true
}
