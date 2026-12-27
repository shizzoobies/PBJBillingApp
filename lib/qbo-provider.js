import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

const authorizeEndpoint = 'https://appcenter.intuit.com/connect/oauth2'
const tokenEndpoint = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer'
const revokeEndpoint = 'https://developer.api.intuit.com/v2/oauth2/tokens/revoke'
const sandboxEndpoint = 'https://sandbox-quickbooks.api.intuit.com/v3/company/'
const callback = 'http://localhost:4173/api/qbo/callback'
const idPattern = /^\d{1,32}$/
const pageSize = 1000

export class QboError extends Error {
  constructor(code, message, statusCode = 409) {
    super(message)
    this.code = code
    this.status = statusCode
    this.statusCode = statusCode
  }
}

export function validQboId(value) {
  return typeof value === 'string' && idPattern.test(value)
}

export function readQboConfig(env) {
  const production = env.NODE_ENV === 'production'
  const environment = production ? 'production' : 'sandbox'
  if (env.QBO_ENVIRONMENT !== environment || !env.QBO_CLIENT_ID?.trim() || !env.QBO_CLIENT_SECRET?.trim()) return null
  if (production && (env.APP_PUBLIC_URL !== 'https://app.pbjsatime.com' ||
      env.QBO_REDIRECT_URI !== 'https://app.pbjsatime.com/api/qbo/callback' || !env.DATABASE_URL)) return null
  const raw = env.QBO_TOKEN_ENC_KEY ?? ''
  let key
  if (/^[a-f0-9]{64}$/i.test(raw)) key = Buffer.from(raw, 'hex')
  else if (/^[A-Za-z0-9+/_-]{43}=?$/.test(raw)) {
    key = Buffer.from(raw, 'base64')
    if (key.toString('base64url') !== raw.replace(/\+/g, '-').replace(/\//g, '_').replace(/=$/, '')) return null
  }
  if (!key || key.length !== 32) return null
  const redirectUri = env.QBO_REDIRECT_URI ?? callback
  let url
  try { url = new URL(redirectUri) } catch { return null }
  if (!production && (!/^https?:\/\/localhost(?::\d+)?\/api\/qbo\/callback$/.test(redirectUri) ||
      url.hostname !== 'localhost' || url.port === '0')) return null
  return { environment, clientId: env.QBO_CLIENT_ID, clientSecret: env.QBO_CLIENT_SECRET, key, redirectUri }
}

function aad(realmId, environment) {
  return Buffer.from('pbj-qbo-' + environment + '-tokens-v1:' + realmId)
}

export function sealQboTokens(key, realmId, tokens, environment = 'sandbox') {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(aad(realmId, environment))
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(tokens), 'utf8'), cipher.final()])
  return [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString('base64url')).join('.')
}

export function openQboTokens(key, realmId, encrypted, environment = 'sandbox') {
  try {
    const fields = encrypted.split('.')
    if (fields.length !== 3) throw new Error()
    const [iv, tag, ciphertext] = fields.map((field) => Buffer.from(field, 'base64url'))
    if (iv.length !== 12 || tag.length !== 16) throw new Error()
    const decipher = createDecipheriv('aes-256-gcm', key, iv)
    decipher.setAAD(aad(realmId, environment))
    decipher.setAuthTag(tag)
    return JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8'))
  } catch {
    throw new QboError('qbo_reconnect', 'Reconnect QuickBooks to continue.')
  }
}

function normalizeTokens(body, now, previous) {
  if (typeof body?.access_token !== 'string' || !body.access_token ||
      typeof body?.refresh_token !== 'string' || !body.refresh_token ||
      !Number.isFinite(Number(body.expires_in)) || Number(body.expires_in) <= 0) {
    throw new QboError('qbo_invalid_response', 'QuickBooks returned an incomplete connection response.', 502)
  }
  const expiresAt = (seconds) => Number.isFinite(Number(seconds)) && Number(seconds) > 0 ? now + Number(seconds) * 1000 : null
  const hardExpiry = expiresAt(body.x_refresh_token_hard_expires_in)
  return {
    accessToken: body.access_token, refreshToken: body.refresh_token,
    accessExpiresAt: expiresAt(body.expires_in),
    refreshExpiresAt: expiresAt(body.x_refresh_token_expires_in),
    refreshHardExpiresAt: hardExpiry ?? previous?.refreshHardExpiresAt ?? null,
  }
}

