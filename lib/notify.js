/**
 * Phase 5: Single notification abstraction.
 *
 * Always persists to the notifications collection (drives the in-app bell).
 * If RESEND_API_KEY + EMAIL_FROM env vars are set, also sends an email via
 * the Resend HTTP API using built-in fetch. Email failures are logged but
 * never thrown — in-app notifications are the source of truth.
 *
 * Reusable for future "monthly invoice ready to send" cron (event:
 * 'invoice_ready' is wired but unused in v1).
 */

import { isEmailEnabledForEvent } from './notification-prefs.js'

const KNOWN_EVENTS = new Set([
  'task_assigned',
  'case_advanced',
  'case_completed',
  'invoice_ready',
  'time_entry_manual',
  'time_entry_rejected',
  // Payroll review (featreq-0b4e42a1): an owner removed an entry of yours from
  // your time, with the reason and the hours taken off; or put it back.
  'time_entry_denied',
  'time_entry_restored',
  // Payroll approvals ship 3 (featreq-2f5e9874): an owner approved your week for
  // payroll (it is locked), or reopened it with a reason.
  'payroll_week_approved',
  'payroll_week_reopened',
  'waiting_cleared',
  'waiting_on_requested',
  'waiting_on_done',
  'waiting_on_question',
  'waiting_on_cancelled',
  'checklist_deletion_requested',
  'checklist_item_deletion_requested',
  'task_edit_requested',
  'task_edit_approved',
  'task_edit_rejected',
  'update_created',
  'update_status_changed',
  // Quiet skip (lib/checklist-skip.js). Same channel as everything else here —
  // the bell, and the email side when the recipient hasn't opted out.
  'checklist_skipped',
  // Push: the same task, kept alive on a new date. Same recipients, same
  // channel — what the owner is told is that a recurring task moved and why.
  'checklist_pushed',
  // Skip a step (featreq-7e1827e0): the step before yours was skipped and yours is
  // open now - or, to the owner, it was skipped and the next step could not open.
  'checklist_step_skipped',
  'task_created_by_staff',
  // A client's invoice email came back undeliverable, or the client's provider
  // marked it as spam. Owners only — it is theirs to chase.
  'invoice_email_bounced',
  // A sent invoice has passed the firm's thirty-day line and is still owed.
  // Owners only, and ONCE per invoice — the marker that makes it once lives on
  // the invoice's own email log (db/store.js recordInvoicePastDueNoticed).
  'invoice_past_due',
  // A client paid an amount that differs from the invoice total. Owners only,
  // once per mismatch (lib/payment-amount-mismatch.js flagPaymentAmountMismatch).
  'invoice_amount_mismatch',
  // A client's payment failed (a declined card, a returned bank debit). Owners
  // only; the webhook has sent it since the payment-failed work, but it was never
  // listed here, so every one logged "Unknown event ... persisting anyway".
  'invoice_payment_failed',
  // Money arrived for an invoice that is VOIDED (lib/payment-amount-mismatch.js
  // flagPaymentOnVoidedInvoice), or a second payment for one already PAID
  // (flagDuplicatePayment). Owners only, once per payment: each needs a refund or
  // a re-application by hand.
  'invoice_payment_on_voided',
  'invoice_payment_duplicate',
  // The payment a credit on account came from (or an ordinary paid invoice's
  // payment) was refunded or disputed in Stripe. Owners only, once per Stripe
  // event; never voids anything, the owner decides.
  'invoice_credit_refunded',
  // A prospect sent back a proposal questionnaire (featreq-8f139178) and a DRAFT
  // proposal is waiting for review. Owners only, once per questionnaire (the
  // submit is a single conditional write).
  'proposal_questionnaire_answered',
  // Stripe autopay (featreq-bef42b72): a client enrolled, withdrew, or had their
  // autopay revoked by the bank. Owners only; one switch, "Automatic payments".
  'autopay_enrolled',
  'autopay_withdrawn',
  'autopay_revoked',
  // The summary of one run of the automatic invoice reminders (the 15th, 20th,
  // 25th and last day of the month). Owners only, one per run that did something.
  'invoice_auto_reminders',
  // An engagement letter was signed electronically through SignWell, or was but could not
  // be marked signed (featreq-56d39567). Owners only; NAMES only - the signed document is
  // never attached or linked, so it never reaches an owner's mailbox.
  'engagement_esigned',
])

