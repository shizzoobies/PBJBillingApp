import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InvoiceRecapPage } from '../pages/InvoiceRecapPage'

/**
 * The staff invoice recap page (featreq-0c2d4ce5). Scoping and shaping are the
 * server's (lib/invoice-recap.test.mjs + the route glue); what the page owes
 * is rendering what it is handed the way Brittany described it — the total for
 * the company, then each reimbursed expense separate with its description —
 * and honest empty/error states.
 */

vi.mock('../lib/api', () => ({
  invoiceRecapRequest: vi.fn(),
}))

import { invoiceRecapRequest } from '../lib/api'

const mockRecap = vi.mocked(invoiceRecapRequest)

function row(over: Record<string, unknown> = {}) {
  return {
    invoiceId: 'inv-1',
    clientId: 'client-a',
    clientName: 'Acme',
    number: 'INV-2026-08-001',
    status: 'paid' as const,
    total: 500,
    sentAt: '2026-08-05T00:00:00.000Z',
    paidAt: '2026-08-20T00:00:00.000Z',
    reimbursedTotal: 100,
    prepaymentTotal: 0,
    creditTotal: 0,
    accountingTotal: 400,
    prepaymentLines: [],
    reimbursedLines: [
      {
        label: 'Reimbursement: QBO subscription',
        detail: 'Aug 2, 2026',
        amount: 60,
        company: null,
      },
      { label: 'Software pass-through', detail: '', amount: 40, company: 'Bright Tower' },
    ],
    ...over,
  }
}

beforeEach(() => {
  mockRecap.mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
  window.history.replaceState({}, '', '/')
})

describe('InvoiceRecapPage: the month it opens on (featreq-464659c9)', () => {
  const thisMonth = () => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  }

  it('displays card fees outside the accounting and expense totals', async () => {
    mockRecap.mockResolvedValue({ period: thisMonth(), rows: [row({ cardFeeTotal: 15, total: 515 })] })
    render(<InvoiceRecapPage />)
    expect(await screen.findByText('Card fees')).toBeInTheDocument()
    for (const value of ['$515.00', '$400.00', '$100.00', '$15.00']) {
      expect(screen.getByText(value)).toBeInTheDocument()
    }
  })

  it('opens on the month a link asked for', async () => {
    window.history.replaceState({}, '', '/invoice-recap?period=2026-08')
    mockRecap.mockResolvedValue({ period: '2026-08', rows: [] })
    render(<InvoiceRecapPage />)
    await waitFor(() => expect(mockRecap).toHaveBeenCalledWith('2026-08'))
    expect(mockRecap).toHaveBeenCalledTimes(1)
  })

  it('opens on this month when no month was asked for', async () => {
    mockRecap.mockResolvedValue({ period: thisMonth(), rows: [] })
    render(<InvoiceRecapPage />)
    await waitFor(() => expect(mockRecap).toHaveBeenCalledWith(thisMonth()))
  })

  it.each(['2026-13', '2026-8', 'next', '2026-08-01', ''])(
    'ignores a month that is not one (%s) and opens on this month',
    async (asked) => {
      window.history.replaceState({}, '', `/invoice-recap?period=${asked}`)
      mockRecap.mockResolvedValue({ period: thisMonth(), rows: [] })
      render(<InvoiceRecapPage />)
      await waitFor(() => expect(mockRecap).toHaveBeenCalledWith(thisMonth()))
      expect(mockRecap).toHaveBeenCalledTimes(1)
    },
  )
})