function providerError(response, body) {
  const trace = response.headers?.get?.('intuit_tid')
  if (typeof trace === 'string' && /^[a-zA-Z0-9._-]{1,128}$/.test(trace)) {
    console.warn('[quickbooks] Intuit request failed', response.status, 'intuit_tid', trace)
  }
  const faults = Array.isArray(body?.Fault?.Error) ? body.Fault.Error : []
  const codes = faults.map((fault) => String(fault?.code))
  if (body?.error === 'invalid_grant') return new QboError('qbo_reconnect', 'Reconnect QuickBooks to continue.')
  if (response.status === 401) return new QboError('qbo_unauthorized', 'QuickBooks authorization has expired.')
  if (codes.includes('600')) return new QboError('qbo_duplicate_request', 'QuickBooks already received this request.')
  if (codes.includes('5010')) return new QboError('qbo_remote_changed', 'This time activity changed in QuickBooks.')
  if (codes.includes('610') || response.status === 404) return new QboError('qbo_missing_activity', 'This QuickBooks record is missing.')
  if (response.status === 429) return new QboError('qbo_rate_limited', 'QuickBooks is busy. Try again shortly.', 503)
  if (response.status >= 500) return new QboError('qbo_unavailable', 'QuickBooks did not confirm the request. Try again.', 502)
  return new QboError('qbo_refused', 'QuickBooks refused the request. Check the QuickBooks connection and employee mapping.', 502)
}

