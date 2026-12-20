import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import { InvoiceEstimateRibbon } from '../components/InvoiceEstimateRibbon'
import { invoiceRecapRequest, type InvoiceRecapRow } from '../lib/api'
import {
  INVOICE_STATUS_LABELS,
  currency,
  getBillingPeriodLabel,
  shiftReviewPeriod,
} from '../lib/utils'
import { formatCoverageDate } from '../../lib/expense-coverage.js'
import {
  DEFAULT_PAYMENT_WINDOW_DAYS,
  PERIOD_END_INVOICE_DATE_FROM,
  dueDateFromTerms,
  periodEndDate,
} from '../../lib/invoice-draft.js'

/**
 * `ownerEstimate` adds the owner's estimate ribbon above the cards; App passes it
 * only for the owner outside preview.
 *
 * The monthly invoice recap (featreq-0c2d4ce5) — the one invoicing surface
 * staff can see, built so they can record each month's deposits correctly:
 * per client, the total billed, the accounting-services remainder, and every
 * client-reimbursed expense as its own labeled line ("they need to see each
 * one separate so they know what each reimbursed was for").
 *
 * Scoping is SERVER-side (visibleClientIdSet): each team member receives only
 * their assigned clients' invoices, owners receive everything. The page just
 * renders what it is handed; there is deliberately no client filter to get
 * wrong here.
 */

/**
 * The lead line (featreq-ee1189fc): when this month's invoices are dated and
 * when payment is expected, by the same rules the invoices themselves use.
 * From September 2026 a monthly invoice is dated the last day of its month
 * (`invoiceDisplayDate`), so the expected day is that date plus the firm's
 * payment window. Earlier months were dated the day each one was sent, so
 * there is no single date to name. "(the following month)" is said only when
 * it is true - January's 31st plus 30 days lands in March.
 */
function recapDatesSentence(period: string): string {
  const end = /^\d{4}-(0[1-9]|1[0-2])$/.test(period) ? periodEndDate(period) : null
  const paidBy = end === null ? null : dueDateFromTerms(end, null, DEFAULT_PAYMENT_WINDOW_DAYS)
  if (period < PERIOD_END_INVOICE_DATE_FROM || end === null || paidBy === null) {
    return `Invoices sent for ${getBillingPeriodLabel(period)}, estimated to be paid within ${DEFAULT_PAYMENT_WINDOW_DAYS} days.`
  }
  const nextMonth = shiftReviewPeriod('month', period, 1)
  const following = paidBy.slice(0, 7) === nextMonth ? ' (the following month)' : ''
  return `Invoices dated ${formatCoverageDate(end)}, estimated to be paid by ${formatCoverageDate(paidBy)}${following}.`
}

function currentMonth(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

/**
 * The month the page opens on: the one a link asked for (`?period=YYYY-MM`,
 * the owner dashboard's "View full report", featreq-464659c9) when that is a
 * real month, else today's. The dashboard quotes the topbar's billing month,
 * which need not be today's; opening on anything else would put two different
 * figures in front of her again. Read once from the address, not through the
 * router, so the page needs no router around it; changing the month afterwards
 * is the page's own state as before.
 */
function startingMonth(): string {
  try {
    const asked = new URLSearchParams(window.location.search).get('period') ?? ''
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(asked)) return asked
  } catch {
    // No address to read: today's month.
  }
  return currentMonth()
}

