import { getBillingPeriodLabel } from './invoice-lines.js'

/**
 * The staff-facing monthly invoice recap (featreq-0c2d4ce5).
 *
 * Brittany's ask, in her words: her employees need "the total amount for the
 * company and then the reimbursed expenses, but they need to see each one
 * separate so they know what each reimbursed was for" — so they can record the
 * deposit correctly (fee income vs. pass-through reimbursements). And "each
 * team member only sees the invoices for their client".
 *
 * So: for one month, one row per SENT invoice the viewer may see — the
 * company's total, the accounting-services remainder, and every reimbursed
 * expense line individually, never combined. This module is the whole
 * computation; the route hands it the month's invoices and the viewer's
 * visible-client set and sends back what it returns.
 *
 * Deliberate boundaries:
 *  - Only invoices that have actually GONE OUT ("a recap of monthly bills …
 *    when sent"): sent / processing / paid / overdue. Drafts and reviewed
 *    invoices are still the owner's business, and voids are not bills.
 *  - Only 'monthly' invoices. A retainer is money held on account, not a
 *    monthly bill, and it has no reimbursements to break out.
 *  - Visibility is the invoice's own client, full stop — the same
 *    all-or-nothing stance the Client Recap takes on billing masters. A staffer
 *    who needs a master's combined invoice gets there by being assigned to the
 *    master, not by a partial view that presents itself as the whole.
 */

/** The statuses that mean "this bill went out". */
export const RECAP_INVOICE_STATUSES = Object.freeze(['sent', 'processing', 'paid', 'overdue'])

/**
 * The line kinds that are client-reimbursed expenses: one-off reimbursements
 * and the recurring (synthesized-per-period) ones. Everything else on an
 * invoice (plan, hourly, adjustment, adhoc) is the accounting side of
 * the bill, except card fees, prepayments and credits applied (below).
 */
export const REIMBURSED_LINE_KINDS = Object.freeze(['reimbursement', 'recurring'])

/**
 * The line kind a billing-period invoice carries for each LATER month it bills
 * ahead. It is cash received now but deferred revenue (QuickBooks: Deferred
 * Revenue), not this month's accounting fees, so the recap breaks it out on its own
 * line and keeps it out of the fees total (M-9).
 *
 * A credit drawn on the invoice (`account_credit`: a prepayment drawn by a later month,
 * or a stored overpayment; `retainer_credit`: a retainer given back, sized against every
 * other line, prepayments included) is its own negative
 * "Credit applied" figure, so Accounting services stays the fees (it can never go
 * negative because a credit also covered a prepayment line) and the rows still add up.
 * A later month paid from its prepayment reads Accounting = its fee, Credit applied =
 * minus the fee, total $0.
 */
export const PREPAYMENT_LINE_KIND = 'prepayment'
export const CREDIT_LINE_KINDS = Object.freeze(['account_credit', 'retainer_credit'])

// Older manually entered Ledger reimbursements carry only the product and
// coverage label. Do not classify generic custom lines by amount or keywords.
const ledgerCharge = /^(?:Recurring:\s*)?QuickBooks (?:Online )?Ledger recurring charge(?:\s+[-\u2013\u2014]\s+[a-z]+ \d{1,2}, \d{4}\s+[-\u2013\u2014]\s+[a-z]+ \d{1,2}, \d{4})?$/i
export function isRecapExpense(line) {
  if (REIMBURSED_LINE_KINDS.includes(line?.kind)) return true
  if (line?.kind !== 'custom') return false
  let label = String(line.label ?? '').trim()
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(line.carriedFromPeriod)) {
    const prefix = getBillingPeriodLabel(line.carriedFromPeriod) + ': '
    if (label.startsWith(prefix)) label = label.slice(prefix.length)
  }
  return ledgerCharge.test(label)
}

const roundMoney = (value) => Math.round((Number(value) || 0) * 100) / 100

/**
 * Build the recap rows for one month.
 *
 * @param {object} args
 * @param {Array<object>} args.invoices - the month's invoices (listInvoices({period}))
 * @param {Array<object>} args.clients - all clients, for names
 * @param {Set<string>} args.visibleClientIds - visibleClientIdSet for the session
 * @returns {Array<object>} one row per visible sent invoice, alphabetical by client
 */
export function buildInvoiceRecap({ invoices = [], clients = [], visibleClientIds = new Set() }) {
  const nameOf = (id) => clients.find((client) => client.id === id)?.name ?? 'Unknown client'
  const rows = []
  for (const invoice of invoices) {
    if (invoice?.kind !== 'monthly') continue
    if (!RECAP_INVOICE_STATUSES.includes(invoice.status)) continue
    if (!visibleClientIds.has(invoice.clientId)) continue
    const lines = Array.isArray(invoice.lineItems) ? invoice.lineItems : []
    const reimbursedLines = lines
      .filter(isRecapExpense)
      .map((line) => ({
        label: String(line.label ?? ''),
        detail: String(line.detail ?? ''),
        amount: roundMoney(line.amount),
        // On a billing master's merged invoice, name WHICH company the expense
        // belongs to — the staffer is recording it against that company's
        // books. Ordinary invoices carry no sourceClientId and get null.
        company:
          line.sourceClientId && line.sourceClientId !== invoice.clientId
            ? nameOf(line.sourceClientId)
            : null,
      }))
    const reimbursedTotal = roundMoney(
      reimbursedLines.reduce((sum, line) => sum + line.amount, 0),
    )
    const prepaymentLines = lines
      .filter((line) => line?.kind === PREPAYMENT_LINE_KIND)
      .map((line) => ({
        label: String(line.label ?? ''),
        detail: String(line.detail ?? ''),
        amount: roundMoney(line.amount),
        period: typeof line.period === 'string' ? line.period : null,
      }))
    const prepaymentTotal = roundMoney(
      prepaymentLines.reduce((sum, line) => sum + line.amount, 0),
    )
    const creditTotal = roundMoney(
      lines.filter((line) => CREDIT_LINE_KINDS.includes(line?.kind)).reduce((sum, line) => sum + (Number(line.amount) || 0), 0),
    )
    const cardFeeTotal = roundMoney(
      lines.reduce((sum, line) => sum + (line?.kind === 'card-fee' ? roundMoney(line.amount) : 0), 0),
    )
    const total = roundMoney(invoice.total)
    rows.push({
      invoiceId: invoice.id,
      clientId: invoice.clientId,
      clientName: nameOf(invoice.clientId),
      number: invoice.number ?? null,
      status: invoice.status,
      total,
      sentAt: invoice.sentAt ?? null,
      paidAt: invoice.paidAt ?? null,
      reimbursedTotal,
      cardFeeTotal,
      prepaymentTotal,
      creditTotal,
      // What the fee side of the deposit is once the pass-throughs, the prepayments
      // (deferred revenue) and the credit on account come out. Derived from the SAME
      // lines the breakouts show, so the numbers on a row always reconcile:
      // accounting + card fees + prepayments + reimbursed + credit applied = total.
      accountingTotal: roundMoney(total - cardFeeTotal - reimbursedTotal - prepaymentTotal - creditTotal),
      reimbursedLines,
      prepaymentLines,
    })
  }
  rows.sort(
    (a, b) =>
      a.clientName.localeCompare(b.clientName) ||
      String(a.number ?? '').localeCompare(String(b.number ?? '')),
  )
  return rows
}
