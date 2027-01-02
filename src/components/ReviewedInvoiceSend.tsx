import { Mail } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { sendInvoiceRequest } from '../lib/api'
import { prepaymentHoldOf } from '../lib/prepaymentHold'
import { initialRecipientSelection, recipientListLabel, recipientSelectionResult } from '../lib/recipientSelection'
import { ApiError, type PersistedInvoice } from '../lib/types'
import { currency, type ResolvedInvoiceRecipients } from '../lib/utils'
import { PrepaymentHoldNotice } from './PrepaymentHoldNotice'
import { RecipientChoices } from './RecipientPicker'

type Props = {
  invoice: PersistedInvoice
  clientName: string
  recipients: ResolvedInvoiceRecipients
  held: string | null
  onSent: (updated: PersistedInvoice) => void
  onMoved: (error: ApiError) => void
}

export function ReviewedInvoiceSend(props: Props) {
  const { invoice, clientName, held } = props
  const [confirming, setConfirming] = useState(false)
  return (
    <>
      <button
        className="secondary-action invoice-row-send"
        type="button"
        aria-haspopup="dialog"
        aria-label={`Send invoice ${invoice.number ?? ''} for ${clientName}`}
        title={held ?? 'Choose recipients before sending'}
        disabled={held !== null}
        onClick={() => setConfirming(true)}
      >
        <Mail size={15} aria-hidden="true" />
        Send
      </button>
      {confirming && <ReviewedSendDialog {...props} onClose={() => setConfirming(false)} />}
    </>
  )
}

function ReviewedSendDialog({ invoice, clientName, recipients, held, onSent, onMoved, onClose }: Props & {
  onClose: () => void
}) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [reviewed] = useState(invoice)
  const [selection, setSelection] = useState(() => initialRecipientSelection(recipients.details))
  const { to, extra, total, canSend } = recipientSelectionResult(recipients.details, selection)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [hold, setHold] = useState<ReturnType<typeof prepaymentHoldOf>>(null)
  const [uncertain, setUncertain] = useState(false)
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])

  const send = async (override = false) => {
    if (sending || held || !canSend || uncertain || (override && !hold?.canOverride)) return
    setSending(true)
    setError('')
    setHold(null)
    try {
      const result = await sendInvoiceRequest(invoice.id, to, extra, {
        reviewed,
        allowUnpaidPrepayment: override,
      })
      dialog.current?.close()
      onSent(result.invoice)
    } catch (err) {
      const refusal = prepaymentHoldOf(err)
      if (refusal) {
        setHold(refusal)
      } else if (err instanceof ApiError && ['invoice_changed', 'invoice_voided', 'invoice_paid_not_sent'].includes(err.code ?? '')) {
        dialog.current?.close()
        onClose()
        onMoved(err)
      } else {
        const unknown = !(err instanceof ApiError) || err.code === 'invoice_delivery_unrecorded' || err.code === 'invoice_delivery_uncertain'
        setUncertain(unknown)
        setError(unknown
          ? 'Delivery could not be confirmed. Check the invoice and email history before sending again.'
          : err.message)
      }
    } finally {
      setSending(false)
    }
  }

  return (
    <dialog ref={dialog} className="modal-panel invoice-row-confirm" aria-labelledby={id}
      onCancel={(event) => { if (sending) event.preventDefault() }} onClose={(event) => { if (!event.currentTarget.open) onClose() }}>
      <div className="modal-body">
        <h2 className="modal-title" id={id}>Send invoice</h2>
        <div className="invoice-row-confirm-summary">
          <strong>{clientName}</strong>
          <strong>{currency.format(reviewed.total)}</strong>
          <span>{reviewed.kind === 'retainer' ? 'Retainer · ' : ''}{reviewed.number ?? reviewed.period}</span>
        </div>
        <RecipientChoices details={recipients.details} selection={selection} onChange={setSelection}
          busy={sending || Boolean(hold) || uncertain} />
        {total > 0 && <p className="recipient-picker-final">Goes to: {recipientListLabel(to, extra)}</p>}
        {error && <p className="invoice-run-error" role="alert">{error}</p>}
        {held && <p className="invoice-run-error" role="alert">{held}</p>}
        {hold && <PrepaymentHoldNotice message={hold.message} canOverride={hold.canOverride}
          overrideLabel="Send anyway" busy={sending || Boolean(held) || !canSend}
          onOverride={() => void send(true)} onDismiss={() => setHold(null)} />}
        <div className="button-row">
          <button type="button" className="secondary-action" disabled={sending}
            onClick={() => dialog.current?.close()}>{uncertain ? 'Close' : 'Cancel'}</button>
          {!hold && !uncertain && <button type="button" className="primary-action"
            disabled={sending || Boolean(held) || !canSend} onClick={() => void send()}>
            {sending ? 'Sending…' : total ? `Send to ${total} ${total === 1 ? 'person' : 'people'}` : 'Send invoice'}
          </button>}
        </div>
      </div>
    </dialog>
  )
}