/**
 * Subject lines are a single line in a mail client, and two of these events
 * carry a free-text message a person typed (a send-back note, a question). Mail
 * clients truncate anyway; doing it here means the ellipsis lands where we chose
 * and the header stays a sane length.
 */
const SUBJECT_MAX_CHARS = 140

function subjectSafe(message) {
  const text = String(message ?? '').replace(/\s+/g, ' ').trim()
  return text.length > SUBJECT_MAX_CHARS ? `${text.slice(0, SUBJECT_MAX_CHARS - 1).trimEnd()}…` : text
}

function defaultSubject(event, message) {
  if (event === 'task_assigned') {
    return message?.startsWith('New task:') ? message : `New task: ${message ?? ''}`.trim()
  }
  if (event === 'case_advanced') {
    return `Workflow advanced: ${message ?? ''}`.trim()
  }
  if (event === 'case_completed') {
    return `Workflow completed: ${message ?? ''}`.trim()
  }
  if (event === 'invoice_ready') {
    return `Invoice ready to send: ${message ?? ''}`.trim()
  }
  if (event === 'time_entry_manual') {
    return 'Manual time entry is waiting on Payroll review'
  }
  if (event === 'time_entry_rejected') {
    return 'Time entry sent back — please review and resubmit'
  }
  if (event === 'time_entry_denied') {
    return 'A time entry was removed from your hours'
  }
  if (event === 'time_entry_restored') {
    return 'A time entry was put back in your hours'
  }
  if (event === 'payroll_week_approved') {
    return 'Your week was approved for payroll'
  }
  if (event === 'payroll_week_reopened') {
    return 'Your week was reopened'
  }
  if (event === 'waiting_cleared') {
    return 'Ready to continue — a task you were waiting on is done'
  }
  if (event === 'waiting_on_requested') {
    // Carries the sender's send-back note when a wait comes back — free text
    // a person typed, so it is trimmed to a subject-sized line.
    return `Someone is waiting on you: ${subjectSafe(message)}`.trim()
  }
  if (event === 'waiting_on_done') {
    return `You can continue — ${message ?? ''}`.trim()
  }
  if (event === 'waiting_on_question') {
    // Not "done" and not "sent back" — the wait is still theirs, they just need
    // something from you first.
    return `A question about something you are waiting on: ${subjectSafe(message)}`.trim()
  }
  if (event === 'waiting_on_cancelled') {
    return `No longer needed: ${message ?? ''}`.trim()
  }
  if (event === 'checklist_deletion_requested') {
    return `Deletion requested: ${message ?? ''}`.trim()
  }
  if (event === 'checklist_item_deletion_requested') {
    return `Item deletion requested: ${message ?? ''}`.trim()
  }
  if (event === 'task_edit_requested') {
    return `Edit awaiting your approval: ${message ?? ''}`.trim()
  }
  if (event === 'task_edit_approved') {
    return `Your edit was approved: ${message ?? ''}`.trim()
  }
  if (event === 'task_edit_rejected') {
    return `Your edit was declined: ${message ?? ''}`.trim()
  }
  if (event === 'update_created') {
    return `New update logged: ${message ?? ''}`.trim()
  }
  if (event === 'update_status_changed') {
    return `Update moved: ${message ?? ''}`.trim()
  }
  if (event === 'checklist_skipped') {
    return 'A recurring task was skipped this cycle'
  }
  if (event === 'checklist_pushed') {
    return 'A recurring task was pushed to a new date'
  }
  if (event === 'checklist_step_skipped') {
    return 'A step before yours was skipped'
  }
  if (event === 'task_created_by_staff') {
    return `New task created by your team: ${message ?? ''}`.trim()
  }
  if (event === 'invoice_email_bounced') {
    // The message already names the invoice, the client and the reason, and it
    // carries a provider's free text — so it is trimmed like the others.
    return `Invoice email problem: ${subjectSafe(message)}`.trim()
  }
  if (event === 'invoice_past_due') {
    // The message is built from stored fields (number, client, total, date), so
    // there is no free text in it — but it is trimmed anyway, because a long
    // company name is all it would take to run past a subject line.
    return `An invoice is past its 30-day line: ${subjectSafe(message)}`.trim()
  }
  if (event === 'invoice_auto_reminders') {
    // The message is built from client names and totals ("Automatic invoice
    // reminders - 2026-10-15: reminded 4 of 5; ..."), so it already reads as a subject.
    return subjectSafe(message)
  }
  if (event === 'engagement_esigned') {
    // Built from the party's name ("Acme Books signed their engagement letter electronically").
    return subjectSafe(message)
  }
  if (event === 'invoice_amount_mismatch') {
    return `A payment did not match its invoice: ${subjectSafe(message)}`.trim()
  }
  if (event === 'invoice_payment_failed') {
    return `An invoice payment failed: ${subjectSafe(message)}`.trim()
  }
  if (event === 'invoice_payment_on_voided') {
    return `A payment arrived for a voided invoice: ${subjectSafe(message)}`.trim()
  }
  if (event === 'invoice_payment_duplicate') {
    return `A second payment arrived for a paid invoice: ${subjectSafe(message)}`.trim()
  }
  if (event === 'invoice_credit_refunded') {
    return `A payment was refunded or disputed in Stripe: ${subjectSafe(message)}`.trim()
  }
  if (event === 'proposal_questionnaire_answered') {
    // The message names the business a prospect typed - free text, so trimmed.
    return `A questionnaire came back: ${subjectSafe(message)}`.trim()
  }
  if (event === 'autopay_enrolled') {
    return `A client set up automatic payments: ${subjectSafe(message)}`.trim()
  }
  if (event === 'autopay_withdrawn') {
    return `A client turned off automatic payments: ${subjectSafe(message)}`.trim()
  }
  if (event === 'autopay_revoked') {
    return `Automatic payments were turned off by the bank: ${subjectSafe(message)}`.trim()
  }
  return message ?? 'PB&J Strategic Accounting notification'
}

