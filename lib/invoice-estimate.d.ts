/** Types for the plain-JS `lib/invoice-estimate.js` (the SPA shares its client rule and "left to invoice" test). */

export interface InvoiceEstimateRow {
  clientId: string
  clientName: string
  /**
   * 'sent': the invoice as stored. 'projected': the Client Recap projection. 'too_early': nothing usable yet.
   * 'rolled': this month's invoice was pushed into a later month (featreq-40697310); no figure is quoted.
   */
  basis: 'sent' | 'projected' | 'too_early' | 'rolled' | 'pushed_waiting'
  /**
   * A word for the basis ("estimate", "service so far", "hours so far", "plan", "no rates", "no hours yet",
   * "too early"...); null on a sent row. An hourly client in the current month is "hours so far" or
   * "hours so far (some hours have no rate)" (featreq-abd4b683); a no-figure row that picks up pushed work becomes
   * 'projected' with "..., incl. <Month Year> pushed work".
   */
  detail: string | null
  /** Null when the estimate is unusable (never a made-up $0.00). */
  service: number | null
  cardFee?: number
  reimburse: number
  /** Null when there is nothing to quote. */
  total: number | null
  invoiceNumber?: string | null
  /** 'rolled' rows only: the "YYYY-MM" the invoice was pushed into. */
  rolledIntoPeriod?: string
  /**
   * The "YYYY-MM" of last month's invoice that was pushed into this month and is on
   * no invoice yet. On a 'pushed_waiting' row the client can no longer be billed.
   */
  pushedInWaiting?: string
  /** 'pushed_waiting' rows only: true when the client can no longer be billed (no figure is quoted). */
  notBillable?: boolean
}

export interface InvoiceEstimate {
  period: string
  monthTotal: number
  serviceTotal: number
  cardFeeTotal?: number
  reimburseTotal: number
  clients: InvoiceEstimateRow[]
}

export function isInvoiceRunClient(client: {
  lifecycleStage?: string | null
  platformInvoicingOptOut?: boolean
  billToClientId?: string | null
}): boolean

/** The period to answer for: the asked month if valid, this month if none, else null (a 400). */
export function resolveEstimatePeriod(periodParam: string, todayIso: string): string | null

export function buildInvoiceEstimate(args: {
  period: string
  data: Record<string, unknown>
  invoices?: readonly unknown[]
  priorInvoices?: readonly unknown[]
  billRateVersions?: readonly unknown[]
  today: string
}): InvoiceEstimate

export function clientsLeftToInvoice(
  rows: readonly InvoiceEstimateRow[],
): Array<{ id: string; name: string; label?: string }>
