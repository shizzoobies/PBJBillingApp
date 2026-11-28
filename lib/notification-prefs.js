/**
 * Per-user EMAIL notification preferences.
 *
 * One source of truth for the toggle catalog: the server endpoint serves it to
 * the Settings/Notifications UI, and notify() consults it before sending the
 * email side of a notification. In-app bell notifications are never gated —
 * they remain the source of truth (lib/notify.js).
 *
 * Prefs are stored per user as a sparse object of { [prefKey]: boolean }.
 * A missing key means ENABLED — so new notification types default to on and
 * existing users never miss a new kind of email because of a stale prefs row.
 */

export const EMAIL_PREF_TYPES = [
  {
    key: 'taskAssigned',
    label: 'Task assigned to you',
    description: 'A checklist or workflow task is assigned to you.',
    events: ['task_assigned'],
  },
  {
    key: 'workflowProgress',
    label: 'Workflow progress',
    description: 'A workflow you opened moves forward or is completed by someone else.',
    events: ['case_advanced', 'case_completed'],
  },
  {
    key: 'waitingUpdates',
    label: 'Waiting-on updates',
    description:
      'Someone is waiting on you, asks a question about a wait, or a task you were waiting on is resolved.',
    // No 'waiting_on_cancelled': nothing dispatches it any more — a saved wait
    // cannot be cancelled. The event type and its renderer stay put so the
    // notifications already sitting in people's lists still read correctly.
    events: [
      'waiting_on_requested',
      'waiting_on_done',
      'waiting_on_question',
      'waiting_cleared',
    ],
  },
  {
    key: 'timeApprovals',
    label: 'Time entries needing approval',
    description: 'A manual time entry is submitted and is waiting on Payroll review (owners).',
    events: ['time_entry_manual'],
  },
  {
    key: 'timeSentBack',
    label: 'An owner acted on your time (sent back, removed, approved or reopened)',
    description:
      'A time entry you logged was sent back and needs your attention, an owner removed it from your hours (or put it back), or an owner approved or reopened your week for payroll.',
    // Removed and put back (Payroll review, featreq-0b4e42a1) ride this
    // switch: both are an owner acting on time you logged, the same kind of
    // news as a send-back, and a missing key means ENABLED.
    // Approved for payroll and reopened (Payroll review, featreq-2f5e9874) ride the
    // same switch: an owner acting on your week, the same kind of news.
    events: ['time_entry_rejected', 'time_entry_denied', 'time_entry_restored', 'payroll_week_approved', 'payroll_week_reopened'],
  },
  {
    key: 'deletionRequests',
    label: 'Deletion requests',
    description: 'A team member asks to delete a checklist or checklist item (owners).',
    events: ['checklist_deletion_requested', 'checklist_item_deletion_requested'],
  },
  {
    key: 'editRequests',
    label: 'Edit requests and decisions',
    description: 'An edit awaits your approval, or your submitted edit was decided.',
    events: ['task_edit_requested', 'task_edit_approved', 'task_edit_rejected'],
  },
  {
    key: 'skippedTasks',
    label: 'Skipped and pushed recurring tasks',
    description:
      'A recurring task is skipped for a cycle or pushed to a new date, a step before yours is skipped and yours opens, or a team member creates a task you may want to allow skipping on.',
    events: ['checklist_skipped', 'checklist_pushed', 'checklist_step_skipped', 'task_created_by_staff'],
  },
  {
    key: 'invoiceAlerts',
    label: 'Invoice alerts',
    description:
      'An invoice is ready to send, a client’s invoice email bounced or was marked as spam, a sent invoice passes its 30-day line, or the automatic payment reminders went out (owners).',
    // `invoice_ready` and `invoice_email_bounced` had no group at all until the
    // past-due notice needed one, and a missing key means ENABLED — so this adds
    // a switch without changing what anybody currently receives.
    events: ['invoice_ready', 'invoice_email_bounced', 'invoice_past_due', 'invoice_auto_reminders'],
  },
  {
    // Money problems get their own switch, apart from Invoice alerts, so an owner
    // who turned those off still hears that a payment failed, came for a different
    // amount, arrived twice, or arrived for a voided invoice. A missing key means
    // ENABLED, so this changes nothing for anyone until they choose.
    key: 'paymentProblems',
    label: 'Payment problems',
    description:
      'A client’s payment fails, comes in for a different amount than the invoice total, arrives a second time for an invoice that is already paid, arrives for a voided invoice, or is refunded or disputed in Stripe (owners).',
    events: [
      'invoice_payment_failed',
      'invoice_amount_mismatch',
      'invoice_payment_duplicate',
      'invoice_payment_on_voided',
      'invoice_credit_refunded',
    ],
  },
  {
    // A prospect's questionnaire came back and a draft proposal is waiting
    // (featreq-8f139178). Its own switch; a missing key means ENABLED.
    key: 'proposalQuestionnaires',
    label: 'Proposal questionnaires',
    description: 'A prospect sends back a questionnaire and a draft proposal is waiting for you (owners).',
    events: ['proposal_questionnaire_answered'],
  },
  {
    // Autopay enrollment changes (featreq-bef42b72). A missing key means
    // ENABLED, so this changes nothing for anyone until they choose.
    key: 'automaticPayments',
    label: 'Automatic payments',
    description:
      'A client sets up automatic payments, turns them off, or the bank turns them off after a refused debit (owners).',
    events: ['autopay_enrolled', 'autopay_withdrawn', 'autopay_revoked'],
  },
  {
    key: 'updatesTracker',
    label: 'Updates tracker activity',
    description:
      'A new update is logged, or one changes status — shipped, sent back to planned, picked up, and so on.',
    events: ['update_created', 'update_status_changed'],
  },
]

const EVENT_TO_PREF_KEY = new Map()
for (const type of EMAIL_PREF_TYPES) {
  for (const event of type.events) {
    EVENT_TO_PREF_KEY.set(event, type.key)
  }
}

const KNOWN_PREF_KEYS = new Set(EMAIL_PREF_TYPES.map((type) => type.key))

/**
 * Keep only known keys with strictly-boolean values. Anything else (junk keys,
 * strings, numbers) is dropped rather than coerced, so the stored object can
 * only ever contain deliberate toggles.
 */
export function sanitizeEmailPrefs(input) {
  const clean = {}
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return clean
  }
  for (const [key, value] of Object.entries(input)) {
    if (KNOWN_PREF_KEYS.has(key) && typeof value === 'boolean') {
      clean[key] = value
    }
  }
  return clean
}

/**
 * Should an email be sent to a user with `prefs` for this notification event?
 * Default is YES: unknown events, missing prefs, and unset keys all send —
 * only an explicit `false` on the event's pref key suppresses the email.
 */
export function isEmailEnabledForEvent(prefs, event) {
  const key = EVENT_TO_PREF_KEY.get(event)
  if (!key) return true
  if (!prefs || typeof prefs !== 'object') return true
  return prefs[key] !== false
}