function buildEmailHtml({ message, deepLink, clientName }) {
  const safeMessage = String(message ?? '').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const safeClient = String(clientName ?? '').trim().replace(/</g, '&lt;').replace(/>/g, '&gt;')
  // A prominent, labeled client row so the recipient can tell at a glance which
  // client the notice is about. Omitted for the (rare) client-less notification.
  const clientLine = safeClient
    ? `<p style="margin:0 0 12px;font-size:13px;color:#7d7269;">Client: <strong style="color:#1f1d1a;">${safeClient}</strong></p>`
    : ''
  const linkLine = deepLink
    ? `<p style="margin:16px 0 0;"><a href="${deepLink}" style="color:#7d2a4d;font-weight:600;text-decoration:none;">Open it</a></p>`
    : ''
  return `<!doctype html>
<html><body style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1f1d1a;background:#f6f5f1;padding:24px;">
  <div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:24px 28px;box-shadow:0 8px 32px rgba(31,29,26,0.06);">
    <p style="font-size:11px;text-transform:uppercase;letter-spacing:0.08em;color:#7d2a4d;margin:0 0 8px;font-weight:700;">PB&amp;J Strategic Accounting</p>
    ${clientLine}
    <p style="margin:0;font-size:15px;line-height:1.5;color:#1f1d1a;">${safeMessage}</p>
    ${linkLine}
  </div>
</body></html>`
}

/**
 * Attachments in the shape Resend wants: `{filename, content}` with the content
 * base64-encoded.
 *
 * Callers hand over a Buffer, because that is what a PDF builder produces and
 * because base64-encoding at each call site is exactly the sort of duplication
 * that ends with one path forgetting. A string is passed through untouched, so
 * an already-encoded payload still works.
 */
function toResendAttachments(attachments) {
  return (Array.isArray(attachments) ? attachments : [])
    .filter((item) => item && item.filename && item.content)
    .map((item) => ({
      filename: String(item.filename),
      content: Buffer.isBuffer(item.content)
        ? item.content.toString('base64')
        : String(item.content),
    }))
}

/** The `kind` tag on mail that is not about an invoice or a proposal. */
export const INTERNAL_EMAIL_KIND = 'internal'

async function sendResendEmail({ to, subject, html, attachments = [] }) {
  const apiKey = process.env.RESEND_API_KEY
  const from = process.env.EMAIL_FROM
  if (!apiKey || !from || !to) {
    return false
  }

  const files = toResendAttachments(attachments)

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to,
        subject,
        html,
        ...(files.length > 0 ? { attachments: files } : {}),
        // Internal mail (notifications, sign-in links, reports, the digest) names
        // no invoice. The tag says so, so the delivery webhook files its events
        // nowhere and stays quiet instead of warning "unknown invoice" each time.
        tags: [{ name: 'kind', value: INTERNAL_EMAIL_KIND }],
      }),
    })

    if (!response.ok) {
      const body = await response.text().catch(() => '')
      console.error(`[notify] Resend API ${response.status}: ${body}`)
      return false
    }
    return true
  } catch (error) {
    console.error('[notify] Resend send failed:', error?.message || error)
    return false
  }
}

