import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchQboCustomers, saveQboCustomerMappings, previewQboHours, saveQboMappings, sendQboHours, setPreviewUser } from '../lib/api'

afterEach(() => { setPreviewUser(null); vi.unstubAllGlobals() })
describe('QuickBooks browser requests', () => {
  it('loads customer options without writes and saves only explicit mappings', async () => {
    const fetcher = vi.fn().mockImplementation(async () => new Response('{}'))
    vi.stubGlobal('fetch', fetcher)
    const controller = new AbortController()
    await fetchQboCustomers(controller.signal)
    expect(fetcher).toHaveBeenLastCalledWith('/api/qbo/customers', expect.objectContaining({ signal: controller.signal, credentials: 'same-origin' }))
    const mappings = [{ clientId: 'local', qboCustomerId: 'remote' }]
    await saveQboCustomerMappings(mappings, [], 'demo', controller.signal)
    expect(fetcher).toHaveBeenLastCalledWith('/api/qbo/customer-mappings', expect.objectContaining({ method: 'PUT', body: JSON.stringify({ mappings, expectedMappings: [], expectedRealmId: 'demo' }), signal: controller.signal }))
  })
  it('sends only the reviewed period and opaque token, with normal session credentials', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ created: 1, updated: 0, deleted: 0, unchanged: 0 })))
    vi.stubGlobal('fetch', fetcher)
    await sendQboHours('2026-11-15', 'opaque')
    expect(fetcher).toHaveBeenCalledWith('/api/qbo/send', expect.objectContaining({ credentials: 'same-origin', method: 'POST', body: JSON.stringify({ periodStart: '2026-11-15', previewToken: 'opaque' }) }))
  })
  it('keeps owner-preview headers on mapping writes and propagates a stale-preview refusal', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'preview_changed', message: 'Preview this period again.' }), { status: 409 }))
    vi.stubGlobal('fetch', fetcher)
    setPreviewUser('staff-fixture')
    await expect(saveQboMappings([], [], 'demo')).rejects.toMatchObject({ status: 409, message: 'Preview this period again.' })
    const init = fetcher.mock.calls[0][1]
    expect(new Headers(init.headers).get('X-Preview-Mode')).toBe('1')
    expect(new Headers(init.headers).get('X-Preview-As')).toBe('staff-fixture')
  })
  it('keeps the abort signal and uses GET for previews', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response('{}'))
    vi.stubGlobal('fetch', fetcher)
    const controller = new AbortController()
    await previewQboHours('2026-11-15', controller.signal)
    expect(fetcher).toHaveBeenCalledWith('/api/qbo/preview?periodStart=2026-11-15', expect.objectContaining({ signal: controller.signal }))
    expect(fetcher.mock.calls[0][1].method).toBeUndefined()
  })
})
