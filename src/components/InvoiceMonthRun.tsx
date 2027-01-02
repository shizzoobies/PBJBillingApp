import './InvoiceRunTools.css'
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Link as LinkIcon,
  Lock,
  Mail,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  CalendarClock,
  Trash2,
  Undo2,
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type Ref,
} from 'react'
import { flushSync } from 'react-dom'
import {
  acknowledgeInvoiceAmountMismatchRequest,
  answerInvoiceAiReviewQuestionRequest,
  applyAccountCreditRequest,
  applyDuplicatePaymentAsCreditRequest,
  chargeAutopayAgainRequest,
  checkAutopayAttemptRequest,
  confirmInvoiceCoverageRequest,
  createInvoicePaymentLinkRequest,
  generateInvoicesRequest,
  listAccountCreditsRequest,
  listInvoiceAiReviewsRequest,
  listInvoicesRequest,
  listUnappliedRetainersRequest,
  markInvoicePaidRequest,
  removeAccountCreditRequest,
  rollInvoiceForwardRequest,
  undoInvoiceRollForwardRequest,
  unmarkInvoicePaidRequest,
  verifyAllInvoicePaymentsRequest,
  verifyInvoicePaymentRequest,
  rateInvoiceRequest,
  regenerateInvoicesRequest,
  remindInvoiceRequest,
  sendInvoiceRequest,
  setClientInvoiceNote,
  updateInvoiceRequest,
} from '../lib/api'
import { ReviewedInvoiceSend } from './ReviewedInvoiceSend'
import { InvoicePreviewModal } from './InvoicePreviewModal'
import { InvoiceAdvanceSection } from './InvoiceAdvanceSection'
import { RecipientChoices, RecipientPicker } from './RecipientPicker'
import {
  PICK_ONE_ON_FILE,
  initialRecipientSelection,
  recipientListLabel,
  recipientSelectionResult,
  type RecipientSelection,
} from '../lib/recipientSelection'
import { useAutopayAttempts } from '../hooks/useAutopayAttempts'
import {
  autopayAttemptBadge,
  autopayAttemptCanBeRepeated,
  autopayAttemptIsUnconfirmed,
} from '../lib/autopayText'
import type { AutopayAttemptSummary } from '../lib/types'
import { editChangesWhatClientSees } from '../../lib/invoice-sent-change.js'
import {
  defaultOverpaymentCredit,
  paymentInProgress,
  unhandledAmountMismatch,
  unhandledCountSentence,
} from '../../lib/payment-amount-mismatch.js'
import { generatedCreditNote } from '../lib/accountCreditText'
import { invoiceAddressee } from '../lib/completeness'
import { summarizeInvoiceMonthTotals } from '../lib/invoiceMonthTotals'
import type { InvoiceEstimate } from '../lib/api'
import { ListSearch } from './ListSearch'
import {
  INVOICE_HOURS_ROLE_ROWS,
  MAX_HOURLY_RATE,
  MAX_LINE_HOURS,
  adhocLineForMode,
  defaultHoursRowRate,
  hourlyLineDetail,
  invoiceLockMessage,
  invoicePaidByCreditAtSend,
  normalizeAdhocMode,
  renderedInvoiceLines,
  withoutEmptyLines,
  retainerCreditLine,
  retainerCreditAmount,
  accountCreditWantedCents,
} from '../../lib/invoice-lines.js'
import {
  coverageConfirmationPrompt,
  hasUnconfirmedCoverage,
} from '../../lib/expense-coverage.js'
import {
  applyScopeRetag,
  hourlyInsertIndex,
  savedAdhocModesForEntries,
  scopeTagOfEntry,
  unaccountedScopeEntries,
  type ScopeTag,
  type ScopeTagEdits,
} from '../../lib/invoice-scope-retag.js'
import { isEmployeeReview } from '../../lib/employee-review-time.js'
import { InvoiceScopePanel } from './InvoiceScopePanel'
import {
  carriedForwardTitle,
  isCarriedLine,
  nextPeriod as rollNextPeriod,
  rollForwardConfirmText,
  rolledIntoLabel,
} from '../../lib/invoice-rollforward.js'
import {
  generateRollForwardNote,
  hasWaitingPushedWork,
  rollForwardNotice,
  undoRollForwardNotice,
} from '../lib/invoiceRollForwardText'
import {
  ApiError,
  type AdhocMode,
  type BillRateVersion,
  type Checklist,
  type Client,
  type Contact,
  type Employee,
  type InvoiceAiReview,
  type InvoiceAiReviewQuestion,
  type PersistedInvoice,
  type PersistedInvoiceLine,
  type TimeEntry,
  type TimesheetLock,
} from '../lib/types'
import {
  INVOICE_NOTE_MAX_LENGTH,
  INVOICE_STATUS_LABELS,
  currency,
  clearedPaymentFailure,
  daysPastDueLabel,
  formatInvoiceRecipient,
  formatSentOn,
  getBillingPeriodLabel,
  isInvoicePaymentFailureEntry,
  latestInvoiceSend,
  localDateOnly,
  pastDueInvoice,
  recipientCountLabel,
  recordedRetainerNeverSent,
  resolveInvoiceRecipients,
  shiftReviewPeriod,
  toCents,
  unresolvedPaymentFailure,
  type PastDueInvoice,
  type ResolvedInvoiceRecipients,
} from '../lib/utils'
import { InvoiceDeliveryBadge } from './InvoiceDeliveryBadge'
import { PrepaymentHoldNotice } from './PrepaymentHoldNotice'
import { hasBillingPeriod } from '../../lib/billing-period.js'
import { canOverridePrepayment, prepaymentHoldOf } from '../lib/prepaymentHold'
import { customerNetDays } from '../../lib/invoice-draft.js'
import { dateOnlyInZone, firmToday } from '../../lib/firm-time.js'
import {
  REMINDER_REFUSAL_TIPS,
  latestInvoiceReminder,
  reminderRefusalCode,
  type ReminderRefusalCode,
} from '../../lib/invoice-reminder-rule.js'

/**
 * The month run (I2): every client's stored invoice for a period, grouped into
 * status tabs, in INVOICE NUMBER order within a tab, each expanding to an
 * editor.
 *
 * Number order is deliberate even though flagged invoices are the interesting
 * ones — a list that rearranges itself while you work through it is
 * disorienting, and the "needs a look" count above does the surfacing instead
 * (Alex's call). Tabs don't break that rule: they split the run into groups
 * that each stay in number order, which is what makes a 45-client month
 * workable at all.
 *
 * These invoices are fetched directly rather than read off `data`, because they
 * are deliberately not part of the workspace bulk save — see the API module.
 */

type RunTabId =
  | 'to-review'
  | 'reviewed'
  | 'sent'
  | 'processing'
  | 'past-due'
  | 'failed'
  | 'paid'
  | 'voided'

/**
 * What the page can ask of the run from outside — History's "Open in month
 * run", and nothing else.
 *
 * Imperative rather than a `period` prop on purpose. The month is genuinely
 * this component's own: the picker, the loading and the in-flight guards all
 * hang off it, and lifting it to the page so one button could set it would put
 * the page in charge of state it has no other reason to hold. This is a tap on
 * the shoulder — "show August" — which is also the only shape that works when
 * she asks for the SAME month twice, having moved the picker herself in
 * between.
 *
 * `showPeriod` answers FALSE when it refused, which only happens when there
 * were unsaved edits open and she chose to keep them. The caller has to respect
 * that: putting her on a month view that did not move would be the worst of
 * both, so History stays where it is.
 */
export type InvoiceMonthRunHandle = {
  showPeriod: (period: string) => boolean
  /**
   * The month the run is sitting on right now. Only worth asking after a
   * refusal, so the page can name the month holding the edits instead of
   * pointing vaguely at "the month run".
   */
  showingPeriod: () => string
}

/**
 * Which tab an invoice lands in. Keyed by the status union rather than a
 * lookup with a fallback, so adding a status to `PersistedInvoice` fails the
 * build here instead of quietly dropping those invoices out of the run.
 *
 * Sent and Overdue share one tab: they are both "it has gone out", and the row
 * still shows its own status pill, so nothing is lost by grouping them.
 *
 * Processing has its own tab (featreq-3f1d63b6): a bank payment is on its way
 * and clears in about four business days, so it is neither "still owed" nor
 * "paid" - Brittany wanted to see sent, processing and paid apart. The derived
 * tabs below never take a processing invoice: both derivations only look at
 * `sent` / `overdue`, so a clearing payment sits in exactly one tab.
 *
 * "Payment failed" is NOT a status — a failed attempt puts the invoice back to
 * `sent`, still owed. It is a derived tab: a sent invoice whose newest payment
 * failure is more recent than its newest send lands there instead of in Sent
 * (`unresolvedPaymentFailure`), so the client who tried and stalled is not
 * indistinguishable from the one who never opened the email. Sending it again
 * is the follow-up, and returns it to Sent.
 *
 * "Past due" is derived the same way and for the same reason (`pastDueInvoice`):
 * a sent invoice whose stored due date — the firm's own line, thirty days after
 * the invoice was first emailed — has passed. Nothing writes the `overdue`
 * status, deliberately; being late is a fact about today's date, not a state to
 * migrate and keep in step. Payment failed WINS when an invoice is both: the
 * failure is the thing somebody has to act on, and one invoice must not be
 * chased twice out of two tabs.
 */
/**
 * The tab an invoice sits in: Payment failed wins, then Past due, then its
 * status. ONE function, so the tabs and "Remind all <tab>" cannot disagree about
 * which invoices a tab holds.
 */
function runTabOf(invoice: PersistedInvoice, today: string): RunTabId {
  // A money document must never vanish from the run. If the server ever
  // answers with a status this build does not know, it lands in To review
  // rather than nowhere — that tab forces eyes on it.
  return unresolvedPaymentFailure(invoice)
    ? 'failed'
    : pastDueInvoice(invoice, today)
      ? 'past-due'
      : (TAB_OF_STATUS[invoice.status] ?? 'to-review')
}

const TAB_OF_STATUS: Record<PersistedInvoice['status'], RunTabId> = {
  draft: 'to-review',
  reviewed: 'reviewed',
  sent: 'sent',
  processing: 'processing',
  overdue: 'sent',
  paid: 'paid',
  void: 'voided',
}

const RUN_TABS: ReadonlyArray<{ id: RunTabId; label: string; empty: string }> = [
  { id: 'to-review', label: 'To review', empty: 'Nothing left to review this month.' },
  { id: 'reviewed', label: 'Reviewed', empty: 'Nothing reviewed and waiting to go out.' },
  { id: 'sent', label: 'Sent', empty: 'Nothing has gone out for this month yet.' },
  { id: 'processing', label: 'Processing', empty: 'No bank payments clearing.' },
  { id: 'past-due', label: 'Past due', empty: 'Nothing is past its 30-day line.' },
  {
    id: 'failed',
    label: 'Payment failed',
    empty: 'No failed payments this month — nothing to follow up on.',
  },
  { id: 'paid', label: 'Paid', empty: 'Nothing paid for this month yet.' },
  { id: 'voided', label: 'Voided', empty: 'Nothing voided this month.' },
]

/**
 * When a processing invoice's bank payment started clearing, as an event time -
 * or null when nothing records it.
 *
 * The autopay attempt that drew the payment wins (its own `updatedAt` is when
 * Stripe said processing or succeeded). Otherwise the newest bank-payment
 * acknowledgment email that actually went out: the webhook sends it the moment
 * the debit is accepted. Never the invoice's `updatedAt` - any edit moves that.
 *
 * The ack goes out only ONCE per invoice (`hasLoggedPaymentEmail`), so when a
 * payment failure is logged at or after it, that ack dated an earlier payment
 * that failed - this one has no start date on record, and none is claimed.
 */
function bankClearingSince(
  invoice: PersistedInvoice,
  autopayAttempt: AutopayAttemptSummary | null,
): string | null {
  if (
    autopayAttempt?.updatedAt &&
    (autopayAttempt.status === 'processing' || autopayAttempt.status === 'succeeded')
  ) {
    return autopayAttempt.updatedAt
  }
  let latest: string | null = null
  let latestFailure: string | null = null
  for (const entry of invoice.emailLog ?? []) {
    if (isInvoicePaymentFailureEntry(entry)) {
      if (latestFailure === null || entry.at >= latestFailure) latestFailure = entry.at
      continue
    }
    const sent = entry as { kind?: string; ok?: boolean; at?: string }
    if (sent.kind !== 'ack' || sent.ok !== true || typeof sent.at !== 'string') continue
    // `>=` so a later position wins a tie, as with the other log readers.
    if (latest === null || sent.at >= latest) latest = sent.at
  }
  if (latest !== null && latestFailure !== null && latestFailure >= latest) return null
  return latest
}

/**
 * Why "Send reminder" (featreq-3f1d63b6) is off for this invoice, or null when
 * it may go. The SAME rule the server route enforces (lib/invoice-reminder-rule.js),
 * so the button's reason and the server's 409 cannot disagree; "today" is the
 * FIRM's day, as the server measures "already reminded today". An autopay
 * attempt counts only while it is collecting (claimed, processing, succeeded).
 */
function reminderBlock(
  invoice: PersistedInvoice,
  {
    optedOut,
    noEmail,
    autopayAttempt,
  }: { optedOut: boolean; noEmail: boolean; autopayAttempt: AutopayAttemptSummary | null },
): ReminderRefusalCode | null {
  return reminderRefusalCode({
    invoice,
    client: { platformInvoicingOptOut: optedOut, invoiceNoEmail: noEmail },
    autopayActive: autopayAttemptBadge(autopayAttempt) === 'autopay',
    // The server only ever marks a SENT invoice changed.
    changedSinceSent: invoice.changedSinceSent === true && invoice.status === 'sent',
    today: firmToday(),
  })
}

/**
 * One line of the "Remind all past due" confirm. `to` is the list it SHOWS, and
 * exactly what is posted: the server refuses if any of it is no longer on file.
 */
/**
 * One line of a Remind all confirm. A line that will be sent carries its recipient
 * picker (featreq-34627da1): the addresses on file (`details`), what is ticked
 * (`selection`, everyone by default) and the sent-age note shown after the list.
 */
type RemindAllLine = {
  invoice: PersistedInvoice
  label: string
  detail: string
  details?: ResolvedInvoiceRecipients['details']
  selection?: RecipientSelection
  age?: string
}

/**
 * Said for the rest of the session after a reminder that LEFT but could not be
 * written to the invoice's log (`logged: false`): "Last reminded" and the
 * once-a-day guard both read that log, so without this the button would come
 * straight back and invite a second reminder the same day.
 */
const REMINDER_UNRECORDED = 'Sent, but not recorded - do not send again today'

/**
 * The tabs that offer "Remind all <name>", with the words each one uses. One
 * table, so the two buttons are the same code with different names.
 */
const REMIND_ALL_TABS = {
  'past-due': {
    button: 'Remind all past due',
    allSkipped: 'every past-due invoice',
    hint: 'Email every past-due client a short reminder with their same pay link',
  },
  sent: {
    button: 'Remind all sent',
    allSkipped: 'every sent invoice',
    hint: 'Email every client with a sent invoice a short reminder with their same pay link',
  },
} as const
type RemindAllTabId = keyof typeof REMIND_ALL_TABS

/**
 * " · sent 3 days ago": how long ago the invoice itself last went out, in firm
 * days. Shown in the Remind all sent confirm so a blast at invoices that went
 * out yesterday is plain to see before it is pressed.
 */
function sentAgeLabel(invoice: PersistedInvoice): string {
  const send = latestInvoiceSend(invoice.emailLog)
  const sentDay = send ? dateOnlyInZone(new Date(send.at)) : null
  const today = firmToday()
  if (!sentDay || !today) return ' · no send on record'
  const days = Math.round(
    (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${sentDay}T00:00:00Z`)) / 86400000,
  )
  return days <= 0 ? ' · sent today' : ` · sent ${days} day${days === 1 ? '' : 's'} ago`
}

/**
 * Where an invoice sitting in Payment failed goes back to when a reminder clears
 * it - Past due when its own due date has passed, otherwise Sent - or null when
 * it is not in Payment failed. Read the way the tabs read it, with the failure
 * out of the way.
 */
function paymentFailedGoesBackTo(invoice: PersistedInvoice): 'Sent' | 'Past due' | null {
  if (!unresolvedPaymentFailure(invoice)) return null
  const withoutFailure = {
    ...invoice,
    emailLog: (invoice.emailLog ?? []).filter((entry) => entry.kind !== 'payment'),
  }
  return pastDueInvoice(withoutFailure, localDateOnly()) ? 'Past due' : 'Sent'
}

/**
 * Sending ONE reminder, for the editor's button and the row's alike. The server
 * picks nothing: it is given exactly the addresses the confirm SHOWED, refuses
 * if any is no longer on file, re-sends the SAME pay link and logs a
 * `kind: 'reminder'` entry; the invoice it answers with carries that entry, so
 * "Last reminded" survives a remount. A refusal means the row was out of date
 * (another tab reminded or sent today, a payment started, an edit), so the month
 * is re-read before the sentence is said.
 */
function useReminderSend({
  invoice,
  onInvoiceChanged,
  onInvoiceMoved,
  onReminderUnrecorded,
  onError,
}: {
  invoice: PersistedInvoice
  onInvoiceChanged: (invoice: PersistedInvoice) => void
  onInvoiceMoved: () => Promise<void>
  onReminderUnrecorded: () => void
  onError: (message: string) => void
}) {
  // "Send reminder" (featreq-3f1d63b6): its confirm is up, and its request is out.
  const [reminding, setReminding] = useState(false)
  const [remindBusy, setRemindBusy] = useState(false)
  // `to`: the on-file addresses she left ticked; `extra`: the ones added for this
  // send only (featreq-34627da1), posted only when there are some.
  const send = async (to: string[], extra: string[] = []) => {
    setRemindBusy(true)
    try {
      const result = await (extra.length > 0
        ? remindInvoiceRequest(invoice.id, to, extra)
        : remindInvoiceRequest(invoice.id, to))
      setReminding(false)
      // It left, but its log entry did not land: the run keeps the button off
      // and says so for the rest of the session.
      if (result.logged === false) onReminderUnrecorded()
      onInvoiceChanged(result.invoice)
    } catch (err) {
      setReminding(false)
      if (err instanceof ApiError && err.status === 409) await onInvoiceMoved()
      onError(err instanceof Error ? err.message : 'Could not send the reminder.')
    } finally {
      setRemindBusy(false)
    }
  }
  return { reminding, setReminding, remindBusy, send }
}

/**
 * Send reminder's confirm: who it goes to, before anything leaves - the shared
 * recipient picker's list (featreq-34627da1), everyone on file ticked, untick or
 * add one for this send only.
 */
function ReminderConfirm({
  invoice,
  details,
  busy,
  sending,
  onSend,
  onCancel,
}: {
  invoice: PersistedInvoice
  details: ResolvedInvoiceRecipients['details']
  busy: boolean
  sending: boolean
  onSend: (to: string[], extra: string[]) => void
  onCancel: () => void
}) {
  const backTo = paymentFailedGoesBackTo(invoice)
  const [selection, setSelection] = useState<RecipientSelection>(() => initialRecipientSelection(details))
  const { to, extra, canSend } = recipientSelectionResult(details, selection)
  return (
    <div className="invoice-run-remind-confirm" role="group" aria-label="Send reminder">
      <p className="invoice-run-remind-prompt">
        Email a payment reminder for {invoice.number ? `invoice ${invoice.number}` : 'this invoice'},
        with the same pay link, to:
      </p>
      <RecipientChoices details={details} selection={selection} onChange={setSelection} busy={sending} />
      {backTo ? (
        <p className="invoice-run-remind-prompt">
          This also clears Payment failed - the invoice goes back to {backTo}.
        </p>
      ) : null}
      <div className="invoice-run-remind-actions">
        <button
          type="button"
          className="primary-action"
          disabled={sending || busy || !canSend}
          title={canSend ? undefined : PICK_ONE_ON_FILE}
          onClick={() => onSend(to, extra)}
        >
          {sending ? 'Sending…' : 'Send reminder now'}
        </button>
        <button type="button" className="ghost-action" disabled={sending} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  )
}

/**
 * What the owner can decide about one piece of ad hoc work, in the order the
 * decision usually goes: bill it, show it for nothing, or leave it off.
 * Wording is the client's-eye view, because that is what she is choosing.
 */
const ADHOC_CHOICES: ReadonlyArray<{ value: AdhocMode; label: string }> = [
  { value: 'billed', label: 'Invoice it' },
  { value: 'courtesy', label: 'Show detail only ($0.00)' },
  { value: 'omitted', label: 'Leave off the invoice' },
]

/**
 * What the row and the editor say about a client whose invoices are generated
 * here but never emailed (the client's "Generate the invoice but never email it"
 * switch).
 */
const NOT_EMAILED_NOTE = 'Not emailed - delivered outside the app'

/** How much of a kept note the helper quotes before it trims. */
const KEPT_NOTE_PREVIEW_LENGTH = 140

/**
 * The sentence under the note box. It says what is TRUE of the selected choice:
 * a note stays on this invoice unless Keep is chosen and saved, and a kept note
 * reaches only invoices made after it - never the ones already created.
 */
function noteScopeHelper(scope: 'invoice' | 'keep', blurb: string, kept: string | null): string {
  if (scope === 'keep') {
    if (blurb.trim()) {
      return 'Saving also keeps this note for every future invoice for this client. Invoices already created are not changed.'
    }
    return kept
      ? 'Saving with this box empty clears the note kept for this client, so new invoices start blank. Invoices already created are not changed.'
      : 'Write a note, then save to keep it for every future invoice for this client.'
  }
  if (!kept) return 'This note appears on this invoice only. Nothing is kept for future invoices.'
  const shown =
    kept.length > KEPT_NOTE_PREVIEW_LENGTH ? `${kept.slice(0, KEPT_NOTE_PREVIEW_LENGTH)}…` : kept
  return `This note appears on this invoice only. New invoices for this client start with the note kept for them: "${shown}" You can change it on the client's Billing tab.`
}

/**
 * What a save answers with.
 *
 * A refused save used to come back as `null`, which told the caller nothing —
 * and one refusal needs handling rather than reporting: a retainer credit the
 * server would not honor has to be taken back OUT of the editor's lines, or she
 * is left holding a credit that will be refused again on every save.
 */
type PatchResult =
  | { ok: true; invoice: PersistedInvoice }
  | { ok: false; message: string; retainer: boolean; locked: boolean; code?: string; reason?: string }

/**
 * The refusals that mean "this invoice moved under you" — a payment landed,
 * another tab changed it, or a void landed while it was being sent. The run
 * reloads the month for each, which can replace the editor that sent the request.
 */
const INVOICE_MOVED_CODES: ReadonlySet<string | undefined> = new Set([
  'invoice_payment_processing',
  'invoice_locked',
  'invoice_changed',
  'invoice_voided',
  // Send marked a covered invoice paid by credit and then the email did not
  // leave: the row is Paid now and must reload to say so.
  'invoice_paid_not_sent',
])

/** Why a billing master that names no receiving company cannot be sent: the server's own sentence. */
const MASTER_RECIPIENT_UNSET_REASON =
  'This master has no receiving company set for its invoices yet — pick one on its client page, under Billing.'

/** Appended when that reload threw away edits she had not saved. */
const UNSAVED_NOT_KEPT = 'Your unsaved changes were not kept.'

/**
 * What she reads, in the editor, on a sent invoice she has changed since it went
 * out — and the button beside it runs the same Send as the one in the footer.
 */
const CHANGED_SINCE_SENT_NOTICE =
  'This invoice was already sent. The client has the earlier version - send it again so they have your changes.'

/**
 * Does this invoice belong in "Need a look"? Scope flags on the draft, or a
 * payment that arrived for a different amount than the total and that nobody has
 * marked handled. The second is DERIVED from the invoice's own log, so it counts
 * on a PAID invoice too - which is the whole point of it.
 */
function needsALook(invoice: PersistedInvoice) {
  return invoice.scopeFlags.length > 0 || unhandledAmountMismatch(invoice) !== null
}

/**
 * What she reads, on the row and in the editor, about a payment for a different
 * amount than the invoice total.
 */
type AmountMismatchView = {
  expectedCents: number
  receivedCents: number | null
  reason: 'amount' | 'duplicate'
  /** A duplicate BANK payment that has only been started (it can still fail). */
  settling?: boolean
  count: number
}

function amountMismatchNotice(mismatch: AmountMismatchView, inProgress: boolean) {
  // More than one waiting: say so, so the newest is not mistaken for the only one.
  const more = unhandledCountSentence(mismatch.count)
  // A SECOND payment on an invoice that was already paid: the store applied
  // nothing, so the money is in Stripe and not on the invoice.
  if (mismatch.reason === 'duplicate' && mismatch.settling) {
    const ofAmount =
      mismatch.receivedCents === null ? '' : ` of ${currency.format(mismatch.receivedCents / 100)}`
    return `A second bank payment${ofAmount} was started for this invoice after it was already paid. It was not applied to the invoice. Once it settles, refund it or apply it by hand, then mark this as handled. If it fails, this clears by itself.${more}`
  }
  if (mismatch.reason === 'duplicate') {
    const amount =
      mismatch.receivedCents === null ? 'A payment' : `A payment of ${currency.format(mismatch.receivedCents / 100)}`
    return `${amount} arrived for this invoice again after it was already paid. It was not applied to the invoice. Refund it or apply it by hand, then mark this as handled.${more}`
  }
  const received = currency.format((mismatch.receivedCents ?? 0) / 100)
  // A bank payment still settling has not put the money in, and can still fail:
  // nothing may say it is recorded as paid.
  if (inProgress) {
    return `The client's payment in progress is for ${received}; this invoice's total is ${currency.format(mismatch.expectedCents / 100)}. Once it settles, bill or refund the difference, then mark this as handled.${more}`
  }
  return `The client paid ${received}; this invoice's total is ${currency.format(mismatch.expectedCents / 100)}. It is recorded as paid. Bill or refund the difference, then mark this as handled.${more}`
}

/** The short flag on the row. */
function amountMismatchFlagText(mismatch: AmountMismatchView, inProgress: boolean) {
  const unhandled = mismatch.count > 1 ? ` (${mismatch.count} unhandled)` : ''
  if (mismatch.reason === 'duplicate') {
    return `Second payment${
      mismatch.receivedCents === null ? '' : ` ${currency.format(mismatch.receivedCents / 100)}`
    }${unhandled}`
  }
  return `${inProgress ? 'Paying' : 'Paid'} ${currency.format((mismatch.receivedCents ?? 0) / 100)}, total ${currency.format(
    mismatch.expectedCents / 100,
  )}${unhandled}`
}

/**
 * The invoice a save answered with, marked `changedSinceSent` when that save
 * changed what the client sees on a sent invoice.
 *
 * The server derives the mark on every response, best effort: a failed read
 * answers unmarked. A save that said nothing about it would be the one moment
 * she most needs telling, so the same question is asked here of the two versions
 * the save moved between. Never UN-marks: an earlier edit still counts.
 */
function markedAfterEdit(before: PersistedInvoice, afterSave: PersistedInvoice): PersistedInvoice {
  // The unpaid-prepayment flag comes with the month list, not with a save: carry it
  // across a save of the same unsent invoice (the server still refuses at Send).
  const after =
    before.unpaidPrepayment &&
    !afterSave.unpaidPrepayment &&
    (afterSave.status === 'draft' || afterSave.status === 'reviewed')
      ? { ...afterSave, unpaidPrepayment: before.unpaidPrepayment }
      : afterSave
  if (after.changedSinceSent || before.status !== 'sent' || after.status !== 'sent') return after
  // Never marks what the server never would: with no successful send on the log
  // there is no earlier version the client is holding.
  if (!latestInvoiceSend(before.emailLog)) return after
  const seen = editChangesWhatClientSees({
    lineItems: { before: before.lineItems, after: after.lineItems },
    blurb: { before: before.blurb, after: after.blurb },
  })
  return seen ? { ...after, changedSinceSent: true } : after
}

/**
 * Everything ONE invoice's hours panel needs, resolved by the run rather than
 * by the editor — the entries have to be narrowed the same way the re-tag rule
 * narrows them, and a billing master's hours are its SUBS'. Gathered once per
 * row so the editor and `applyScopeRetag` can never be looking at two different
 * sets of entries.
 */
type ScopePanelData = {
  client: Client | null
  /**
   * The roster, so a re-tag can find each ENTRY's own client — on a billing
   * master, the sub — and price a new line at that client's pin.
   */
  clients: Client[]
  /** This invoice's entries: its client (or its subs), in its period. */
  entries: TimeEntry[]
  employees: Employee[]
  /** Dated bill rates, so a re-tag's NEW line prices at the client's pin. */
  billRateVersions: BillRateVersion[]
  checklists: Checklist[]
  timesheetLocks: TimesheetLock[]
  /** Preview, or an invoice past the point where its lines may change. */
  readOnly: boolean
  /** Previewing as someone else — unlike `readOnly`, says nothing about status. */
  previewMode: boolean
  onEntriesTagged?: (tags: Array<{ entryId: string; tag: ScopeTag }>) => void
}

/**
 * The statuses in which a retainer credit may be ADDED. Mirrors
 * `RETAINER_CREDITABLE_STATUSES` in db/store.js — the server is what enforces
 * it; this only decides whether to hold out a button that would be refused.
 */
const RETAINER_CREDITABLE_STATUSES: ReadonlySet<PersistedInvoice['status']> = new Set([
  'draft',
  'reviewed',
])

/**
 * How the run waits for ratings it did not ask for directly.
 *
 * Generate hands back invoices and the server rates them afterwards, one at a
 * time, out of band. There is no ping that says "rating N landed" — the SSE
 * `data-changed` refresh reloads the workspace, not this month's list — so the
 * run asks again on a timer, and stops asking the moment there is nothing left
 * to wait for.
 *
 * Bounded on BOTH ends deliberately. A rating that never arrives (no API key,
 * a model outage, a client the rater choked on) must not leave a tab quietly
 * polling until the laptop closes; three minutes is longer than a full month
 * run of ratings takes and short enough to be forgotten about.
 */
/**
 * Said once, at the top of a billing master's editor, before she reads a table
 * broken out by company and concludes the client is being shown all of it.
 *
 * Brittany answered "2": the printed and emailed document is ONE combined line
 * with no company names (`clientFacingInvoiceLines`, lib/invoice-lines.js). The
 * split below exists so the firm can see who is being billed for what — it is
 * not what KLC receives, and a send-back saying "the invoice shows too much
 * detail" is exactly what this sentence is here to prevent.
 *
 * KLC is named rather than templated because KLC is the only billing master
 * there is. If a second one is ever set up, take the client's name as a
 * parameter here — nothing else about this needs to change.
 */
const MASTER_BREAKDOWN_NOTE =
  'KLC sees ONE combined line — this breakdown is only visible here.'

const RATING_POLL_EVERY_MS = 5000
const RATING_POLL_LIMIT_MS = 3 * 60 * 1000

/** The current month as YYYY-MM, in local time. */
function currentPeriod() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

/**
 * What a rating answers with. The message is handed back rather than raised to
 * the run's banner: everything the rater says belongs beside the invoice it is
 * about, and "the AI is not configured" over the whole month would be shouting
 * about something she was not doing.
 */
type AiResult =
  | { ok: true; review: InvoiceAiReview }
  | { ok: false; message: string }

/**
 * Fold server-returned ratings into the ones on screen, NEWEST WINS.
 *
 * The rule matters because two things ask for ratings at once: a five-second
 * poll for the whole month, and her own Re-rate button for one invoice. A poll
 * tick that read the list before she pressed it can land after the answer to
 * her press, and a plain overwrite would put the superseded rating back — with
 * its old questions, whose ids the server has already retired, so answering one
 * would 404. Comparing `createdAt` costs nothing and makes the merge
 * order-independent.
 *
 * Equal timestamps take the incoming row: same rating, no difference.
 */
function mergedReviews(
  current: Record<string, InvoiceAiReview>,
  incoming: InvoiceAiReview[],
) {
  const next = { ...current }
  for (const review of incoming) {
    const held = next[review.invoiceId]
    if (!held || review.createdAt >= held.createdAt) next[review.invoiceId] = review
  }
  return next
}

/**
 * The badge wording. Medium says WHAT to look at rather than "medium
 * confidence", because a number between two others is not an instruction — the
 * concern count is. It floors at one: a medium rating with nothing listed still
 * means "give this a second look", and "check 0 things" would read as a bug.
 */
function confidenceLabel(review: InvoiceAiReview) {
  if (review.confidence === 'high') return 'AI: high confidence'
  if (review.confidence === 'low') return 'AI: low confidence'
  const count = Math.max(1, review.concerns.length)
  return `AI: check ${count} thing${count === 1 ? '' : 's'}`
}

/**
 * Whether the rating predates the invoice it is describing.
 *
 * The stored `linesFingerprint` is the exact answer, but checking it here would
 * mean sha256 of the canonical lines in the browser on every render, to decide
 * whether to show one quiet sentence. Timestamps are cruder — a save that
 * changed only the note to the client also ages the rating — and crude in the
 * safe direction: it offers a re-rate she does not need rather than staying
 * quiet about one she does.
 */
function reviewIsStale(invoice: PersistedInvoice, review: InvoiceAiReview | null) {
  if (!review || !invoice.updatedAt) return false
  return invoice.updatedAt > review.createdAt
}

/** The rating's verdict, in the row and again at the top of its card. */
function AiConfidenceBadge({
  review,
  rating,
}: {
  review: InvoiceAiReview | null
  /** A re-rate is in the air — this badge is about to be replaced. */
  rating: boolean
}) {
  if (rating) {
    return <span className="invoice-run-ai-badge is-rating">Rating…</span>
  }
  if (!review) return null
  return (
    <span className={`invoice-run-ai-badge is-${review.confidence}`}>
      {confidenceLabel(review)}
    </span>
  )
}

/**
 * "October 15, 2026" — the past-due line spelled out. Long-form on purpose: it
 * appears in a hover title and in an alert, where the reader is being told a
 * date matters rather than scanning a column, and a bare "Oct 15" across a year
 * boundary is the kind of ambiguity that gets a client chased in the wrong year.
 */
const pastDueLineDate = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  day: 'numeric',
  year: 'numeric',
})