export function createQboProvider(config, fetchImpl = fetch, clock = Date.now) {
  const basic = 'Basic ' + Buffer.from(config.clientId + ':' + config.clientSecret).toString('base64')
  async function request(url, { authorization, method = 'GET', body, contentType, empty = false, hardExpiry = false }) {
    let response
    try {
      response = await fetchImpl(url, {
        method, body, redirect: 'error', signal: AbortSignal.timeout(15_000),
        headers: {
          Accept: 'application/json', Authorization: authorization,
          ...(contentType ? { 'Content-Type': contentType } : {}),
          ...(hardExpiry ? { 'x-include-refresh-token-hard-expires-in': 'true' } : {}),
        },
      })
    } catch {
      throw new QboError('qbo_unavailable', 'QuickBooks did not confirm the request. Try again.', 502)
    }
    if (response.ok && empty) return null
    let data
    try { data = await response.json() } catch {
      if (!response.ok) throw providerError(response, null)
      throw new QboError('qbo_invalid_response', 'QuickBooks returned an unreadable response.', 502)
    }
    if (!response.ok || data?.Fault) throw providerError(response, data)
    return data
  }

  function oauth(body) {
    return request(tokenEndpoint, {
      method: 'POST', authorization: basic, body: new URLSearchParams(body).toString(),
      contentType: 'application/x-www-form-urlencoded', hardExpiry: true,
    })
  }

  function api(realmId, tokens, endpoint, { params, payload } = {}) {
    if (!validQboId(realmId)) throw new QboError('qbo_bad_realm', 'QuickBooks supplied an invalid company identifier.', 400)
    const url = new URL((config.environment === 'production' ? 'https://quickbooks.api.intuit.com/v3/company/' : sandboxEndpoint) + realmId + '/' + endpoint)
    for (const [key, value] of Object.entries(params ?? {})) url.searchParams.set(key, value)
    return request(url.toString(), {
      authorization: 'Bearer ' + tokens.accessToken,
      ...(payload ? { method: 'POST', contentType: 'application/json', body: JSON.stringify(payload) } : {}),
    })
  }

  async function queryAll(realmId, tokens, entity, where) {
    const rows = []
    for (let start = 1; start <= 100001; start += pageSize) {
      const query = 'select * from ' + entity + ' where ' + where + ' startposition ' + start + ' maxresults ' + pageSize
      const { QueryResponse } = await api(realmId, tokens, 'query', { params: { query } }) ?? {}
      if (!QueryResponse || typeof QueryResponse !== 'object' || QueryResponse.Fault) {
        throw new QboError('qbo_invalid_response', 'QuickBooks returned an incomplete list.', 502)
      }
      const page = QueryResponse[entity] ?? []
      if (!Array.isArray(page) || page.length > pageSize ||
          (page.length === 0 && Number(QueryResponse.totalCount) >= start)) {
        throw new QboError('qbo_invalid_response', 'QuickBooks returned an incomplete list.', 502)
      }
      rows.push(...page)
      if (page.length < pageSize) return rows
    }
    throw new QboError('qbo_invalid_response', 'QuickBooks returned too many rows to verify safely.', 502)
  }

  return {
    authorizationUrl(state) {
      if (typeof state !== 'string' || !state || state.length > 2048) {
        throw new QboError('qbo_bad_state', 'Start the QuickBooks connection again.', 400)
      }
      const url = new URL(authorizeEndpoint)
      url.search = new URLSearchParams({
        client_id: config.clientId, redirect_uri: config.redirectUri,
        response_type: 'code', scope: 'com.intuit.quickbooks.accounting', state,
      }).toString()
      return url.toString()
    },
    async exchange(code) {
      if (typeof code !== 'string' || !code || code.length > 4096) {
        throw new QboError('qbo_bad_code', 'Start the QuickBooks connection again.', 400)
      }
      return normalizeTokens(await oauth({ grant_type: 'authorization_code', code, redirect_uri: config.redirectUri }), clock())
    },
    async refresh(tokens) {
      const now = clock()
      if ([tokens.refreshExpiresAt, tokens.refreshHardExpiresAt].some((expiry) => expiry !== null && expiry <= now)) {
        throw new QboError('qbo_reconnect', 'Reconnect QuickBooks to continue.')
      }
      return normalizeTokens(await oauth({ grant_type: 'refresh_token', refresh_token: tokens.refreshToken }), clock(), tokens)
    },
    revoke(tokens) {
      return request(revokeEndpoint, {
        authorization: basic, method: 'POST', contentType: 'application/json',
        body: JSON.stringify({ token: tokens.refreshToken }), empty: true,
      })
    },
    async company(realmId, tokens) {
      if (!validQboId(realmId)) throw new QboError('qbo_bad_realm', 'QuickBooks supplied an invalid company identifier.', 400)
      const { CompanyInfo } = await api(realmId, tokens, 'companyinfo/' + realmId) ?? {}
      if (typeof CompanyInfo?.CompanyName !== 'string' || !CompanyInfo.CompanyName.trim()) {
        throw new QboError('qbo_invalid_response', 'QuickBooks could not verify the company.', 502)
      }
      return CompanyInfo.CompanyName.trim().slice(0, 200)
    },
    async employees(realmId, tokens) {
      const rows = await queryAll(realmId, tokens, 'Employee', 'Active IN (true, false)')
      const seen = new Set()
      return rows.map((row) => {
        if (!validQboId(row?.Id) || seen.has(row.Id) || typeof row.Active !== 'boolean') {
          throw new QboError('qbo_invalid_response', 'QuickBooks returned an incomplete employee list.', 502)
        }
        seen.add(row.Id)
        return { id: row.Id, name: String(row.DisplayName ?? '').trim().slice(0, 200) || 'Unnamed employee', active: row.Active }
      })
    },
    async customers(realmId, tokens) {
      // Intuit's query API does not support field projections. Discard all
      // customer fields except the identity, display path, and active status.
      const rows = await queryAll(realmId, tokens, 'Customer', 'Active IN (true, false)')
      const seen = new Set()
      return rows.map((row) => {
        const name = [row?.FullyQualifiedName, row?.DisplayName]
          .find((value) => typeof value === 'string' && value.trim())?.trim()
        if (!validQboId(row?.Id) || seen.has(row.Id) || typeof row.Active !== 'boolean' || !name) {
          throw new QboError('qbo_invalid_response', 'QuickBooks returned an incomplete customer list.', 502)
        }
        seen.add(row.Id)
        return { id: row.Id, name, active: row.Active }
      })
    },
    async activity(realmId, tokens, id) {
      if (!validQboId(id)) throw new QboError('qbo_bad_activity', 'This QuickBooks record has an invalid identifier.')
      try {
        const { TimeActivity } = await api(realmId, tokens, 'timeactivity/' + id) ?? {}
        if (TimeActivity?.Id !== id) throw new QboError('qbo_invalid_response', 'QuickBooks did not confirm the time activity.', 502)
        return TimeActivity
      } catch (error) {
        if (error.code === 'qbo_missing_activity') return null
        throw error
      }
    },
    activitiesOn(realmId, tokens, date) {
      if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        throw new QboError('qbo_bad_date', 'QuickBooks requires a valid work date.', 400)
      }
      return queryAll(realmId, tokens, 'TimeActivity', "TxnDate = '" + date + "'")
    },
    async mutate(realmId, tokens, operation, requestId, payload) {
      if (config.environment !== 'sandbox') throw new QboError('qbo_preview_only', 'Production is preview only.', 403)
      const { TimeActivity } = await api(realmId, tokens, 'timeactivity', {
        params: { requestid: requestId, ...(operation === 'delete' ? { operation } : {}) },
        payload,
      }) ?? {}
      if (!validQboId(TimeActivity?.Id) ||
          (operation !== 'create' && TimeActivity.Id !== payload.Id) ||
          (operation === 'delete' && String(TimeActivity.status).toLowerCase() !== 'deleted') ||
          (operation !== 'delete' && !validQboId(TimeActivity.SyncToken))) {
        throw new QboError('qbo_invalid_response', 'QuickBooks did not confirm the time activity.', 502)
      }
      return TimeActivity
    },
  }
}