describe('InvoiceRecapPage', () => {
  beforeEach(() => window.history.replaceState({}, '', '/invoice-recap?period=2026-08'))
  it('shows the total, the accounting remainder, and every reimbursed line separately', async () => {
    mockRecap.mockResolvedValue({ period: '2026-08', rows: [row()] })
    render(<InvoiceRecapPage />)

    await screen.findByText('Acme')
    expect(screen.getByText('$500.00')).toBeInTheDocument()
    expect(screen.getByText('$400.00')).toBeInTheDocument()
    expect(screen.getByText('$100.00')).toBeInTheDocument()
    // Each expense stays its own labeled entry with its description.
    expect(screen.getByText('Reimbursement: QBO subscription')).toBeInTheDocument()
    expect(screen.getByText('Aug 2, 2026')).toBeInTheDocument()
    expect(screen.getByText('$60.00')).toBeInTheDocument()
    // A billing master's merged line names WHICH company it belongs to.
    expect(screen.getByText(/— Bright Tower/)).toBeInTheDocument()
  })

  it('sets the Invoice total apart from the other two figures (featreq-f75d6625)', async () => {
    mockRecap.mockResolvedValue({ period: '2026-08', rows: [row()] })
    render(<InvoiceRecapPage />)

    await screen.findByText('Acme')
    const headline = screen.getByText('Invoice total').closest('.invoice-recap-total')
    expect(headline).toHaveClass('invoice-recap-total--headline')
    expect(headline?.querySelector('strong')).toHaveTextContent('$500.00')
    // Only the Invoice total is the headline; the other two keep the plain style.
    for (const label of ['Accounting services', 'Reimbursed expenses']) {
      expect(screen.getByText(label).closest('.invoice-recap-total')).not.toHaveClass(
        'invoice-recap-total--headline',
      )
    }
  })

  it('shows an anchor invoice\'s prepayments on their own line, apart from the fees (M-9)', async () => {
    window.history.replaceState({}, '', '/invoice-recap?period=2026-10')
    mockRecap.mockResolvedValue({
      period: '2026-10',
      rows: [
        row({
          total: 5550,
          reimbursedLines: [],
          reimbursedTotal: 0,
          accountingTotal: 1850,
          prepaymentTotal: 3700,
          prepaymentLines: [
            { label: 'Prepayment for November 2026', detail: '', amount: 1850, period: '2026-11' },
            { label: 'Prepayment for December 2026', detail: '', amount: 1850, period: '2026-12' },
          ],
        }),
      ],
    })
    render(<InvoiceRecapPage />)
    await screen.findByText('Acme')
    expect(screen.getByText('Prepayments')).toBeInTheDocument()
    expect(screen.getByText('$3,700.00')).toBeInTheDocument()
    expect(screen.getByText('$1,850.00', { selector: 'strong' })).toBeInTheDocument()
    expect(screen.getByText('Prepayment for November 2026')).toBeInTheDocument()
    expect(screen.getByText('Prepayment for December 2026')).toBeInTheDocument()
    expect(screen.getByText(/deferred revenue/)).toBeInTheDocument()
  })

  it('shows a Credit applied figure (negative) apart from the fees (N-4)', async () => {
    window.history.replaceState({}, '', '/invoice-recap?period=2026-10')
    mockRecap.mockResolvedValue({
      period: '2026-10',
      rows: [
        row({
          total: 700,
          reimbursedLines: [],
          reimbursedTotal: 0,
          accountingTotal: 500,
          prepaymentTotal: 1000,
          creditTotal: -800,
          prepaymentLines: [
            { label: 'Prepayment for November 2026', detail: '', amount: 500, period: '2026-11' },
            { label: 'Prepayment for December 2026', detail: '', amount: 500, period: '2026-12' },
          ],
        }),
      ],
    })
    render(<InvoiceRecapPage />)
    await screen.findByText('Acme')
    expect(screen.getByText('Credit applied')).toBeInTheDocument()
    expect(screen.getByText('-$800.00')).toBeInTheDocument()
    expect(
      screen.getByText('Credit applied is money already received; the deposit is the Invoice total.'),
    ).toBeInTheDocument()
    expect(screen.getByText('$500.00', { selector: 'strong' })).toBeInTheDocument()
  })

  it('shows no Credit applied on an invoice without a credit', async () => {
    mockRecap.mockResolvedValue({ period: '2026-08', rows: [row()] })
    render(<InvoiceRecapPage />)
    await screen.findByText('Acme')
    expect(screen.queryByText('Credit applied')).toBeNull()
    expect(screen.queryByText(/money already received/)).toBeNull()
  })

  it('shows no Prepayments column on an invoice without any', async () => {
    mockRecap.mockResolvedValue({ period: '2026-08', rows: [row()] })
    render(<InvoiceRecapPage />)
    await screen.findByText('Acme')
    expect(screen.queryByText('Prepayments')).toBeNull()
  })

  it('says so when a sent invoice carries no reimbursed expenses', async () => {
    mockRecap.mockResolvedValue({
      period: '2026-08',
      rows: [row({ reimbursedLines: [], reimbursedTotal: 0, accountingTotal: 500 })],
    })
    render(<InvoiceRecapPage />)
    await screen.findByText('No reimbursed expenses on this invoice.')
  })

  it('shows an honest empty state for a month with nothing sent', async () => {
    mockRecap.mockResolvedValue({ period: '2026-08', rows: [] })
    render(<InvoiceRecapPage />)
    await screen.findByText(/No sent invoices for .* among your clients\./)
  })

  it('surfaces a load failure instead of an empty page', async () => {
    mockRecap.mockRejectedValue(new Error('No access'))
    render(<InvoiceRecapPage />)
    await screen.findByRole('alert')
    expect(screen.getByRole('alert').textContent).toContain('No access')
  })

  // featreq-ee1189fc: the lead line names the invoice date and when payment is
  // expected. The month is set through the picker, so "today" never matters.
  it('says October invoices are dated Oct 31 and expected by Nov 30 (the following month)', async () => {
    mockRecap.mockResolvedValue({ period: '2026-10', rows: [] })
    render(<InvoiceRecapPage />)
    fireEvent.change(screen.getByLabelText('Report month'), { target: { value: '2026-10' } })
    await waitFor(() => expect(mockRecap).toHaveBeenLastCalledWith('2026-10'))
    expect(
      screen.getByText(
        'Invoices dated October 31, 2026, estimated to be paid by November 30, 2026 (the following month).',
      ),
    ).toBeInTheDocument()
  })

  it('names no single date for a month before September 2026 (dated the day each was sent)', async () => {
    mockRecap.mockResolvedValue({ period: '2026-08', rows: [] })
    render(<InvoiceRecapPage />)
    fireEvent.change(screen.getByLabelText('Report month'), { target: { value: '2026-08' } })
    await waitFor(() => expect(mockRecap).toHaveBeenLastCalledWith('2026-08'))
    expect(
      screen.getByText('Invoices sent for August 2026, estimated to be paid within 30 days.'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Invoices dated/)).toBeNull()
  })

  it('drops "(the following month)" when the expected day is not in it (January)', async () => {
    mockRecap.mockResolvedValue({ period: '2027-01', rows: [] })
    render(<InvoiceRecapPage />)
    fireEvent.change(screen.getByLabelText('Report month'), { target: { value: '2027-01' } })
    await waitFor(() => expect(mockRecap).toHaveBeenLastCalledWith('2027-01'))
    expect(
      screen.getByText('Invoices dated January 31, 2027, estimated to be paid by March 2, 2027.'),
    ).toBeInTheDocument()
  })

  it('asks the server for the month the arrows land on', async () => {
    mockRecap.mockResolvedValue({ period: '2026-08', rows: [] })
    render(<InvoiceRecapPage />)
    await waitFor(() => expect(mockRecap).toHaveBeenCalledTimes(1))
    const first = mockRecap.mock.calls[0][0]
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }))
    await waitFor(() => expect(mockRecap).toHaveBeenCalledTimes(2))
    // One month earlier than whatever "now" was — computed, not hard-coded,
    // per the turn-of-month trap.
    const [year, month] = first.split('-').map(Number)
    const index = year * 12 + (month - 1) - 1
    const previous = `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
    expect(mockRecap).toHaveBeenLastCalledWith(previous)
  })
})

describe('InvoiceRecapPage: period changes and retry', () => {
  beforeEach(() => window.history.replaceState({}, '', '/invoice-recap?period=2026-12'))

  it('hides previous month cards immediately, then offers a retry for the failed month', async () => {
    let rejectNovember!: (error: Error) => void
    mockRecap
      .mockResolvedValueOnce({ period: '2026-12', rows: [row({ clientName: 'December only' })] })
      .mockImplementationOnce(() => new Promise((_, reject) => { rejectNovember = reject }))
      .mockResolvedValueOnce({ period: '2026-11', rows: [row({ clientName: 'November only' })] })
    render(<InvoiceRecapPage />)
    await screen.findByText('December only')

    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }))
    expect(screen.queryByText('December only')).toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent('Loading invoices for November 2026')
    await act(async () => rejectNovember(new Error('Temporary failure')))
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load invoices for November 2026')
    expect(screen.queryByText('December only')).toBeNull()
    expect(screen.queryByText(/No sent invoices/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('November only')).toBeInTheDocument()
    expect(mockRecap).toHaveBeenLastCalledWith('2026-11')
  })

  it('ignores an older request that finishes after two rapid month changes', async () => {
    let finishNovember!: (value: Awaited<ReturnType<typeof invoiceRecapRequest>>) => void
    mockRecap
      .mockResolvedValueOnce({ period: '2026-12', rows: [row({ clientName: 'December only' })] })
      .mockImplementationOnce(() => new Promise((resolve) => { finishNovember = resolve }))
      .mockResolvedValueOnce({ period: '2026-10', rows: [row({ clientName: 'October only' })] })
    render(<InvoiceRecapPage />)
    await screen.findByText('December only')
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }))
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }))
    await screen.findByText('October only')
    await act(async () => finishNovember({ period: '2026-11', rows: [row({ clientName: 'November only' })] }))
    expect(screen.getByText('October only')).toBeInTheDocument()
    expect(screen.queryByText('November only')).toBeNull()
  })

  it('rejects a response for a different month', async () => {
    mockRecap.mockResolvedValue({ period: '2026-11', rows: [row({ clientName: 'Wrong month' })] })
    render(<InvoiceRecapPage />)
    expect(await screen.findByRole('alert')).toHaveTextContent('The server returned a different month.')
    expect(screen.queryByText('Wrong month')).toBeNull()
  })
})
