import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const policyDraft = resolve(dirname(fileURLToPath(import.meta.url)), '../docs/plans/qbo-legal-pages-draft.md')
const titles = new Map([
  ['/legal/terms', 'Terms of Use'], ['/legal/privacy', 'Privacy Policy'],
  ['/qbo/reconnect', 'Reconnect QuickBooks'], ['/qbo/disconnected', 'QuickBooks connection'],
])

function escapeHtml(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

// Both previews use the text Brittany reviews in the policy document.
function policyBody(markdown, title) {
  const section = markdown.replaceAll('\r\n', '\n').split('\n## ' + title + '\n')[1]?.split('\n---')[0]
  if (!section?.trim()) throw new Error('QuickBooks policy draft section missing')
  const paragraphs = section.trim().split(/\n\s*\n/)
  const inline = text => escapeHtml(text).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\*([^*]+)\*/g, '<em>$1</em>')
  return '<p><strong>Draft for firm review</strong></p>' + paragraphs.map(paragraph => {
    if (paragraph.startsWith('- ')) return '<ul>' + paragraph.split('\n').map(line => '<li>' + inline(line.slice(2)) + '</li>').join('') + '</ul>'
    return '<p>' + inline(paragraph) + '</p>'
  }).join('')
}

export async function handleQboReviewPage({ request, response, pathname, env }) {
  const title = titles.get(pathname)
  if (!title || env.QBO_ENVIRONMENT !== 'sandbox' || env.NODE_ENV === 'production') return false
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405, { Allow: 'GET, HEAD' })
    response.end()
    return true
  }
  const body = pathname.startsWith('/legal/') ? policyBody(await readFile(policyDraft, 'utf8'), title)
    : '<p>Open owner Settings to see the connected company or connect the PBJ sandbox again.</p><p><a href="/settings">Open Settings</a></p>'
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>' + title + ' | PB&amp;J Strategic Accounting</title><style>body{font:1rem/1.6 system-ui,sans-serif;color:#202e35;background:#faf9f6;margin:0}main{max-width:46rem;margin:auto;padding:2rem 1.25rem 4rem}h1{line-height:1.2}li{margin-block:.35rem}a{color:#19534b}a:focus-visible{outline:3px solid currentColor;outline-offset:3px}</style></head><body><main><h1>' + title + '</h1>' + body + '</main></body></html>'
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
    'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' })
  response.end(request.method === 'HEAD' ? undefined : html)
  return true
}
