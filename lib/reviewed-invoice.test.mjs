// @vitest-environment node
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { expect, it } from 'vitest'
import { reviewedInvoiceSnapshot } from './reviewed-invoice.js'

const source = readFileSync('server.js', 'utf8')
const start = source.indexOf('const invoiceSendMatch = ')
const end = source.indexOf('try { invoice = await appDataStore.prepareInvoiceCreditStatement', start)
const guard = source.slice(source.indexOf('if (sendPayload?.reviewed', start), end)
const evaluate = new Function('invoice', 'sendPayload', 'sendJson', 'response', 'isDeepStrictEqual', 'reviewedInvoiceSnapshot',
  guard + '\nreturn true')
const original = {
  status: 'reviewed', kind: 'monthly', number: 'INV-1', clientId: 'one', total: 25,
  period: '2026-10', blurb: '', dueDate: null, lineItems: [{ label: 'Books', amount: 25 }],
}
const snapshot = JSON.parse(JSON.stringify(reviewedInvoiceSnapshot(original)))
function allowed(changes, payload = { reviewed: snapshot }) {
  return evaluate({ ...original, ...changes }, payload, (_, status, body) => {
    expect(status).toBe(409)
    expect(body.error).toBe('invoice_changed')
  }, null, isDeepStrictEqual, reviewedInvoiceSnapshot)
}

it('checks the list snapshot before credit preparation and any delivery action', () => {
  expect(start).toBeGreaterThan(0)
  expect(end).toBeGreaterThan(start)
  expect(guard).toContain('invoice_changed')
  expect(allowed({ updatedAt: 'later' })).toBe(true)
  expect(allowed({ status: 'sent' }, {})).toBe(true)
  expect(reviewedInvoiceSnapshot({ ...original, lineItems: [{ ...original.lineItems[0], coverageChangeable: false }] })).toEqual(snapshot)
})

it.each([
  { status: 'sent' }, { status: 'paid' }, { status: 'draft' }, { sentAt: 'already' },
  { clientId: 'other' }, { total: 40 }, { number: 'INV-2' }, { blurb: 'edited' },
  { lineItems: [{ label: 'Different service', amount: 25 }] },
])('refuses a stale row %o', changes => {
  expect(allowed(changes)).toBeUndefined()
})

it('rejects a malformed precondition even with a prepayment override', () => {
  expect(allowed({}, { reviewed: null, allowUnpaidPrepayment: true })).toBeUndefined()
})
