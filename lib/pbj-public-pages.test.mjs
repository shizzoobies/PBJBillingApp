// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { servePbjPublicPage } from './pbj-public-pages.js'

const pages = [
  ['/legal/terms', 'Terms of Use'],
  ['/legal/privacy', 'Privacy Policy'],
  ['/qbo/reconnect', 'Reconnect QuickBooks'],
  ['/qbo/disconnected', 'QuickBooks disconnection'],
]

function request(path, method) {
  const response = { writeHead: vi.fn(), end: vi.fn() }
  const handled = servePbjPublicPage(path, method, response)
  return { handled, response, html: response.end.mock.calls[0]?.[0] }
}

describe('public PB&J pages', () => {
  it.each(pages)('serves %s without a session and limits it to GET and HEAD', (path, title) => {
    const { handled, response, html } = request(path, 'GET')
    expect(handled).toBe(true)
    expect(response.writeHead).toHaveBeenCalledWith(200, expect.objectContaining({
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, no-store, no-transform',
      'Referrer-Policy': 'no-referrer',
    }))
    expect(html).toContain('<h1>' + title + '</h1>')
    expect(html).toContain('href="https://app.pbjsatime.com' + path + '"')
    expect(html).toContain('href="/sign-in"')
    expect(html).not.toMatch(/<script\b|<form\b|\/api\/qbo\//i)
    expect(request(path + '/', 'GET').html).toBe(html)
    const head = request(path, 'HEAD')
    expect(head.response.writeHead.mock.calls[0]).toEqual(response.writeHead.mock.calls[0])
    expect(head.html).toBeUndefined()
    const post = request(path, 'POST')
    expect(post.response.writeHead).toHaveBeenCalledWith(405, expect.objectContaining({ Allow: 'GET, HEAD' }))
    expect(post.html).toBeUndefined()
  })

  it('publishes the approved policy sections and keeps the two notices read-only', () => {
    const terms = request('/legal/terms', 'GET').html
    const privacy = request('/legal/privacy', 'GET').html
    expect(terms.match(/<h2>/g)).toHaveLength(10)
    expect(privacy.match(/<h2>/g)).toHaveLength(11)
    expect(privacy).toContain('the app encrypts its QuickBooks access and renewal tokens before storing them')
    expect(terms + privacy).not.toMatch(/review draft|\[CONFIRM|\[date of publishing\]/i)
    for (const path of ['/qbo/reconnect', '/qbo/disconnected']) {
      const { html } = request(path, 'GET')
      expect(html).toContain('QuickBooks payroll syncing is turned off.')
      expect(html).toContain('mailto:support@pbjsa.com')
    }
  })

  it.each(['/api/qbo/send', '/qbo/connect', '/legal/terms-other', '/sign-in'])('leaves %s to the existing router', path => {
    const { handled, response } = request(path, 'GET')
    expect(handled).toBe(false)
    expect(response.writeHead).not.toHaveBeenCalled()
    expect(response.end).not.toHaveBeenCalled()
  })
})