/**
 * Build the sign-in email. Pure — exported so the template is testable
 * without a send pipeline.
 *
 * Deliberately NO desktop-app (pbjsa://) button in here: web mail clients —
 * Gmail in particular — strip non-http link schemes, so a custom-scheme
 * button renders but does nothing when clicked. (Tried 2026-08-27; it died
 * exactly that way.) Desktop sign-in is instead a handoff button inside the
 * signed-in web app — see /api/auth/desktop-handoff in server.js.
 *
 * params: { firmName, signInUrl } → { subject, html }
 */
export function buildLoginLinkEmail({ firmName, signInUrl }) {
  const safeFirm = String(firmName || 'PB&J Strategic Accounting')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
  const subject = `Sign in to ${safeFirm}`
  const html = `<!doctype html>
<html><body style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1f1d1a;background:#f6f5f1;padding:24px;">
  <div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:28px;box-shadow:0 8px 32px rgba(31,29,26,0.06);">
    <p style="font-size:11px;text-transform:uppercase;letter-spacing:0.08em;color:#7d2a4d;margin:0 0 8px;font-weight:700;">${safeFirm}</p>
    <h1 style="margin:0 0 12px;font-size:20px;color:#1f1d1a;">Your sign-in link</h1>
    <p style="margin:0 0 20px;font-size:15px;line-height:1.5;color:#555049;">Click the button below to sign in. This link expires in 15 minutes and can only be used once.</p>
    <p style="margin:0 0 20px;"><a href="${signInUrl}" style="display:inline-block;background:#7d2a4d;color:#fff;font-weight:600;text-decoration:none;padding:12px 22px;border-radius:8px;font-size:15px;">Sign in</a></p>
    <p style="margin:0;font-size:12px;color:#7d7269;">If the button does not work, paste this into your browser:<br><span style="word-break:break-all;color:#555049;">${signInUrl}</span></p>
    <p style="margin:20px 0 0;font-size:12px;color:#7d7269;">If you didn&rsquo;t request this, ignore this email.</p>
  </div>
</body></html>`
  return { subject, html }
}

/**
 * Send an email-gated sign-in link. Best-effort; silent no-op if
 * RESEND_API_KEY / EMAIL_FROM are unset. Used by /api/auth/request-link.
 *
 * params: { to, firmName, signInUrl }
 */
export async function sendLoginLinkEmail({ to, firmName, signInUrl }) {
  if (!to || !signInUrl) return
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) return

  const { subject, html } = buildLoginLinkEmail({ firmName, signInUrl })
  await sendResendEmail({ to, subject, html })
}

/**
 * Email a feature request from the owner to the developer. Best-effort like
 * every other email here — returns true when the send was attempted with a
 * configured pipeline, false when email isn't configured. The in-app record
 * is the source of truth either way.
 *
 * params: { fromName, title, description }
 */
export async function sendFeatureRequestEmail({ fromName, title, description }) {
  // Route to the admin address; fall back to the legacy override / default
  // only if ADMIN_EMAIL isn't set.
  const to =
    process.env.ADMIN_EMAIL ||
    process.env.FEATURE_REQUEST_EMAIL ||
    'asoalexander@gmail.com'
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) return false

  const safe = (value) => String(value ?? '').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const subject = `Feature request: ${String(title ?? '').slice(0, 120)}`
  const html = `<!doctype html>
<html><body style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1f1d1a;background:#f6f5f1;padding:24px;">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;padding:24px 28px;box-shadow:0 8px 32px rgba(31,29,26,0.06);">
    <p style="font-size:11px;text-transform:uppercase;letter-spacing:0.08em;color:#7d2a4d;margin:0 0 8px;font-weight:700;">PB&amp;J Strategic Accounting — feature request</p>
    <h1 style="margin:0 0 6px;font-size:18px;color:#1f1d1a;">${safe(title)}</h1>
    <p style="margin:0 0 16px;font-size:12px;color:#7d7269;">Requested by ${safe(fromName)} via the in-app assistant</p>
    <p style="margin:0;font-size:15px;line-height:1.6;color:#1f1d1a;white-space:pre-wrap;">${safe(description)}</p>
  </div>
</body></html>`

  // Return the ACTUAL delivery result so the UI can't claim "Sent!" when
  // Resend rejected the message (e.g. an unverified recipient/domain).
  return sendResendEmail({ to, subject, html })
}

