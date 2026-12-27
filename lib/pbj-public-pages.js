import { privacyPolicy, termsOfUse } from './pbj-public-policies.js'

const support = '<a href="mailto:support@pbjsa.com">support@pbjsa.com</a>'
const published = '<p class="date">Last updated <time datetime="2026-12-07">December 7, 2026</time></p>'
const pages = new Map([
  ['/legal/terms', {
    title: 'Terms of Use',
    description: 'Terms governing use of PB&J Time and Billing by the firm, its staff and clients.',
    body: published + termsOfUse,
  }],
  ['/legal/privacy', {
    title: 'Privacy Policy',
    description: 'How PB&J Time and Billing handles staff and client information and payroll hours.',
    body: published + privacyPolicy,
  }],
  ['/qbo/reconnect', {
    title: 'Reconnect QuickBooks',
    description: 'QuickBooks connection availability and support for PB&J Time and Billing.',
    body: `<p>QuickBooks payroll syncing is turned off. Firm owners can <a href="/settings#quickbooks">open QuickBooks settings</a> to reconnect the firm and preview hours.</p>
<p>For help with your connection, email ${support}.</p>`,
  }],
  ['/qbo/disconnected', {
    title: 'QuickBooks disconnection',
    description: 'Information and support for disconnecting QuickBooks from PB&J Time and Billing.',
    body: `<p>QuickBooks payroll syncing is turned off. Opening this page makes no changes to your QuickBooks company or its time records.</p>
<p>For help with a disconnection, email ${support}.</p>`,
  }],
])

const styles = `
  * { box-sizing: border-box; }
  html { color-scheme: light; }
  body { margin: 0; background: #f6f5f1; color: #22253a; font: 1rem/1.65 system-ui, sans-serif; }
  .wrap { max-width: 52rem; margin-inline: auto; padding-inline: clamp(1rem, 4vw, 2.5rem); }
  header { background: white; border-bottom: 1px solid #d9d6d5; }
  header .wrap { display: flex; justify-content: space-between; align-items: center; gap: .75rem; padding-block: .8rem; }
  .brand { display: flex; align-items: center; gap: .65rem; font-weight: 700; line-height: 1.3; }
  .brand img { flex: none; border-radius: .45rem; }
  a { color: #7d2a4d; text-underline-offset: .18em; overflow-wrap: anywhere; }
  a:focus-visible { outline: 3px solid #7d2a4d; outline-offset: 3px; border-radius: 2px; }
  header a, footer a { display: inline-block; padding-block: .45rem; }
  header a { white-space: nowrap; }
  main { padding-block: clamp(2rem, 5vw, 4rem); }
  h1 { font-size: clamp(2rem, 6vw, 3rem); line-height: 1.12; letter-spacing: -.035em; margin: 0 0 1rem; }
  h2 { font-size: 1.2rem; line-height: 1.35; margin: 2rem 0 .45rem; }
  p { margin: .6rem 0; }
  .date { color: #575765; }
  ul { padding-inline-start: 1.4rem; }
  li + li { margin-top: .6rem; }
  footer { border-top: 1px solid #d9d6d5; font-size: .925rem; }
  footer .wrap { padding-block: 1rem 1.8rem; }
  nav { display: flex; flex-wrap: wrap; gap: .1rem 1.25rem; }
  @media print { header a, footer { display: none; } body { background: white; } h2 { break-after: avoid; } }
`

function renderPage(path, page) {
  const canonical = 'https://app.pbjsatime.com' + path
  const description = page.description.replaceAll('&', '&amp;')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${page.title} | PB&amp;J Time and Billing</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${canonical}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<meta property="og:title" content="${page.title} | PB&amp;J Time and Billing">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${canonical}">
<meta property="og:type" content="website">
<style>${styles}</style>
</head>
<body>
<header><div class="wrap">
  <div class="brand"><img src="/icons/pwa-192.png" width="36" height="36" alt="">PB&amp;J Time and Billing</div>
  <a href="/sign-in">Sign in</a>
</div></header>
<main class="wrap">
  <h1>${page.title}</h1>
  ${page.body}
</main>
<footer><div class="wrap">
  <p>PB&amp;J Strategic Accounting</p>
  <nav aria-label="Policies"><a href="/legal/terms">Terms of Use</a><a href="/legal/privacy">Privacy Policy</a></nav>
</div></footer>
</body>
</html>`
}

export function servePbjPublicPage(pathname, method, response) {
  const path = pathname.endsWith('/') ? pathname.slice(0, -1) : pathname
  const page = pages.get(path)
  if (!page) return false

  if (method !== 'GET' && method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' })
    response.end()
    return true
  }
  response.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'public, no-store, no-transform',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  })
  response.end(method === 'HEAD' ? undefined : renderPage(path, page))
  return true
}