function formatPastDueLine(due: string) {
  const parsed = new Date(`${due}T12:00:00`)
  return Number.isNaN(parsed.getTime()) ? due : pastDueLineDate.format(parsed)
}

/**
 * The row's date wording. A client asked to pay on receipt is told so, and the
 * stored date is named for what it is, the firm's follow-up line; a client whose
 * own terms name a longer window keeps "due <date>".
 */
function formatDue(due: string | null, dueOnReceipt = false) {
  const parsed = due ? new Date(`${due}T12:00:00`) : null
  const short =
    parsed && !Number.isNaN(parsed.getTime())
      ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(parsed)
      : null
  if (dueOnReceipt) return short ? `Due on receipt · follow up ${short}` : 'Due on receipt'
  return short ? `due ${short}` : 'no due date'
}

export function InvoiceMonthRun({
  clients,
  contacts = [],
  timeEntries = [],
  employees = [],
  billRateVersions = [],
  checklists = [],
  timesheetLocks = [],
  previewMode = false,
  onEntriesTagged,
  onClientNoteKept,
  onPrint,
  refreshToken = 0,
  loadEstimate,
  ref,
}: {
  clients: Client[]
  /**
   * The contact directory, so each row can work out WHO its invoice would be
   * emailed to before anything is sent. Optional and defaulted: a caller that
   * has not got them yet gets rows that simply say nobody is on file rather
   * than a crash.
   */
  contacts?: Contact[]
  /* ---- the hours panel beside an open invoice (featreq-8cec48db) ---------- */
  /**
   * The workspace's time entries, employees and checklists. DRILLED AS PROPS
   * rather than read from the app context on purpose: this component has never
   * touched the context (its tests mock only `../lib/api`), and reaching for it
   * here would make every one of them set up a provider to render a month run.
   * All four default to empty, so a caller that has no hours to show simply
   * gets a panel that says so.
   */
  timeEntries?: TimeEntry[]
  employees?: Employee[]
  /**
   * Dated bill rates (owner-only; empty for anyone else), so a re-tag that
   * creates a line prices it at the client's pin — the rate the generator
   * would have used — rather than the person's newest rate.
   */
  billRateVersions?: BillRateVersion[]
  checklists?: Checklist[]
  /** Signed-off months — a note on the row, not a block: owners are exempt. */
  timesheetLocks?: TimesheetLock[]
  /** An owner is previewing someone else's view; nothing here may be changed. */
  previewMode?: boolean
  /**
   * The scope tags a save just wrote, handed back so the page can move them in
   * local app data. Without it the panel would go on showing the old tags until
   * the next full refetch — and the entry she just re-tagged is the one she is
   * looking at.
   */
  onEntriesTagged?: (tags: Array<{ entryId: string; tag: ScopeTag }>) => void
  /**
   * A note was kept for a client's future invoices (the editor's "Keep for
   * future invoices"). The write already happened through its own endpoint; this
   * hands the new text up so the page's copy of the client stays current.
   */
  onClientNoteKept?: (clientId: string, note: string | null) => void
  /** Hand a stored invoice up to the page, which owns the print document. */
  onPrint: (invoice: PersistedInvoice) => void
  /**
   * Bumped by the page when it changes an invoice outside this component — the
   * per-client "Email invoice" button sends through the same rail, and the two
   * sections must not disagree about whether something has been sent.
   */
  refreshToken?: number
  /**
   * Reads the owner's estimate of the month (`GET /api/invoice-recap/estimate`).
   * The ribbon's "Clients not invoiced" uses it to name only the clients that
   * have something to bill; without it, or while it is pending or failed, the
   * ribbon falls back to the whole roster and says so. Injected rather than
   * imported so the component keeps its API-only test mocks.
   */
  loadEstimate?: (period: string, signal?: AbortSignal) => Promise<InvoiceEstimate>
  /** See `InvoiceMonthRunHandle` — the page's one way to move this run. */
  ref?: Ref<InvoiceMonthRunHandle>
}) {
  const [period, setPeriod] = useState(currentPeriod)
  const [invoices, setInvoices] = useState<PersistedInvoice[]>([])
  // Every retainer the firm is holding — paid and not yet given back. Kept
  // apart from `invoices` because these belong to no month: the one this August
  // invoice credits was probably issued in January.
  const [retainers, setRetainers] = useState<PersistedInvoice[]>([])
  // Bumped by a save, to re-ask what is still on account. A counter rather than
  // a callback so the fetch stays inside its effect, with the same cancellation
  // guard the invoice load has.
  const [retainerToken, setRetainerToken] = useState(0)
  // The month's AI confidence ratings, keyed by invoice id. Kept apart from
  // `invoices` because they arrive on their own schedule: a rating is written
  // minutes after the invoice it describes, and the invoice never carries it.
  const [reviews, setReviews] = useState<Record<string, InvoiceAiReview>>({})
  // The latest automatic-payment attempt per invoice (featreq-bef42b72), for the
  // row's "Autopay" / "Autopay failed" badge. Looks again whenever an invoice's
  // status moves, because a send or a payment is what creates or settles one.
  const autopay = useAutopayAttempts(
    `${period}|${refreshToken}|${invoices.map((invoice) => `${invoice.id}:${invoice.status}`).join(',')}`,
  )
  // The one invoice being re-rated right now, if any. Held here rather than in
  // the editor so the ROW's badge can say "Rating…" too — the card that started
  // it is one click away from being closed.
  const [ratingId, setRatingId] = useState<string | null>(null)
  // When the run started waiting for background ratings, or null if it is not.
  // Set by Generate and Void & regenerate — the two things that create invoices
  // the server then rates on its own.
  const [ratingPollStartedAt, setRatingPollStartedAt] = useState<number | null>(null)
  // Starts true: the first fetch is already on its way, and the ribbon must not
  // show $0.00 (or the whole roster as "not invoiced") for the frame before it.
  const [loading, setLoading] = useState(true)
  // The month's fetch failed: the ribbon has nothing true to say. (`error` is
  // shared with every action below, so a refused Send must not blank it.)
  const [loadFailed, setLoadFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  // One status group at a time. Starts on the drafts, which is where the
  // month's work actually begins.
  const [activeTabId, setActiveTabId] = useState<RunTabId>('to-review')
  // Whether the open editor has typed-but-unsaved edits. Switching tabs
  // unmounts that row, so this is the only warning she would get before losing
  // them. Only one editor is ever open, so one flag is enough.
  const [openDirty, setOpenDirty] = useState(false)
  // "Remind all past due" / "Remind all sent" (featreq-3f1d63b6): which tab's
  // confirm is up and its two lists, and whether the one-at-a-time loop is running.
  const [remindAll, setRemindAll] = useState<{
    tab: RemindAllTabId
    send: RemindAllLine[]
    skip: RemindAllLine[]
  } | null>(null)
  const [remindAllBusy, setRemindAllBusy] = useState(false)
  // The one Remind all line whose recipient list is opened for changing (collapsed otherwise).
  const [remindAllOpenLine, setRemindAllOpenLine] = useState<string | null>(null)
  // Invoices whose reminder left this session but could not be logged
  // (`logged: false`). Session-only on purpose: it stands in for the log entry
  // that is missing, until a reload shows whatever the log now says.
  const [unrecordedReminders, setUnrecordedReminders] = useState<ReadonlySet<string>>(
    () => new Set(),
  )
  const markReminderUnrecorded = useCallback(
    (invoiceId: string) =>
      setUnrecordedReminders((current) => new Set(current).add(invoiceId)),
    [],
  )

  const clientName = useCallback(
    (clientId: string) => clients.find((c) => c.id === clientId)?.name ?? 'Unknown client',
    [clients],
  )

  /**
   * Whether this invoice belongs to a BILLING MASTER — a client that holds no
   * work of its own and whose invoice is the merged lines of the companies
   * pointing at it. Its editor groups those lines by company; every other
   * client's editor is untouched.
   */
  const isBillingMaster = useCallback(
    (clientId: string) => clients.find((c) => c.id === clientId)?.isBillingMaster ?? false,
    [clients],
  )

  /** Whether this invoice went out with a card option beside bank transfer. */
  const cardEnabled = useCallback(
    (clientId: string) => clients.find((c) => c.id === clientId)?.cardPaymentsEnabled ?? false,
    [clients],
  )

  /**
   * This client is billed outside the app. Nothing new is generated for them,
   * and an invoice built before the opt-out was switched on is still on screen
   * — so the row has to say so rather than offering a Send that 409s.
   */
  const optedOut = useCallback(
    (clientId: string) =>
      clients.find((c) => c.id === clientId)?.platformInvoicingOptOut ?? false,
    [clients],
  )

  /**
   * This client's invoices are generated here and never emailed. Unlike the
   * opt-out the invoice exists and is worked like any other; what goes is the
   * email, so no Send, no payment link, and no missing-address warning.
   */
  const noEmail = useCallback(
    (clientId: string) => clients.find((c) => c.id === clientId)?.invoiceNoEmail ?? false,
    [clients],
  )

  /** Who a credit from this client's invoice goes to: the client that pays (a billing sub's master). */
  const creditClientName = useCallback(
    (clientId: string) =>
      clientName(clients.find((c) => c.id === clientId)?.billToClientId || clientId),
    [clients, clientName],
  )

  /** The note this client keeps for every future invoice, if it keeps one. */
  const keptNote = useCallback(
    (clientId: string) => clients.find((c) => c.id === clientId)?.invoiceNote ?? null,
    [clients],
  )

  /**
   * "Keep for future invoices": write the client's own note through its own
   * endpoint (the bulk save never carries it), then tell the page. A refusal
   * propagates to the editor, which says it beside the invoice that WAS saved.
   */
  const keepClientNote = async (clientId: string, text: string) => {
    const updated = await setClientInvoiceNote(clientId, text)
    onClientNoteKept?.(clientId, updated.invoiceNote ?? null)
  }

  /**
   * Whether this client's invoice ASKS to be paid on receipt — which is nearly
   * all of them. When it does, the due date on the row is the firm's own
   * follow-up date and the client has never seen it, so the row says so on
   * hover rather than letting her quote a date the client was not given.
   */
  const dueOnReceipt = useCallback(
    (clientId: string) =>
      customerNetDays(clients.find((c) => c.id === clientId)?.paymentTerms) === null,
    [clients],
  )

  /**
   * Who this client's invoice would be emailed to, right now — the SERVER's
   * resolver, so the row promises exactly what the send endpoint would do.
   * A client that has gone missing resolves to nobody with the reason attached,
   * which is the same shape a client with no addresses produces.
   */
  const recipientsFor = useCallback(
    (clientId: string): ResolvedInvoiceRecipients => {
      const owner = clients.find((c) => c.id === clientId) ?? null
      // A billing master's invoice goes to the ONE company it names, not to the
      // master's own (empty) list: the same addressee rule the send uses.
      const addressee = invoiceAddressee(owner, clients)
      const resolved = resolveInvoiceRecipients({ client: addressee, contacts })
      // A master that names nobody cannot send at all; "add an email to the
      // client" would point at the wrong record, so it says what is missing.
      return owner?.isBillingMaster && !addressee
        ? { ...resolved, reason: MASTER_RECIPIENT_UNSET_REASON }
        : resolved
    },
    [clients, contacts],
  )

  /**
   * The hours behind one invoice, and who may change how they bill.
   *
   * A BILLING MASTER holds no time of its own, so its panel shows its SUBS'
   * rows — the same resolution the generator used to build the lines those
   * hours are behind (`billToClientId`). Anything else is that client's own.
   *
   * Only a draft or a reviewed invoice can take a re-tag: past that the client
   * is holding a copy of what this would change, and the server refuses it. The
   * panel still renders — she can read the hours behind a sent invoice — with
   * the controls disabled and the reason said once at the top.
   */
  const scopeDataFor = useCallback(
    (invoice: PersistedInvoice): ScopePanelData => {
      const client = clients.find((c) => c.id === invoice.clientId) ?? null
      const owning = new Set<string>([invoice.clientId])
      if (client?.isBillingMaster) {
        for (const sub of clients) {
          if (sub.billToClientId === invoice.clientId) owning.add(sub.id)
        }
      }
      return {
        client,
        clients,
        entries: timeEntries.filter(
          (entry) =>
            !isEmployeeReview(entry) && owning.has(entry.clientId) && String(entry.date ?? '').startsWith(invoice.period),
        ),
        employees,
        billRateVersions,
        checklists,
        timesheetLocks,
        readOnly:
          previewMode || (invoice.status !== 'draft' && invoice.status !== 'reviewed'),
        previewMode,
        onEntriesTagged,
      }
    },
    [
      clients,
      timeEntries,
      employees,
      billRateVersions,
      checklists,
      timesheetLocks,
      previewMode,
      onEntriesTagged,
    ],
  )

  /**
   * Move the run to another month — the ONE way the period changes, whether it
   * was the picker or History that asked.
   *
   * Changing months reloads the list, which unmounts the open editor and takes
   * any typed-but-unsaved line edits and note with it, silently, leaving the
   * row looking untouched when she comes back. That is the same loss switching
   * tabs causes, so it asks the same question. Answering "keep them" returns
   * false and nothing moves.
   *
   * The month is NAMED, because this can be asked from History — where the run
   * is off screen and "you have unsaved edits" would be about an invoice she
   * cannot see and may not remember opening.
   *
   * A request for the month already on screen is not a change: it prompts about
   * nothing and leaves her tab position alone.
   *
   * `openDirty` is deliberately NOT cleared here. It belongs to the editor, and
   * the editor clears it itself when the new list lands and the old row
   * unmounts. Clearing it up front would be claiming the change had happened:
   * if the reload then fails, the old row is still on screen with her edits
   * still in it, and the NEXT thing she does has to ask about them again.
   */
  const changePeriod = useCallback(
    (next: string) => {
      if (next === period) return true
      // "Remind all past due" is sending: the month stays put until it finishes,
      // so its "Reminded N of M" is always said over the month it is about. The
      // controls are disabled too; this also holds History's "Open in month run".
      if (remindAllBusy) return false
      if (
        openDirty &&
        !window.confirm(
          `You have unsaved invoice edits in ${getBillingPeriodLabel(period)}. ` +
            'Discard them and change months?',
        )
      ) {
        return false
      }
      setPeriod(next)
      // Whatever ratings August was still waiting for, they are not September's
      // business. The effect would re-target itself at the new month anyway;
      // this stops it waiting for a month nobody is looking at.
      setRatingPollStartedAt(null)
      // A "Remind all past due" list is about the month it was drawn from.
      setRemindAll(null)
      // A different month is a different pile of work — she has no position in
      // it to protect, so start at the drafts again.
      setActiveTabId('to-review')
      return true
    },
    [period, openDirty, remindAllBusy],
  )

  // Land on a month History asked for. Goes through the same guarded path the
  // picker uses, so "Open in month run" cannot discard edits the picker would
  // have asked about.
  useImperativeHandle(
    ref,
    () => ({ showPeriod: changePeriod, showingPeriod: () => period }),
    [changePeriod, period],
  )

  // The month the list on screen belongs to. The button handlers below are
  // async and the month picker is not frozen while they run, so they check this
  // before writing anything back — the effect's own `cancelled` flag only
  // covers the effect.
  const shownPeriod = useRef(period)

  // The owner's estimate of this month (who still has something to bill). Read
  // once per month and on the page's refresh, NOT on every save: it projects
  // every client, and the ribbon already folds in what changed since by
  // dropping any client that has since been sent. A failure just leaves the
  // ribbon on its roster fallback.
  const [estimate, setEstimate] = useState<InvoiceEstimate | null>(null)
  useEffect(() => {
    if (!loadEstimate || previewMode) return
    const controller = new AbortController()
    // Started from a promise so a loader that throws on the spot is just a failure.
    Promise.resolve()
      .then(() => loadEstimate(period, controller.signal))
      .then((result) => {
        if (!controller.signal.aborted) setEstimate(result)
      })
      .catch(() => {})
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadEstimate is a stable module function
  }, [period, refreshToken, previewMode])

  // Load whenever the period changes, or the page tells us an invoice moved
  // under us. `cancelled` guards against a slow response for a month she has
  // already navigated away from landing on top of the newer one — same shape
  // as the Client Recap page.
  useEffect(() => {
    shownPeriod.current = period
    let cancelled = false
    const load = async () => {
      setLoading(true)
      setLoadFailed(false)
      setError(null)
      try {
        const rows = await listInvoicesRequest(period)
        if (!cancelled) setInvoices(rows)
      } catch (err) {
        if (!cancelled) {
          setLoadFailed(true)
          setError(err instanceof Error ? err.message : 'Could not load invoices.')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [period, refreshToken])

  /**
   * The month's ratings, on exactly the path the invoice list takes — same
   * period, same refresh token. Ratings are written in the background after
   * Generate, so the refresh that follows a `data-changed` ping is what fills
   * the badges in without her pressing anything.
   *
   * A failure here is SILENT, like the retainers above: this decides whether an
   * advisory badge appears, and an error banner over the month run would be
   * making the AI's absence her problem. No badges is the same thing the
   * pre-feature months show.
   */
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const rows = await listInvoiceAiReviewsRequest(period)
        if (cancelled) return
        // Merged rather than assigned, by the same newest-wins rule the poll
        // uses: this can be a slow first load landing after a re-rate.
        setReviews((current) => mergedReviews(current, rows))
      } catch {
        /* no badges; the invoices themselves are unaffected */
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [period, refreshToken])

  /** Take a server-returned rating as the current one for its invoice. */
  const mergeReview = (review: InvoiceAiReview) =>
    setReviews((current) => mergedReviews(current, [review]))

  /**
   * Rate this invoice again. Slow — the model reads the whole draft — so the
   * badge says so while it runs, in the row as well as the card.
   */
  const rate = async (invoiceId: string): Promise<AiResult> => {
    setRatingId(invoiceId)
    try {
      const review = await rateInvoiceRequest(invoiceId)
      mergeReview(review)
      return { ok: true, review }
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Could not rate this invoice.',
      }
    } finally {
      setRatingId(null)
    }
  }

  /**
   * Store one answer, or one deliberate skip. Never throws: this is called in a
   * loop on the way to approving an invoice, and an answer that would not save
   * must not be able to stop the approval behind it.
   */
  const answerQuestion = async (
    invoiceId: string,
    body: { questionId: string; answer?: string; skipped?: boolean },
  ): Promise<AiResult> => {
    try {
      const review = await answerInvoiceAiReviewQuestionRequest(invoiceId, body)
      mergeReview(review)
      return { ok: true, review }
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Could not save that answer.',
      }
    }
  }

  /**
   * Re-read the retainers on hand — on mount, and again after every save,
   * because applying a credit spends one and removing the line hands it back.
   * An offer that outlived its retainer would be an offer to double-spend, and
   * one that failed to reappear would look like the money had gone.
   *
   * A failure here is deliberately SILENT: this decides whether an optional
   * button is offered, and an error banner over the month run would be shouting
   * about something she was not doing.
   */
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const held = await listUnappliedRetainersRequest()
        if (!cancelled) setRetainers(held)
      } catch {
        /* the Apply affordance simply does not appear */
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [retainerToken, refreshToken])

  // Sort + search (featreq-a1e61913). Alphabetical by client is the DEFAULT —
  // her rule: "when no sort is actively applied, keep the list ordered
  // alphabetically" — which supersedes the invoice-number default this run
  // launched with. The stable-while-you-work property that number order was
  // protecting survives: a chosen sort never changes underneath you, rows
  // still never move when their status does.
  const [sortBy, setSortBy] = useState<'client' | 'number' | 'total'>('client')
  const [query, setQuery] = useState('')

  const ordered = useMemo(() => {
    const byNumber = (a: PersistedInvoice, b: PersistedInvoice) =>
      String(a.number ?? '').localeCompare(String(b.number ?? ''))
    const sorted = [...invoices]
    if (sortBy === 'client') {
      sorted.sort((a, b) => clientName(a.clientId).localeCompare(clientName(b.clientId)) || byNumber(a, b))
    } else if (sortBy === 'total') {
      sorted.sort((a, b) => b.total - a.total || byNumber(a, b))
    } else {
      sorted.sort(byNumber)
    }
    return sorted
  }, [invoices, sortBy, clientName])

  // The search filters what the tabs SHOW, never what the month holds — the
  // stat strip above stays whole-month. The open editor's row is exempt from
  // the filter: hiding it would unmount it and take unsaved edits with it,
  // silently, which the tab and month guards exist to prevent.
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return ordered
    return ordered.filter(
      (invoice) =>
        invoice.id === openId ||
        clientName(invoice.clientId).toLowerCase().includes(q) ||
        String(invoice.number ?? '').toLowerCase().includes(q),
    )
  }, [ordered, query, clientName, openId])

  // Today, in the BROWSER's time zone, computed once for the whole render so
  // every past-due answer on screen — the tab, the row flags, the stat, the
  // notice in an open editor — is measured against the same day. `localDateOnly`
  // rather than a UTC day: an owner working at 8pm CDT must not have tomorrow's
  // date deciding what is late.
  const today = localDateOnly()

  // The run split into its tabs. Each group keeps the sort order above, so
  // moving between tabs never re-sorts anything.
  const byTab = useMemo(() => {
    const map = new Map<RunTabId, PersistedInvoice[]>()
    for (const tab of RUN_TABS) map.set(tab.id, [])
    for (const invoice of visible) {
      map.get(runTabOf(invoice, today))?.push(invoice)
    }
    return map
  }, [visible, today])

  // Derived at render rather than stored, so an unknown id can never strand the
  // panel on nothing. An EMPTY tab is still a valid place to stand: marking the
  // last draft reviewed must not yank her into another tab mid-pass — she is
  // working down this list, and the invoice simply leaves it.
  const activeTab = RUN_TABS.find((tab) => tab.id === activeTabId) ?? RUN_TABS[0]
  const activeInvoices = byTab.get(activeTab.id) ?? []

  // Flagged invoices sit in whichever tab their status puts them in, so the
  // "Need a look" count above needs somewhere to point: a tab holding any
  // flagged invoice gets an amber marker. Voided rows drop their flags (nothing
  // to decide about a voided invoice), same as the row rendering.
  const flaggedIn = (tabId: RunTabId) =>
    (byTab.get(tabId) ?? []).filter(
      (invoice) => invoice.status !== 'void' && needsALook(invoice),
    ).length

  /**
   * Move to another tab. The open row unmounts on the way, taking any unsaved
   * line edits and note with it — silently, and the row would look untouched
   * when she came back — so a dirty editor asks first.
   */
  const selectTab = (tabId: RunTabId) => {
    if (tabId === activeTab.id) return
    if (
      openDirty &&
      !window.confirm('You have unsaved invoice edits. Discard them and switch tabs?')
    ) {
      return
    }
    setOpenDirty(false)
    // A "Remind all <tab>" confirm belongs to that tab; leaving closes it
    // (unless its loop is running, which finishes and closes it itself).
    if (!remindAllBusy) setRemindAll(null)
    setActiveTabId(tabId)
  }

  const live = ordered.filter((invoice) => invoice.status !== 'void')
  // The ribbon's figures are the whole month's, like every other figure up
  // here — the search narrows the tabs, never this. The per-status counts
  // (To review, Reviewed, Past due...) live on the tabs below.
  const ribbon = summarizeInvoiceMonthTotals(
    invoices,
    clients,
    // Preview turned on after a read: what was read must stop driving the ribbon.
    !previewMode && estimate && estimate.period === period ? estimate.clients : null,
  )
  const ribbonReady = !loading && !loadFailed
  const notInvoicedNote =
    ribbon.notInvoicedFrom === 'estimate'
      ? 'Clients with something to bill this month and no sent invoice yet.'
      : 'Active clients with no sent invoice yet, including any with nothing to bill this month.'
  // Still needed by Regenerate (nothing unsent to rebuild) and "Remind all past due".
  const toReview = live.filter((invoice) => invoice.status === 'draft').length
  const reviewed = live.filter((invoice) => invoice.status === 'reviewed').length
  const pastDue = live.filter((invoice) => pastDueInvoice(invoice, today)).length
  // The Sent tab's whole-month count, for "Remind all sent" (not narrowed by the search).
  const sentCount = live.filter((invoice) => runTabOf(invoice, today) === 'sent').length

  // What a poll is waiting for: a live monthly invoice with no rating yet.
  // Retainers are never rated — one manual line, nothing to check — so a month
  // of nothing but retainers is already finished waiting.
  const awaitingRatings = live.some(
    (invoice) => invoice.kind !== 'retainer' && !reviews[invoice.id],
  )
  const pollingRatings = ratingPollStartedAt !== null && awaitingRatings

  /**
   * Ask again for the ratings that Generate set going, until they have all
   * landed or the wait runs out.
   *
   * This merges REVIEW state only, never invoice state. That is what makes it
   * safe to run under an open editor: she can be halfway through retyping a
   * line when a tick lands, and the worst it can do is fill in a badge.
   *
   * Restarts cleanly whenever `awaitingRatings` flips or the month changes,
   * because both are in the deps — and stops on unmount, so a tab left on the
   * invoices page is not still asking an hour later.
   */
  useEffect(() => {
    if (ratingPollStartedAt === null || !awaitingRatings) return
    let cancelled = false
    let timer = 0
    // One request at a time. A tick slower than the interval would otherwise
    // stack a second, a third, and so on behind it — turning a stalled server
    // into a pile-on from the one tab that is waiting on it.
    let running = false
    const tick = async () => {
      // Give up rather than wait forever: a rating that has not arrived in
      // three minutes is not coming, and the Re-rate button is the answer.
      if (Date.now() - ratingPollStartedAt >= RATING_POLL_LIMIT_MS) {
        window.clearInterval(timer)
        setRatingPollStartedAt(null)
        return
      }
      if (running) return
      running = true
      try {
        const rows = await listInvoiceAiReviewsRequest(period)
        if (cancelled) return
        // Newest wins — see `mergedReviews`. This list may have been read
        // BEFORE a re-rate she asked for herself, and must not undo it.
        setReviews((current) => mergedReviews(current, rows))
      } catch {
        /* the next tick tries again; the badges simply stay empty */
      } finally {
        running = false
      }
    }
    timer = window.setInterval(() => void tick(), RATING_POLL_EVERY_MS)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [period, ratingPollStartedAt, awaitingRatings])

  const generate = async () => {
    const target = period
    setBusy(true)
    setError(null)
    setNote(null)
    try {
      const result = await generateInvoicesRequest(target)
      const rows = await listInvoicesRequest(target)
      // She changed months while this was in the air. The work landed, but
      // saying so over September's list would be describing the wrong month.
      if (shownPeriod.current !== target) return
      setInvoices(rows)
      // The server rates what it just built, in the background and one at a
      // time. Start watching for them: nothing else will say when they land.
      //
      // Only when it built something. Generate is idempotent — pressing it on a
      // month that is already built creates nothing and schedules no ratings,
      // and waiting for those would put "Rating…" on every unrated row in the
      // month for three minutes, promising work that is not happening.
      if (result.created.length > 0) setRatingPollStartedAt(Date.now())
      // Clients billed outside the app produce nothing, on purpose. Counted
      // here so a month that is two invoices short reads as a setting rather
      // than as a run that half worked.
      const optedOutCount = result.skipped.filter((row) => row.reason === 'opted-out').length
      const optedOutNote =
        optedOutCount > 0
          ? ` ${optedOutCount} client${optedOutCount === 1 ? '' : 's'} opted out of platform invoicing.`
          : ''
      // Say what happened, including the nothing-case: running this and seeing
      // the list unchanged otherwise looks like a broken button.
      // Pushed work waiting on a client who got no invoice leads the sentence: the
      // "every client already has one" line would contradict it.
      const pushNote = generateRollForwardNote(result, clientName)
      setNote(
        (result.created.length > 0
          ? `Built ${result.created.length} invoice${result.created.length === 1 ? '' : 's'}.` +
            generatedCreditNote(result.created)
          : hasWaitingPushedWork(result)
            ? 'Nothing new was built.'
            : 'Nothing new to build — every client already has one for this month.') +
          optedOutNote +
          pushNote,
      )
    } catch (err) {
      if (shownPeriod.current !== target) return
      setError(err instanceof Error ? err.message : 'Could not build this month.')
    } finally {
      setBusy(false)
    }
  }

  /**
   * Void this month's unsent invoices and build them again.
   *
   * The counts in the confirm are re-fetched FIRST rather than read off state.
   * There are two owners and a tab can sit open for hours: a sentence promising
   * to void "12 drafts" while the month has since become 12 reviewed invoices
   * with notes on them would be asking for consent to something else entirely.
   * Sent and paid invoices are not in the count because they are not touched —
   * but the edits, notes and review status on what this does void are genuinely
   * gone, which is why the sentence says so rather than implying a refresh.
   */
  const regenerate = async () => {
    const target = period
    setBusy(true)
    setError(null)
    setNote(null)
    try {
      let fresh: PersistedInvoice[]
      try {
        fresh = await listInvoicesRequest(target)
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Could not check this month before rebuilding.',
        )
        return
      }
      if (shownPeriod.current !== target) return
      setInvoices(fresh)

      const freshDrafts = fresh.filter((invoice) => invoice.status === 'draft').length
      const freshReviewed = fresh.filter((invoice) => invoice.status === 'reviewed').length
      if (freshDrafts + freshReviewed === 0) {
        // The list she was looking at was out of date — nothing left to rebuild.
        setNote('Nothing to regenerate — this month has no unsent invoices.')
        return
      }

      // Clients whose unsent drafts hold credit on account now: the rebuild draws
      // it again, so for them the note says "carried over", not "applied".
      const heldCredit = new Set(
        fresh
          .filter(
            (invoice) =>
              (invoice.status === 'draft' || invoice.status === 'reviewed') &&
              invoice.lineItems.some((line) => line.kind === 'account_credit'),
          )
          .map((invoice) => invoice.clientId),
      )

      const confirmed = window.confirm(
        `Void ${freshDrafts} draft${freshDrafts === 1 ? '' : 's'} and ${freshReviewed} reviewed invoice${
          freshReviewed === 1 ? '' : 's'
        } for ${getBillingPeriodLabel(target)} and rebuild them from current data? ` +
          'Sent and paid invoices are not touched. Edits, notes, and review status on the voided invoices are discarded.',
      )
      if (!confirmed) return

      const result = await regenerateInvoicesRequest(target)
      const rows = await listInvoicesRequest(target)
      if (shownPeriod.current !== target) return
      setInvoices(rows)
      // Rebuilt invoices are new invoices, and the ratings of the ones they
      // replaced went void with them. Watch for the replacements — but only if
      // there are any: a regenerate can void a month and rebuild nothing.
      if (result.created.length > 0) setRatingPollStartedAt(Date.now())
      // 'already-generated' after a regenerate means the client's live invoice
      // was one of the ones we deliberately left alone.
      const clearing = result.clearing ?? 0
      // A client whose invoice has a payment clearing is also 'already-generated',
      // so those are counted once, in their own sentence.
      const leftAlone = result.skipped.filter((row) => row.reason === 'already-generated').length
      const nothingToBill = result.skipped.filter((row) => row.reason === 'nothing-to-bill').length
      const optedOutCount = result.skipped.filter((row) => row.reason === 'opted-out').length
      setNote(
        `Voided ${result.voided} and rebuilt ${result.created.length} invoice${
          result.created.length === 1 ? '' : 's'
        }.` +
          generatedCreditNote(result.created, heldCredit) +
          (leftAlone - clearing > 0
            ? ` ${leftAlone - clearing} sent or paid invoice${leftAlone - clearing === 1 ? '' : 's'} left alone.`
            : '') +
          (clearing > 0
            ? ` ${clearing} invoice${clearing === 1 ? '' : 's'} left alone because a bank payment is still clearing.`
            : '') +
          (nothingToBill > 0
            ? ` ${nothingToBill} client${nothingToBill === 1 ? '' : 's'} had nothing to bill.`
            : '') +
          (optedOutCount > 0
            ? ` ${optedOutCount} client${optedOutCount === 1 ? '' : 's'} opted out of platform invoicing.`
            : '') +
          generateRollForwardNote(result, clientName),
      )
    } catch (err) {
      // Includes the half-done case: the server says the voids landed and that
      // Generate rebuilds the month, and that sentence has to reach her. Reload
      // anyway, because the list on screen may now be describing voided rows —
      // a failed reload must not replace the message that explains what to do.
      if (shownPeriod.current !== target) return
      setError(err instanceof Error ? err.message : 'Could not rebuild this month.')
      try {
        const rows = await listInvoicesRequest(target)
        if (shownPeriod.current === target) setInvoices(rows)
      } catch {
        /* keep the list we have; the message above is the important part */
      }
    } finally {
      setBusy(false)
    }
  }

  /**
   * Check EVERY invoice still mid-payment — any month, not just this one —
   * against Stripe, and record only Stripe's answers. No confirm, same as the
   * single Verify button: this writes nothing unless Stripe says the money
   * settled, so there is no decision to warn her about. The list re-fetches
   * afterwards because the sweep can settle invoices in the month on screen.
   */
  const verifyAll = async () => {
    const target = period
    setBusy(true)
    setError(null)
    setNote(null)
    try {
      const result = await verifyAllInvoicePaymentsRequest()
      const rows = await listInvoicesRequest(target)
      if (shownPeriod.current !== target) return
      setInvoices(rows)
      if (result.checked === 0) {
        setNote('Nothing is holding — no invoices are mid-payment.')
        return
      }
      const parts: string[] = []
      if (result.verified.length > 0) {
        parts.push(
          `${result.verified.length} confirmed paid (${result.verified
            .map((row) => row.number)
            .join(', ')})`,
        )
      }
      if (result.stillSettling.length > 0) {
        parts.push(`${result.stillSettling.length} still settling with Stripe`)
      }
      if (result.unverifiable.length > 0) {
        parts.push(
          `${result.unverifiable.length} could not be checked (${result.unverifiable
            .map((row) => row.number)
            .join(', ')})`,
        )
      }
      setNote(`Checked ${result.checked} with Stripe: ${parts.join(' · ')}.`)
    } catch (err) {
      if (shownPeriod.current !== target) return
      setError(err instanceof Error ? err.message : 'Could not check with Stripe.')
    } finally {
      setBusy(false)
    }
  }

  /**
   * Whether a save of this invoice can change its "Prepayment ..." flag (R-4). The flag
   * is derived by the list read, and a save, an Apply credit or a review can CREATE a
   * hold (the credit line taken off after the anchor was paid) as well as clear one, so
   * the month is re-read for a row that carried a mark AND for any billing-period
   * client's invoice. Everyone else's saves stay one request.
   */
  const holdMayChange = (updated: PersistedInvoice) =>
    invoices.some((invoice) => invoice.id === updated.id && invoice.unpaidPrepayment) ||
    hasBillingPeriod(clients.find((client) => client.id === updated.clientId))

  /**
   * Replace one invoice in the list with a server-returned version. Through
   * `markedAfterEdit`, like a line save: a covered-dates change on a SENT
   * invoice rewrites the label the client reads, and the notice has to follow it
   * even when the server's best-effort mark could not be derived.
   */
  const mergeInvoice = (updated: PersistedInvoice) => {
    // The flag is carried for the moment, then the month is re-read so it never
    // outlives, or lags behind, what the server would now say.
    const reread = holdMayChange(updated)
    setInvoices((current) =>
      current.map((invoice) =>
        invoice.id === updated.id ? markedAfterEdit(invoice, updated) : invoice,
      ),
    )
    if (reread) void reloadMonth()
  }

  /**
   * Re-read the month on screen, flushed, so the rows show what the invoices
   * are NOW. A failed read keeps the list we have: the refusal that asked for
   * the reload is the important part.
   */
  const reloadMonth = async () => {
    const target = period
    try {
      const rows = await listInvoicesRequest(target)
      if (shownPeriod.current === target) flushSync(() => setInvoices(rows))
    } catch {
      /* keep the list we have */
    }
  }

  /**
   * "Remind all past due" / "Remind all sent" (featreq-3f1d63b6), step one: the
   * confirm. Every invoice in this month's tab - the whole month, whatever the
   * search box says - split by the same rule each row's Send reminder reads into the
   * ones a reminder would go to (with their addresses) and the ones the server
   * would refuse (with the reason), so the list is honest before anything is
   * sent. Nothing is sent here.
   */
  const startRemindAll = (tab: RemindAllTabId) => {
    setError(null)
    setNote(null)
    const send: RemindAllLine[] = []
    const skip: RemindAllLine[] = []
    for (const invoice of ordered) {
      // Exactly the tab's own test (Payment failed wins over Past due).
      if (runTabOf(invoice, today) !== tab) continue
      const label = `${invoice.number ?? '—'} · ${clientName(invoice.clientId)}`
      const code = reminderBlock(invoice, {
        optedOut: optedOut(invoice.clientId),
        noEmail: noEmail(invoice.clientId),
        autopayAttempt: autopay.byInvoice[invoice.id] ?? null,
      })
      const recipients = recipientsFor(invoice.clientId)
      if (unrecordedReminders.has(invoice.id)) {
        skip.push({ invoice, label, detail: REMINDER_UNRECORDED })
      } else if (code) {
        skip.push({ invoice, label, detail: REMINDER_REFUSAL_TIPS[code] })
      } else if (recipients.to.length === 0) {
        skip.push({ invoice, label, detail: recipients.reason ?? 'No email address on file' })
      } else {
        send.push({
          invoice,
          label,
          detail: '',
          details: recipients.details,
          selection: initialRecipientSelection(recipients.details),
          age: tab === 'sent' ? sentAgeLabel(invoice) : '',
        })
      }
    }
    setRemindAllOpenLine(null)
    setRemindAll({ tab, send, skip })
  }

  /** One Remind all line's picker, read: who it goes to, and whether it may go. */
  const remindAllChoice = (line: RemindAllLine) =>
    recipientSelectionResult(line.details ?? [], line.selection ?? { chosen: [], extras: [] })

  /** Re-tick one Remind all line (its "Change" list). */
  const setRemindAllSelection = (invoiceId: string, selection: RecipientSelection) =>
    setRemindAll((current) =>
      current
        ? {
            ...current,
            send: current.send.map((line) => (line.invoice.id === invoiceId ? { ...line, selection } : line)),
          }
        : current,
    )

  /**
   * Step two: the single-invoice route, ONE invoice at a time, in the order the
   * confirm listed them, each posting the addresses its line SHOWED.
   *
   * A 409 is the server refusing that one invoice (paid since the confirm, a
   * contact changed, reminded from another tab): it is listed as skipped, with
   * the server's sentence, and the run CONTINUES. Anything else - a provider
   * refusal (5xx) or no answer at all - stops the run, since the next one would
   * most likely fail the same way, and the banner says how far it got. The month
   * cannot change while this runs (`changePeriod`), so the tally always lands.
   */
  const runRemindAll = async () => {
    if (!remindAll) return
    const target = period
    const queue = remindAll.send
    const skippedBefore = remindAll.skip.length
    setRemindAllBusy(true)
    let done = 0
    let unrecorded = 0
    let failure: string | null = null
    const refused: string[] = []
    try {
      for (const line of queue) {
        try {
          // What its picker has ticked: the on-file addresses, and any added for
          // this send only (posted only when there are some).
          const { to, extra } = remindAllChoice(line)
          const result = await (extra.length > 0
            ? remindInvoiceRequest(line.invoice.id, to, extra)
            : remindInvoiceRequest(line.invoice.id, to))
          done += 1
          if (result.logged === false) {
            unrecorded += 1
            markReminderUnrecorded(line.invoice.id)
          }
          mergeInvoice(result.invoice)
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Could not send the reminder.'
          if (err instanceof ApiError && err.status === 409) {
            refused.push(`${line.label}: ${message}`)
            continue
          }
          failure = `${line.invoice.number ?? clientName(line.invoice.clientId)}: ${message}`
          break
        }
      }
    } finally {
      setRemindAllBusy(false)
      setRemindAll(null)
    }
    if (shownPeriod.current !== target) return
    const parts = [`Reminded ${done} of ${queue.length}.`]
    if (failure) parts.push(`Stopped at ${failure}`)
    if (refused.length > 0) {
      parts.push(`Skipped ${refused.length} the server refused: ${refused.join(' ')}`)
    }
    if (unrecorded > 0) {
      parts.push(
        `${unrecorded} sent but not recorded - do not send ${unrecorded === 1 ? 'it' : 'them'} again today.`,
      )
    }
    if (skippedBefore > 0) parts.push(`${skippedBefore} skipped before sending.`)
    // A refusal means a row moved under the list: read the month again.
    if (failure || refused.length > 0) void reloadMonth()
    if (failure) setError(parts.join(' '))
    else setNote(parts.join(' '))
  }

  const patch = async (
    invoiceId: string,
    body: Parameters<typeof updateInvoiceRequest>[1],
  ): Promise<PatchResult> => {
    setBusy(true)
    setError(null)
    try {
      const updated = await updateInvoiceRequest(invoiceId, body)
      // A newly reviewed row should show its Send shortcut when she switches tabs.
      // Leave any other editor she opened while this save was pending alone.
      if (body.status === 'reviewed' && updated.status === 'reviewed') {
        setOpenId((current) => current === invoiceId ? null : current)
      }
      const reread = holdMayChange(updated)
      setInvoices((current) =>
        current.map((invoice) =>
          invoice.id === updated.id ? markedAfterEdit(invoice, updated) : invoice,
        ),
      )
      // The prepayment mark is derived by the list read: re-read so a save never
      // leaves a stale one, or misses a new one (the server still decides at Send).
      if (reread) void reloadMonth()
      // A save can have spent a retainer or handed one back. Re-ask rather than
      // guess: the server decides, and the offer on the next row has to agree
      // with what it decided.
      setRetainerToken((token) => token + 1)
      // A credit on account the server could not keep was taken off the saved
      // invoice. The save remounts the editor, so the sentence goes where it
      // survives that: the run's banner.
      if (updated.accountCreditNotice) setError(updated.accountCreditNotice)
      return { ok: true, invoice: updated }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not save that change.'
      // A refused retainer credit is answered by the editor, not by the run's
      // banner: it is about the lines she is looking at, the sentence names the
      // other invoice involved, and it comes with the credit line being taken
      // back out — none of which reads as a message about the month.
      // Six different 409s reach here (retainer_credit_refused,
      // coverage_unconfirmed, invoice_locked, entry_tag_refused,
      // invoice_payment_processing, invoice_changed) and only one is about a
      // retainer. Keyed on the CODE rather than the status, because the wrong
      // branch would take a credit back out of an invoice that never had one
      // refused. Every other failure, including a code this screen has not met
      // yet, is an ordinary error.
      const code = err instanceof ApiError ? err.code : undefined
      const locked = code === 'invoice_locked'
      const refusedRetainer = code === 'retainer_credit_refused'
      if (refusedRetainer || locked) {
        // Whatever the server knows about that retainer, we now do not. Re-ask
        // before offering it to anybody else.
        setRetainerToken((token) => token + 1)
      }
      // `INVOICE_MOVED_CODES` mean "this invoice moved under you" — a payment
      // landed, or another tab changed it. The row on screen is describing an
      // invoice that is no longer that, and its buttons (Void, Save, Mark
      // reviewed) are offers that no longer apply. Re-read the month so it shows
      // what the invoice is NOW.
      //
      // Done BEFORE returning, and flushed, because the caller says the sentence
      // as soon as it gets the result: a reloaded invoice almost always carries
      // a new `updatedAt`, which remounts its editor (and drops anything unsaved
      // in it), and a row that leaves its tab unmounts it too. Either way the
      // editor has to be gone by then so the sentence goes to the banner instead
      // of an editor that is about to vanish — said once, and the editor says
      // whether it took unsaved edits with it (`sayPatchRefusal`).
      if (INVOICE_MOVED_CODES.has(code)) await reloadMonth()
      // NO BANNER for any of them. Every caller of `patch` is the open editor
      // (Save, Mark reviewed, Back to draft, Void), and each says the refusal
      // itself in the slot beside its buttons; the banner above the whole list
      // would repeat the sentence without saying which invoice it is about. The
      // banner stays for month-level actions, which have no editor to speak in.
      return {
        ok: false,
        message,
        retainer: refusedRetainer,
        locked,
        code,
        reason: err instanceof ApiError ? err.reason : undefined,
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="panel invoice-month-run">
      <div className="section-heading invoice-run-heading">
        <div>
          <p className="section-kicker">Monthly run</p>
          <h2>Invoices</h2>
        </div>
        <div className="invoice-run-actions">
          {/* A div, not the label: a button inside a label forwards its click
              to the labeled input in some browsers, which would pop the month
              picker on every arrow press. */}
          <div className="period-control">
            {/* One month at a time, without opening the picker
                (featreq-1947e574). Both arrows go through changePeriod, so
                the unsaved-edits guard asks the same question a picker change
                would — a refused step leaves the month exactly where it was. */}
            <button
              type="button"
              className="period-step"
              aria-label="Previous month"
              // Held while Remind all past due is sending (see changePeriod).
              disabled={remindAllBusy}
              onClick={() => changePeriod(shiftReviewPeriod('month', period, -1))}
            >
              <ChevronLeft size={16} />
            </button>
            <label>
              {/* `.sr-only` is not a class this app defines — the label was
                  rendering as stray visible text next to the picker. */}
              <span className="visually-hidden">Billing month</span>
              <input
                type="month"
                className="input"
                value={period}
                disabled={remindAllBusy}
                // Controlled, so a refused change simply re-renders the old
                // month back into the input — no stray value left behind.
                onChange={(event) => changePeriod(event.target.value || currentPeriod())}
              />
            </label>
            <button
              type="button"
              className="period-step"
              aria-label="Next month"
              disabled={remindAllBusy}
              onClick={() => changePeriod(shiftReviewPeriod('month', period, 1))}
            >
              <ChevronRight size={16} />
            </button>
          </div>
          <button type="button" className="primary-action" disabled={busy} onClick={generate}>
            <RefreshCw size={15} />
            {busy ? 'Working…' : 'Generate'}
          </button>
          <details className="invoice-more-tools">
            <summary>More invoice tools</summary>
            <div className="invoice-tool-groups">
              <section>
                <h3>Payment checks and export</h3>
                <p>Verify payments in progress across all months. The CSV covers {getBillingPeriodLabel(period)} only.</p>
                <button
                  type="button"
                  className="secondary-action"
                  disabled={busy}
                  title="Check every invoice with a payment going through against Stripe and record what actually settled"
                  onClick={() => void verifyAll()}
                >
                  <ShieldCheck size={15} />
                  Verify all with Stripe
                </button>
                <a
                  className="secondary-action"
                  href={`/api/invoices/export.csv?period=${encodeURIComponent(period)}`}
                >
                  <Download size={15} />
                  Download for QBO
                </a>
              </section>
              <section>
                <h3>Rebuild unsent invoices for {getBillingPeriodLabel(period)}</h3>
                <p>Rebuilding discards edits, notes and review status on unsent invoices. Sent and paid invoices stay intact.</p>
                <button
                  type="button"
                  className="secondary-action invoice-rebuild"
                  disabled={busy || toReview + reviewed === 0}
                  title={
                    toReview + reviewed === 0
                      ? 'Nothing to regenerate. No unsent invoices this month'
                      : 'Void this month’s unsent invoices and build them again from current data'
                  }
                  onClick={() => void regenerate()}
                >
                  <RotateCcw size={15} />
                  Void &amp; regenerate
                </button>
              </section>
            </div>
          </details>
        </div>
      </div>

      <div className="invoice-run-stats">
        {/* Once invoices have gone out (featreq-ea4a68cd): sent, processing, paid
            or overdue monthly invoices - never drafts, reviewed or voided. */}
        {/* While the month is loading (or failed to load) there is no honest
            figure: a dash, never $0.00 or last month's money, and no Who list. */}
        <div className="invoice-run-stat">
          <span>Month total</span>
          <strong>{ribbonReady ? currency.format(ribbon.monthTotal) : '—'}</strong>
        </div>
        <div
          className="invoice-run-stat"
          title="Excludes card fees, prepayments and credits applied. Includes services paid from credit."
        >
          <span>Service total</span>
          <strong>{ribbonReady ? currency.format(ribbon.serviceTotal) : '—'}</strong>
        </div>
        <div className="invoice-run-stat">
          <span>Reimburse total</span>
          <strong>{ribbonReady ? currency.format(ribbon.reimburseTotal) : '—'}</strong>
        </div>
        {ribbonReady && ribbon.cardFeeTotal ? (
          <div className="invoice-run-stat">
            <span>Card fees</span>
            <strong>{currency.format(ribbon.cardFeeTotal)}</strong>
          </div>
        ) : null}
        <div className="invoice-run-stat">
          <span>Clients invoiced</span>
          <strong>{ribbonReady ? ribbon.clientsInvoiced : '—'}</strong>
        </div>
        <div
          className={
            ribbonReady && ribbon.notInvoiced.length + ribbon.waiting.length > 0
              ? 'invoice-run-stat is-flagged'
              : 'invoice-run-stat'
          }
          title={notInvoicedNote}
        >
          <span>Clients not invoiced</span>
          <strong>{ribbonReady ? ribbon.notInvoiced.length + ribbon.waiting.length : '—'}</strong>
          {ribbonReady &&
          (ribbon.notInvoiced.length > 0 || ribbon.rolled.length > 0 || ribbon.waiting.length > 0) ? (
            <details className="invoice-run-stat-who">
              <summary>Who</summary>
              {ribbon.notInvoiced.length > 0 ? <p>{notInvoicedNote}</p> : null}
              <ul>
                {ribbon.notInvoiced.map((client) => (
                  <li key={client.id}>
                    {client.name}
                    {client.label ? ` · ${client.label}` : ''}
                  </li>
                ))}
                {/* Pushed to next month (featreq-40697310): not "not invoiced" -
                    the work is on the later month's invoice. Not counted above. */}
                {/* Pushed-in work for a client who can no longer be billed. */}
                {ribbon.waiting.map((client) => (
                  <li key={`waiting-${client.id}`} className="invoice-run-stat-waiting">
                    {client.name} · {client.label}
                  </li>
                ))}
                {ribbon.rolled.map((client) => (
                  <li key={`rolled-${client.id}`} className="invoice-run-stat-rolled">
                    {client.name} · {client.label}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      </div>

      {/* Search + sort over the month (featreq-a1e61913). The stat strip
          above stays whole-month; only what the tabs list is filtered. */}
      {ordered.length > 0 ? (
        <div className="invoice-run-tools">
          <ListSearch
            value={query}
            onChange={setQuery}
            placeholder="Search by client or invoice number…"
            resultCount={visible.length}
            total={ordered.length}
          />
          <label className="invoice-run-sort">
            <span>Sort</span>
            <select
              className="input"
              value={sortBy}
              onChange={(event) =>
                setSortBy(event.target.value as 'client' | 'number' | 'total')
              }
            >
              <option value="client">Client (A–Z)</option>
              <option value="number">Invoice number</option>
              <option value="total">Total (high to low)</option>
            </select>
          </label>
        </div>
      ) : null}

      {error ? (
        <p className="invoice-run-error" role="alert">
          {error}
        </p>
      ) : null}
      {note ? <p className="invoice-run-note" role="status">{note}</p> : null}

      {loading ? <p className="invoice-run-empty">Loading…</p> : null}
      {!loading && ordered.length === 0 ? (
        <p className="invoice-run-empty">
          Nothing for this month yet. Press Generate to build a draft for every client with
          something to bill.
        </p>
      ) : null}

      {ordered.length > 0 ? (
        <>
          {/* Reuses the shared tab-bar classes rather than a third copy of the
              same underline styling — see .task-area-tabs in App.css. */}
          <div className="task-area-tabs" role="tablist" aria-label="Filter invoices by status">
            {RUN_TABS.map((tab) => {
              const count = (byTab.get(tab.id) ?? []).length
              const flagged = flaggedIn(tab.id)
              const isActive = tab.id === activeTab.id
              // An empty tab stays visible and clickable — "Voided 0" is worth
              // knowing — but recedes so the eye lands on the groups with work
              // in them.
              const classes = [
                'task-area-tab',
                isActive ? 'is-active' : '',
                count === 0 ? 'is-empty' : '',
              ]
                .filter(Boolean)
                .join(' ')
              // Only the open tab's panel is in the DOM, so only the open tab
              // points at one — a dangling aria-controls is worse than none.
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`invoice-run-tab-${tab.id}`}
                  aria-controls={isActive ? `invoice-run-panel-${tab.id}` : undefined}
                  aria-selected={isActive}
                  className={classes}
                  onClick={() => selectTab(tab.id)}
                >
                  {tab.label}
                  <span className="task-area-tab-count">{count}</span>
                  {flagged > 0 ? (
                    <>
                      <span
                        className="invoice-run-tab-flag"
                        title={`${flagged} invoice${flagged === 1 ? '' : 's'} here need${
                          flagged === 1 ? 's' : ''
                        } a look`}
                        aria-hidden="true"
                      />
                      <span className="visually-hidden">
                        — {flagged} need{flagged === 1 ? 's' : ''} a look
                      </span>
                    </>
                  ) : null}
                </button>
              )
            })}
          </div>
          <div
            className="invoice-run-panel"
            role="tabpanel"
            id={`invoice-run-panel-${activeTab.id}`}
            aria-labelledby={`invoice-run-tab-${activeTab.id}`}
          >
            {/* Remind all past due / Remind all sent (featreq-3f1d63b6): on those
                tabs only, one piece of code. It asks first, listing who each
                reminder goes to and what is skipped and why, then sends them one
                at a time. The app also sends them by itself on the 15th, 20th,
                25th and last day (lib/invoice-auto-reminders.js). */}
            {activeTab.id in REMIND_ALL_TABS &&
            (activeTab.id === 'past-due' ? pastDue : sentCount) > 0 ? (
              <div className="invoice-run-remind-all-bar">
                <button
                  type="button"
                  className="secondary-action"
                  disabled={busy || remindAllBusy || remindAll !== null || openDirty}
                  title={
                    openDirty
                      ? 'Save or discard the open invoice’s edits first'
                      : REMIND_ALL_TABS[activeTab.id as RemindAllTabId].hint
                  }
                  onClick={() => startRemindAll(activeTab.id as RemindAllTabId)}
                >
                  <Mail size={15} />
                  {remindAllBusy ? 'Reminding…' : REMIND_ALL_TABS[activeTab.id as RemindAllTabId].button}
                </button>
              </div>
            ) : null}
            {remindAll && remindAll.tab === activeTab.id ? (
              <div
                className="invoice-run-remind-confirm"
                role="group"
                aria-label={REMIND_ALL_TABS[remindAll.tab].button}
              >
                {remindAll.send.length > 0 ? (
                  <>
                    <p className="invoice-run-remind-prompt">
                      Email a payment reminder, with the same pay link, for:
                    </p>
                    <ul aria-label="Will be reminded">
                      {remindAll.send.map((line) => {
                        // Each line is the recipient picker, collapsed: who it goes
                        // to now, and "Change" to untick or add one for this send.
                        const choice = remindAllChoice(line)
                        const opened = remindAllOpenLine === line.invoice.id
                        return (
                          <li key={line.invoice.id} className="recipient-picker-line">
                            {`${line.label} — ${
                              choice.total > 0 ? recipientListLabel(choice.to, choice.extra) : 'nobody ticked'
                            }${line.age ?? ''}`}{' '}
                            <button
                              type="button"
                              className="ghost-action"
                              aria-expanded={opened}
                              aria-label={`Change who ${line.invoice.number ?? line.label} goes to`}
                              disabled={remindAllBusy}
                              onClick={() => setRemindAllOpenLine(opened ? null : line.invoice.id)}
                            >
                              {opened ? 'Done' : 'Change'}
                            </button>
                            {opened ? (
                              <RecipientChoices
                                details={line.details ?? []}
                                selection={line.selection ?? { chosen: [], extras: [] }}
                                onChange={(next) => setRemindAllSelection(line.invoice.id, next)}
                                busy={remindAllBusy}
                              />
                            ) : !choice.canSend ? (
                              <p className="invoice-run-error" role="alert">
                                {PICK_ONE_ON_FILE}
                              </p>
                            ) : null}
                          </li>
                        )
                      })}
                    </ul>
                  </>
                ) : (
                  <p className="invoice-run-remind-prompt">
                    Nothing to remind: {REMIND_ALL_TABS[remindAll.tab].allSkipped} here is skipped.
                  </p>
                )}
                {remindAll.skip.length > 0 ? (
                  <>
                    <p className="invoice-run-remind-prompt">Skipped (no reminder is sent):</p>
                    <ul aria-label="Skipped">
                      {remindAll.skip.map((line) => (
                        <li key={line.invoice.id}>{`${line.label} — ${line.detail}`}</li>
                      ))}
                    </ul>
                  </>
                ) : null}
                <div className="invoice-run-remind-actions">
                  {remindAll.send.length > 0 ? (
                    <button
                      type="button"
                      className="primary-action"
                      // Every line needs someone on file ticked, as the server requires.
                      disabled={remindAllBusy || remindAll.send.some((line) => !remindAllChoice(line).canSend)}
                      title={
                        remindAll.send.some((line) => !remindAllChoice(line).canSend) ? PICK_ONE_ON_FILE : undefined
                      }
                      onClick={() => void runRemindAll()}
                    >
                      {remindAllBusy
                        ? 'Reminding…'
                        : `Send ${remindAll.send.length} reminder${remindAll.send.length === 1 ? '' : 's'}`}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="ghost-action"
                    disabled={remindAllBusy}
                    onClick={() => setRemindAll(null)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : null}
            {activeInvoices.length === 0 ? (
              <p className="invoice-run-empty">{activeTab.empty}</p>
            ) : (
              <ul className="invoice-run-list">
                {activeInvoices.map((invoice) => (
                  <InvoiceRow
                    key={invoice.id}
                    invoice={invoice}
                    clientName={clientName(invoice.clientId)}
                    isBillingMaster={isBillingMaster(invoice.clientId)}
                    sourceClientName={clientName}
                    cardEnabled={cardEnabled(invoice.clientId)}
                    optedOut={optedOut(invoice.clientId)}
                    noEmail={noEmail(invoice.clientId)}
                    creditClientName={creditClientName(invoice.clientId)}
                    keptNote={keptNote(invoice.clientId)}
                    onKeepNote={(text) => keepClientNote(invoice.clientId, text)}
                    dueOnReceipt={dueOnReceipt(invoice.clientId)}
                    today={today}
                    recipients={recipientsFor(invoice.clientId)}
                    scope={scopeDataFor(invoice)}
                    // A retainer invoice is not itself a thing you credit —
                    // offering to give it back on itself would be circular.
                    retainer={
                      invoice.kind === 'retainer'
                        ? null
                        : (retainers.find((held) => held.clientId === invoice.clientId) ?? null)
                    }
                    review={reviews[invoice.id] ?? null}
                    autopayAttempt={autopay.byInvoice[invoice.id] ?? null}
                    chargingEnabled={autopay.chargingEnabled}
                    onAutopayChanged={() => void autopay.reload()}
                    // Either she asked for this one, or the run is still
                    // waiting on the rating the server owes it.
                    rating={
                      ratingId === invoice.id ||
                      (pollingRatings &&
                        invoice.kind !== 'retainer' &&
                        !reviews[invoice.id])
                    }
                    onRate={() => rate(invoice.id)}
                    onAnswer={(body) => answerQuestion(invoice.id, body)}
                    open={openId === invoice.id}
                    busy={busy}
                    onToggle={() => setOpenId(openId === invoice.id ? null : invoice.id)}
                    onPatch={(body) => patch(invoice.id, body)}
                    onInvoiceChanged={mergeInvoice}
                    onInvoiceMoved={reloadMonth}
                    onRefusal={(message) =>
                      setError(`${invoice.number ?? clientName(invoice.clientId)}: ${message}`)
                    }
                    onNotice={setNote}
                    onPrint={() => onPrint(invoice)}
                    onDirtyChange={setOpenDirty}
                    reminderUnrecorded={unrecordedReminders.has(invoice.id)}
                    onReminderUnrecorded={() => markReminderUnrecorded(invoice.id)}
                    remindHeld={
                      remindAllBusy
                        ? 'Reminders are being sent'
                        : openDirty
                          ? 'Save or discard the open invoice’s edits first'
                          : null
                    }
                  />
                ))}
              </ul>
            )}
          </div>
        </>
      ) : null}
    </div>
  )
}

function InvoiceRow({
  invoice,
  clientName,
  dueOnReceipt,
  today,
  isBillingMaster,
  sourceClientName,
  cardEnabled,
  optedOut,
  noEmail,
  creditClientName,
  keptNote,
  onKeepNote,
  recipients,
  scope,
  retainer,
  review,
  autopayAttempt,
  chargingEnabled,
  onAutopayChanged,
  rating,
  onRate,
  onAnswer,
  open,
  busy,
  onToggle,
  onPatch,
  onPrint,
  onInvoiceChanged,
  onInvoiceMoved,
  onRefusal,
  onNotice,
  onDirtyChange,
  reminderUnrecorded,
  onReminderUnrecorded,
  remindHeld,
}: {
  invoice: PersistedInvoice
  clientName: string
  /** Why the row's Send reminder is held right now (a Remind all is sending, an editor has unsaved edits), or null. */
  remindHeld: string | null
  /** A reminder for this invoice left this session but could not be logged. */
  reminderUnrecorded: boolean
  /** The reminder the editor sent left, but its log write failed (`logged: false`). */
  onReminderUnrecorded: () => void
  /** The latest automatic-payment attempt on this invoice, if there was one. */
  autopayAttempt: AutopayAttemptSummary | null
  /** Automatic charging is switched on, so "Charge again" is offered. */
  chargingEnabled: boolean
  /** An autopay action landed: look at the attempts again. */
  onAutopayChanged: () => void
  /** The client's own invoice says "due on receipt", so the date here is ours. */
  dueOnReceipt: boolean
  /** The run's one "today" (YYYY-MM-DD), so every row measures late the same way. */
  today: string
  /** This invoice's client is a billing master — its editor groups by company. */
  isBillingMaster: boolean
  /** A line's `sourceClientId` to that company's name, for the group headings. */
  sourceClientName: (clientId: string) => string
  /** This client is offered a card option, so its invoices go out with two ways to pay. */
  cardEnabled: boolean
  /** This client is billed outside the app — nothing here may be sent or paid. */
  optedOut: boolean
  /** This client's invoices are generated here but never emailed. */
  noEmail: boolean
  /** The client a credit from this invoice's double payment goes to (its master when it is a billing sub). */
  creditClientName: string
  /** The note this client keeps for every future invoice, or null. */
  keptNote: string | null
  /** Keep the editor's note for this client's future invoices. Rejects on refusal. */
  onKeepNote: (note: string) => Promise<void>
  /** Every address this invoice would be emailed to, resolved before any click. */
  recipients: ResolvedInvoiceRecipients
  /** The hours behind this invoice, for the panel beside it. */
  scope: ScopePanelData
  /** A paid retainer of this client's that has not been given back yet, if any. */
  retainer: PersistedInvoice | null
  /** The AI's current read on this draft, if it has been rated. Advisory only. */
  review: InvoiceAiReview | null
  /** A re-rate of THIS invoice is in the air. */
  rating: boolean
  onRate: () => Promise<AiResult>
  onAnswer: (body: {
    questionId: string
    answer?: string
    skipped?: boolean
  }) => Promise<AiResult>
  open: boolean
  busy: boolean
  onToggle: () => void
  onPatch: (body: Parameters<typeof updateInvoiceRequest>[1]) => Promise<PatchResult>
  onPrint: () => void
  /** Push a server-returned invoice back into the list (the payment link's new session id). */
  onInvoiceChanged: (invoice: PersistedInvoice) => void
  /** The invoice moved under a request (a void landed mid-send): re-read the month. */
  onInvoiceMoved: () => Promise<void>
  /** A refusal whose editor was gone when it arrived: the run's banner says it. */
  onRefusal: (message: string) => void
  /** Say what a push to next month (or its undo) did, in the run's note line. */
  onNotice?: (message: string) => void
  /** Tell the run whether this row's open editor has unsaved edits. */
  onDirtyChange: (dirty: boolean) => void
}) {
  const isVoid = invoice.status === 'void'
  const flagged = invoice.scopeFlags.length > 0
  const adjustment = invoice.lineItems.find((line) => line.kind === 'adjustment')
  const paymentFailure = unresolvedPaymentFailure(invoice)
  const autopayBadge = autopayAttemptBadge(autopayAttempt)
  // The moment the row first rendered, for "has this attempt sat unanswered?".
  const [renderedAt] = useState(() => Date.now())
  const [checkBusy, setCheckBusy] = useState(false)
  const [checkMessage, setCheckMessage] = useState<string | null>(null)
  // What "Apply as credit" did. Held here, not in the editor: the editor remounts
  // when the invoice comes back changed, and the note has to outlive that.
  const [creditNote, setCreditNote] = useState<string | null>(null)
  const checkWithStripe = async () => {
    setCheckBusy(true)
    setCheckMessage(null)
    try {
      const result = await checkAutopayAttemptRequest(invoice.id)
      if (result.invoice) onInvoiceChanged(result.invoice)
      setCheckMessage(result.message)
    } catch (err) {
      setCheckMessage(err instanceof Error ? err.message : 'Could not check with Stripe.')
    } finally {
      setCheckBusy(false)
      onAutopayChanged()
    }
  }
  const [chargeAgainBusy, setChargeAgainBusy] = useState(false)
  const [chargeAgainError, setChargeAgainError] = useState<string | null>(null)
  const chargeAgain = async () => {
    setChargeAgainBusy(true)
    setChargeAgainError(null)
    try {
      onInvoiceChanged(await chargeAutopayAgainRequest(invoice.id))
      onAutopayChanged()
    } catch (err) {
      // The server's sentence (it refused, or Stripe did), never a stack trace.
      setChargeAgainError(err instanceof Error ? err.message : 'Could not charge again.')
      onAutopayChanged()
    } finally {
      setChargeAgainBusy(false)
    }
  }
  // A payment that arrived for a different amount than the total, not yet marked
  // handled. Counts as "needs a look" even on a paid row.
  const amountMismatch = unhandledAmountMismatch(invoice)
  // The newest payment reminder that actually left, for "Last reminded <date>".
  const lastReminder = latestInvoiceReminder(invoice.emailLog)
  // The row's own Send reminder (Sent and Past due rows): the same rule, confirm
  // and request as the editor's button, so nobody has to open the invoice.
  const rowReminderCode = reminderBlock(invoice, { optedOut, noEmail, autopayAttempt })
  const rowReminder = useReminderSend({
    invoice,
    onInvoiceChanged,
    onInvoiceMoved,
    onReminderUnrecorded,
    onError: onRefusal,
  })
  // Opening the row hides this confirm (the editor has its own), so it is also
  // put away: otherwise it would come back armed when the row is closed again.
  // Adjusted while rendering, the way React asks for state that follows a prop.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) rowReminder.setReminding(false)
  }
  // Computed once here and handed to the editor, so the row's flag and the
  // notice inside it can never disagree about how late this invoice is.
  const pastDue = pastDueInvoice(invoice, today)
  const clearingSince =
    invoice.status === 'processing' ? bankClearingSince(invoice, autopayAttempt) : null
  const clearingDate = clearingSince ? formatSentOn(clearingSince) : ''
  const clearingLine =
    invoice.status !== 'processing'
      ? null
      : clearingDate
        ? `Bank payment clearing since ${clearingDate}`
        : 'Bank payment clearing'

  const rowClass = [
    'invoice-run-row',
    (flagged || amountMismatch) && !isVoid ? 'is-flagged' : '',
    isVoid ? 'is-void' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <li className={rowClass}>
      <button type="button" className="invoice-run-summary" onClick={onToggle}>
        <span className="invoice-run-main">
          {/* Name and number share a line: a 40-row tab scans far better when
              each invoice is two lines rather than three. */}
          <span className="invoice-run-title">
            <span className="invoice-run-client">{clientName}</span>
            <span className="invoice-run-number">{invoice.number ?? '—'}</span>
            {/* A retainer sits in the month it was issued in, beside that
                client's real invoice for the same month. Without this tag the
                two read as a duplicate. */}
            {invoice.kind === 'retainer' ? (
              <span className="invoice-run-kind-tag">Retainer</span>
            ) : null}
          </span>
          <span className="invoice-run-meta">
            {/* What the client will SEE — an ad hoc line she left off, or a $0
                monthly service line or an hours row with no hours, is on the
                draft but not on their invoice, and counting it here would make
                the row promise a line that never prints. */}
            {withoutEmptyLines(renderedInvoiceLines(invoice.lineItems)).length} line
            {withoutEmptyLines(renderedInvoiceLines(invoice.lineItems)).length === 1
              ? ''
              : 's'}{' '}
            ·{' '}
            <span
              title={
                dueOnReceipt
                  ? 'Internal follow-up date; the client’s invoice says due on receipt'
                  : undefined
              }
            >
              {formatDue(invoice.dueDate, dueOnReceipt)}
            </span>
            {adjustment
              ? ` · carries ${currency.format(adjustment.amount)} from last month`
              : ''}
            {/* So she can tell at a glance which invoices went out with two ways
                to pay, without opening each one. */}
            {cardEnabled && !isVoid ? ' · card enabled' : ''}
            {/* How many people this would email, before she opens anything. A
                client with two contact addresses and one with a single address
                used to look identical from here. */}
            {!isVoid && !noEmail && recipients.to.length > 0
              ? ` · ${recipientCountLabel(recipients.to.length)}`
              : ''}
            {/* A never-email client has no recipients to count. The row says why,
                in the place the count would have been. */}
            {!isVoid && noEmail ? ` · ${NOT_EMAILED_NOTE}` : ''}
            {/* The newest payment reminder that left (featreq-3f1d63b6), so the
                chase list says who has already been nudged and when. */}
            {!isVoid && lastReminder
              ? ` · Last reminded ${formatSentOn(lastReminder.at)}${lastReminder.auto ? ' (automatic)' : ''}`
              : ''}
            {/* A reminder that left but is not on the log (`logged: false`). */}
            {!isVoid && reminderUnrecorded ? ` · ${REMINDER_UNRECORDED}` : ''}
          </span>
          {/* The client tried to pay and it failed. Louder than the amber
              scope flags because it is the one row here that needs a phone
              call, not a decision — and the status pill on the right still
              says Sent, which on its own would say nothing happened. */}
          {paymentFailure ? (
            <span className="invoice-run-flags">
              <span
                className="invoice-run-flag is-bad"
                title={paymentFailure.detail || undefined}
              >
                <AlertTriangle size={13} />
                Payment failed {formatSentOn(paymentFailure.at)}
              </span>
            </span>
          ) : null}
          {/* Automatic payment (featreq-bef42b72): charged to a saved method when
              the invoice was sent. Red when the attempt failed, because that row
              needs a person; quiet otherwise, because nothing is being asked of
              her - the money is on its way. */}
          {autopayBadge && !isVoid ? (
            <span className="invoice-run-flags">
              <span
                className={`invoice-run-flag${autopayBadge === 'failed' ? ' is-bad' : ''}`}
                title={autopayAttempt?.error ?? undefined}
              >
                {autopayBadge === 'failed' ? <AlertTriangle size={13} /> : null}
                {autopayBadge === 'failed' ? 'Autopay failed' : 'Autopay'}
              </span>
            </span>
          ) : null}
          {/* The client paid, and not what the invoice says. Amber like the scope
              flags - it is a decision (bill or refund the difference), not a
              phone call - and on a Paid row too, where nothing else would say
              the bank received a different amount. Gone once she marks it handled. */}
          {amountMismatch && !isVoid ? (
            <span className="invoice-run-flags">
              <span className="invoice-run-flag" title={amountMismatchNotice(amountMismatch, paymentInProgress(invoice))}>
                <AlertTriangle size={13} />
                {amountMismatchFlagText(amountMismatch, paymentInProgress(invoice))}
              </span>
            </span>
          ) : null}
          {/* Past the firm's own thirty-day line. Red like the payment failure,
              because it is the same kind of thing — somebody has to go and ask
              a client for money — and the status pill still reads Sent. The
              hover names the line itself, since the meta row's "due Oct 15" is
              deliberately quiet about what that date is for. */}
          {pastDue ? (
            <span className="invoice-run-flags">
              <span
                className="invoice-run-flag is-bad"
                title={`Past-due line was ${formatPastDueLine(pastDue.dueDate)}`}
              >
                <AlertTriangle size={13} />
                Past due · {daysPastDueLabel(pastDue.daysPastDue)}
              </span>
            </span>
          ) : null}
          {/* Edited since it went out, so the client holds an earlier version.
              Quiet: it is a reminder with a button inside the editor, not a
              problem. Only ever on a sent invoice (the server never marks any
              other), so a paid or voided row cannot carry it. */}
          {invoice.changedSinceSent && invoice.status === 'sent' ? (
            <span className="invoice-run-flags">
              <span
                className="invoice-run-flag is-quiet"
                title="This invoice was changed after it was sent. The client has the earlier version."
              >
                Changed since sent
              </span>
            </span>
          ) : null}
          {/* Billing period: this later month's prepayment is not paid, so Send will
              ask before billing the month again. */}
          {invoice.unpaidPrepayment && (invoice.status === 'draft' || invoice.status === 'reviewed') ? (
            <span className="invoice-run-flags">
              <span className="invoice-run-flag" title={invoice.unpaidPrepayment.message}>
                <AlertTriangle size={13} />
                {invoice.unpaidPrepayment.reason === 'not_applied'
                  ? 'Prepayment not applied'
                  : invoice.unpaidPrepayment.reason === 'processing'
                    ? 'Prepayment clearing'
                    : 'Prepayment unpaid'}
              </span>
            </span>
          ) : null}
          {/* Billed outside the app. Louder than a meta note because it is the
              reason Send below is dead: this invoice exists (it predates the
              opt-out, or the setting changed under it) and must not go out. */}
          {optedOut && !isVoid ? (
            <span className="invoice-run-flags">
              <span
                className="invoice-run-flag"
                title="This client is invoiced outside the app, so nothing here is sent or paid."
              >
                <AlertTriangle size={13} />
                Opted out
              </span>
            </span>
          ) : null}
          {/* Nobody on file is a flag in its own right — it used to surface as a
              409 only after she pressed Send. */}
          {!isVoid && !noEmail && recipients.to.length === 0 ? (
            <span className="invoice-run-flags">
              <span className="invoice-run-flag">
                <AlertTriangle size={13} />
                No email on file
              </span>
            </span>
          ) : null}
          {flagged && !isVoid ? (
            <span className="invoice-run-flags">
              {invoice.scopeFlags.map((flag) => (
                <span className="invoice-run-flag" key={flag.kind + flag.label}>
                  <AlertTriangle size={13} />
                  {flag.detail || flag.label}
                </span>
              ))}
            </span>
          ) : null}
          {/* The AI's read, beside the flags it sits with — advisory, and it
              never moves this row or disables anything on it. A voided invoice
              drops it along with its scope flags: there is nothing left to
              decide about an invoice that is not going out. */}
          {!isVoid && (rating || review) ? (
            <span className="invoice-run-flags">
              <AiConfidenceBadge review={review} rating={rating} />
            </span>
          ) : null}
        </span>
        <span className="invoice-run-amount">
          <strong>{currency.format(invoice.total)}</strong>
          <span className={`invoice-status is-${invoice.status}`}>
            {/* A pushed invoice (featreq-40697310) is a void that says where its
                lines went, so it does not read as thrown away. */}
            {isVoid && invoice.rolledIntoPeriod
              ? rolledIntoLabel(invoice.rolledIntoPeriod)
              : (INVOICE_STATUS_LABELS[invoice.status] ?? invoice.status)}
          </span>
          {/* A bank payment is on its way (about 4 business days). Since when, so
              a payment that has sat here a week stands out. */}
          {clearingLine ? <span className="invoice-run-clearing">{clearingLine}</span> : null}
          {/* Paid and recorded by hand for money that arrived outside the app:
              it is already in QuickBooks, so Download for QBO skips it. */}
          {invoice.recordedOutsideApp === true ? (
            <span
              className="invoice-recorded-tag"
              title="Invoiced and paid outside the app. It is left out of Download for QBO."
            >
              Recorded outside the app
            </span>
          ) : null}
        </span>
      </button>
      {!open && invoice.status === 'reviewed' && !invoice.sentAt && !noEmail && !optedOut &&
        !scope.previewMode && recipients.reason !== MASTER_RECIPIENT_UNSET_REASON && (
          <ReviewedInvoiceSend
            invoice={invoice}
            clientName={clientName}
            recipients={recipients}
            held={busy ? 'Wait for the current action to finish' : remindHeld}
            onSent={(updated) => {
              onInvoiceChanged(updated)
              onNotice?.(`Sent ${invoice.number ?? 'invoice'} for ${clientName}.`)
              document.getElementById('invoice-run-tab-reviewed')?.focus({ preventScroll: true })
            }}
            onMoved={(err) => {
              onRefusal(err.message)
              void onInvoiceMoved()
            }}
          />
        )}
      {/* Send reminder, on the row (Sent and Past due; a Payment failed row has the
          editor's). A small button beside the amount rather than inside the
          summary button, and gone while the row is open, where the editor has its
          own. Off with the server's own reason wherever it would refuse, like the
          editor's; not offered to a never-email client. */}
      {!open &&
      !isVoid &&
      !noEmail &&
      !paymentFailure &&
      (invoice.status === 'sent' || invoice.status === 'overdue') ? (
        <div className="invoice-run-row-actions">
          <button
            type="button"
            className="ghost-action invoice-run-row-remind"
            aria-label={`Send reminder for ${invoice.number ?? clientName}`}
            disabled={
              rowReminder.remindBusy ||
              rowReminder.reminding ||
              remindHeld !== null ||
              reminderUnrecorded ||
              rowReminderCode !== null ||
              recipients.to.length === 0
            }
            title={
              remindHeld
                ? remindHeld
                : reminderUnrecorded
                  ? REMINDER_UNRECORDED
                  : rowReminderCode
                    ? REMINDER_REFUSAL_TIPS[rowReminderCode]
                    : recipients.to.length === 0
                      ? (recipients.reason ?? 'No email address on file')
                      : 'Email the client a short reminder with the same pay link'
            }
            onClick={() => rowReminder.setReminding(true)}
          >
            <Mail size={14} />
            {rowReminder.remindBusy ? 'Reminding…' : 'Send reminder'}
          </button>
        </div>
      ) : null}
      {!open && rowReminder.reminding ? (
        <ReminderConfirm
          invoice={invoice}
          details={recipients.details}
          busy={busy || remindHeld !== null}
          sending={rowReminder.remindBusy}
          onSend={(to, extra) => void rowReminder.send(to, extra)}
          onCancel={() => rowReminder.setReminding(false)}
        />
      ) : null}

      {/* An automatic payment failed. Nothing was collected. The three moves are
          named: follow up, send the invoice again (it then carries a Pay link and
          never charges), or - behind the charging switch, and only while the
          client's autopay is still on - charge the saved method once more. */}
      {autopayAttempt?.status === 'failed' && !isVoid ? (
        <div className="invoice-run-error invoice-run-autopay-failed" role="alert">
          <p>
            <strong>Automatic payment failed</strong>
            {autopayAttempt.error ? ` — ${autopayAttempt.error}` : ''}
            <br />
            The client was not charged. Follow up with them, send the invoice again (it will
            carry a Pay link), or charge their saved payment method again.
          </p>
          {chargingEnabled &&
          autopayAttemptCanBeRepeated(autopayAttempt) &&
          (invoice.status === 'sent' || invoice.status === 'overdue') ? (
            <button
              type="button"
              className="secondary-action"
              disabled={chargeAgainBusy}
              onClick={() => void chargeAgain()}
            >
              {chargeAgainBusy ? 'Charging…' : 'Charge again'}
            </button>
          ) : null}
          {chargeAgainError ? <p role="alert">{chargeAgainError}</p> : null}
        </div>
      ) : null}

      {/* An automatic payment that never got an answer: the charge may or may not
          have reached Stripe. Until somebody asks Stripe, nothing can be voided,
          paid by link or charged again - this is how it gets resolved. */}
      {autopayAttemptIsUnconfirmed(autopayAttempt, renderedAt) && !isVoid ? (
        <div className="invoice-run-error invoice-run-autopay-unconfirmed" role="alert">
          <p>
            <strong>Automatic payment not confirmed</strong>
            {autopayAttempt?.error ? ` — ${autopayAttempt.error}` : ''}
            <br />
            We could not confirm whether the client was charged. Check with Stripe before doing
            anything else with this invoice.
          </p>
          <button
            type="button"
            className="secondary-action"
            disabled={checkBusy}
            onClick={() => void checkWithStripe()}
          >
            {checkBusy ? 'Checking…' : 'Check with Stripe'}
          </button>
          {checkMessage ? <p role="status">{checkMessage}</p> : null}
        </div>
      ) : null}

      {creditNote ? (
        <p className="invoice-run-credit-note" role="status">
          {creditNote}
        </p>
      ) : null}

      {/* Keyed on updatedAt so a fresh server version REMOUNTS the editor
          rather than syncing props into state inside an effect. */}
      {open ? (
        <InvoiceEditor
          key={invoice.updatedAt ?? invoice.id}
          invoice={invoice}
          clientName={clientName}
          pastDue={pastDue}
          isBillingMaster={isBillingMaster}
          sourceClientName={sourceClientName}
          optedOut={optedOut}
          noEmail={noEmail}
          autopayAttempt={autopayAttempt}
          creditClientName={creditClientName}
          onCreditApplied={setCreditNote}
          keptNote={keptNote}
          onKeepNote={onKeepNote}
          recipients={recipients}
          scope={scope}
          retainer={retainer}
          review={review}
          rating={rating}
          onRate={onRate}
          onAnswer={onAnswer}
          busy={busy}
          onPatch={onPatch}
          onPrint={onPrint}
          onInvoiceChanged={onInvoiceChanged}
          onInvoiceMoved={onInvoiceMoved}
          onRefusal={onRefusal}
          onNotice={onNotice}
          onDirtyChange={onDirtyChange}
          reminderUnrecorded={reminderUnrecorded}
          onReminderUnrecorded={onReminderUnrecorded}
        />
      ) : null}
    </li>
  )
}

/**
 * One editable line. Shared by the scoped block and the ad hoc block so the two
 * cannot drift into different-looking rows; the only difference is the ad hoc
 * one carries the three-way decision beneath its description.
 */
function InvoiceLineRow({
  line,
  index,
  onChange,
  onRemove,
  onModeChange,
  coverage,
  creditEdit,
  locked = false,
  busy = false,
  blank,
}: {
  line: PersistedInvoiceLine
  creditEdit?: { value: string; error: string; disabled: boolean; change: (value: string) => void }
  /** Position in the SAVED array — every edit addresses a line by this. */
  index: number
  /**
   * Set for a role row that is NOT in `lines` yet — the empty row each role
   * heading offers. `line` is then a stand-in, `onChange` turns it into a real
   * line on the first keystroke, and it has no Remove button (there is nothing
   * to remove). The row's own aria-labels name the role, so they never answer
   * to the labels a stored line's inputs carry.
   */
  blank?: { title: string }
  onChange: (index: number, patch: Partial<PersistedInvoiceLine>) => void
  onRemove: (index: number) => void
  /** Passed for ad hoc lines only; its absence is what makes a row scoped. */
  onModeChange?: (index: number, mode: AdhocMode) => void
  /**
   * Passed for a recurring line that carries a covered window. `confirm` is the
   * proposal she must answer before the invoice can be reviewed; `change` is a
   * settled window she may move, collapsed until she asks.
   */
  coverage?: {
    mode: 'confirm' | 'change'
    start: string
    end: string
    busy: boolean
    /**
     * ANY dates save on this invoice is in flight (not just this line's). Every
     * date box and every coverage button waits, so a second save cannot start
     * before the first answers and nothing is typed into a box about to be
     * discarded. `busy` stays the label for the one line being saved.
     */
    frozen: boolean
    /** `change` only: the From / To boxes are showing. */
    open: boolean
    /**
     * Why the button is dead, said in words as well as on hover: previewing as
     * someone (`change` only), or her other edits are unsaved (both modes).
     */
    disabledTitle?: string
    /**
     * `change` only: a later month is already billed for this expense, so the
     * server would refuse to move these dates. Offered as a sentence, not a
     * control that can only fail.
     */
    settledByLater?: boolean
    onEdit: (range: { start: string; end: string }) => void
    onConfirm: () => void
    onOpen: () => void
    onCancel: () => void
  }
  /** The invoice has been paid: every field here is a record, not a draft. */
  locked?: boolean
  /**
   * A request that remounts the editor is in flight (saving covered dates), so
   * nothing typed here would survive it. The fields go read-only and Remove is
   * DISABLED but stays where it is — `locked` hides it, and hiding it for a
   * moment made every row's button blink away and back.
   */
  busy?: boolean
}) {
  const creditLabelId = useId()
  const mode = normalizeAdhocMode(line.adhocMode)
  // What the hours and rate boxes SHOW while she types (null: show the line's own
  // value). Kept apart from the line so a cleared box can read empty without the
  // line taking a value for it.
  const [hoursDraft, setHoursDraft] = useState<string | null>(null)
  const [rateDraft, setRateDraft] = useState<string | null>(null)
  // The same two boxes for the question she must answer and the change she may
  // make, so the two cannot drift apart.
  const coverageBoxes = coverage ? (
    <>
      <label>
        <span>From</span>
        <input
          className="compact-input"
          type="date"
          value={coverage.start}
          aria-label="Covered period start"
          readOnly={coverage.frozen}
          onChange={(event) => coverage.onEdit({ start: event.target.value, end: coverage.end })}
        />
      </label>
      <label>
        <span>To</span>
        <input
          className="compact-input"
          type="date"
          value={coverage.end}
          aria-label="Covered period end"
          readOnly={coverage.frozen}
          onChange={(event) => coverage.onEdit({ start: coverage.start, end: event.target.value })}
        />
      </label>
    </>
  ) : null
  const coverageMoved =
    coverage !== undefined &&
    (coverage.start !== (line.coverageStart ?? '') || coverage.end !== (line.coverageEnd ?? ''))
  return (
    <tr className={coverage?.mode === 'confirm' ? 'invoice-run-line-unconfirmed' : undefined}>
      <td>
        <input
          className="input"
          value={line.label}
          placeholder={line.kind === 'reimbursement' ? 'Reimbursement description' : undefined}
          aria-label={blank ? `Description of new ${blank.title} row` : 'Line description'}
          readOnly={locked || busy}
          onChange={(event) => onChange(index, { label: event.target.value })}
        />
        <input
          className="input invoice-run-detail"
          value={line.detail}
          aria-label={blank ? `Detail of new ${blank.title} row` : 'Line detail'}
          placeholder="Detail (optional)"
          readOnly={locked || busy}
          onChange={(event) => onChange(index, { detail: event.target.value })}
        />
        {/* THE ASK. A skipped cycle or a resumed pause means the app worked out
            a window but will not bill it unchecked — she confirms or corrects
            it here, and the invoice cannot be marked reviewed until she has.
            Confirming also moves the ledger, so the NEXT cycle steps from what
            she approved rather than from what was proposed. */}
        {coverage?.mode === 'confirm' ? (
          <div className="invoice-run-coverage" role="group" aria-label="Confirm the covered dates">
            <p className="invoice-run-coverage-prompt">
              <AlertTriangle size={13} />
              Confirm the covered dates
            </p>
            <p className="invoice-run-coverage-why">
              {coverageConfirmationPrompt(line.coverageReason)}
            </p>
            <div className="invoice-run-coverage-row">
              {coverageBoxes}
              <button
                type="button"
                className="secondary-action"
                disabled={
                  coverage.frozen ||
                  Boolean(coverage.disabledTitle) ||
                  !coverage.start ||
                  !coverage.end
                }
                title={coverage.disabledTitle}
                onClick={coverage.onConfirm}
              >
                {coverage.busy ? 'Confirming…' : 'Confirm dates'}
              </button>
            </div>
            {/* Confirming reloads this invoice from the server, which would
                throw away her unsaved edits, so it waits for them. Said in
                words, as the quiet control does. */}
            {coverage.disabledTitle ? (
              <p className="invoice-run-coverage-why">{coverage.disabledTitle}</p>
            ) : null}
          </div>
        ) : null}
        {/* THE QUIET VERSION. A window nobody flagged can still be wrong — the
            first invoice for an expense carries the dates typed at setup, and
            by the time she sees them the ledger already holds that month, so
            editing the expense changes nothing. Collapsed, because most of the
            time the dates are right and this must not read as a question. It
            never gates Mark reviewed: that reads the flag, and there is none. */}
        {coverage?.mode === 'change' && coverage.settledByLater ? (
          <p className="invoice-run-coverage-why">
            Dates are set by a later invoice — change them there.
          </p>
        ) : coverage?.mode === 'change' ? (
          coverage.open ? (
            <div
              className="invoice-run-coverage invoice-run-coverage-quiet"
              role="group"
              aria-label="Change the covered dates"
            >
              <p className="invoice-run-coverage-why">Next month continues from the end date.</p>
              <div className="invoice-run-coverage-row">
                {coverageBoxes}
                <button
                  type="button"
                  className="secondary-action"
                  disabled={
                    coverage.frozen ||
                    Boolean(coverage.disabledTitle) ||
                    !coverage.start ||
                    !coverage.end ||
                    coverage.end <= coverage.start ||
                    !coverageMoved
                  }
                  title={coverage.disabledTitle}
                  onClick={coverage.onConfirm}
                >
                  {coverage.busy ? 'Saving…' : 'Save dates'}
                </button>
                <button
                  type="button"
                  className="link-button"
                  disabled={coverage.frozen}
                  onClick={coverage.onCancel}
                >
                  Cancel
                </button>
              </div>
              {/* Said in words as well as on hover: a greyed-out Save dates
                  with no reason beside it just looks broken. */}
              {coverage.disabledTitle ? (
                <p className="invoice-run-coverage-why">{coverage.disabledTitle}</p>
              ) : null}
            </div>
          ) : (
            <button
              type="button"
              className="link-button invoice-run-coverage-change"
              disabled={coverage.frozen || Boolean(coverage.disabledTitle)}
              title={coverage.disabledTitle}
              onClick={coverage.onOpen}
            >
              Change covered dates
            </button>
          )
        ) : null}
        {/* HER CONTROL (featreq-cfb1536a, answer revised in person): the
            hours are their own field, and the amount follows. Type 1.4 over a
            1.31 and the line bills 1.4 × the rate — "the amount just auto
            calculates". The detail text is rewritten with it so the printed
            document says the same hours she typed, and the server re-derives
            the amount from these fields again on save. Only lines the
            generator stamped with hours+rate get this; legacy lines keep
            their editable amount.

            THE RATE IS HERS TOO (the owner's ask: a client whose rate is $90 an
            hour came over at $125 and the line had to be deleted and re-added).
            Typing one sets `rateManual`, which is what makes it stick: a re-tag
            keeps a line she priced by hand rather than re-pricing it, and the AI
            check reads it as a decision rather than an arithmetic slip. The
            amount and the detail follow, the same way they follow the hours. */}
        {line.kind === 'hourly' &&
        typeof line.hours === 'number' &&
        typeof line.rate === 'number' ? (
          <div className="invoice-run-hours-row">
            <label>
              <span>Hours</span>
              <input
                className="compact-input"
                type="number"
                step="0.01"
                min="0"
                value={hoursDraft ?? (blank ? '' : line.hours)}
                aria-label={blank ? `Hours for ${blank.title}` : 'Billed hours'}
                readOnly={locked || busy}
                onBlur={() => setHoursDraft(null)}
                onChange={(event) => {
                  const raw = event.target.value
                  // A HALF-TYPED number ("1." in a browser that reports it as an
                  // empty value with `badInput` set) is neither empty nor 0: the
                  // line keeps its last hours, and the box keeps what she typed.
                  if (event.target.validity?.badInput) {
                    setHoursDraft('')
                    return
                  }
                  const typed = Number(raw)
                  // Over the cap (a typo like an extra zero; the sanitizer would
                  // refuse it): nothing changes and the box snaps back, the way
                  // the rate box does.
                  if (Number.isFinite(typed) && typed > MAX_LINE_HOURS) {
                    setHoursDraft(null)
                    return
                  }
                  const valid = raw !== '' && Number.isFinite(typed) && typed >= 0
                  // What is on screen while she types is what she typed: a box
                  // forced back to "0" the moment it is cleared turned the next
                  // digit into "05". A value it cannot take snaps back.
                  setHoursDraft(raw === '' || valid ? raw : null)
                  const hours = valid ? typed : 0
                  const rate = line.rate as number
                  onChange(index, {
                    hours,
                    amount: Math.round(hours * rate * 100) / 100,
                    detail: hourlyLineDetail(hours, rate),
                  })
                }}
              />
            </label>
            <label>
              <span>Rate</span>
              <input
                className="compact-input"
                type="number"
                step="0.01"
                min="0"
                max={MAX_HOURLY_RATE}
                value={rateDraft ?? line.rate}
                aria-label={blank ? `Rate for ${blank.title}` : 'Hourly rate'}
                readOnly={locked || busy}
                onBlur={() => setRateDraft(null)}
                onChange={(event) => {
                  const raw = event.target.value
                  // An EMPTY box is not a rate: while she clears it to retype, the
                  // line keeps its last rate and amount, and it is not marked hers.
                  // A half-typed "90." (`badInput`, which some browsers report as
                  // an empty value) is the same: the last rate stays.
                  if (raw === '' || event.target.validity?.badInput) {
                    setRateDraft('')
                    return
                  }
                  const typed = Number(raw)
                  // Negative, not a number, or over the cap (a typo like an extra
                  // zero; the server refuses it the way it refuses over-cap
                  // hours): nothing changes and the box snaps back.
                  if (!Number.isFinite(typed) || typed < 0 || typed > MAX_HOURLY_RATE) {
                    setRateDraft(null)
                    return
                  }
                  setRateDraft(raw)
                  // Whole cents, the way the server stores it, so the detail the
                  // client reads and the rate that is saved are the same number.
                  const rate = Math.round(typed * 100) / 100
                  const hours = line.hours as number
                  onChange(index, {
                    rate,
                    rateManual: true,
                    amount: Math.round(hours * rate * 100) / 100,
                    detail: hourlyLineDetail(hours, rate),
                  })
                }}
              />
              <span>/hr</span>
            </label>
          </div>
        ) : null}
        {onModeChange ? (
          <div className="invoice-run-adhoc-choice">
            <label>
              <span className="visually-hidden">What to do with this ad hoc work</span>
              <select
                className="compact-input"
                value={mode}
                disabled={locked || busy}
                onChange={(event) => onModeChange(index, event.target.value as AdhocMode)}
              >
                {ADHOC_CHOICES.map((choice) => (
                  <option key={choice.value} value={choice.value}>
                    {choice.label}
                  </option>
                ))}
              </select>
            </label>
            {/* What she is giving away. The amount box reads $0.00 for both
                non-billed choices, so without this the only way to see the
                figure would be to switch back and look. */}
            {mode !== 'billed' ? (
              <span className="invoice-run-adhoc-reserve">
                would be {currency.format(Number(line.adhocAmount) || 0)}
              </span>
            ) : null}
          </div>
        ) : null}
      </td>
      <td className="invoice-run-amount-cell">
        {/* A line that is not being charged has no amount to type: it reads
            $0.00, which is what the client's invoice will say. What it WOULD
            have charged is shown beside the choice above.

            A retainer credit's amount is not hers to type either, for a
            different reason: the server sizes it from the retainer and the rest
            of the invoice, and rewrites whatever it is sent. An editable box
            there would accept a number and then silently replace it on save.
            The label stays hers. */}
        {creditEdit ? (
          <label className="field">
            <span id={creditLabelId}>Credit to apply ($)</span>
            <input className="input" type="text" inputMode="decimal" value={creditEdit.value}
              disabled={locked || busy || creditEdit.disabled} onChange={(event) => creditEdit.change(event.target.value)}
              aria-labelledby={creditLabelId} aria-invalid={Boolean(creditEdit.error)} aria-describedby={creditEdit.error ? `${creditLabelId}-error` : undefined} />
            {creditEdit.error && <span id={`${creditLabelId}-error`}>{creditEdit.error}</span>}
          </label>
        ) : <input
          className="input"
          type="number"
          step="0.01"
          value={line.amount}
          aria-label={blank ? `Amount for new ${blank.title} row` : 'Amount'}
          readOnly={
            locked ||
            busy ||
            (Boolean(onModeChange) && mode !== 'billed') ||
            line.kind === 'retainer_credit' ||
            // A credit on account is sized by the server from the ledger, so the
            // box would accept a number and have it replaced on the next save.
            line.kind === 'account_credit' ||
            // Derived from the hours field beside it — typing here would be
            // overwritten by hours × rate on the next save anyway, so the box
            // says so by not accepting the keystrokes.
            (line.kind === 'hourly' &&
              typeof line.hours === 'number' &&
              typeof line.rate === 'number')
          }
          onChange={(event) => onChange(index, { amount: Number(event.target.value) })}
        />}
      </td>
      <td>
        {/* Not merely disabled: there is no version of this invoice in which a
            line comes off, so a greyed-out control would be a door that never
            unlocks. */}
        {locked || blank ? null : (
          <button
            type="button"
            className="icon-button"
            aria-label={`Remove ${line.label || 'line'}`}
            disabled={busy}
            onClick={() => onRemove(index)}
          >
            <Trash2 size={15} />
          </button>
        )}
      </td>
    </tr>
  )
}

/**
 * The per-invoice editor. Lines are edited locally and saved in one go, so a
 * half-typed amount never round-trips as a charge; the server recomputes the
 * totals from whatever it is sent.
 */
function InvoiceEditor({
  invoice,
  clientName,
  pastDue,
  isBillingMaster,
  sourceClientName,
  optedOut,
  noEmail,
  autopayAttempt,
  creditClientName,
  onCreditApplied,
  keptNote,
  onKeepNote,
  recipients,
  scope,
  retainer,
  review,
  rating,
  onRate,
  onAnswer,
  busy,
  onPatch,
  onPrint,
  onInvoiceChanged,
  onInvoiceMoved,
  onRefusal,
  onNotice,
  onDirtyChange,
  reminderUnrecorded,
  onReminderUnrecorded,
}: {
  invoice: PersistedInvoice
  clientName: string
  /** Say what a push to next month (or its undo) did, in the run's note line. */
  onNotice?: (message: string) => void
  /** A reminder left this session but is not on the log: Send reminder stays off. */
  reminderUnrecorded: boolean
  /** Tell the run a reminder left without its log entry (`logged: false`). */
  onReminderUnrecorded: () => void
  /** How far past the firm's line this invoice is, if it is. Computed by the row. */
  pastDue: PastDueInvoice | null
  /** This invoice's client is a billing master — group the lines by company. */
  isBillingMaster: boolean
  /** A line's `sourceClientId` to that company's name, for the group headings. */
  sourceClientName: (clientId: string) => string
  /** This client is billed outside the app — Send and the pay link are refused. */
  optedOut: boolean
  /**
   * This client's invoices are generated here but never emailed: the editor
   * offers no Send, Send again or payment link, and Mark reviewed (which the
   * server turns into "reviewed AND sent") is the last step.
   */
  noEmail: boolean
  /** The latest automatic-payment attempt: one that is collecting turns Send reminder off. */
  autopayAttempt: AutopayAttemptSummary | null
  /** The client a double payment's credit goes to (the master when this is a billing sub). */
  creditClientName: string
  /** "Apply as credit" landed: the row keeps the note, because this editor is about to reload. */
  onCreditApplied: (note: string) => void
  /** The note this client keeps for every future invoice, or null. */
  keptNote: string | null
  /** Keep the note for this client's future invoices. Rejects with the refusal. */
  onKeepNote: (note: string) => Promise<void>
  /** Who this would go to, resolved by the same code the send endpoint uses. */
  recipients: ResolvedInvoiceRecipients
  /** The hours behind this invoice, for the panel beside the lines. */
  scope: ScopePanelData
  /** A paid retainer of this client's with nothing spent against it yet. */
  retainer: PersistedInvoice | null
  /** The AI's current read on this draft, if it has one. */
  review: InvoiceAiReview | null
  /** A re-rate of this invoice is in the air. */
  rating: boolean
  onRate: () => Promise<AiResult>
  onAnswer: (body: {
    questionId: string
    answer?: string
    skipped?: boolean
  }) => Promise<AiResult>
  busy: boolean
  onPatch: (body: Parameters<typeof updateInvoiceRequest>[1]) => Promise<PatchResult>
  onPrint: () => void
  /** Push a server-returned invoice back into the list — creating a payment
   *  link marks it sent, and the row must show that immediately. */
  onInvoiceChanged: (invoice: PersistedInvoice) => void
  /** The invoice moved under a request (a void landed mid-send): re-read the month. */
  onInvoiceMoved: () => Promise<void>
  /** Say a refusal in the run's banner. Used only when this editor is gone by
   *  the time the answer arrives, so it still has somewhere to be read. */
  onRefusal: (message: string) => void
  /** Report unsaved edits upward so switching tabs can warn before this
   *  editor is unmounted out from under them. */
  onDirtyChange: (dirty: boolean) => void
}) {
  const [lines, setLines] = useState<PersistedInvoiceLine[]>(invoice.lineItems)
  const [creditInput, setCreditInput] = useState<string | null>(null)
  const [accountBusy, setAccountBusy] = useState(false)
  const [blurb, setBlurb] = useState(invoice.blurb)
  // Whether the note stays on this invoice alone (the default) or is ALSO kept
  // as the client's note for every future invoice. Per editor, never remembered:
  // a note that quietly became permanent because of last month's click would be
  // the exact surprise this choice exists to prevent.
  const [noteScope, setNoteScope] = useState<'invoice' | 'keep'>('invoice')
  const [saved, setSaved] = useState(false)
  const [paymentLink, setPaymentLink] = useState<string | null>(null)
  // The preview dialog: what the client receives, built by the server.
  const [previewOpen, setPreviewOpen] = useState(false)
  const [payBusy, setPayBusy] = useState(false)
  const [payError, setPayError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [sendBusy, setSendBusy] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  // The send guard's question (billing period): this later month's prepayment is not
  // paid, so sending would bill the month again. Held with the addresses of the send
  // it interrupted so "Send anyway" repeats exactly that send.
  // `review` marks the question put by Mark reviewed on a never-email client (which stamps
  // the invoice sent): its override repeats the review, not a send.
  const [prepaymentAsk, setPrepaymentAsk] = useState<{
    message: string
    to?: string[]
    extra?: string[]
    canOverride: boolean
    review?: boolean
  } | null>(null)
  // The recipient picker, open before every send — see `startSend`.
  const [picking, setPicking] = useState(false)
  // Why the last save's retainer credit was refused. Kept here rather than on
  // the run, because it is about the lines on this screen and it arrives with
  // the credit line being removed from them.
  const [retainerError, setRetainerError] = useState<string | null>(null)
  // Push to next month (featreq-40697310): the confirm sheet, and a push or undo
  // in the air.
  const [rollConfirm, setRollConfirm] = useState(false)
  const [undoConfirm, setUndoConfirm] = useState(false)
  const [rollBusy, setRollBusy] = useState(false)
  const rollTarget = rollNextPeriod(invoice.period)
  const rollTargetLabel = rollTarget ? getBillingPeriodLabel(rollTarget) : 'next month'
  // The month list's own answer (derived by the server from the rules it
  // enforces). Absent on an invoice handed back by a save: then the button is
  // offered and the server decides.
  const rollBlocked =
    invoice.rollForward && !invoice.rollForward.allowed
      ? (invoice.rollForward.reason ?? 'This invoice cannot be pushed to next month.')
      : null

  // Whether this editor is still on screen. A refusal that arrives after she
  // collapsed the row, opened another invoice or switched tab has no slot to
  // appear in, and the run's banner no longer says it for us (see `patch`).
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])
  // The slot sits above the footer buttons, so on a long invoice a message put
  // there can be off screen when a button is pressed. Every message the slot
  // RECEIVES brings it into view; `errorTick` is bumped per message so the same
  // sentence from a NEW refusal scrolls again, which the string alone would not.
  // `nearest` moves nothing when it is already visible.
  const [errorTick, setErrorTick] = useState(0)
  const errorSlotRef = useRef<HTMLParagraphElement | null>(null)
  const showError = (message: string) => {
    setRetainerError(message)
    setErrorTick((tick) => tick + 1)
  }
  useEffect(() => {
    if (errorTick === 0) return
    errorSlotRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  }, [errorTick])
  // `slot` is where the message shows while this editor is on screen — the
  // shared error slot unless the action has its own (payment link, send, dates).
  const sayRefusal = (message: string, slot: (message: string) => void = showError) => {
    if (mountedRef.current) slot(message)
    else onRefusal(message)
  }
  // Whether this editor held unsaved edits, as of its last render. Kept in a ref
  // (set where `dirty` is computed) because the question is asked AFTER the run
  // has reloaded and unmounted this editor: when the refusal says the invoice
  // moved and the reload replaced the editor, what she typed went with it, and
  // the sentence says so. A still-mounted editor kept her edits, so says nothing.
  const dirtyRef = useRef(false)
  const sayPatchRefusal = (result: { message: string; code?: string }) => {
    const lostEdits = !mountedRef.current && dirtyRef.current && INVOICE_MOVED_CODES.has(result.code)
    sayRefusal(lostEdits ? `${result.message} ${UNSAVED_NOT_KEPT}` : result.message)
  }

  /**
   * The scope decisions staged in the hours panel, keyed by time entry id.
   *
   * Her answer to "live or on save" was ON SAVE — "stage up and apply together
   * when the invoice is saved" — so this is the stage. UNLIKE `coverageEdits`
   * and `answerDrafts`, which are deliberately kept out of `dirty`, a staged tag
   * MOVES MONEY: it takes hours off a person's billable line or gives them their
   * own ad hoc line. So it counts as an unsaved edit and gates Print and Send
   * exactly as a typed amount does.
   *
   * Cleared by the remount a successful save causes (`key={invoice.updatedAt}`),
   * which is also when the entries it describes come back re-tagged.
   */
  const [tagEdits, setTagEdits] = useState<ScopeTagEdits>({})

  /**
   * Covered-date windows being edited before confirming, keyed by expense id.
   *
   * Held APART from `lines` on purpose: typing in these boxes must not make the
   * editor dirty. Dirty gates Print, Send and the payment link behind "Save your
   * changes first", and there is no sense in making her save an invoice in order
   * to answer a question the invoice is asking her. Confirming persists the
   * dates through its own endpoint and hands back a fresh invoice, which
   * remounts this editor and clears all of it.
   */
  const [coverageEdits, setCoverageEdits] = useState<
    Record<string, { start: string; end: string }>
  >({})
  const [coverageBusyId, setCoverageBusyId] = useState<string | null>(null)
  const [coverageError, setCoverageError] = useState<string | null>(null)
  /** The expense whose quiet "Change covered dates" boxes are open, if any. */
  const [coverageOpenId, setCoverageOpenId] = useState<string | null>(null)
  /**
   * The covered dates are being saved. The server's invoice then replaces this
   * one and the editor remounts (keyed on `updatedAt`), so anything typed or
   * staged in the meantime would be discarded. Every field and button that
   * could take input — or send this invoice somewhere — waits for it.
   */
  const savingDates = coverageBusyId !== null

  /**
   * Answers being typed to the rating's questions, keyed by question id. Held
   * apart from `lines` for the same reason the covered dates are: answering the
   * AI is not an edit to the invoice, and it must not gate Print, Send or the
   * payment link behind "Save your changes first".
   */
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({})
  /** Which question is being posted right now, so its buttons can say so. */
  const [answerBusyId, setAnswerBusyId] = useState<string | null>(null)
  /** Whatever the last rate-or-answer call refused with. Lives in the card. */
  const [aiError, setAiError] = useState<string | null>(null)
  /**
   * The at-approve panel is up: she pressed Mark reviewed with questions still
   * unanswered. This is CAPTURE, not a gate — both buttons on it approve.
   */
  const [approving, setApproving] = useState(false)
  const [approveBusy, setApproveBusy] = useState(false)

  /** Questions nobody has reached yet — neither answered nor deliberately skipped. */
  const unansweredQuestions: InvoiceAiReviewQuestion[] =
    review?.questions.filter((question) => question.answer === null && !question.skipped) ?? []

  const setAnswerDraft = (questionId: string, value: string) =>
    setAnswerDrafts((current) => ({ ...current, [questionId]: value }))

  /** Answer one question from the card, or record that she skipped it. */
  const submitAnswer = async (questionId: string, skipped: boolean) => {
    const typed = (answerDrafts[questionId] ?? '').trim()
    setAnswerBusyId(questionId)
    setAiError(null)
    const result = await onAnswer(
      skipped ? { questionId, skipped: true } : { questionId, answer: typed },
    )
    setAnswerBusyId(null)
    if (!result.ok) {
      setAiError(result.message)
      return
    }
    // The stored answer is what renders from here on; the draft has served its
    // purpose and would otherwise reappear if the review came back unanswered.
    setAnswerDrafts((current) => {
      const next = { ...current }
      delete next[questionId]
      return next
    })
  }

  const reRate = async () => {
    setAiError(null)
    const result = await onRate()
    if (!result.ok) setAiError(result.message)
  }

  /**
   * Offer to rate an invoice nobody has rated.
   *
   * Ratings normally arrive behind Generate, which means the feature would be
   * invisible until the next month turned over — on drafts that already exist,
   * including the ones she would want to try it on first. This is the way in.
   *
   * Only while the invoice is still hers to change: rating something already
   * sent would be asking the model to second-guess a document the client is
   * holding. Retainers are never rated at all — one manual line, nothing to
   * check — so they do not get the offer either.
   */
  const canRate =
    !review &&
    invoice.kind !== 'retainer' &&
    (invoice.status === 'draft' || invoice.status === 'reviewed')

  /**
   * Finish the at-approve panel — the ONE place both of its buttons lead.
   *
   * `useAnswers` is the difference between them: Answer & approve posts what she
   * typed and skips the boxes she left empty, Skip & approve skips them all.
   * Either way the status patch happens. A refused answer is REPORTED, never
   * fatal: the questions exist to build a corpus, and a corpus is not worth
   * standing between her and approving an invoice she has already read.
   */
  const finishApprove = async (useAnswers: boolean) => {
    setApproveBusy(true)
    setAiError(null)
    let refused: string | null = null
    for (const question of unansweredQuestions) {
      const typed = useAnswers ? (answerDrafts[question.id] ?? '').trim() : ''
      const result = await onAnswer(
        typed
          ? { questionId: question.id, answer: typed }
          : { questionId: question.id, skipped: true },
      )
      if (!result.ok) refused = result.message
    }
    // Said before the patch, because a successful patch moves this invoice into
    // another tab and takes this editor with it.
    if (refused) setAiError(refused)
    setApproveBusy(false)
    setApproving(false)
    await reviewOrSayWhy()
  }

  /**
   * The status patch behind Mark reviewed. A refusal (unconfirmed covered dates,
   * a locked invoice) is said in the editor's own error slot beside the buttons:
   * the run's banner sits above the whole list, and a button that appears to do
   * nothing is the worst answer to a refusal.
   */
  const reviewOrSayWhy = async (allowAnyway = false) => {
    setRetainerError(null)
    setPrepaymentAsk(null)
    const result = await onPatch(
      allowAnyway ? { status: 'reviewed', allowUnpaidPrepayment: true } : { status: 'reviewed' },
    )
    if (!result.ok) {
      // A never-email client's review stamps the invoice sent, so the server asks the same
      // billing-period question Send does. Usually nothing was written (it asks before the
      // review), but a save that carried lines too is asked again after the review landed:
      // either way re-read the month so the row shows the truth, then ask here.
      if (result.code === 'prepayment_unpaid') {
        setPrepaymentAsk({
          message: result.message,
          canOverride: canOverridePrepayment(result.reason),
          review: true,
        })
        await onInvoiceMoved()
        return
      }
      sayPatchRefusal(result)
    }
  }

  /**
   * What Mark reviewed does. With questions outstanding it opens the panel
   * instead of approving — the one moment she is certain to be looking at this
   * invoice is the moment before she signs it off, which is why the questions
   * are asked here rather than hoping she opened the card.
   */
  const backToDraft = async () => {
    setRetainerError(null)
    const result = await onPatch({ status: 'draft' })
    if (!result.ok) sayPatchRefusal(result)
  }

  // A never-email invoice a credit covers in full is stamped sent and then paid by
  // credit; when the second step failed it is left Sent at $0, and Mark reviewed
  // (the server finishes the paid stamp) is how she completes it.
  const unfinishedCreditPayment =
    noEmail && invoice.status === 'sent' && invoicePaidByCreditAtSend(invoice)

  const markReviewed = () => {
    if (unansweredQuestions.length > 0) {
      setAiError(null)
      setApproving(true)
      return
    }
    void reviewOrSayWhy()
  }

  const confirmCoverage = async (recurringId: string, range: { start: string; end: string }) => {
    // One dates save at a time: a second one started before the first answers
    // would outlive the remount the first one causes.
    if (coverageBusyId !== null) return
    setCoverageBusyId(recurringId)
    setCoverageError(null)
    try {
      const updated = await confirmInvoiceCoverageRequest(invoice.id, recurringId, {
        coverageStart: range.start,
        coverageEnd: range.end,
      })
      setCoverageOpenId(null)
      onInvoiceChanged(updated)
    } catch (err) {
      sayRefusal(
        err instanceof Error ? err.message : 'Could not confirm those covered dates.',
        setCoverageError,
      )
    } finally {
      setCoverageBusyId(null)
    }
  }

  /** The window shown in one line's boxes: what she has typed, else the proposal. */
  const coverageValue = (line: PersistedInvoiceLine) => {
    const id = line.recurringId ?? ''
    return (
      coverageEdits[id] ?? { start: line.coverageStart ?? '', end: line.coverageEnd ?? '' }
    )
  }

  // The last send that actually landed. Read off the invoice rather than local
  // state on purpose: a send remounts this editor, so anything transient is gone
  // by the time she looks, and this line has to survive that.
  const lastSent = latestInvoiceSend(invoice.emailLog)
  // The newest payment reminder that left, read the same way and for the same reason.
  const lastReminder = latestInvoiceReminder(invoice.emailLog)
  // Why Send reminder is off, by the server's own rule - or null when it may go.
  const reminderCode = reminderBlock(invoice, { optedOut, noEmail, autopayAttempt })
  // A failed payment attempt nobody has answered yet — same source, same reason.
  const paymentFailure = unresolvedPaymentFailure(invoice)
  // A failure a reminder already cleared: the history says both dates.
  const clearedFailure = clearedPaymentFailure(invoice)
  // A payment for a different amount than the total, not yet marked handled.
  const amountMismatch = unhandledAmountMismatch(invoice)
  const [handledBusy, setHandledBusy] = useState(false)
  // "Apply as credit" on a double payment: the confirm step and its amount box.
  const [applyOpen, setApplyOpen] = useState(false)
  const [applyAmount, setApplyAmount] = useState('')
  const [applyBusy, setApplyBusy] = useState(false)
  // What the client was charged: the most she may credit.
  const applyReceived =
    amountMismatch?.receivedCents === null || amountMismatch?.receivedCents === undefined
      ? null
      : amountMismatch.receivedCents / 100
  // A card payment arrived with its processing fee on top; what reached the firm
  // (the default credit) is the charge less that fee.
  const applyBreakdown =
    amountMismatch?.card && amountMismatch.receivedCents != null
      ? defaultOverpaymentCredit({
          receivedCents: amountMismatch.receivedCents,
          card: true,
          invoice,
        })
      : null
  const applyDefault = applyBreakdown ? applyBreakdown.creditCents / 100 : applyReceived
  const applyAsked = applyAmount.trim() === '' ? null : Number(applyAmount)
  // A credit is whole cents above $0.00 and never more than was received.
  const applyAmountProblem =
    applyAsked === null
      ? null
      : !Number.isFinite(applyAsked) || Math.round(applyAsked * 100) < 1
        ? 'Enter an amount above $0.00.'
        : applyReceived !== null && Math.round(applyAsked * 100) > Math.round(applyReceived * 100)
          ? `The credit cannot be more than ${currency.format(applyReceived)}, what the client was charged.`
          : null

  /**
   * Ask the server for a hosted Checkout URL. Deliberately does NOT open it —
   * the owner sends this to the client; opening it here would just show her a
   * payment page for her own client's invoice.
   */
  const createLink = async () => {
    setPayBusy(true)
    setPayError(null)
    setCopied(false)
    try {
      const result = await createInvoicePaymentLinkRequest(invoice.id)
      setPaymentLink(result.url)
      // The invoice carries its new session id; reflect that in the list.
      onInvoiceChanged(result.invoice)
    } catch (err) {
      // The invoice was paid, or a bank payment started, since this row was
      // drawn: re-read the month first, so the row shows what it is now and the
      // sentence goes where the reload leaves room for it (once).
      if (err instanceof ApiError && INVOICE_MOVED_CODES.has(err.code)) await onInvoiceMoved()
      // Stripe not configured, or Stripe declined — either way say which.
      sayRefusal(
        err instanceof Error ? err.message : 'Could not create a payment link.',
        setPayError,
      )
    } finally {
      setPayBusy(false)
    }
  }

  /**
   * Email the invoice to the client. The server picks the recipients, mints a
   * fresh pay link and writes the send log, so there is nothing to hand it but
   * the id — and on failure we keep the invoice we have, because pushing a new
   * one up would remount this editor and wipe the message before it was read.
   */
  const sendInvoice = async (to?: string[], extra?: string[], allowUnpaidPrepayment = false) => {
    setSendError(null)
    // No local pre-check: the list's mark can be stale, so the SERVER decides on the
    // rows as they are now and the page only asks when it answers prepayment_unpaid.
    setPrepaymentAsk(null)
    setSendBusy(true)
    try {
      // `extra` is only passed when the picker added some for this one send.
      const result = await (allowUnpaidPrepayment
        ? sendInvoiceRequest(invoice.id, to, extra, { allowUnpaidPrepayment: true })
        : extra && extra.length > 0
          ? sendInvoiceRequest(invoice.id, to, extra)
          : sendInvoiceRequest(invoice.id, to))
      setPicking(false)
      onInvoiceChanged(result.invoice)
    } catch (err) {
      // The server's question (billing period): ask, do not fail. "Send anyway" is
      // offered only for the 'unpaid' reason; an anchor whose payment is still clearing
      // ('processing') or that is paid but never drawn by this invoice ('not_applied')
      // has to be settled first, and the row's mark is re-read.
      const hold = prepaymentHoldOf(err)
      if (hold) {
        setPicking(false)
        setPrepaymentAsk({ message: hold.message, to, extra, canOverride: hold.canOverride })
        if (!hold.canOverride) await onInvoiceMoved()
        return
      }
      // A void that landed mid-send: re-read the month first, so the row shows
      // Void and the sentence goes where the reload leaves room for it (once).
      if (err instanceof ApiError && INVOICE_MOVED_CODES.has(err.code)) await onInvoiceMoved()
      sayRefusal(err instanceof Error ? err.message : 'Could not send the invoice.', setSendError)
    } finally {
      setSendBusy(false)
    }
  }

  /**
   * What the Send button does: open the picker with everyone ticked - even for a
   * single address, because seeing who it goes to is the point (featreq-34627da1).
   * "Send to all of them" is still one more click; unticking is the deliberate act.
   */
  const startSend = () => {
    if (recipients.to.length === 0) return
    setSendError(null)
    setPicking(true)
  }

  /**
   * "Send to other addresses..." — the same picker, and the only way to reach a
   * client with NO address on file: by typing the address for this send.
   */
  const startSendToOthers = () => {
    setSendError(null)
    setPicking(true)
  }

  // Send reminder: the confirm and the request are the row button's too (see
  // `useReminderSend`). Exactly the addresses the confirm showed are posted.
  const {
    reminding,
    setReminding,
    remindBusy,
    send: sendReminder,
  } = useReminderSend({
    invoice,
    onInvoiceChanged,
    onInvoiceMoved,
    onReminderUnrecorded,
    onError: (message) => sayRefusal(message, setSendError),
  })

  /**
   * The lines as the staged scope tags would leave them — what Save will send.
   *
   * Recomputed from the lines ON SCREEN on every render rather than folded into
   * `lines`, for the reason every edit in this editor addresses a line by its
   * INDEX in the saved array: folding a re-tag in would insert and remove rows
   * underneath the controls she is using. The table stays the lines she is
   * editing; the total, and the save, are what the tags would make of them.
   */
  // The roster rides along so a line the re-tag creates bills at the pin of
  // the ENTRY's client — on a billing master, the sub's — exactly as the
  // generator priced the hours beside it. The master itself holds no pin.
  const retag = applyScopeRetag({
    lines,
    entries: scope.entries,
    tagEdits,
    employees: scope.employees,
    client: scope.client,
    clients: scope.clients,
    period: invoice.period,
    defaultHourlyRate: Number(scope.client?.hourlyRate) || 0,
    billRateVersions: scope.billRateVersions,
  })
  const previewLines = retag.lines

  /**
   * What each entry's own ad hoc line already says, so the panel shows it —
   * matched the way the re-tag matches, `entryId` first and then the label and
   * detail an un-stamped draft carries. Reading only the stamped lines showed
   * "Invoice it" beside a row already set to courtesy on a pre-commit draft,
   * and one round trip through the panel re-billed it.
   */
  const savedAdhocModes = savedAdhocModesForEntries({
    lines,
    entries: scope.entries,
    employees: scope.employees,
    client: scope.client,
    clients: scope.clients,
    period: invoice.period,
    defaultHourlyRate: Number(scope.client?.hourlyRate) || 0,
    billRateVersions: scope.billRateVersions,
  }) as Record<string, AdhocMode>

  /**
   * The rows whose hours the lines do not account for — the staged ones this
   * save would refuse to move, and the SAVED ones an earlier save already
   * refused. Without the second half the warning disappears on the remount
   * after Save while the hours are still billing on a line nobody adjusted.
   */
  const blocked = [
    ...new Set([
      ...retag.blocked,
      ...unaccountedScopeEntries({
        lines,
        entries: scope.entries,
        employees: scope.employees,
        client: scope.client,
        clients: scope.clients,
        period: invoice.period,
        defaultHourlyRate: Number(scope.client?.hourlyRate) || 0,
        billRateVersions: scope.billRateVersions,
      }),
    ]),
  ]

  const stageTag = (entryId: string, tag: ScopeTag, adhocMode?: AdhocMode) => {
    const entry = scope.entries.find((row) => row.id === entryId)
    const mode = tag === 'adhoc' ? (adhocMode ?? 'billed') : undefined
    setRetainerError(null)
    // Picking the tag it already has, with nothing else to decide, is a
    // RETRACTION rather than an edit: dropping the key leaves the editor clean
    // and stops the save sending a tag write that changes nothing.
    const reverted =
      Boolean(entry) &&
      tag === scopeTagOfEntry(entry) &&
      (tag !== 'adhoc' || mode === (savedAdhocModes[entryId] ?? 'billed'))
    setTagEdits((current) => {
      if (reverted) {
        if (!(entryId in current)) return current
        const rest = { ...current }
        delete rest[entryId]
        return rest
      }
      return { ...current, [entryId]: { tag, ...(mode ? { adhocMode: mode } : {}) } }
    })
    setSaved(false)
  }

  // `coverageChangeable` is derived by the server on every response and is not
  // hers to edit, so it never counts as an edit: a re-fetch that changes only
  // the mark must not make a clean editor read dirty.
  const withoutDerivedMarks = (list: PersistedInvoiceLine[]) =>
    list.map((line) => {
      const copy = { ...line }
      delete copy.coverageChangeable
      return copy
    })
  // Choosing Keep is itself an unsaved change whenever it would change what the
  // client keeps - she may be keeping a note that is already on the invoice.
  const keepPending = noteScope === 'keep' && blurb.trim() !== (keptNote ?? '')
  const accountLine = lines.find((line) => line.kind === 'account_credit') ?? null
  const canResizeCredit = Boolean(accountLine && !invoice.sentAt && invoice.kind === 'monthly' &&
    RETAINER_CREDITABLE_STATUSES.has(invoice.status) && !scope.previewMode && !scope.readOnly)
  const savedCredit = Math.abs(accountLine?.amount ?? 0)
  const retainerLine = previewLines.find((line) => line.kind === 'retainer_credit')
  // If a saved invoice used both credits, its retainer fitted in full before
  // the account credit was drawn. A newly selected retainer has its own total.
  const heldRetainer = retainer && retainer.id === retainerLine?.retainerInvoiceId
    ? retainer.total : Math.abs(retainerLine?.amount ?? 0)
  const retainerAmount = retainerCreditAmount(previewLines, heldRetainer)
  const creditPreviewLines = canResizeCredit && retainerLine
    ? previewLines.map((line) => line === retainerLine ? { ...line, amount: retainerAmount } : line)
    : previewLines
  const creditLimit = accountCreditWantedCents(creditPreviewLines)
  const automaticCents = Math.min(Math.round(savedCredit * 100), creditLimit)
  const editingCredit = canResizeCredit && creditInput !== null
  const requestedCents = editingCredit ? Math.round(Number(creditInput) * 100) : automaticCents
  let creditError = ''
  if (editingCredit) {
    if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(creditInput) || !Number.isSafeInteger(requestedCents)) {
      creditError = 'Enter zero or a positive dollar amount with up to two decimal places.'
    } else if (requestedCents > creditLimit) {
      creditError = `The adjusted invoice can take up to ${currency.format(creditLimit / 100)}.`
    }
  }
  const creditEdit = canResizeCredit ? {
    value: creditInput ?? String(automaticCents / 100),
    disabled: busy || accountBusy,
    error: creditError,
    change: (value: string) => {
      setCreditInput(value)
      setSaved(false)
      setRetainerError(null)
    },
  } : undefined
  const dirty =
    (editingCredit && (Boolean(creditError) || requestedCents !== Math.round(savedCredit * 100))) ||
    JSON.stringify(withoutDerivedMarks(lines)) !==
      JSON.stringify(withoutDerivedMarks(invoice.lineItems)) ||
    blurb !== invoice.blurb ||
    keepPending ||
    Object.keys(tagEdits).length > 0
  const localTotal = creditPreviewLines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0)
    + (canResizeCredit && !creditError ? savedCredit - requestedCents / 100 : 0)
  // Read off the lines ON SCREEN rather than the saved ones, so deleting the
  // line that is asking clears the block as soon as she does it — the same
  // shared rule the store applies on save, from the same function.
  const coverageUnconfirmed = hasUnconfirmedCoverage(lines)

  // Keep the run's copy of "this editor has unsaved edits" in step, and clear
  // it on the way out — an unmounted editor cannot have anything unsaved, and a
  // stale true would ask her to discard work that is no longer there.
  useEffect(() => {
    dirtyRef.current = dirty
    onDirtyChange(dirty)
    return () => onDirtyChange(false)
  }, [dirty, onDirtyChange])

  const setLine = (index: number, patch: Partial<PersistedInvoiceLine>) => {
    // A refusal said beside the buttons is about the lines as she last sent
    // them; the moment she changes one it is no longer news.
    setRetainerError(null)
    setLines((current) =>
      current.map((line, i) => {
        if (i !== index) return line
        const next = { ...line, ...patch }
        // Overtyping the amount of a BILLED ad hoc line moves its reserve too.
        // The server's sanitizer resolves a billed line from `amount` and
        // rewrites `adhocAmount` to match; without this the two sides would
        // disagree about which field is authoritative, and flipping the line to
        // courtesy and back would hand her the rate calculation instead of the
        // number she typed — silently, and permanently once saved.
        if (
          next.kind === 'adhoc' &&
          patch.amount !== undefined &&
          normalizeAdhocMode(next.adhocMode) === 'billed'
        ) {
          next.adhocAmount = Number(patch.amount) || 0
        }
        return next
      }),
    )
    setSaved(false)
  }

  /**
   * Change what happens to one piece of ad hoc work. The amount follows through
   * the SHARED rule the server's sanitizer uses, so the running total below
   * matches what the save will store — courtesy and omit both go to $0.00, and
   * flipping back to billed restores the figure the line was holding.
   */
  const setAdhocMode = (index: number, mode: AdhocMode) => {
    setRetainerError(null)
    setLines((current) =>
      current.map((line, i) => (i === index ? adhocLineForMode(line, mode) : line)),
    )
    setSaved(false)
  }

  // Ad hoc work is shown apart from scoped work — the owner asked for the
  // separation to review it. Original indices travel with the lines, because
  // everything that edits a line addresses it by its position in the saved
  // array; splitting the display must not renumber the data.
  const numbered = lines.map((line, index) => {
    if (canResizeCredit && line.kind === 'retainer_credit') return { line: { ...line, amount: retainerAmount }, index }
    if (canResizeCredit && line.kind === 'account_credit' && !creditError) return { line: { ...line, amount: -requestedCents / 100 }, index }
    return { line, index }
  }).filter(({ line }) => line.kind !== 'advance_request')
  // Lines pushed from an earlier month (featreq-40697310) are shown apart, under
  // "Carried forward from <month>", one block per month: they are that month's
  // work, editable like any line, but not this month's hours or ad hoc review.
  const carriedRows = numbered.filter(({ line }) => isCarriedLine(line))
  const ownRows = numbered.filter(({ line }) => !isCarriedLine(line))
  const carriedMonths = [...new Set(carriedRows.map(({ line }) => line.carriedFromPeriod as string))].sort()
  const scopedRows = ownRows.filter((row) => row.line.kind !== 'adhoc')
  const adhocRows = ownRows.filter((row) => row.line.kind === 'adhoc')

  /**
   * A BILLING MASTER's lines, grouped by the company whose work they are.
   *
   * This replaces the scoped/ad hoc split for a master, rather than nesting
   * inside it: on this invoice the question "whose is this?" comes before "was
   * it in scope?", and a company's subtotal that excluded its ad hoc work would
   * not be that company's share of what the client is paying. Ad hoc lines keep
   * their three-way decision inside their group, unchanged.
   *
   * Group ORDER is first appearance, which is the order generation merged them
   * in (client-name order), and lines keep their order within a group. Nothing
   * is re-sorted: the original index travels with every row, because every edit
   * addresses a line by its position in the SAVED array.
   *
   * A line with no `sourceClientId` is the master's own — there should be none,
   * a master holds no work, but if one is ever added by hand it groups under
   * the master rather than disappearing.
   */
  type SourceGroup = {
    key: string
    name: string
    rows: Array<{ line: PersistedInvoiceLine; index: number }>
    subtotal: number
  }
  const sourceGroups: SourceGroup[] = []
  if (isBillingMaster) {
    const byKey = new Map<string, SourceGroup>()
    for (const row of ownRows) {
      const key = row.line.sourceClientId ?? ''
      let group = byKey.get(key)
      if (!group) {
        group = { key, name: key ? sourceClientName(key) : clientName, rows: [], subtotal: 0 }
        byKey.set(key, group)
        sourceGroups.push(group)
      }
      group.rows.push(row)
      // Rounded to cents on every step, the same way `summarizeInvoiceMonth`
      // does: summing floats leaves residue, and a company's share landing on
      // $549.9999999 would print as $550.00 while failing to add up against the
      // other groups. This figure is read as "what this company is paying".
      group.subtotal = toCents(group.subtotal + (Number(row.line.amount) || 0))
    }
  }

  /**
   * The covered-dates question for one line, or nothing. Shared by the ordinary
   * table and the per-company one so a master's recurring lines ask it exactly
   * the same way — this is a gate on marking the invoice reviewed, and a block
   * that quietly skipped it would let an unconfirmed window through.
   */
  // Which expenses the SERVER says cannot move, read off the invoice as it was
  // handed to us rather than off the editable copy: the mark is derived on every
  // response, and a list re-fetch that changes only the mark must reach here.
  const settledExpenseIds = new Set(
    invoice.lineItems
      .filter((line) => line.coverageChangeable === false && line.recurringId)
      .map((line) => line.recurringId as string),
  )

  const coverageFor = (line: PersistedInvoiceLine) => {
    const recurringId = line.recurringId
    if (!recurringId) return undefined
    const flagged = Boolean(line.needsCoverageConfirmation)
    // A settled window is hers to move too, on any invoice still open to
    // change. Paid and void ones are records.
    const changeable =
      line.kind === 'recurring' &&
      Boolean(line.coverageStart) &&
      Boolean(line.coverageEnd) &&
      invoice.status !== 'void' &&
      !invoiceLockMessage(invoice)
    if (!flagged && !changeable) return undefined
    return {
      mode: flagged ? ('confirm' as const) : ('change' as const),
      ...coverageValue(line),
      busy: coverageBusyId === recurringId,
      frozen: savingDates,
      open: coverageOpenId === recurringId,
      // The server marks it on every response it sends; a flagged line is the
      // open question and is always answerable, so it never carries it.
      settledByLater: !flagged && settledExpenseIds.has(recurringId),
      // Saving or confirming the dates reloads this invoice from the server,
      // which would throw away any line, note or hours edit she has not saved
      // yet, so the dates wait until those are saved. The flagged Confirm is
      // the same request with the same remount, so it waits too - EXCEPT on a
      // reviewed invoice. There the store refuses Save while a line is still
      // flagged (the saved status would still be reviewed), so Save-first can
      // never be the way out; the flagged Confirm stays available and asks
      // before it throws her edits away (see `onConfirm`).
      disabledTitle:
        !flagged && scope.previewMode
          ? 'Disabled in preview mode'
          : dirty && !(flagged && invoice.status === 'reviewed')
            ? 'Save your other changes first'
            : undefined,
      onEdit: (range: { start: string; end: string }) =>
        setCoverageEdits((current) => ({ ...current, [recurringId]: range })),
      onConfirm: () => {
        if (
          flagged &&
          invoice.status === 'reviewed' &&
          dirty &&
          !window.confirm(
            'Confirming these dates will discard your unsaved changes on this invoice. Confirm the dates first, then make your changes again?',
          )
        ) {
          return
        }
        void confirmCoverage(recurringId, coverageValue(line))
      },
      // One panel at a time: opening this one drops the dates typed into the
      // one that was open, which would otherwise come back stale later.
      onOpen: () => {
        setCoverageError(null)
        setCoverageOpenId(recurringId)
        setCoverageEdits((current) => {
          if (!coverageOpenId || coverageOpenId === recurringId) return current
          const next = { ...current }
          delete next[coverageOpenId]
          return next
        })
      },
      // Closing throws the typed dates away — the boxes reopen on the line's own.
      onCancel: () => {
        setCoverageError(null)
        setCoverageOpenId(null)
        setCoverageEdits((current) => {
          const next = { ...current }
          delete next[recurringId]
          return next
        })
      },
    }
  }

  const removeLine = (index: number) => {
    setRetainerError(null)
    setLines((current) => current.filter((_, i) => i !== index))
    setSaved(false)
  }

  /**
   * Whether to offer the retainer credit, and what it would be worth right now.
   *
   * THE APP OFFERS; SHE DECIDES. There is no "final invoice" flag for this to
   * key off — which invoice ends an engagement is her judgment, made once, on a
   * month that looks like any other from here. So the offer stands on every
   * invoice for a client whose retainer is still on account, and nothing applies
   * it on her behalf.
   *
   * The figure comes from the shared calculator, off the lines AS TYPED rather
   * than the saved ones, so the button promises what pressing it would actually
   * add. It is a preview either way: the server re-sizes the credit on save.
   *
   * Only offered while the invoice is a draft or reviewed, mirroring the rule
   * the server enforces: crediting an invoice that has already gone out would
   * leave the client's copy and the copy of record disagreeing about the amount.
   * A credit already applied is untouched by that — it travels with the invoice
   * through sent and paid like any other line.
   */
  /**
   * Set when this invoice's content is frozen — see `LOCKED_INVOICE_STATUSES`.
   *
   * The editor still RENDERS for a locked invoice rather than being replaced by
   * a read-only twin: this is the screen she knows, the tabs land her on it, and
   * a second component showing the same lines is the kind of duplicate that
   * drifts. The fields go read-only and the writing controls go away.
   */
  const lockMessage = invoiceLockMessage(invoice)

  const creditLine = lines.find((line) => line.kind === 'retainer_credit') ?? null
  const offeredCredit =
    retainer && !creditLine && RETAINER_CREDITABLE_STATUSES.has(invoice.status)
      ? retainerCreditLine({
          lines,
          retainerAmount: retainer.total,
          retainerId: retainer.id,
          retainerNumber: retainer.number,
        })
      : null

  /**
   * CREDIT ON ACCOUNT (stage 1b). Offered beside the retainer credit, never taken
   * for her: the button appears when the client has a positive balance and the
   * invoice is a draft or reviewed monthly one with no such line yet. The balance
   * is read once per editor (a failed read is silent: the button just does not
   * appear), and pressing the button is the server's act, not the page's: it
   * picks the credits and the amount, under a per-client lock, and answers with
   * the saved invoice, which remounts this editor on the new `updatedAt`. That is
   * why it waits behind unsaved edits (a remount would take them with it).
   */
  const accountCreditOffered =
    invoice.kind === 'monthly' &&
    RETAINER_CREDITABLE_STATUSES.has(invoice.status) &&
    !scope.previewMode &&
    !lockMessage &&
    !invoice.lineItems.some((line) => line.kind === 'account_credit')
  // What Apply can draw on THIS invoice, and what is prepaid for later months (that month's
  // own invoice draws it; a manual Apply leaves it - R-2).
  const [accountBalance, setAccountBalance] = useState<number | null>(null)
  const [accountHeldForLater, setAccountHeldForLater] = useState(0)
  useEffect(() => {
    if (!accountCreditOffered) return
    let cancelled = false
    const load = async () => {
      try {
        const { balance, credits } = await listAccountCreditsRequest(invoice.clientId)
        const later = (credits ?? [])
          .filter(
            (credit) =>
              !credit.voidedAt &&
              credit.derived === true &&
              Boolean(credit.forPeriod) &&
              (credit.forPeriod as string) > invoice.period,
          )
          .reduce((sum, credit) => sum + credit.remaining, 0)
        if (!cancelled) {
          setAccountHeldForLater(Math.round(later * 100) / 100)
          setAccountBalance(Math.round((balance - later) * 100) / 100)
        }
      } catch {
        /* the Apply credit on account button simply does not appear */
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [accountCreditOffered, invoice.clientId, invoice.period])
  const changeAccountCredit = async (
    request: (invoiceId: string) => Promise<PersistedInvoice>,
    failure: string,
  ) => {
    setRetainerError(null)
    setAccountBusy(true)
    try {
      onInvoiceChanged(await request(invoice.id))
    } catch (error) {
      sayRefusal(error instanceof Error ? error.message : failure)
    } finally {
      if (mountedRef.current) setAccountBusy(false)
    }
  }

  /**
   * THE HOURS BLOCK: the invoice's hourly lines under the three role headings
   * the client's copy prints them under, with a row she can fill under each.
   *
   * She asked for CFO / Advisory, Accounting and Bookkeeping rows "in case I
   * need to add hours" — and an added line used to land under Reimbursed
   * Expenses, because Add a line makes a `custom` one. Rows here are `hourly`
   * lines of that role, so they print where hours print.
   *
   * THE EMPTY ROW IS NOT IN `lines`. A heading with no stored line shows one
   * stand-in row; it is not sent on Save, does not make the editor dirty and never
   * reaches `originalLineItems`. The first thing she types into it turns it into
   * a real line (`startHoursLine`). Its React key is `hours-<tier>-<ordinal>`, the
   * same key that line's row carries once it is stored, so it is the SAME mounted
   * row before and after and the input she is typing in keeps focus.
   *
   * Lines with no tier (or `Other`) lead as an untitled group, which is where
   * `roleGroups` puts a row it cannot place, and keeps old invoices in the order
   * they always had. Stored lines are shown whatever the invoice's state; only
   * the EMPTY rows and the Add links are withheld where adding would be wrong — a
   * billing master (grouped by company instead), a retainer, a locked or void
   * invoice, and preview-as.
   */
  const hoursRowsOffered =
    !isBillingMaster &&
    invoice.kind !== 'retainer' &&
    !lockMessage &&
    invoice.status !== 'void' &&
    !scope.previewMode
  const hourlyRows = scopedRows.filter((row) => row.line.kind === 'hourly')
  const otherScopedRows = scopedRows.filter((row) => row.line.kind !== 'hourly')
  const roleOf = (row: { line: PersistedInvoiceLine }) =>
    INVOICE_HOURS_ROLE_ROWS.find((role) => role.tier === row.line.roleTier)
  const untitledHourlyRows = hourlyRows.filter((row) => !roleOf(row))
  const hasHoursBlock = !isBillingMaster && (hoursRowsOffered || hourlyRows.length > 0)
  // Where the block sits among the other scoped rows: where the first hourly
  // line was, else ahead of the reimbursements the invoice ends with (a
  // subscription invoice has none of its own), else last. An hours line she ADDS
  // is appended to the end of the saved array, past the reimbursements, so only
  // an hourly line that sits ahead of them can place the block — otherwise the
  // first line she added would carry the whole block down under the expenses.
  const firstTrailingIndex =
    otherScopedRows.find((row) => row.line.kind === 'reimbursement' || row.line.kind === 'recurring')
      ?.index ?? Infinity
  const hoursAnchor = !hasHoursBlock
    ? Infinity
    : (hourlyRows.find((row) => row.index < firstTrailingIndex)?.index ?? firstTrailingIndex)
  const rowsBeforeHours = otherScopedRows.filter((row) => row.index < hoursAnchor)
  const rowsAfterHours = otherScopedRows.filter((row) => row.index >= hoursAnchor)

  const defaultRateFor = (tier: string) =>
    defaultHoursRowRate({
      tier,
      lines,
      employees: scope.employees,
      billRateVersions: scope.billRateVersions,
      client: scope.client,
      period: invoice.period,
    })
  /**
   * What a row she adds under a heading is called. The role's title, unless a
   * line under that heading already carries it (a generated line is titled by
   * role, and two rows with one label cannot be told apart on the invoice or in
   * the corrections record): then "<Title> — additional hours", and if that is
   * taken too, "<Title> — additional hours 2", 3, and so on. She can retype it.
   */
  const newHoursLabel = (role: { tier: string; title: string }) => {
    const taken = new Set(
      hourlyRows
        .filter((row) => roleOf(row)?.tier === role.tier)
        .map((row) => row.line.label.trim().toLowerCase()),
    )
    if (!taken.has(role.title.toLowerCase())) return role.title
    const base = `${role.title} — additional hours`
    if (!taken.has(base.toLowerCase())) return base
    for (let n = 2; ; n += 1) {
      if (!taken.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`
    }
  }
  const newHoursLine = (role: { tier: string; title: string }): PersistedInvoiceLine => {
    const rate = defaultRateFor(role.tier)
    return {
      kind: 'hourly',
      roleTier: role.tier as PersistedInvoiceLine['roleTier'],
      label: newHoursLabel(role),
      detail: '',
      hours: 0,
      rate,
      amount: 0,
    }
  }
  /**
   * A new hours line goes in with the other hours lines (where a re-tag puts
   * one), NOT on the end: appended after the reimbursements it would reach
   * Stripe checkout, the QuickBooks export and the AI after the expenses. Rows
   * are keyed by role and ordinal rather than position, so a line landing in the
   * middle of the saved array does not remount the one she is typing in.
   */
  const insertHoursLine = (line: PersistedInvoiceLine) =>
    setLines((current) => {
      const at = hourlyInsertIndex(current)
      return [...current.slice(0, at), line, ...current.slice(at)]
    })
  /** The empty row's first keystroke: the stand-in becomes a stored line. */
  const startHoursLine = (standIn: PersistedInvoiceLine, patch: Partial<PersistedInvoiceLine>) => {
    setRetainerError(null)
    const next: PersistedInvoiceLine = { ...standIn, ...patch }
    if (patch.detail === undefined) next.detail = hourlyLineDetail(next.hours ?? 0, next.rate ?? 0)
    insertHoursLine(next)
    setSaved(false)
  }
  const addHoursLine = (role: { tier: string; title: string }) => {
    const line = newHoursLine(role)
    setRetainerError(null)
    insertHoursLine({ ...line, detail: hourlyLineDetail(line.hours ?? 0, line.rate ?? 0) })
    setSaved(false)
  }

  const scopedLineRow = ({ line, index }: { line: PersistedInvoiceLine; index: number }) => (
    <InvoiceLineRow
      key={`${line.kind}-${index}`}
      line={line}
      index={index}
      onChange={setLine}
      onRemove={removeLine}
      locked={Boolean(lockMessage)}
      busy={savingDates}
      coverage={coverageFor(line)}
      creditEdit={line.kind === 'account_credit' ? creditEdit : undefined}
    />
  )
  const hoursLineRow = (
    row: { line: PersistedInvoiceLine; index: number },
    key: string,
  ): ReactElement => (
    <InvoiceLineRow
      key={key}
      line={row.line}
      index={row.index}
      onChange={setLine}
      onRemove={removeLine}
      locked={Boolean(lockMessage)}
      busy={savingDates}
      coverage={coverageFor(row.line)}
    />
  )
  const hoursBlockRows: ReactElement[] = []
  if (hasHoursBlock) {
    untitledHourlyRows.forEach((row, ordinal) =>
      hoursBlockRows.push(hoursLineRow(row, `hours-untitled-${ordinal}`)),
    )
    for (const role of INVOICE_HOURS_ROLE_ROWS) {
      const stored = hourlyRows.filter((row) => roleOf(row)?.tier === role.tier)
      if (stored.length === 0 && !hoursRowsOffered) continue
      hoursBlockRows.push(
        <tr className="invoice-run-hours-heading" key={`hours-heading-${role.tier}`}>
          <th colSpan={3} scope="colgroup">
            {role.title}
          </th>
        </tr>,
      )
      stored.forEach((row, ordinal) =>
        hoursBlockRows.push(hoursLineRow(row, `hours-${role.tier}-${ordinal}`)),
      )
      if (stored.length === 0) {
        const standIn = newHoursLine(role)
        hoursBlockRows.push(
          <InvoiceLineRow
            key={`hours-${role.tier}-0`}
            blank={{ title: role.title }}
            line={standIn}
            index={-1}
            onChange={(_, patch) => startHoursLine(standIn, patch)}
            onRemove={removeLine}
            busy={savingDates}
          />,
        )
      }
      if (hoursRowsOffered) {
        hoursBlockRows.push(
          <tr className="invoice-run-hours-add" key={`hours-add-${role.tier}`}>
            <td colSpan={3}>
              <button
                type="button"
                className="link-button"
                aria-label={`Add hours line under ${role.title}`}
                disabled={savingDates}
                onClick={() => addHoursLine(role)}
              >
                Add hours line
              </button>
            </td>
          </tr>,
        )
      }
    }
  }

  const applyRetainerCredit = () => {
    if (!offeredCredit) return
    setLines((current) => [...current, offeredCredit as PersistedInvoiceLine])
    setRetainerError(null)
    setSaved(false)
  }

  /**
   * Payment recorded outside the app — a check, an unlinked transfer. The
   * confirm names the two consequences worth pausing on: the invoice locks
   * (paid is a record), and any pay links already in the client's inbox stop
   * working. Refusals (processing, already paid) arrive as sentences from the
   * server and land in the same slot the retainer refusals use.
   */
  const markPaid = async () => {
    const confirmed = window.confirm(
      `Mark ${invoice.number} as paid outside the app?\n\nThis records the payment as received by hand, locks the invoice like any paid invoice, and disables any payment links already sent for it.`,
    )
    if (!confirmed) return
    setRetainerError(null)
    try {
      const updated = await markInvoicePaidRequest(invoice.id)
      onInvoiceChanged(updated)
    } catch (error) {
      sayRefusal(error instanceof Error ? error.message : 'Could not mark that paid.')
    }
  }

  /**
   * The stuck-payment fix: ask Stripe, record its answer. No confirm — this
   * writes nothing unless Stripe says the money settled, and "check with
   * Stripe" is not a decision she needs to be warned about.
   */
  const verifyPayment = async () => {
    setRetainerError(null)
    try {
      const updated = await verifyInvoicePaymentRequest(invoice.id)
      onInvoiceChanged(updated)
    } catch (error) {
      sayRefusal(error instanceof Error ? error.message : 'Could not check with Stripe.')
    }
  }

  /**
   * Void asks first, in words that say what it means for THIS invoice: a draft
   * was never seen by the client, a sent one has a live payment link that dies,
   * and a paid one is not refunded. A void is permanent, so there is no
   * "undo" to lean on. Declining sends nothing. A refusal from the server (a
   * bank payment still clearing) lands in the slot beside the buttons.
   */
  const voidInvoice = async () => {
    const who = `${invoice.number ?? 'this invoice'} for ${clientName}`
    const sentence =
      invoice.status === 'paid'
        ? `Void ${who}? This invoice is PAID. Voiding it does not refund the client and takes it out of your paid totals. This cannot be undone.`
        : invoice.status === 'draft' || invoice.status === 'reviewed'
          ? `Void ${who}? It was never sent. Generate the month again if you still need to bill it.`
          : `Void ${who}? The client already has this invoice by email, and their payment link will stop working. This cannot be undone.`
    // A billing-period anchor invoice also bills later months ahead. Voiding it withdraws
    // that: the later months bill in full (R-5), and a PAID one takes its prepaid credit with it.
    const aheadLines = invoice.lineItems.filter((line) => line.kind === 'prepayment' && line.period)
    const ahead = [...new Set(aheadLines.map((line) => getBillingPeriodLabel(line.period as string)))]
    const aheadList =
      ahead.length > 1 ? `${ahead.slice(0, -1).join(', ')} and ${ahead[ahead.length - 1]}` : ahead.join('')
    const aheadAmount = currency.format(aheadLines.reduce((sum, line) => sum + line.amount, 0))
    const aheadWarning =
      invoice.kind !== 'monthly' || ahead.length === 0
        ? ''
        : invoice.status === 'paid'
          ? ` It also prepaid ${aheadList} (${aheadAmount}): that credit goes with it, and those months will bill in full again. If the client keeps this payment, record ${aheadAmount} as credit on account (Client, Billing, Add credit) after voiding.`
          : ` It also bills ${aheadList} ahead, so those months will bill in full until this period's invoice is generated again (months already sent are billed again by it).`
    if (!window.confirm(sentence + aheadWarning)) return
    setRetainerError(null)
    const result = await onPatch({ status: 'void' })
    if (!result.ok) sayPatchRefusal(result)
  }

  /**
   * PUSH TO NEXT MONTH (featreq-40697310). The confirm sheet says, in her words,
   * what moves, what closes and what happens to an attached advance; the server
   * owns every rule and answers a refusal with the sentence. Success reloads the
   * month (this invoice moves to Voided, as "Rolled into <month>") and the run's
   * note line says where the lines went.
   */
  const pushToNextMonth = async () => {
    setRetainerError(null)
    setRollBusy(true)
    try {
      const result = await rollInvoiceForwardRequest(invoice.id)
      onNotice?.(rollForwardNotice(result, { number: invoice.number, period: invoice.period }))
      if (mountedRef.current) setRollConfirm(false)
      await onInvoiceMoved()
    } catch (err) {
      if (err instanceof ApiError && INVOICE_MOVED_CODES.has(err.code)) await onInvoiceMoved()
      sayRefusal(err instanceof Error ? err.message : 'Could not push this invoice.')
    } finally {
      if (mountedRef.current) setRollBusy(false)
    }
  }
  const undoInto = invoice.rolledIntoPeriod ? getBillingPeriodLabel(invoice.rolledIntoPeriod) : 'next month'
  const undoSentence = `Undo the push of ${invoice.number ?? 'this invoice'}: take its lines back off ${undoInto}'s invoice and rebuild ${getBillingPeriodLabel(invoice.period)}'s invoice as you left it, with a new number?`
  const undoPush = async () => {
    setRetainerError(null)
    setRollBusy(true)
    try {
      const result = await undoInvoiceRollForwardRequest(invoice.id)
      onNotice?.(
        undoRollForwardNotice(result, { number: invoice.number, period: invoice.period, clientName }),
      )
      if (mountedRef.current) setUndoConfirm(false)
      await onInvoiceMoved()
    } catch (err) {
      if (err instanceof ApiError && INVOICE_MOVED_CODES.has(err.code)) await onInvoiceMoved()
      sayRefusal(err instanceof Error ? err.message : 'Could not undo the push.')
    } finally {
      if (mountedRef.current) setRollBusy(false)
    }
  }

  /**
   * She has billed or refunded the difference. No confirm: it writes one log
   * entry, changes nothing about the money, and the flag is derived from the log
   * so it simply goes. A refusal is a sentence in the editor's own error slot.
   */
  const markAmountMismatchHandled = async () => {
    setRetainerError(null)
    setHandledBusy(true)
    try {
      const updated = await acknowledgeInvoiceAmountMismatchRequest(invoice.id)
      onInvoiceChanged(updated)
    } catch (error) {
      sayRefusal(error instanceof Error ? error.message : 'Could not mark that handled.')
    } finally {
      if (mountedRef.current) setHandledBusy(false)
    }
  }

  /**
   * A second payment becomes a credit on the client's account. The server asks
   * Stripe what it really was and writes the credit and the handled entry for
   * THIS payment in one step; no amount sent means everything the client was
   * charged. The row keeps the note: this editor reloads with the new invoice.
   */
  const applyDuplicateAsCredit = async () => {
    if (!amountMismatch?.paymentIntentId || applyAmountProblem) return
    setRetainerError(null)
    setApplyBusy(true)
    try {
      const result = await applyDuplicatePaymentAsCreditRequest(invoice.id, {
        paymentIntentId: amountMismatch.paymentIntentId,
        // What the box shows is what is credited (the server still caps it): the
        // server's own default can differ from the one drawn here (a card duplicate
        // flagged before the card flag existed, a partial refund).
        ...(applyAsked === null ? {} : { amount: applyAsked }),
      })
      onCreditApplied(
        `Added ${currency.format(result.credit.amount)} to ${creditClientName}'s credit on account`,
      )
      onInvoiceChanged(result.invoice)
    } catch (error) {
      sayRefusal(error instanceof Error ? error.message : 'Could not apply that as credit.')
    } finally {
      if (mountedRef.current) setApplyBusy(false)
    }
  }

  const unmarkPaid = async () => {
    const confirmed = window.confirm(
      `Undo the manual payment mark on ${invoice.number}?\n\nIt goes back to ${invoice.sentAt ? 'Sent' : 'Reviewed'} and can be edited and collected again.`,
    )
    if (!confirmed) return
    setRetainerError(null)
    try {
      const updated = await unmarkInvoicePaidRequest(invoice.id)
      onInvoiceChanged(updated)
    } catch (error) {
      sayRefusal(error instanceof Error ? error.message : 'Could not undo that.')
    }
  }

  const save = async () => {
    setRetainerError(null)
    // The lines and the tags that moved them go in ONE request, because the
    // server writes them in one transaction: there is no moment in which the
    // invoice bills work its own time entries disagree about.
    const entryTags = Object.entries(tagEdits).map(([entryId, edit]) => ({
      entryId,
      tag: edit.tag,
    }))
    if (creditError) return
    const result = await onPatch({
      ...(editingCredit ? { accountCreditCents: requestedCents, expectedUpdatedAt: invoice.updatedAt } : {}),
      lineItems: previewLines,
      blurb,
      ...(entryTags.length > 0 ? { entryTags } : {}),
    })
    if (result.ok) {
      setSaved(true)
      // The page moves them in local app data; the remount this save causes
      // then re-reads the tags off entries that already carry them.
      if (entryTags.length > 0) scope.onEntriesTagged?.(entryTags)
      // Keep for future invoices: the invoice is saved FIRST (it is the primary
      // act, and a refused save must keep nothing), then the client's own note.
      // A successful save always moves `updatedAt`, which REMOUNTS this editor,
      // so a sentence said in its own slot would be wiped with it: this one goes
      // to the run's banner, which survives the remount.
      if (keepPending) {
        try {
          await onKeepNote(blurb)
        } catch (error) {
          onRefusal(
            `The invoice was saved, but the note could not be kept for future invoices: ${
              error instanceof Error ? error.message : 'please try again.'
            }`,
          )
        }
      }
      return
    }
    // The row was collapsed (or the tab switched) while the request was in the
    // air: there is no editor left to speak in, so the run's banner says it.
    if (!mountedRef.current) {
      sayPatchRefusal(result)
      return
    }
    // A locked invoice refused the save outright. Say so where she is looking
    // and change NOTHING: unlike a refused credit there is no line to take back
    // out, and quietly editing the table under a message about a frozen invoice
    // would be the exact contradiction it is warning about.
    if (result.locked) {
      showError(result.message)
      return
    }
    // Any other refusal (a re-tag the server would not make, an unknown code)
    // wrote nothing: say why beside Save and leave every line, tag edit and
    // note exactly as she left them, so Save stays live for her to fix it.
    if (!result.retainer) {
      showError(result.message)
      return
    }
    // The server would not honor the credit — most often because that retainer
    // was given back somewhere else while this tab sat open. Say so HERE, beside
    // the lines it is about, and take the credit back out: leaving it in would
    // mean every subsequent save failed the same way, and the note to the client
    // she typed alongside it would never land either.
    showError(result.message)
    setLines((current) => current.filter((line) => line.kind !== 'retainer_credit'))
  }

  return (
    <div className="invoice-run-editor">
      {/* Said once, at the top, before she types into fields that will not take
          it — not as an error after a click that never had a chance. */}
      {lockMessage ? (
        <p className="invoice-run-locked" role="status">
          <Lock size={14} aria-hidden="true" />
          {lockMessage}
        </p>
      ) : null}
      {/* The one thing someone reading a four-company table needs to know
          before they read it. Quiet on purpose — it is context, not a warning. */}
      {isBillingMaster ? (
        <p className="invoice-run-master-note" role="note">
          {MASTER_BREAKDOWN_NOTE}
        </p>
      ) : null}
      {/* The lines, and BESIDE THEM the hours they were built from. Two columns
          on a wide screen, stacked below it — she asked to see the time without
          leaving the invoice, and a panel she has to scroll past the invoice to
          reach is a second screen with extra steps. */}
      <div className="invoice-run-editor-body">
        <div className="table-wrap">
        <table className="invoice-run-lines">
          {/* A master's invoice is grouped by COMPANY instead of by scope — see
              `sourceGroups`. Everything about editing a row is the same either
              way; only which block it sits in changes. */}
          {sourceGroups.length > 0
            ? sourceGroups.map((group) => (
                <tbody className="invoice-run-source" key={group.key || '__own'}>
                  <tr className="invoice-run-source-heading">
                    <th scope="colgroup">{group.name}</th>
                    {/* Over the amount column, so a company's share reads down
                        the same line its charges do. */}
                    <th className="invoice-run-source-subtotal">
                      {currency.format(group.subtotal)}
                    </th>
                    <td aria-hidden="true" />
                  </tr>
                  {group.rows.map(({ line, index }) => (
                    <InvoiceLineRow
                      key={`${line.kind}-${index}`}
                      line={line}
                      index={index}
                      onChange={setLine}
                      onRemove={removeLine}
                      locked={Boolean(lockMessage)}
                      busy={savingDates}
                      coverage={coverageFor(line)}
                      creditEdit={line.kind === 'account_credit' ? creditEdit : undefined}
                      // Ad hoc work keeps its three-way decision inside its
                      // company's block; a scoped line has none, and that absence
                      // is what makes the row scoped.
                      onModeChange={line.kind === 'adhoc' ? setAdhocMode : undefined}
                    />
                  ))}
                </tbody>
              ))
            : null}
          {sourceGroups.length > 0 ? null : (
            <tbody>
              {rowsBeforeHours.map(scopedLineRow)}
              {hoursBlockRows}
              {rowsAfterHours.map(scopedLineRow)}
            </tbody>
          )}
          {/* Out-of-scope work, set off in its own block so it can be reviewed as
              a group. Each line carries its own decision: bill it, show it for
              nothing, or leave it off entirely. */}
          {sourceGroups.length === 0 && adhocRows.length > 0 ? (
            <tbody className="invoice-run-adhoc">
              <tr className="invoice-run-adhoc-heading">
                <th colSpan={3} scope="colgroup">
                  Ad hoc — outside scope
                </th>
              </tr>
              {adhocRows.map(({ line, index }) => (
                <InvoiceLineRow
                  key={`${line.kind}-${index}`}
                  line={line}
                  index={index}
                  onChange={setLine}
                  onRemove={removeLine}
                  locked={Boolean(lockMessage)}
                  busy={savingDates}
                  onModeChange={setAdhocMode}
                />
              ))}
            </tbody>
          ) : null}
          {carriedMonths.map((month) => (
            <tbody className="invoice-run-carried" key={`carried-${month}`}>
              <tr className="invoice-run-carried-heading">
                <th colSpan={3} scope="colgroup">
                  {carriedForwardTitle(month)}
                </th>
              </tr>
              {carriedRows
                .filter(({ line }) => line.carriedFromPeriod === month)
                .map(({ line, index }) => (
                  <InvoiceLineRow
                    key={`${line.kind}-${index}`}
                    line={line}
                    index={index}
                    onChange={setLine}
                    onRemove={removeLine}
                    locked={Boolean(lockMessage)}
                    busy={savingDates}
                    onModeChange={line.kind === 'adhoc' ? setAdhocMode : undefined}
                  />
                ))}
            </tbody>
          ))}
        </table>
        </div>
        <InvoiceScopePanel
          entries={scope.entries}
          employees={scope.employees}
          checklists={scope.checklists}
          timesheetLocks={scope.timesheetLocks}
          period={invoice.period}
          tagEdits={tagEdits}
          savedAdhocModes={savedAdhocModes}
          onTagChange={stageTag}
          applicable={retag.applicable}
          blocked={blocked}
          readOnly={scope.readOnly || Boolean(lockMessage) || savingDates}
          saving={savingDates && !scope.readOnly && !lockMessage}
          isBillingMaster={isBillingMaster}
          sourceClientName={sourceClientName}
        />
      </div>

      {/* Adding a line to a paid invoice would strand it: nothing here saves,
          and the remove control beside it is gone too. */}
      {lockMessage ? null : (
        <div className="invoice-run-line-actions">
          <button
            type="button"
            className="secondary-action"
            disabled={savingDates}
            onClick={() => {
              setRetainerError(null)
              setLines((current) => [
                ...current,
                { kind: 'custom', label: '', detail: '', amount: 0 },
              ])
              setSaved(false)
            }}
          >
            <Plus size={15} />
            Add a line
          </button>
          <button
            type="button"
            className="secondary-action"
            disabled={savingDates}
            onClick={() => {
              setRetainerError(null)
              setLines((current) => [
                ...current,
                { kind: 'reimbursement', label: '', detail: '', amount: 0 },
              ])
              setSaved(false)
            }}
          >
            <Plus size={15} />
            Add reimbursement
          </button>
          {/* A true extra, not hours: it lands in the untitled charges that print
              below the sections. Said once, quietly, because the old surprise
              was an hours line turning up under Reimbursed Expenses. Only where
              the role rows above exist to be used instead. */}
          {hoursRowsOffered ? (
            <span className="invoice-run-line-help">
              Use Add a line for extra services, Add reimbursement for expenses, and Add hours line for time.
            </span>
          ) : null}
          {/* The credit, offered and never taken. Disabled rather than hidden when
              there is nothing left to credit, so a $0 invoice explains itself
              instead of quietly dropping the button she was looking for.

              The retainer is NAMED, not just priced. A client can hold more than
              one, and "Apply retainer credit ($500.00)" would not say which — this
              offers the oldest one, and she should be able to see that before
              pressing it rather than after saving. Picking between several is
              deferred; naming the one on offer is what makes that deferral safe. */}
          {offeredCredit ? (
            <button
              type="button"
              className="secondary-action"
              disabled={savingDates || offeredCredit.amount === 0}
              title={
                offeredCredit.amount === 0
                  ? 'There is nothing on this invoice left to credit'
                  : `Give back the retainer ${retainer?.number ?? ''} held for this client`.trim()
              }
              onClick={applyRetainerCredit}
            >
              <Undo2 size={15} />
              {retainer?.number
                ? `Apply retainer ${retainer.number} credit (${currency.format(Math.abs(offeredCredit.amount))})`
                : `Apply retainer credit (${currency.format(Math.abs(offeredCredit.amount))})`}
            </button>
          ) : null}
          {accountCreditOffered && accountBalance !== null && (accountBalance > 0 || accountHeldForLater > 0) ? (
            <button
              type="button"
              className="secondary-action"
              disabled={savingDates || accountBusy || dirty || localTotal <= 0 || accountBalance <= 0}
              title={
                dirty
                  ? 'Save your changes first, then apply the credit'
                  : localTotal <= 0
                    ? 'There is nothing on this invoice left to credit'
                    : accountBalance <= 0
                      ? `${currency.format(accountHeldForLater)} on account is prepaid for later months and is applied on those invoices`
                      : `${currency.format(accountBalance)} on account for this client`
              }
              onClick={() =>
                void changeAccountCredit(applyAccountCreditRequest, 'Could not apply the credit.')
              }
            >
              <Undo2 size={15} />
              Apply credit on account
            </button>
          ) : null}
        </div>
      )}
      {/* What was drawn, and the way back. Remove is the server's act (it hands
          the draws back to the credits) so it waits behind unsaved edits like Apply;
          the trash icon on the line itself still takes it off locally for Save. */}
      <InvoiceAdvanceSection invoice={invoice} disabled={Boolean(lockMessage) || dirty || busy || savingDates} onChanged={onInvoiceChanged} />
      {accountLine ? (
        <p className="invoice-run-retainer-note" data-testid="account-credit-applied">
          {editingCredit || (canResizeCredit && automaticCents !== Math.round(savedCredit * 100)) ? 'Saved credit' : 'Credit applied'} {currency.format(Math.abs(accountLine.amount))}.
          {lockMessage ? null : (
            <>
              {' '}
              <button
                type="button"
                className="link-button"
                aria-label="Remove credit on account from this invoice"
                disabled={savingDates || accountBusy || dirty}
                title={dirty ? 'Save your changes first' : 'Give the credit back to the client\'s account'}
                onClick={() =>
                  void changeAccountCredit(removeAccountCreditRequest, 'Could not remove the credit.')
                }
              >
                Remove credit
              </button>
            </>
          )}
        </p>
      ) : null}
      {/* The whole retainer does not always fit. Saying so beside the button is
          what stops the remainder looking like a rounding error later. */}
      {offeredCredit && retainer && Math.abs(offeredCredit.amount) < retainer.total ? (
        <p className="invoice-run-retainer-note">
          {currency.format(retainer.total)} is held on account; this invoice can take{' '}
          {currency.format(Math.abs(offeredCredit.amount))} of it. Applying it here settles the
          retainer in full — the rest is yours to return outside the app.
        </p>
      ) : null}
      {/* The credit the last save would not honor. It sits with the lines rather
          than in the run's banner because it is about them, and because the
          credit line has just been taken back out — the message is the only
          record of why the table changed. */}
      {retainerError ? (
        <p className="invoice-run-error" role="alert" ref={errorSlotRef}>
          {retainerError}
        </p>
      ) : null}

      {coverageError ? (
        <p className="invoice-run-error" role="alert">
          {coverageError}
        </p>
      ) : null}

      {/* What the AI made of this draft. A NOTE beside the lines: it changes no
          amount, moves no status and disables nothing — see the badge in the
          row, which is the same verdict at a glance. Absent entirely on an
          unrated invoice, which is every invoice from before this shipped. */}
      {review ? (
        <div className="invoice-run-ai" role="group" aria-label="AI review">
          <div className="invoice-run-ai-head">
            <AiConfidenceBadge review={review} rating={rating} />
            <button
              type="button"
              className="secondary-action"
              disabled={rating}
              title="Read this invoice again and rate it now"
              onClick={() => void reRate()}
            >
              <RefreshCw size={15} />
              {rating ? 'Rating…' : 'Re-rate'}
            </button>
          </div>
          <p className="invoice-run-ai-summary">{review.summary}</p>
          {/* Quiet on purpose. It is a note about the note, and the invoice is
              perfectly approvable without acting on it. */}
          {reviewIsStale(invoice, review) ? (
            <p className="invoice-run-ai-stale">
              Rated before your latest edits — re-rate to refresh.
            </p>
          ) : null}
          {review.concerns.length > 0 ? (
            <ul className="invoice-run-ai-concerns">
              {review.concerns.map((concern, index) => (
                <li
                  key={`${concern.line}-${index}`}
                  className={concern.severity === 'warn' ? 'is-warn' : 'is-info'}
                >
                  <span className="invoice-run-ai-concern-line">{concern.line}</span>
                  <span className="invoice-run-ai-concern-issue">{concern.issue}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {review.questions.length > 0 ? (
            <div className="invoice-run-ai-questions">
              {review.questions.map((question) => {
                // An answered question stops being a question: it stays on the
                // card as the RECORD of what was decided, in the same Q — A
                // shape the Updates board uses for an answered clarification.
                if (question.answer !== null) {
                  return (
                    <p className="invoice-run-ai-answered" key={question.id}>
                      {`Q: ${question.question} — A: ${question.answer}`}
                    </p>
                  )
                }
                if (question.skipped) {
                  return (
                    <p className="invoice-run-ai-answered" key={question.id}>
                      {`Q: ${question.question} — skipped`}
                    </p>
                  )
                }
                // The at-approve panel is asking this one right now. Two boxes
                // for the same question, on the same screen, is one box too
                // many — and the panel is the one she is looking at.
                if (approving) return null
                const posting = answerBusyId === question.id
                return (
                  <div className="invoice-run-ai-question" key={question.id}>
                    <label className="field">
                      <span>{question.question}</span>
                      <textarea
                        className="input"
                        rows={2}
                        aria-label={question.question}
                        placeholder="A sentence is plenty — or skip it."
                        readOnly={savingDates}
                        value={answerDrafts[question.id] ?? ''}
                        onChange={(event) => setAnswerDraft(question.id, event.target.value)}
                      />
                    </label>
                    <div className="invoice-run-ai-question-actions">
                      <button
                        type="button"
                        className="secondary-action"
                        disabled={posting || !(answerDrafts[question.id] ?? '').trim()}
                        onClick={() => void submitAnswer(question.id, false)}
                      >
                        {posting ? 'Saving…' : 'Answer'}
                      </button>
                      <button
                        type="button"
                        className="ghost-action"
                        disabled={posting}
                        onClick={() => void submitAnswer(question.id, true)}
                      >
                        Skip
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          ) : null}
          {aiError ? (
            <p className="invoice-run-error" role="alert">
              {aiError}
            </p>
          ) : null}
        </div>
      ) : canRate ? (
        // The same card with nothing in it yet. Deliberately not a badge on the
        // row: "not rated" is the state of every invoice built before this
        // shipped, and forty rows announcing it would be noise.
        <div className="invoice-run-ai" role="group" aria-label="AI review">
          <div className="invoice-run-ai-head">
            <p className="invoice-run-ai-summary">This invoice hasn’t been rated.</p>
            <button
              type="button"
              className="secondary-action"
              disabled={rating}
              title="Have the AI read this invoice and rate it"
              onClick={() => void reRate()}
            >
              <RefreshCw size={15} />
              {rating ? 'Rating…' : 'Rate with AI'}
            </button>
          </div>
          {aiError ? (
            <p className="invoice-run-error" role="alert">
              {aiError}
            </p>
          ) : null}
        </div>
      ) : null}

      <label className="field invoice-run-blurb">
        <span>Note to the client</span>
        <textarea
          className="input"
          rows={2}
          value={blurb}
          readOnly={Boolean(lockMessage) || savingDates}
          maxLength={INVOICE_NOTE_MAX_LENGTH}
          placeholder="Optional note shown on the invoice."
          onChange={(event) => {
            setRetainerError(null)
            setBlurb(event.target.value)
            setSaved(false)
          }}
        />
      </label>
      {/* Where the note applies. Offered only while the box is editable, and its
          helper says what is TRUE of the selected choice: nothing carries to
          the next invoice unless "Keep" is chosen and saved. */}
      {lockMessage ? null : (
        <fieldset className="invoice-run-blurb-scope" disabled={savingDates}>
          <legend className="visually-hidden">Where this note applies</legend>
          <label>
            <input
              type="radio"
              name={`invoice-note-scope-${invoice.id}`}
              checked={noteScope === 'invoice'}
              onChange={() => setNoteScope('invoice')}
            />{' '}
            This invoice only
          </label>
          <label>
            <input
              type="radio"
              name={`invoice-note-scope-${invoice.id}`}
              checked={noteScope === 'keep'}
              onChange={() => setNoteScope('keep')}
            />{' '}
            Keep for future invoices
          </label>
          <small className="field-helper invoice-run-blurb-helper">
            {noteScopeHelper(noteScope, blurb, keptNote)}
          </small>
        </fieldset>
      )}

      {payError ? (
        <p className="invoice-run-error" role="alert">
          {payError}
        </p>
      ) : null}

      {sendError ? (
        <p className="invoice-run-error" role="alert">
          {sendError}
        </p>
      ) : null}

      {/* Billing period: a later month whose prepayment is not paid. It asks; it never
          decides for her. */}
      {prepaymentAsk ? (
        <PrepaymentHoldNotice
          message={prepaymentAsk.message}
          canOverride={prepaymentAsk.canOverride}
          overrideLabel={prepaymentAsk.review ? 'Mark reviewed anyway' : 'Send anyway'}
          busy={sendBusy || busy}
          onOverride={() =>
            prepaymentAsk.review
              ? void reviewOrSayWhy(true)
              : void sendInvoice(prepaymentAsk.to, prepaymentAsk.extra, true)
          }
          onDismiss={() => setPrepaymentAsk(null)}
        />
      ) : null}

      {/* The client is holding the earlier version. A STATUS, not an alert: it
          is news, not a failure, and a refusal above keeps the page's one alert.
          Read off the invoice the server marked, so it survives the remount a
          save causes, shows again when she comes back tomorrow, and is gone the
          moment a send lands (the new send is later than the edit). Only while
          the editor is clean: with edits pending, Save is the next move and
          Send is disabled anyway. */}
      {/* The region is ALWAYS mounted, empty when there is nothing to say: a
          live region that appears together with its text is not reliably
          announced, one that already exists and then fills is. The button is
          named for what it does, because the footer has a "Send again" of its
          own and two buttons with one name are not two choices to a screen
          reader. */}
      <div className="invoice-run-resend" role="status">
        {invoice.changedSinceSent && invoice.status === 'sent' && !dirty && !noEmail ? (
          <>
            <span>{CHANGED_SINCE_SENT_NOTICE}</span>
            <button
              type="button"
              className="secondary-action"
              aria-label="Send again with your changes"
              disabled={busy || savingDates || sendBusy || optedOut || recipients.to.length === 0}
              title={
                optedOut
                  ? 'This client is invoiced outside the app'
                  : (recipients.reason ?? 'Email this invoice to the client again')
              }
              onClick={startSend}
            >
              <Mail size={15} />
              {sendBusy ? 'Sending…' : 'Send again'}
            </button>
          </>
        ) : null}
      </div>

      {paymentLink ? (
        <div className="invoice-run-paylink">
          <span className="invoice-run-paylink-label">
            Send this to the client. It stays valid until the invoice is paid. They pay by bank
            transfer, which clears in about 4 business days, so the invoice will read “processing”
            until then.
          </span>
          <div className="invoice-run-paylink-row">
            <input className="input" readOnly value={paymentLink} aria-label="Payment link" />
            <button
              type="button"
              className="secondary-action"
              onClick={() => {
                void navigator.clipboard?.writeText(paymentLink)
                setCopied(true)
              }}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      ) : null}

      {/* Who this would go to, BEFORE anything is sent. Named, not counted:
          "the contacts on file" was never something she could check. */}
      {/* A never-email client has nobody this goes to, so the recipients block
          (and its missing-address alert) gives way to one plain statement of
          what happens instead. */}
      {noEmail ? (
        invoice.status === 'void' ? null : (
          <p className="invoice-run-recipients invoice-run-not-emailed" role="note">
            {NOT_EMAILED_NOTE}.{' '}
            {invoice.status === 'draft' || invoice.status === 'reviewed'
              ? 'Mark reviewed also marks this invoice sent, without sending anything.'
              : invoice.sentAt
                ? `Marked sent ${formatSentOn(invoice.sentAt)}.${
                    unfinishedCreditPayment ? ' Finish marking this paid by credit.' : ''
                  }`
                : ''}
          </p>
        )
      ) : (
        <div className="invoice-run-recipients">
          {recipients.to.length > 0 ? (
            <>
              <span className="invoice-run-recipients-label">
                Goes to {recipientCountLabel(recipients.to.length)}
              </span>
              <ul>
                {recipients.details.map((detail) => (
                  <li key={detail.email}>{formatInvoiceRecipient(detail)}</li>
                ))}
              </ul>
            </>
          ) : (
            <p className="invoice-run-error" role="alert">
              {recipients.reason}
            </p>
          )}
        </div>
      )}

      {/* The durable receipt for a send — there is no toast, because the editor
          remounts on the server's new invoice and a toast would not survive it.
          Collapsed to the headline, because the addresses are the answer to a
          question that only comes up when someone says it never arrived. */}
      {lastSent ? (
        <details className="invoice-run-sent">
          <summary>
            Sent {formatSentOn(lastSent.at)} to {recipientCountLabel(lastSent.to.length)}{' '}
            {/* What the mail provider then did with it. Silent until it says
                something — see InvoiceDeliveryBadge. */}
            <InvoiceDeliveryBadge emailLog={invoice.emailLog} />
          </summary>
          <ul>
            {lastSent.to.map((email) => (
              <li key={email}>
                {email}
                {lastSent.oneTime?.includes(email) ? ' (this send only)' : ''}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {/* The newest payment reminder that left (featreq-3f1d63b6). A record,
          like the send line above: quiet, and read off the invoice. */}
      {lastReminder ? (
        <p className="invoice-run-reminded">
          Last reminded {formatSentOn(lastReminder.at)}
          {lastReminder.auto ? ' (automatic)' : ''} to {recipientCountLabel(lastReminder.to.length)}
        </p>
      ) : null}
      {reminderUnrecorded ? (
        <p className="invoice-run-reminded" role="status">
          {REMINDER_UNRECORDED}
        </p>
      ) : null}
      {clearedFailure ? (
        <p className="invoice-run-reminded">
          Payment failed {formatSentOn(clearedFailure.failedAt)}; cleared by a reminder{' '}
          {formatSentOn(clearedFailure.clearedAt)}.
        </p>
      ) : null}

      {/* What went wrong, in Stripe's words, and what to do about it. A bank
          attempt spends its Checkout session, so that link is dead; a card
          decline leaves its session open, so "may" is the honest word. Either
          way "call them" and "send it again" are the two moves — a fresh link
          rides on the re-send. */}
      {paymentFailure ? (
        <p className="invoice-run-error invoice-run-payment-failed" role="alert">
          <strong>Payment failed {formatSentOn(paymentFailure.at)}</strong>
          {paymentFailure.detail ? ` — ${paymentFailure.detail}` : ''}
          <br />
          The client's Pay link still works for a retry. Follow up with the client, then send
          the invoice again if they need it — or mark it paid if they pay another way.
        </p>
      ) : null}

      {/* The bank received a different amount than this invoice's total. The
          payment is recorded exactly as it arrived; what is left is a decision -
          bill or refund the difference - and this stays until she says it is
          done. Shown on a paid invoice too: nothing else on it says so. */}
      {amountMismatch && invoice.status !== 'void' ? (
        <div className="invoice-run-error invoice-run-amount-mismatch" role="alert">
          <p>{amountMismatchNotice(amountMismatch, paymentInProgress(invoice))}</p>
          <button
            type="button"
            className="secondary-action"
            disabled={handledBusy || applyBusy}
            onClick={() => void markAmountMismatchHandled()}
          >
            Mark as handled
          </button>
          {amountMismatch.reason === 'duplicate' && amountMismatch.paymentIntentId ? (
            <>
              <button
                type="button"
                className="secondary-action"
                disabled={handledBusy || applyBusy}
                onClick={() => {
                  setApplyAmount(applyDefault === null ? '' : applyDefault.toFixed(2))
                  setApplyOpen(true)
                }}
              >
                Apply as credit
              </button>
            </>
          ) : null}
          {applyOpen ? (
            <div role="group" aria-label="Apply as credit" className="invoice-run-apply-credit">
              {applyBreakdown && applyReceived !== null && applyDefault !== null ? (
                <p>
                  {`Charged ${currency.format(applyReceived)} (includes ${currency.format(applyBreakdown.feeCents / 100)} card fee) - credit ${currency.format(applyDefault)}`}
                </p>
              ) : null}
              <p>
                {applyDefault === null
                  ? `Add everything Stripe collected for it to ${creditClientName}'s credit on account.`
                  : `Add ${currency.format(applyAsked !== null && !applyAmountProblem ? applyAsked : applyDefault)} to ${creditClientName}'s credit on account.`}{' '}
                The invoice itself does not change.
              </p>
              <label>
                Credit amount
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={applyAmount}
                  onChange={(event) => setApplyAmount(event.target.value)}
                />
              </label>
              {applyAmountProblem ? <p role="alert">{applyAmountProblem}</p> : null}
              <button
                type="button"
                className="secondary-action"
                disabled={applyBusy || Boolean(applyAmountProblem)}
                onClick={() => void applyDuplicateAsCredit()}
              >
                {applyBusy
                  ? 'Adding…'
                  : applyAsked === null || applyAmountProblem
                    ? applyDefault === null
                      ? 'Add to credit'
                      : `Add ${currency.format(applyDefault)} to credit`
                    : `Add ${currency.format(applyAsked)} to credit`}
              </button>
              <button
                type="button"
                className="secondary-action"
                disabled={applyBusy}
                onClick={() => setApplyOpen(false)}
              >
                Cancel
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Past the thirty-day line. Both moves named, because neither is obvious:
          Send again is a nudge and nothing more — it does NOT move the line, the
          line was set by the FIRST send and stays there until this is paid — and
          plenty of these are already settled by a check nobody recorded. An
          invoice with an unresolved payment failure never reaches here: that
          notice above is the one to act on. */}
      {pastDue ? (
        <p className="invoice-run-error invoice-run-past-due" role="alert">
          {/* `sentAt` can be null here: an invoice whose status was set another
              way (an older Payment link press, say) may carry none,
              and `formatSentOn('')` renders "sent , past the…". */}
          <strong>Past due</strong>
          {invoice.sentAt ? `: sent ${formatSentOn(invoice.sentAt)}, past the` : ': past the'} 30-day
          line since {formatPastDueLine(pastDue.dueDate)}.
          <br />
          {noEmail
            ? 'Follow up with the client, or Mark paid if it was settled another way.'
            : 'Send again to nudge, or Mark paid if it was settled another way.'}
        </p>
      ) : null}

      {/* Send reminder's confirm: who it goes to, before anything leaves. */}
      {reminding ? (
        <ReminderConfirm
          invoice={invoice}
          details={recipients.details}
          busy={busy}
          sending={remindBusy}
          onSend={(to, extra) => {
            setSendError(null)
            void sendReminder(to, extra)
          }}
          onCancel={() => setReminding(false)}
        />
      ) : null}

      {picking ? (
        <RecipientPicker
          label={`${invoice.number ? `Invoice ${invoice.number}` : 'This invoice'} for ${clientName}`}
          details={recipients.details}
          busy={sendBusy}
          onSend={(to, extra) => void sendInvoice(to, extra)}
          onCancel={() => setPicking(false)}
        />
      ) : null}

      {/* The one moment she is certainly looking at this invoice is the moment
          before she approves it, so that is where the AI's questions are put.
          Both buttons approve — this captures an answer if she has one and gets
          out of the way if she does not. */}
      {approving ? (
        <div className="invoice-run-ai-approve" role="group" aria-label="Before you approve">
          <p className="invoice-run-ai-approve-prompt">
            Before you approve — answering is optional, and either button marks this reviewed.
          </p>
          {unansweredQuestions.map((question) => (
            <label className="field" key={question.id}>
              <span>{question.question}</span>
              <textarea
                className="input"
                rows={2}
                aria-label={question.question}
                placeholder="A sentence is plenty — or leave it blank."
                readOnly={savingDates}
                value={answerDrafts[question.id] ?? ''}
                onChange={(event) => setAnswerDraft(question.id, event.target.value)}
              />
            </label>
          ))}
          <div className="invoice-run-ai-approve-actions">
            <button
              type="button"
              className="primary-action"
              disabled={busy || approveBusy || savingDates}
              onClick={() => void finishApprove(true)}
            >
              {approveBusy ? 'Approving…' : 'Answer & approve'}
            </button>
            <button
              type="button"
              className="secondary-action"
              disabled={busy || approveBusy || savingDates}
              onClick={() => void finishApprove(false)}
            >
              Skip &amp; approve
            </button>
            <button
              type="button"
              className="ghost-action"
              disabled={approveBusy}
              onClick={() => setApproving(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {previewOpen ? (
        <InvoicePreviewModal
          invoiceId={invoice.id}
          invoiceLabel={`${invoice.number ? `Invoice ${invoice.number}` : 'This invoice'} for ${clientName}`}
          onClose={() => setPreviewOpen(false)}
        />
      ) : null}
      {/* Push to next month's confirm sheet (featreq-40697310): what moves, what
          closes, what happens to an attached advance. Nothing is sent until she
          presses the button in it. */}
      {rollConfirm ? (
        <div className="invoice-run-remind-confirm invoice-run-roll-confirm" role="group" aria-label="Push to next month">
          <p className="invoice-run-remind-prompt">{rollForwardConfirmText(invoice)}</p>
          <div className="invoice-run-remind-actions">
            <button
              type="button"
              className="primary-action"
              disabled={rollBusy || busy}
              onClick={() => void pushToNextMonth()}
            >
              {rollBusy ? 'Pushing…' : `Push to ${rollTargetLabel}`}
            </button>
            <button
              type="button"
              className="ghost-action"
              disabled={rollBusy}
              onClick={() => setRollConfirm(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      {undoConfirm ? (
        <div className="invoice-run-remind-confirm invoice-run-roll-confirm" role="group" aria-label="Undo push">
          <p className="invoice-run-remind-prompt">{undoSentence}</p>
          <div className="invoice-run-remind-actions">
            <button
              type="button"
              className="primary-action"
              disabled={rollBusy || busy}
              onClick={() => void undoPush()}
            >
              {rollBusy ? 'Undoing…' : 'Undo the push'}
            </button>
            <button
              type="button"
              className="ghost-action"
              disabled={rollBusy}
              onClick={() => setUndoConfirm(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      <div className="invoice-run-editor-footer">
        <span className="invoice-run-running-total">
          {creditError ? 'Check the credit amount' : `Total ${currency.format(localTotal)}`}
          {dirty ? ' · unsaved' : ''}
        </span>
        <div className="invoice-run-editor-actions">
          {/* Prints through the SAME document the per-client view uses, so
              there is one printed format rather than two that drift. */}
          <button
            type="button"
            className="secondary-action"
            disabled={dirty}
            title={dirty ? 'Save your changes first' : 'Print this invoice'}
            onClick={onPrint}
          >
            <Printer size={15} />
            Print
          </button>
          {/* Exactly what the client receives - the email and the PDF, built by
              the server with the same code as Send - on any invoice that can
              still go out, drafts included: the point is to look BEFORE Mark
              reviewed. Nothing is sent or saved from it. */}
          {invoice.status !== 'void' ? (
            <button
              type="button"
              className="secondary-action"
              disabled={dirty}
              title={
                dirty
                  ? 'Save your changes first'
                  : 'See the email and the PDF exactly as the client will receive them'
              }
              onClick={() => setPreviewOpen(true)}
            >
              <Eye size={15} />
              Preview
            </button>
          ) : null}
          {lockMessage ? null : (
            <button
              type="button"
              className="secondary-action"
              disabled={busy || savingDates || !dirty || Boolean(creditError)}
              onClick={save}
            >
              {saved && !dirty ? 'Saved' : 'Save changes'}
            </button>
          )}
          {/* While the panel above is up, this button IS that panel — leaving
              it here too would offer two ways to approve, one of which throws
              away the answers she is in the middle of typing. */}
          {/* A never-email client's REVIEWED invoice keeps this button: review is
              the last step for them, and the server marks the invoice sent when
              it lands - so an invoice reviewed before the switch went on (or one
              whose stamp failed) finishes the same way. */}
          {(invoice.status === 'draft' ||
            (noEmail && invoice.status === 'reviewed') ||
            unfinishedCreditPayment) &&
          !approving ? (
            <button
              type="button"
              className="primary-action"
              disabled={busy || savingDates || dirty || coverageUnconfirmed}
              title={
                dirty
                  ? 'Save your changes first'
                  : coverageUnconfirmed
                    ? // The server refuses this too — saying so here is what stops
                      // the refusal arriving as a surprise after the click.
                      'Confirm the covered dates above first'
                    : unfinishedCreditPayment
                      ? 'Finish marking this paid by credit'
                      : noEmail
                        ? 'Mark this invoice reviewed and sent. Nothing is emailed.'
                        : 'Mark this invoice reviewed'
              }
              onClick={markReviewed}
            >
              Mark reviewed
            </button>
          ) : null}
          {invoice.status === 'reviewed' ? (
            <button
              type="button"
              className="secondary-action"
              disabled={busy || savingDates}
              onClick={() => void backToDraft()}
            >
              Back to draft
            </button>
          ) : null}
          {/* Payment link. Brittany is not the payer, so this does NOT open
              Checkout — it hands back a URL for her to send. It only hands the
              link back again, so it is offered on an invoice that has been
              sent (a past-due one is still sent) and nowhere before that; the
              server refuses it too, rather than marking a draft sent. */}
          {(invoice.status === 'sent' || invoice.status === 'overdue') &&
          invoice.total > 0 &&
          !noEmail ? (
            <button
              type="button"
              className="secondary-action"
              disabled={busy || savingDates || payBusy || dirty || optedOut}
              title={
                dirty
                  ? 'Save your changes first'
                  : optedOut
                    ? 'This client is invoiced outside the app'
                    : 'Create a bank-transfer payment link to send to this client'
              }
              onClick={() => void createLink()}
            >
              <LinkIcon size={15} />
              {/* Not "New payment link" any more: pressing it twice gives back
                  the SAME durable link, because the token is minted once and
                  kept. "New" promised a replacement it never made. */}
              {payBusy ? 'Creating…' : 'Payment link'}
            </button>
          ) : null}
          {/* Emails the invoice. The pay link inside it is minted fresh by the
              server on every send, so "Send again" is safe — the client never
              gets an expired Checkout URL. A draft is shown but not sendable:
              review comes before send, and the button that does it is right
              here. */}
          {invoice.status !== 'void' && !noEmail ? (
            <button
              type="button"
              className="secondary-action"
              disabled={
                busy ||
                savingDates ||
                sendBusy ||
                dirty ||
                optedOut ||
                invoice.status === 'draft' ||
                recipients.to.length === 0
              }
              title={
                dirty
                  ? 'Save your changes first'
                  : optedOut
                    ? 'This client is invoiced outside the app'
                    : invoice.status === 'draft'
                      ? 'Mark this invoice reviewed first'
                      : // Say WHY rather than sit there dead: a 409 after the
                        // click was the old answer to this.
                        (recipients.reason ?? 'Email this invoice to the client')
              }
              onClick={startSend}
            >
              <Mail size={15} />
              {sendBusy ? 'Sending…' : lastSent ? 'Send again' : 'Send'}
            </button>
          ) : null}
          {/* Send reminder (featreq-3f1d63b6): a short email with the SAME pay
              link, for an invoice that is out and unpaid. Manual only. Off, with
              the server's own reason, wherever the server would refuse it;
              asks first, naming who it goes to. Never changes the sent date,
              status, due date or autopay. Not offered at all to a never-email
              client, like Send (the server refuses it too); an opted-out
              client's stays, disabled with the reason, like their Send. */}
          {invoice.status !== 'void' && !noEmail ? (
            <button
              type="button"
              className="secondary-action"
              disabled={
                busy ||
                savingDates ||
                sendBusy ||
                remindBusy ||
                reminding ||
                dirty ||
                reminderUnrecorded ||
                reminderCode !== null ||
                recipients.to.length === 0
              }
              title={
                dirty
                  ? 'Save your changes first'
                  : reminderUnrecorded
                    ? REMINDER_UNRECORDED
                    : reminderCode
                    ? REMINDER_REFUSAL_TIPS[reminderCode]
                    : recipients.to.length === 0
                      ? (recipients.reason ?? 'No email address on file')
                      : 'Email the client a short reminder with the same pay link'
              }
              onClick={() => {
                setSendError(null)
                setReminding(true)
              }}
            >
              <Mail size={15} />
              {remindBusy ? 'Reminding…' : 'Send reminder'}
            </button>
          ) : null}
          {/* The quiet way to add an address for this one send. Beside Send, not
              instead of it: the one-click Send is unchanged. Open to a client
              with one address, or none, which Send cannot reach. */}
          {invoice.status !== 'void' && !noEmail ? (
            <button
              type="button"
              className="invoice-send-others"
              disabled={
                busy || savingDates || sendBusy || dirty || optedOut || invoice.status === 'draft'
              }
              title={
                dirty
                  ? 'Save your changes first'
                  : optedOut
                    ? 'This client is invoiced outside the app'
                    : invoice.status === 'draft'
                      ? 'Mark this invoice reviewed first'
                      : 'Email this invoice to an address that is not on file, just this once'
              }
              onClick={startSendToOthers}
            >
              Send to other addresses...
            </button>
          ) : null}
          {/* Money that arrived outside the app. Offered exactly where the
              server allows it — draft, reviewed, sent, overdue — and not on
              processing, where a real debit is mid-flight and the webhook owns
              the answer. */}
          {['draft', 'reviewed', 'sent', 'overdue'].includes(invoice.status) ? (
            <button
              type="button"
              className="secondary-action"
              disabled={busy || savingDates || dirty}
              title={
                dirty
                  ? 'Save your changes first'
                  : 'Record that this invoice was paid outside the app (check, direct transfer)'
              }
              onClick={() => void markPaid()}
            >
              Mark paid
            </button>
          ) : null}
          {/* A processing invoice that Stripe may have already settled — the
              webhook can be lost or arrive out of order. This asks Stripe and
              records only its answer, which is why it sits where Mark paid
              deliberately does not. */}
          {invoice.status === 'processing' ? (
            <button
              type="button"
              className="secondary-action"
              disabled={busy || savingDates}
              title="Ask Stripe whether this payment has settled, and mark the invoice paid if it has"
              onClick={() => void verifyPayment()}
            >
              Verify with Stripe
            </button>
          ) : null}
          {/* A retainer recorded as paid outside the app was never sent from
              here, so there is no "sent" for an undo to return it to - it is
              voided instead (the server refuses the undo as well). */}
          {invoice.status === 'paid' &&
          invoice.paymentMethod === 'manual' &&
          invoice.recordedOutsideApp !== true &&
          !recordedRetainerNeverSent(invoice) ? (
            <button
              type="button"
              className="secondary-action"
              disabled={busy || savingDates}
              title="This invoice was marked paid by hand — undo returns it to be collected"
              onClick={() => void unmarkPaid()}
            >
              Undo manual payment
            </button>
          ) : null}
          {invoice.status !== 'void' ? (
            <button
              type="button"
              className="secondary-action"
              disabled={
                busy || savingDates || scope.previewMode || invoice.status === 'processing'
              }
              title={
                scope.previewMode
                  ? 'Disabled in preview mode'
                  : invoice.status === 'processing'
                    ? 'A bank payment is still clearing on this invoice'
                    : 'Void this invoice — it stays on the record and can be rebuilt by generating again'
              }
              onClick={() => void voidInvoice()}
            >
              Void
            </button>
          ) : null}
          {/* Push to next month (featreq-40697310), beside Void: an unsent monthly
              invoice too small to send closes and its lines move onto next
              month's. Off, with the reason, wherever the server would refuse. */}
          {invoice.kind === 'monthly' && (invoice.status === 'draft' || invoice.status === 'reviewed') ? (
            <button
              type="button"
              className="secondary-action"
              disabled={busy || savingDates || dirty || rollBusy || scope.previewMode || rollBlocked !== null}
              title={
                scope.previewMode
                  ? 'Disabled in preview mode'
                  : dirty
                    ? 'Save your changes first'
                    : (rollBlocked ??
                      `Close this invoice and move everything on it onto ${rollTargetLabel}'s invoice`)
              }
              onClick={() => {
                setRetainerError(null)
                setRollConfirm(true)
              }}
            >
              <CalendarClock size={15} />
              Push to next month
            </button>
          ) : null}
          {/* The undo, on a pushed invoice, while the month it went into has not
              gone out. */}
          {invoice.status === 'void' && invoice.rolledIntoPeriod ? (
            <button
              type="button"
              className="secondary-action"
              disabled={
                busy || rollBusy || scope.previewMode || invoice.rollUndo?.allowed === false
              }
              title={
                scope.previewMode
                  ? 'Disabled in preview mode'
                  : invoice.rollUndo?.allowed === false
                    ? (invoice.rollUndo.reason ?? 'This push cannot be undone.')
                    : `Take these lines back off ${getBillingPeriodLabel(invoice.rolledIntoPeriod)}'s invoice and build this month's invoice again`
              }
              onClick={() => {
                setRetainerError(null)
                setUndoConfirm(true)
              }}
            >
              <Undo2 size={15} />
              Undo push
            </button>
          ) : null}
        </div>
      </div>
      {/* Why Push (or Undo) is off, said where she can read it: a title is hover-only. */}
      {rollBlocked && invoice.kind === 'monthly' && (invoice.status === 'draft' || invoice.status === 'reviewed') ? (
        <p className="invoice-run-roll-blocked">Push to next month: {rollBlocked}</p>
      ) : null}
      {invoice.status === 'void' && invoice.rolledIntoPeriod && invoice.rollUndo?.allowed === false ? (
        <p className="invoice-run-roll-blocked">Undo push: {invoice.rollUndo.reason}</p>
      ) : null}
    </div>
  )
}