/**
 * Email an assistant-generated report to the owner. Best-effort; returns true
 * only when Resend actually accepted it. `body` is plain text/markdown from
 * the assistant; it's rendered into a simple branded shell with line breaks
 * preserved. Recipient is OWNER_EMAIL (the firm owner).
 *
 * params: { to, firmName, subject, body, appBaseUrl }
 */
export async function sendReportEmail({ to, firmName, subject, body, appBaseUrl }) {
  if (!to || !String(body ?? '').trim()) return false
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) return false

  const safe = (value) => String(value ?? '').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const safeFirm = safe(firmName || 'PB&J Strategic Accounting')
  const base = String(appBaseUrl || '').replace(/\/$/, '')
  const heading = safe(subject || 'Your report')
  const bodyHtml = safe(body).replace(/\n/g, '<br>')
  const openLine = base
    ? `<p style="margin:18px 0 0;"><a href="${base}/" style="color:#7d2a4d;font-weight:600;text-decoration:none;">Open the app</a></p>`
    : ''
  const html = `<!doctype html>
<html><body style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1f1d1a;background:#f6f5f1;padding:24px;">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;padding:24px 28px;box-shadow:0 8px 32px rgba(31,29,26,0.06);">
    <p style="font-size:11px;text-transform:uppercase;letter-spacing:0.08em;color:#7d2a4d;margin:0 0 8px;font-weight:700;">${safeFirm} — assistant report</p>
    <h1 style="margin:0 0 14px;font-size:18px;color:#1f1d1a;">${heading}</h1>
    <div style="margin:0;font-size:14.5px;line-height:1.6;color:#1f1d1a;">${bodyHtml}</div>
    ${openLine}
  </div>
</body></html>`

  return sendResendEmail({ to, subject: `${heading} — ${safeFirm}`, html })
}

/**
 * Weekly digest of automation opportunities (Phase 3). Best-effort like the
 * other emails — returns true when a send was attempted with a configured
 * pipeline, false when email isn't configured or there's nothing to report.
 *
 * params: { to, firmName, suggestions: [{ title, body }], appBaseUrl }
 */
export async function sendDigestEmail({ to, firmName, suggestions, appBaseUrl }) {
  if (!to || !Array.isArray(suggestions) || suggestions.length === 0) return false
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) return false

  const safe = (value) => String(value ?? '').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const safeFirm = safe(firmName || 'PB&J Strategic Accounting')
  const base = String(appBaseUrl || '').replace(/\/$/, '')
  const items = suggestions
    .slice(0, 3)
    .map(
      (s) => `
      <div style="margin:0 0 14px;padding:14px 16px;background:#faf9f6;border-radius:10px;">
        <p style="margin:0 0 4px;font-size:15px;font-weight:600;color:#1f1d1a;">${safe(s.title)}</p>
        <p style="margin:0;font-size:14px;line-height:1.5;color:#555049;">${safe(s.body)}</p>
      </div>`,
    )
    .join('')
  const openLine = base
    ? `<p style="margin:18px 0 0;"><a href="${base}/" style="display:inline-block;background:#7d2a4d;color:#fff;font-weight:600;text-decoration:none;padding:11px 20px;border-radius:8px;font-size:14px;">Open the app</a></p>`
    : ''
  const subject = `${suggestions.length} automation ${suggestions.length === 1 ? 'opportunity' : 'opportunities'} this week`
  const html = `<!doctype html>
<html><body style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1f1d1a;background:#f6f5f1;padding:24px;">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;padding:24px 28px;box-shadow:0 8px 32px rgba(31,29,26,0.06);">
    <p style="font-size:11px;text-transform:uppercase;letter-spacing:0.08em;color:#7d2a4d;margin:0 0 8px;font-weight:700;">${safeFirm} — weekly digest</p>
    <h1 style="margin:0 0 6px;font-size:18px;color:#1f1d1a;">${safe(subject)}</h1>
    <p style="margin:0 0 18px;font-size:14px;color:#7d7269;">Your assistant noticed a few things that could save you time:</p>
    ${items}
    ${openLine}
    <p style="margin:20px 0 0;font-size:12px;color:#7d7269;">Open the assistant (sparkle button) to act on any of these or turn the digest off.</p>
  </div>
</body></html>`

  await sendResendEmail({ to, subject, html })
  return true
}

