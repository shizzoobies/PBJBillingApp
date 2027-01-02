import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { InvoiceMonthRun } from '../components/InvoiceMonthRun'
import type { Client, PersistedInvoice } from '../lib/types'

const invoice = {
  id: 'inv-sample', clientId: 'sample', period: '2026-10', kind: 'monthly',
  number: 'INV-10', status: 'reviewed', total: 250, subtotal: 250, blurb: '',
  lineItems: [{ kind: 'custom', label: 'Books', detail: '', amount: 250 }],
  scopeFlags: [], emailLog: [], sentAt: null, dueDate: null,
  paidAt: null, paymentMethod: null, appliedToInvoiceId: null, createdAt: null, updatedAt: null,
} as PersistedInvoice

const send = vi.fn()
const list = vi.fn()
const row = () => screen.queryByRole('button', { name: /^Send invoice INV-10 for Sample/ })
const confirm = () => within(screen.getByRole('dialog')).getByRole('button', { name: /^Send to/ })

async function mount(client: Partial<Client> = {}, previewMode = false, item = invoice) {
  send.mockReset().mockResolvedValue(Response.json({ invoice: { ...item, status: 'sent' } }))
  list.mockReset().mockReturnValue([item])
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (init.method === 'PATCH') {
      list.mockReturnValue([invoice])
      return Response.json({ invoice })
    }
    if (init.method === 'POST') return send(url, JSON.parse(String(init.body)))
    if (url.startsWith('/api/invoices?')) return Response.json({ invoices: list() })
    return Response.json({ retainers: [], attempts: [], reviews: [], credits: [], balance: 0 })
  })
  render(<InvoiceMonthRun previewMode={previewMode} onPrint={vi.fn()}
    clients={[{ id: 'sample', name: 'Sample', billingMode: 'hourly', planIds: [], contactIds: ['a', 'b'], ...client } as Client]}
    contacts={[{ id: 'a', name: 'Ada', email: 'ada@example.test' }, { id: 'b', name: 'Bill', email: 'bill@example.test' }]} />)
  fireEvent.click(await screen.findByRole('tab', { name: item.status === 'draft' ? /^To review/ : /^Reviewed/ }))
  await screen.findByText('INV-10')
}

afterEach(() => vi.unstubAllGlobals())

it('sends exactly the reviewed row to the chosen people without opening the editor', async () => {
  await mount()
  fireEvent.click(row()!)
  expect(document.querySelector('.invoice-run-editor')).toBeNull()
  expect(screen.getByRole('dialog')).toHaveTextContent('$250.00')
  expect(send).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('checkbox', { name: /Bill/ }))
  fireEvent.change(screen.getByLabelText(/Add another address/), { target: { value: 'extra@example.test' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  fireEvent.click(confirm())
  await screen.findByText('Sent INV-10 for Sample.')
  expect(send).toHaveBeenCalledExactlyOnceWith('/api/invoices/inv-sample/send', {
    to: ['ada@example.test'], extra: ['extra@example.test'],
    reviewed: expect.objectContaining({ number: 'INV-10', total: 250, lineItems: invoice.lineItems }),
  })
  expect(row()).toBeNull()
  expect(screen.getByRole('tab', { name: /^Sent/ })).toHaveTextContent('1')
})

it.each([{ invoiceNoEmail: true }, { platformInvoicingOptOut: true }, { isBillingMaster: true }])(
  'does not offer the shortcut to an ineligible client %o', async client => {
    await mount(client)
    expect(row()).toBeNull()
  },
)

it('does not offer it when previewing', async () => {
  await mount({}, true)
  expect(row()).toBeNull()
})

it('puts a newly reviewed invoice on Reviewed with Send visible and the editor closed', async () => {
  await mount({}, false, { ...invoice, status: 'draft' })
  expect(row()).toBeNull()
  fireEvent.click(screen.getByText('INV-10'))
  fireEvent.click(await screen.findByRole('button', { name: 'Mark reviewed' }))
  await waitFor(() => expect(screen.queryByText('INV-10')).toBeNull())
  fireEvent.click(screen.getByRole('tab', { name: /^Reviewed/ }))
  expect(row()).toBeEnabled()
  expect(document.querySelector('.invoice-run-editor')).toBeNull()
  expect(send).not.toHaveBeenCalled()
})

it('requires an address and cancels without sending', async () => {
  await mount({ contactIds: [] })
  fireEvent.click(row()!)
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByRole('button', { name: 'Send invoice' })).toBeDisabled()
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(send).not.toHaveBeenCalled()
})

it('reloads a stale invoice without sending it again', async () => {
  await mount()
  list.mockReturnValue([{ ...invoice, status: 'sent' }])
  send.mockResolvedValueOnce(Response.json({ error: 'invoice_changed', message: 'Already sent.' }, { status: 409 }))
  fireEvent.click(row()!)
  fireEvent.click(confirm())
  await screen.findByText(/Already sent\./)
  await waitFor(() => expect(row()).toBeNull())
  expect(list).toHaveBeenCalledTimes(2)
  expect(send).toHaveBeenCalledTimes(1)
})

it.each(['unpaid', 'processing', 'not_applied'])('honors the %s prepayment guard', async reason => {
  await mount()
  send.mockResolvedValueOnce(Response.json({ error: 'prepayment_unpaid', message: 'Check prepayment.', reason }, { status: 409 }))
  fireEvent.click(row()!)
  fireEvent.click(screen.getByRole('checkbox', { name: /Ada/ }))
  fireEvent.click(confirm())
  await screen.findByText('Check prepayment.')
  expect(send).toHaveBeenCalledTimes(1)
  const override = screen.queryByRole('button', { name: 'Send anyway' })
  if (reason !== 'unpaid') return expect(override).toBeNull()
  fireEvent.click(override!)
  await screen.findByText('Sent INV-10 for Sample.')
  expect(send.mock.calls[1][1]).toEqual({ ...send.mock.calls[0][1], allowUnpaidPrepayment: true })
})

it('does not offer an immediate retry for unconfirmed delivery', async () => {
  await mount()
  send.mockResolvedValueOnce(Response.json({ warning: 'Unknown delivery.' }))
  fireEvent.click(row()!)
  fireEvent.click(confirm())
  await screen.findByText(/Delivery could not be confirmed/)
  expect(within(screen.getByRole('dialog')).queryByRole('button', { name: /^Send/ })).toBeNull()
})