export function InvoiceRecapPage({ ownerEstimate = false }: { ownerEstimate?: boolean }) {
  const [period, setPeriod] = useState(startingMonth)
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<
    | { period: string; status: 'loading' }
    | { period: string; status: 'error'; message: string }
    | { period: string; status: 'ready'; rows: InvoiceRecapRow[] }
  >({ period, status: 'loading' })

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      setState({ period, status: 'loading' })
      try {
        const result = await invoiceRecapRequest(period)
        if (result.period !== period) throw new Error('The server returned a different month.')
        if (!cancelled) setState({ period, status: 'ready', rows: result.rows })
      } catch (err) {
        if (!cancelled) {
          setState({
            period,
            status: 'error',
            message: err instanceof Error && err.message ? err.message : 'Could not load the recap.',
          })
        }
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [period, attempt])

  const loading = state.period !== period || state.status === 'loading'
  const error = !loading && state.status === 'error' ? state.message : null
  const rows = !loading && state.status === 'ready' ? state.rows : []

  return (
    <section className="panel" id="invoice-recap">
      <div className="section-heading">
        <div>
          <p className="section-kicker">Monthly bills</p>
          <h2>Invoice Recap</h2>
        </div>
        <div className="period-control">
          <button
            type="button"
            className="period-step"
            aria-label="Previous month"
            onClick={() => setPeriod((current) => shiftReviewPeriod('month', current, -1))}
          >
            <ChevronLeft size={16} />
          </button>
          <label className="field">
            <span>Report month</span>
            <input
              type="month"
              className="input"
              value={period}
              onChange={(event) => setPeriod(event.target.value || currentMonth())}
            />
          </label>
          <button
            type="button"
            className="period-step"
            aria-label="Next month"
            onClick={() => setPeriod((current) => shiftReviewPeriod('month', current, 1))}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      {/* The owner's estimate (featreq-a5e14899). The route decides who gets it
          (owner, outside preview); staff and preview never request it. */}
      {ownerEstimate ? <InvoiceEstimateRibbon key={period} period={period} /> : null}

      <p className="invoice-recap-hint">
        <strong>{recapDatesSentence(period)}</strong>{' '}
        Every invoice sent for {getBillingPeriodLabel(period)} for your clients: the total
        billed, the accounting-services amount, and each client-reimbursed expense listed
        separately so you can record what each one was for.
      </p>

      {error ? (
        <div className="invoice-run-error">
          <p role="alert">Could not load invoices for {getBillingPeriodLabel(period)}. {error}</p>
          <button
            type="button"
            className="logout-button"
            onClick={() => {
              setState({ period, status: 'loading' })
              setAttempt((current) => current + 1)
            }}
          >
            Retry
          </button>
        </div>
      ) : null}
      {loading ? (
        <p className="invoice-run-empty" role="status">Loading invoices for {getBillingPeriodLabel(period)}...</p>
      ) : null}
      {!loading && !error && rows.length === 0 ? (
        <p className="invoice-run-empty">
          No sent invoices for {getBillingPeriodLabel(period)} among your clients.
        </p>
      ) : null}

      <div className="invoice-recap-list">
        {rows.map((row) => (
          <article className="invoice-recap-card" key={row.invoiceId}>
            <header className="invoice-recap-head">
              <div>
                <h3>{row.clientName}</h3>
                <p className="invoice-recap-meta">
                  {row.number ?? 'No number'} ·{' '}
                  {INVOICE_STATUS_LABELS[row.status] ?? row.status}
                </p>
              </div>
              <div className="invoice-recap-totals">
                {/* The headline figure (featreq-f75d6625): Brittany asked for the
                    Invoice total and its amount to read apart from the other two. */}
                <div className="invoice-recap-total invoice-recap-total--headline">
                  <span>Invoice total</span>
                  <strong>{currency.format(row.total)}</strong>
                </div>
                <div className="invoice-recap-total">
                  <span>Accounting services</span>
                  <strong>{currency.format(row.accountingTotal)}</strong>
                </div>
                {row.prepaymentLines.length > 0 ? (
                  <div className="invoice-recap-total">
                    <span>Prepayments</span>
                    <strong>{currency.format(row.prepaymentTotal)}</strong>
                  </div>
                ) : null}
                <div className="invoice-recap-total">
                  <span>Reimbursed expenses</span>
                  <strong>{currency.format(row.reimbursedTotal)}</strong>
                </div>
                {row.cardFeeTotal ? (
                  <div className="invoice-recap-total">
                    <span>Card fees</span>
                    <strong>{currency.format(row.cardFeeTotal)}</strong>
                  </div>
                ) : null}
                {row.creditTotal < 0 ? (
                  <div className="invoice-recap-total">
                    <span>Credit applied</span>
                    <strong>{currency.format(row.creditTotal)}</strong>
                  </div>
                ) : null}
              </div>
            </header>
            {row.reimbursedLines.length > 0 ? (
              <ul className="invoice-recap-lines">
                {row.reimbursedLines.map((line, index) => (
                  <li key={index}>
                    <span className="invoice-recap-line-label">
                      {line.label}
                      {line.company ? (
                        <span className="invoice-recap-line-company"> — {line.company}</span>
                      ) : null}
                    </span>
                    {line.detail ? (
                      <span className="invoice-recap-line-detail">{line.detail}</span>
                    ) : null}
                    <span className="invoice-recap-line-amount">
                      {currency.format(line.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="invoice-recap-none">No reimbursed expenses on this invoice.</p>
            )}
            {row.creditTotal < 0 ? (
              <p className="invoice-recap-none">
                Credit applied is money already received; the deposit is the Invoice total.
              </p>
            ) : null}
            {row.prepaymentLines.length > 0 ? (
              <>
                <p className="invoice-recap-none">
                  Prepayments are billed ahead for later months: record them as deferred revenue,
                  not as this month&apos;s accounting fees.
                </p>
                <ul className="invoice-recap-lines">
                  {row.prepaymentLines.map((line, index) => (
                    <li key={index}>
                      <span className="invoice-recap-line-label">{line.label}</span>
                      <span className="invoice-recap-line-amount">
                        {currency.format(line.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  )
}