/**
 * notify(store, userId, event, payload)
 *
 * payload: {
 *   message: string,                   // required, short bell summary
 *   link?: string,                     // optional in-app route to deep-link to
 *   subject?: string,                  // optional email subject override
 *   appPublicUrl?: string,             // optional, if not set the email omits the deep link
 *   ...extra fields persisted into notification.payload
 * }
 *
 * Returns the created notification (or null if userId/event invalid).
 */
export async function notify(store, userId, event, payload = {}) {
  if (!userId || !event) {
    return null
  }
  if (!KNOWN_EVENTS.has(event)) {
    console.error(`[notify] Unknown event "${event}" — persisting anyway.`)
  }

  const message = String(payload.message ?? '').trim() || event
  const link = typeof payload.link === 'string' ? payload.link : null
  const { subject: subjectOverride, appPublicUrl, ...rest } = payload
  // The persisted payload should keep the raw event data (excluding internal-only routing fields).
  const persistPayload = { ...rest, message, link }

  const notification = await store.createNotification(userId, event, message, link, persistPayload)

  // Best-effort email side. Silent no-op if RESEND_API_KEY/EMAIL_FROM unset.
  if (process.env.RESEND_API_KEY && process.env.EMAIL_FROM) {
    try {
      const member = await store.getTeamMember(userId)
      const to = member?.email
      // Per-user email preference gate: an explicit opt-out for this event's
      // notification type suppresses the EMAIL only — the bell notification
      // above is already persisted regardless.
      if (to && isEmailEnabledForEvent(member.emailNotificationPrefs, event)) {
        const baseUrl = (appPublicUrl || process.env.APP_PUBLIC_URL || '').replace(/\/$/, '')
        // L4: notification emails link to the app root, never an embedded
        // magic-token deep-link. A long-lived `magicToken` in every notification
        // email was a standing credential-in-email vector; sign-in goes through
        // the proper click-to-consume /verify flow instead.
        const deepLink = baseUrl ? `${baseUrl}/` : null
        // Which client is this about? Prefer an explicit name, else resolve from
        // the clientId or checklistId the call site already passes. Best-effort:
        // any lookup failure just omits the client line (never blocks the email).
        let clientName = typeof rest.clientName === 'string' ? rest.clientName.trim() : ''
        if (!clientName) {
          try {
            if (rest.clientId) {
              clientName = (await store.getClientNameById(rest.clientId)) || ''
            } else if (rest.checklistId) {
              clientName = (await store.getClientNameForChecklist(rest.checklistId)) || ''
            }
          } catch (lookupError) {
            console.error('[notify] client-name lookup failed:', lookupError?.message || lookupError)
          }
        }
        const baseSubject = subjectOverride || defaultSubject(event, message)
        // Surface the client in the subject too (unless it's already there), so
        // it's identifiable straight from the inbox list.
        const subject =
          clientName && !baseSubject.includes(clientName)
            ? `${baseSubject} — ${clientName}`
            : baseSubject
        const html = buildEmailHtml({ message, deepLink, clientName })
        await sendResendEmail({ to, subject, html })
      }
    } catch (error) {
      console.error('[notify] email pipeline error:', error?.message || error)
    }
  }

  return notification
}

/**
 * A From: header with a display name, when the configured address is bare.
 *
 * "billing@pbjsa.com" in an inbox list is an address; "PB&J Strategic
 * Accounting <billing@pbjsa.com>" is a firm the client recognizes, and a
 * recognized sender is one of the cheapest things that keeps a message out of
 * the spam folder. An env var that ALREADY carries a display name is left
 * exactly as it is — whoever set it said what they wanted.
 */
