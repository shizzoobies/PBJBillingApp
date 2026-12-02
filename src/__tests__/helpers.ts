import { fireEvent, waitFor } from '@testing-library/react'
import { vi } from 'vitest'
import { createSeedData } from '../lib/seed'
import { DEFAULT_FIRM_SETTINGS, type AppData, type SessionUser } from '../lib/types'

/**
 * Test-only network mocking. `<App>` boots by hitting four GET endpoints:
 *   GET /api/session              -> { user: SessionUser | null }
 *   GET /api/firm-settings/public -> PublicFirmSettings
 *   GET /api/firm-settings        -> FirmSettings        (only once signed in)
 *   GET /api/app-data             -> AppData             (only once signed in)
 *
 * `installFetchMock` stubs the global `fetch` so the app can boot in the test
 * DOM with no real server. Each endpoint resolves to a canned response keyed
 * off the request URL; anything unrecognized resolves to 404 so a stray
 * request surfaces loudly instead of hanging.
 */

type JsonBody = unknown

function jsonResponse(body: JsonBody, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

export type FetchMockOptions = {
  /** Session payload — `null` user means logged out. */
  sessionUser: SessionUser | null
  /** App data returned from /api/app-data once signed in. Defaults to the seed. */
  appData?: AppData
  /**
   * Extra routes a test needs beyond the fixed boot set below — a POST a
   * single test is driving, say. Tried in order, before the built-in routes,
   * against the request's path (query string stripped) and method. Return a
   * `Response` to handle it, or `undefined` to fall through.
   */
  extraRoutes?: Array<
    (path: string, method: string, body: unknown) => Response | undefined
  >
}

/**
 * The owner SessionUser used by the logged-in test case. `id` matches the
 * Owner employee in the seed (`emp-patrice`) so preview/scoping stays coherent.
 */
export const OWNER_SESSION: SessionUser = {
  id: 'emp-patrice',
  name: 'Brittany Ferguson',
  email: 'owner@example.com',
  role: 'owner',
  staffRole: 'Owner',
  totpEnabled: true,
}

export function installFetchMock(options: FetchMockOptions): void {
  const appData = options.appData ?? createSeedData()

  const handler = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url
    const path = url.split('?')[0]
    const method = init?.method ?? 'GET'

    if (options.extraRoutes) {
      const body =
        typeof init?.body === 'string' && init.body.length > 0
          ? (JSON.parse(init.body) as unknown)
          : undefined
      for (const route of options.extraRoutes) {
        const response = route(path, method, body)
        if (response) return response
      }
    }

    if (path.endsWith('/api/session')) {
      return jsonResponse({ user: options.sessionUser })
    }
    if (path.endsWith('/api/firm-settings/public')) {
      return jsonResponse({
        name: DEFAULT_FIRM_SETTINGS.name,
        tagline: DEFAULT_FIRM_SETTINGS.tagline ?? '',
        logoUrl: DEFAULT_FIRM_SETTINGS.logoUrl ?? '',
        brandColor: DEFAULT_FIRM_SETTINGS.brandColor ?? '#3c2044',
      })
    }
    if (path.endsWith('/api/firm-settings')) {
      return jsonResponse(DEFAULT_FIRM_SETTINGS)
    }
    if (path.endsWith('/api/app-data')) {
      return jsonResponse(appData)
    }
    if (path.endsWith('/api/notifications/unread-count')) {
      return jsonResponse({ count: 0 })
    }
    if (path.endsWith('/api/client-scope-reviews/due') && method === 'GET') {
      return jsonResponse({ decemberYear: null, reviews: [], missingStarts: [], notYetDue: [] })
    }
    // The Dashboard's saved arrangement: none saved (the default layout).
    if (path.endsWith('/api/me/dashboard-layout') && method === 'GET') {
      return jsonResponse({ layout: null })
    }
    // Signing out. Mocked so a test can assert what the request CARRIED (a
    // logout sent from inside a preview used to carry the read-only preview
    // headers, and the server refused it) rather than only that it happened.
    if (path.endsWith('/api/logout')) {
      return jsonResponse({ ok: true })
    }
    // Secondary endpoints the authenticated dashboard polls. Returning empty
    // payloads keeps the boot path quiet; the components also tolerate 404s.
    if (path.endsWith('/api/team')) {
      return jsonResponse({ users: [] })
    }
    if (path.includes('/api/activity')) {
      return jsonResponse({ entries: [] })
    }
    // Unknown endpoint — fail loud rather than hang.
    return jsonResponse({ error: `unmocked endpoint: ${path}` }, 404)
  })

  vi.stubGlobal('fetch', handler)
}

/** Anything with `getByRole` - `screen`, or `within(container)`. */
type NavQueries = { getByRole: (role: string, options: { name: string }) => HTMLElement }

/**
 * Open a page by its sidebar link, the way a person does - but only once the
 * app has finished booting.
 *
 * `<App>` redirects exactly once as it boots ('/' -> '/dashboard'). The sidebar
 * renders before that redirect lands, so a test that clicks a link the moment
 * the nav appears can have its navigation undone by the redirect: the test then
 * waits on a page that never opens. It only showed under a loaded run, where
 * the redirect arrives late. So: wait for the redirect, click, and wait until
 * the link is the current page.
 */
export async function openNavLink(queries: NavQueries, name: string): Promise<void> {
  await waitFor(() => expect(window.location.pathname).not.toBe('/'))
  await waitFor(() => {
    const link = queries.getByRole('link', { name })
    // Click again if a late redirect took the page back.
    if (link.getAttribute('aria-current') !== 'page') fireEvent.click(link)
    expect(queries.getByRole('link', { name }).getAttribute('aria-current')).toBe('page')
  })
}
