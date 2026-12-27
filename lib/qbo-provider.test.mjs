import { describe, expect, it, vi } from 'vitest'
import { createQboProvider, openQboTokens, readQboConfig, sealQboTokens } from './qbo-provider.js'

const env = {
  QBO_ENVIRONMENT: 'sandbox', QBO_CLIENT_ID: 'fake-client', QBO_CLIENT_SECRET: 'fake-secret',
  QBO_TOKEN_ENC_KEY: '1f'.repeat(32),
}
const tokens = { accessToken: 'fake-access', refreshToken: 'fake-refresh' }

describe('QuickBooks sandbox transport', () => {
  it('projects customer IDs, qualified names, and active status without exposing contact fields', async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ QueryResponse: { Customer: [
      { Id: '201', DisplayName: 'Child', FullyQualifiedName: 'Parent:Child', Active: true,
        PrimaryEmailAddr: { Address: 'synthetic@example.test' } },
      { Id: '202', DisplayName: 'Former client', Active: false, Notes: 'synthetic provider data' },
    ] } }))
    const provider = createQboProvider(readQboConfig(env), fetcher)
    expect(await provider.customers('123', tokens)).toEqual([
      { id: '201', name: 'Parent:Child', active: true },
      { id: '202', name: 'Former client', active: false },
    ])
    expect(new URL(fetcher.mock.calls[0][0]).searchParams.get('query'))
      .toContain('from Customer where Active IN (true, false)')
  })

  it('refuses a day lookup fault nested in the query response', async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ QueryResponse: {
      Fault: { Error: [{ code: '100' }] },
    } }))
    const provider = createQboProvider(readQboConfig(env), fetcher)
    await expect(provider.activitiesOn('123', tokens, '2026-11-02'))
      .rejects.toMatchObject({ code: 'qbo_invalid_response' })
  })
  it('only enables sandbox and a registered local callback, with a strong key', () => {
    expect(readQboConfig({ ...env, QBO_ENVIRONMENT: 'production' })).toBeNull()
    expect(readQboConfig({ ...env, QBO_REDIRECT_URI: 'https://example.com/api/qbo/callback' })).toBeNull()
    expect(readQboConfig({ ...env, QBO_REDIRECT_URI: 'http://localhost:4173@internal/api/qbo/callback' })).toBeNull()
    expect(readQboConfig({ ...env, QBO_TOKEN_ENC_KEY: 'short' })).toBeNull()
    expect(readQboConfig(env).redirectUri).toBe('http://localhost:4173/api/qbo/callback')
  })

  it('authenticates encrypted token bundles to the realm', () => {
    const { key } = readQboConfig(env)
    const sealed = sealQboTokens(key, '123', tokens)
    expect(sealed).not.toContain(tokens.refreshToken)
    expect(sealQboTokens(key, '123', tokens)).not.toEqual(sealed)
    expect(openQboTokens(key, '123', sealed)).toEqual(tokens)
    expect(() => openQboTokens(key, '124', sealed)).toThrow('Reconnect QuickBooks')
    expect(() => openQboTokens(key, '123', sealed + '.extra')).toThrow('Reconnect QuickBooks')
  })

  it('paginates the employee query and never follows a provider redirect', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ QueryResponse: {
        Employee: Array.from({ length: 1000 }, (_, index) => ({
          Id: String(index + 1), DisplayName: 'Employee ' + (index + 1), Active: true,
        })),
      } }))
      .mockResolvedValueOnce(Response.json({ QueryResponse: { Employee: [
        { Id: '1001', DisplayName: 'Former employee', Active: false },
      ] } }))
    const provider = createQboProvider(readQboConfig(env), fetcher)
    const employees = await provider.employees('123', tokens)
    expect(employees).toHaveLength(1001)
    expect(employees.at(-1)).toEqual({ id: '1001', name: 'Former employee', active: false })
    for (const [url, options] of fetcher.mock.calls) {
      expect(new URL(url).origin).toBe('https://sandbox-quickbooks.api.intuit.com')
      expect(options.redirect).toBe('error')
    }
    expect(new URL(fetcher.mock.calls[1][0]).searchParams.get('query')).toContain('startposition 1001')
  })

  it('sanitizes provider faults and preserves known conflict semantics', async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ Fault: { Error: [
      { code: '5010', Message: 'Provider secret or name', Detail: 'Private information' },
    ] } }, { status: 400 }))
    const provider = createQboProvider(readQboConfig(env), fetcher)
    await expect(provider.mutate('123', tokens, 'update', 'operation', { Id: '1', SyncToken: '0' }))
      .rejects.toMatchObject({ code: 'qbo_remote_changed', status: 409, message: 'This time activity changed in QuickBooks.' })
  })
})

it('requires the exact production callback, runtime and host and refuses provider mutations', async () => {
  const production = { ...env, NODE_ENV: 'production', QBO_ENVIRONMENT: 'production', DATABASE_URL: 'synthetic',
    APP_PUBLIC_URL: 'https://app.pbjsatime.com', QBO_REDIRECT_URI: 'https://app.pbjsatime.com/api/qbo/callback' }
  for (const patch of [{ NODE_ENV: 'development' }, { APP_PUBLIC_URL: 'https://example.org' }, { DATABASE_URL: '' },
    { QBO_ENVIRONMENT: 'sandbox' }, { QBO_REDIRECT_URI: undefined }, { QBO_REDIRECT_URI: production.QBO_REDIRECT_URI + '?other' }]) {
    expect(readQboConfig({ ...production, ...patch })).toBeNull()
  }
  const fetcher = vi.fn()
  const provider = createQboProvider(readQboConfig(production), fetcher)
  for (const operation of ['create', 'update', 'delete']) {
    await expect(provider.mutate('123', tokens, operation, 'abc', {})).rejects.toMatchObject({ status: 403 })
  }
  expect(fetcher).not.toHaveBeenCalled()
})