export function formatInvoiceSender(address, displayName) {
  const from = String(address ?? '').trim()
  if (!from || from.includes('<')) return from
  // Collapse any interior line breaks or runs of whitespace first: a firm
  // name pasted with a newline would otherwise make the provider refuse every
  // send with nothing in the UI to say why.
  const name = String(displayName ?? '').replace(/\s+/g, ' ').trim()
  if (!name) return from
  // An unquoted display name may hold only atext plus spaces. A name carrying a
  // comma, a period or a colon has to be quoted or the header is malformed —
  // and "PB&J Strategic Accounting" needs no quoting at all.
  const bare = /^[A-Za-z0-9 &!#$%*+/=?^_`{|}~'-]+$/.test(name)
  const safe = bare ? name : `"${name.replace(/[\\"]/g, (char) => `\\${char}`)}"`
  return `${safe} <${from}>`
}

/**
 * Resend's tag values accept letters, digits, underscores and hyphens only —
 * anything else makes the whole send 422, which would turn a cosmetic label
 * into a failed invoice. So each value is sanitized, and a value with nothing
 * left after sanitizing is simply not tagged.
 *
 * Invoice ids are already "inv-" plus hex and pass through untouched; the
 * sanitizing is for the day one is not.
 */
function invoiceEmailTags({
  invoiceId,
  kind,
  proposalId = null,
  questionnaireId = null,
  letterSendId = null,
  engagementId = null,
}) {
  const clean = (value) =>
    String(value ?? '')
      .trim()
      .replace(/[^A-Za-z0-9_-]/g, '_')
      .slice(0, 256)
  const tags = []
  const id = clean(invoiceId)
  if (id) tags.push({ name: 'invoice_id', value: id })
  // A proposal email (featreq-311473e2) names its proposal instead, so the
  // delivery webhook files the event on the proposal and never on an invoice.
  const proposal = clean(proposalId)
  if (proposal) tags.push({ name: 'proposal_id', value: proposal })
  // A questionnaire email (featreq-8f139178) names its questionnaire the same
  // way, so the webhook files the event on it and never on an invoice.
  const questionnaire = clean(questionnaireId)
  if (questionnaire) tags.push({ name: 'questionnaire_id', value: questionnaire })
  // An engagement-letter email names its send-log row the same way, so the
  // webhook never files its events on an invoice.
  const letterSend = clean(letterSendId)
  if (letterSend) tags.push({ name: 'letter_send_id', value: letterSend })
  // An engagement letter (docs/plans/engagements-2026-10.md) names its engagement,
  // so the webhook files its delivery events on the engagement's own log.
  const engagement = clean(engagementId)
  if (engagement) tags.push({ name: 'engagement_id', value: engagement })
  const label = clean(kind)
  if (label) tags.push({ name: 'kind', value: label })
  return tags
}

/**
 * Send a client-facing invoice.
 *
 * Uses INVOICE_EMAIL_FROM when set, falling back to EMAIL_FROM. They are
 * separate on purpose: invoices should come from billing@, while sign-in links
 * and notifications come from the general address — "billing@" asking you to
 * sign in reads oddly, and a client replying to an invoice should reach the
 * mailbox that handles billing.
 *
 * Unlike the other senders here this one is NOT best-effort: it reports what
 * happened, because the UI must never tell Brittany an invoice was sent when
 * the provider refused it.
 *
 * Three things here exist to keep invoices OUT of clients' spam folders, and to
 * tell us when one lands there anyway:
 *
 * - `reply_to` from `INVOICE_REPLY_TO`, falling back to `OWNER_EMAIL` and omitted
 *   when neither is set. A client replying to an invoice must reach a mailbox
 *   somebody reads, and a From: address nobody answers is itself a spam signal.
 * - a display name on the From: header, built from `fromName` when the
 *   configured address is bare — see `formatInvoiceSender`.
 * - Resend tags naming the invoice and which of the three client emails this
 *   is, so the delivery webhook can map an event back to the invoice it belongs
 *   to without guessing.
 *
 * @param {object} args
 * @param {string[]|string} args.to
 * @param {string} args.subject
 * @param {string} args.html
 * @param {string} [args.text]
 * @param {Array<{filename: string, content: Buffer|string}>} [args.attachments]
 * @param {string} [args.fromName] display name for a bare From: address
 * @param {string} [args.invoiceId] tagged so the webhook can find the invoice
 * @param {string} [args.proposalId] tagged instead of invoiceId for a proposal email
 * @param {string} [args.questionnaireId] tagged instead of invoiceId for a questionnaire email
 * @param {string} [args.letterSendId] tagged instead of invoiceId for an engagement-letter email
 * @param {string} [args.engagementId] tagged instead of invoiceId for an engagement's own letter
 * @param {'invoice'|'payment_ack'|'receipt'|'reminder'|'proposal'|'questionnaire'|'letter'|'engagement'} [args.kind] tagged the same way
 *   (`'reminder'`: the owner's "Send reminder" email, featreq-3f1d63b6, filed on its invoice like the rest)
 * @returns {{ok: boolean, error: string|null, providerId: string|null, status: number|null}}
 *   `providerId` is Resend's own id for the message — the join key between an
 *   entry in the invoice's email log and every delivery event about it.
 *   `status` is the provider's HTTP status, or null when no answer came (not
 *   configured, no recipient, network failure): a caller sending in a loop can
 *   tell a 429 (wait and retry) from a refusal (do not).
 */
export async function sendInvoiceEmail({
  to,
  subject,
  html,
  text,
  attachments = [],
  fromName = '',
  invoiceId = null,
  proposalId = null,
  questionnaireId = null,
  letterSendId = null,
  engagementId = null,
  kind = null,
  idempotencyKey = null,
  timeoutMs = null,
}) {
  const apiKey = process.env.RESEND_API_KEY
  const configuredFrom = process.env.INVOICE_EMAIL_FROM || process.env.EMAIL_FROM
  const from = formatInvoiceSender(configuredFrom, fromName)
  if (!apiKey || !from) {
    return {
      ok: false,
      error: 'Email is not configured yet (no sending address set).',
      providerId: null,
      status: null,
    }
  }
  const recipients = (Array.isArray(to) ? to : [to]).filter(Boolean)
  if (recipients.length === 0) {
    return { ok: false, error: 'No recipient address.', providerId: null, status: null }
  }
  const files = toResendAttachments(attachments)
  // Where a client's reply lands. OWNER_EMAIL is the fallback rather than a
  // hardcoded address because it is already the one mailbox this deployment
  // knows a person reads.
  const replyTo = String(process.env.INVOICE_REPLY_TO || process.env.OWNER_EMAIL || '').trim()
  const tags = invoiceEmailTags({ invoiceId, kind, proposalId, questionnaireId, letterSendId, engagementId })

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        // Resend keeps a key for 24 hours and answers a repeat with the first
        // answer instead of sending again: the guard against a retry after a
        // timeout. Optional; only the payment reminders pass one.
        ...(idempotencyKey ? { 'Idempotency-Key': String(idempotencyKey).slice(0, 256) } : {}),
      },
      body: JSON.stringify({
        from,
        to: recipients,
        subject,
        html,
        ...(text ? { text } : {}),
        ...(replyTo ? { reply_to: replyTo } : {}),
        ...(files.length > 0 ? { attachments: files } : {}),
        ...(tags.length > 0 ? { tags } : {}),
      }),
    })
    const body = await response.text().catch(() => '')
    if (!response.ok) {
      console.error(`[notify] invoice send — Resend API ${response.status}: ${body}`)
      // Surface the provider's own words: "domain is not verified" is a fixable
      // configuration problem, and hiding it behind a generic message cost an
      // afternoon once already.
      let message = `Email provider refused the message (${response.status}).`
      let errorName = null
      try {
        const parsed = JSON.parse(body)
        if (parsed?.message) message = parsed.message
        if (typeof parsed?.name === 'string' && parsed.name) errorName = parsed.name
      } catch {
        // keep the generic message
      }
      return {
        ok: false,
        error: message,
        ...(errorName ? { errorName } : {}),
        providerId: null,
        status: response.status,
        ...(timeoutMs && response.status >= 500 ? { uncertain: true } : {}),
      }
    }
    // Resend answers with the id it filed the message under. It is the ONLY
    // thing tying a delivery event back to this send, so a response we cannot
    // parse is logged and the send still succeeds — the email did leave.
    let providerId = null
    try {
      const parsed = JSON.parse(body)
      if (typeof parsed?.id === 'string' && parsed.id) providerId = parsed.id
    } catch {
      console.error('[notify] invoice send accepted but the response was not JSON')
    }
    return { ok: true, error: null, providerId, status: response.status }
  } catch (error) {
    console.error('[notify] invoice send failed:', error?.message || error)
    return { ok: false, error: timeoutMs ? 'Delivery could not be confirmed. Check the mail provider before sending again.' : 'Could not reach the email provider.', providerId: null, status: null, ...(timeoutMs ? { uncertain: true } : {}) }
  }
}
