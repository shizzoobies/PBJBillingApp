import type { PersistedInvoice } from '../src/lib/types'

export function reviewedInvoiceSnapshot(invoice: PersistedInvoice): Pick<PersistedInvoice,
  'clientId' | 'number' | 'kind' | 'period' | 'total' | 'dueDate' | 'blurb' | 'lineItems'
>
