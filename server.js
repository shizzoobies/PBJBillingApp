import { servePbjPublicPage } from './lib/pbj-public-pages.js'
import { handleFeedbackAttachmentRoute } from './lib/feedback-attachment-routes.js'
import { createQboService } from './lib/qbo-sync.js'
import { createQboStates, handleQboRoute } from './lib/qbo-routes.js'
import { handleQboReviewPage } from './lib/qbo-review-pages.js'
import { createAttachmentStorage } from './lib/feedback-storage.js'
import { createReadStream, existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { reviewedInvoiceSnapshot } from './lib/reviewed-invoice.js'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import QRCode from 'qrcode'
import { handleAdvancePaymentRoute, closeAdvanceSessions, invoiceAdvanceSettlement, invoiceCheckoutAdvance, settleCombinedAdvanceOrRelease } from './lib/advance-payment-routes.js'
import { advancePaymentRows, advancePaymentSummary, linkAdvanceFor } from './lib/invoice-advance-offer.js'
import { payLinkAdvanceStep, renderPaySummaryPage } from './lib/pay-link-advance.js'
import {
  AccountCreditError,
  AppDataStore,
  BillingMasterError,
  ClientHasHistoryError,
  coerceEntryMinutes,
  CoverageConfirmationError,
  EngagementStateError,
  EntryTagError,
  InvoiceAiReviewError,
  InvoiceChangedError,
  InvoiceLockedError,
  InvoicePaymentProcessingError,
  InvoiceRollForwardError,
  ManualPaymentError,
  NextStageRefusedError,
  RestoreConflictError,
  NothingScheduledError,
  NothingToPushError,
  RETAINER_PAID_ON_FLOOR,
  PackageApplyError,
  PayrollWeekError,
  PayrollWeekLockedError,
  PlanCadenceMatchError,
  ProposalQuestionnaireError,
  ProposalStateError,
  PushConflictError,
  PushedRecordError,
  RateVersionError,
  RetainerCreditError,
  StaleStatementAccountsError,
  statementAccountsVersion,
  StepHasOpenWaitError,
  StepIsWaitingError,
  TimeEntrySplitError,
  TooManyPendingNotesError,
  WaitRefusedError,
  WorkspaceBusyError,
  WorkspaceChangedError,
  isReservedEngagementLetterName,
} from './db/store.js'
import { serviceCategoryGroupRefusal } from './lib/service-category-group.js'
import {
  ENTRY_CHANGED_MESSAGE,
  deniedMessage,
  denialAuditTarget,
  entrySignature,
  invoicedFacts,
  isWeekStart,
  weekInvoiceMonths,
  normalizeDenyInput,
  normalizeMarkInput,
  normalizeSendBackInput,
  normalizeUndoInput,
  payrollHoursOf,
  restoredMessage,
  sentBackMessage,
  weekdayDayText,
} from './lib/payroll-week-approvals.js'
import {
  WEEKS_APPROVED_ON_PAYROLL_REVIEW_MESSAGE,
  WEEKS_REOPENED_ON_PAYROLL_REVIEW_MESSAGE,
  WEEKS_REVIEWED_ON_PAYROLL_REVIEW_MESSAGE,
  lockedWeekMessage,
  periodHasEnded,
  periodNotEndedMessage,
  weekNotEndedMessage,
  approvedMessage,
  normalizeApproveInput,
  normalizePaidInput,
  normalizeReopenInput,
  periodWeekStarts,
  reopenedMessage,
  weekRangeText,
} from './lib/payroll-week-lock.js'
import { addDaysIso, isRealDate, sundayOf } from './lib/payroll-week-checks.js'
import { isPayrollTestEmployee, payrollReviewLink } from './lib/payroll-review-notices.js'
import {
  allocateGroupMinutes,
  classifySplitTarget,
  formatDurationLabel,
  minutesAfterEntryEdit,
  minutesToSeconds,
} from './lib/group-allocation.js'
import {
  buildActionProposal,
  confirmOwnerFeedback,
  executeAssistantAction,
  refineFeatureRequest,
  planSpitballCompaction,
  runAssistantChat,
  sanitizeReport,
  spitballChat,
  allowedLetterCents,
  draftProposalLetter,
  proposalChat,
  staleLetterFigures,
  suggestPackageChecklists,
  summarizeSpitballSession,
  validateAssistantAction,
  walkthroughFeatureRequest,
  SPITBALL_CONTEXT_CAPS,
} from './lib/assistant.js'
import { createPendingActionStore } from './lib/pending-actions.js'
import { readDesk, deskBrief, validateDecision, DeskError } from './lib/practice-desk.js'
import { readPractice, practiceBrief } from './lib/practice-manager.js'
import { capacity, clientProfitability, deadlines, timeSummary } from './lib/firm-analytics.js'
import { buildMemoryDigest, safeEqual, verifyElevenLabsSignature } from './lib/voice.js'
import { canLogEmployeeReview, isEmployeeReview, payrollOnlyReviewEntry } from './lib/employee-review-time.js'
import { BillingMonthConflict, canConfirmHourly, periodPattern as validBillingMonth } from './lib/client-billing-history.js'
import { buildClientRecap, buildMasterRecap, recapMonths } from './lib/client-recap.js'
import {
  isMaintenanceMode,
  isProviderWebhookPath,
  maintenanceRefusal,
  resolveAppCommit,
} from './lib/host-runtime.js'
import {
  registerPeriodicJob,
  runAllPeriodicJobs,
  runPeriodicJob,
  tickRefusal,
} from './lib/periodic-jobs.js'
import { buildInvoiceRecap } from './lib/invoice-recap.js'
import { buildInvoiceEstimate, resolveEstimatePeriod } from './lib/invoice-estimate.js'
import { currentPeriod, isValidPeriod, isValidPeriodType } from './lib/periods.js'
import { detectUsagePatterns } from './lib/usage-patterns.js'
import { firmToday, dateOnlyInZone } from './lib/firm-time.js'
import {
  INTERNAL_EMAIL_KIND,
  notify,
  sendDigestEmail,
  formatInvoiceSender,
  sendFeatureRequestEmail,
  sendInvoiceEmail,
  sendLoginLinkEmail,
  sendReportEmail,
} from './lib/notify.js'
import {
  paymentEmailKindFor,
  paymentEmailOwed,
  resolveInvoiceRecipients,
  sendInvoicePaymentEmail,
} from './lib/invoice-email.js'
import { invoiceEmailAddressee, resolveSendRecipients } from './lib/invoice-recipients.js'
import {
  autopayAllowedDetails,
  chooseSendRecipients,
  proposalAllowedDetails,
  questionnaireAllowedDetails,
  recipientChoiceOf,
} from './lib/send-recipients.js'
import { remindInvoice } from './lib/invoice-reminder.js'
import { AUTO_REMINDER_EVENT, runAutoInvoiceReminders } from './lib/invoice-auto-reminders.js'
import { invoiceContentChanged, totalsDiffer } from './lib/invoice-sent-change.js'
import {
  clearDuplicatePaymentOnFailure,
  combinedAdvanceCents,
  duplicatePaymentLogged,
  duplicatePaymentWaiting,
  flagDuplicatePayment,
  flagPaymentAmountMismatch,
  flagPaymentOnVoidedInvoice,
  flagPaymentReversal,
  invoicePeriodLink,
  isPaymentReversalEvent,
  planOverpaymentCredit,
} from './lib/payment-amount-mismatch.js'
import {
  isResendWebhookConfigured,
  resendDeliveryEventFor,
  verifyResendWebhook,
} from './lib/resend-webhook.js'
import { buildInvoicePdf, invoicePdfFilename } from './lib/invoice-pdf.js'
import { buildInvoiceDocuments } from './lib/invoice-documents.js'
import { buildProposalPdf, proposalPdfFilename } from './lib/proposal-pdf.js'
import { buildProposalEmail } from './lib/proposal-email.js'
import {
  LETTER_MAX_CLIENTS_PER_SEND,
  assembleLetterPreview,
  sendLetterBatch,
} from './lib/letter-send.js'
import {
  esignTagProblem,
  letterPlaceholders,
  letterTemplateHash,
  retiredSentence,
  templateWarnings,
} from './lib/letter-template.js'
import { buildQuestionnaireEmail } from './lib/proposal-questionnaire-email.js'
import {
  buildQuestionnaire,
  cleanCustomQuestions,
  customQuestionProblems,
  flattenQuestions,
} from './lib/proposal-questionnaire.js'
import {
  QUESTIONNAIRE_RESPONSE_HEADERS,
  answersFromFormValues,
  formValuesFromAnswers,
  postedQuestionnaireStep,
  questionnaireRefusalStep,
  readQuestionnaireForm,
  renderQuestionnaireAlreadyPage,
  renderQuestionnaireClosedPage,
  renderQuestionnaireNotFoundPage,
  renderQuestionnairePage,
  renderQuestionnaireStatusPage,
  renderQuestionnaireThanksPage,
} from './lib/proposal-questionnaire-page.js'
import {
  PROPOSAL_NOT_PRICED_MESSAGE,
  applyProposalPatch,
  unpricedProposalLines,
} from './lib/proposal-pricing.js'
import { proposalOutcomeWords } from './lib/proposal-outcomes.js'
import {
  assembleEngagementPreview,
  engagementHash,
  engagementWarnings,
  sendEngagement,
} from './lib/engagement-send.js'
import { engagementRecipientList } from './lib/engagement-send.js'
import { engagementChangedSinceSent } from './lib/engagement-hash.js'
import * as signwell from './lib/signwell.js'
import * as esignatures from './lib/esignatures.js'
import { finishSignatureRequest, handleSignwellWebhook } from './lib/signwell-webhook.js'
import {
  expireEsignaturesRequests,
  finishEsignaturesRequest,
  handleEsignaturesWebhook,
  retryPendingEsignaturesPdfs,
} from './lib/esignatures-webhook.js'
import { esignConfigured, esignProvider, esignTestMode } from './lib/esign-provider.js'
import {
  esignLetterPreview,
  remindEngagementSignature,
  sendEngagementForSignature,
  withdrawOpenSignatureRequests,
  withdrawSignatureRequest,
} from './lib/engagement-esign.js'
import { ESIGN_LOGO_PATH, esignLogoResponse } from './lib/esign-logo.js'
import { placeholdersFor } from './lib/letter-template.js'
import {
  cardProcessingFeeLine,
  invoiceAsPaidByCredit,
  invoicePaidByCreditAtSend,
  isInBillingPeriod,
  PER_EMPLOYEE_BILLING_START,
} from './lib/invoice-lines.js'
// THE rate resolver, the same one `buildInvoiceLines` prices from. The AI
// review's hours summary has to read a person's rate exactly as the lines did,
// or the model reports a correctly-priced line as an arithmetic error.
import { billRateAt, ratePeriodAsOf } from './lib/rate-history.js'
import { invoiceAsSent, previousPeriod } from './lib/invoice-draft.js'
import { pastDueInvoice } from './lib/invoice-overdue.js'
import { rateInvoiceDraft } from './lib/invoice-confidence.js'
import { recapStaffTier } from './lib/staff-tiers.js'
import { EMAIL_PREF_TYPES, sanitizeEmailPrefs } from './lib/notification-prefs.js'
import {
  dashboardViewForRole,
  isDashboardLayoutPayload,
  isDefaultDashboardLayout,
  sanitizeDashboardLayout,
} from './lib/dashboard-layout.js'
import { writeBroadcastsDataChange } from './lib/data-change-broadcast.js'
import { WEEK_PLAN_RELOAD_MESSAGE, isMonday, normalizeWeekPlanInput, withStoredWeekFlags } from './lib/week-plan.js'
import { clientSignedDocuments } from './lib/signed-documents.js'
import {
  listBlockingWeeks,
  normalizeTimeEntryMethod,
  normalizeWorkSessions,
  resolveCreatedEntryTiming,
  findAlreadyLoggedTimer,
  hasDuplicateSessionStart,
  TIMER_ALREADY_LOGGED_MESSAGE,
  DUPLICATE_SESSION_MESSAGE,
  validateTimeEntryEdit,
  adhocAfterEntryEdit,
  approvalAfterEdit,
  isOwnersOwnTime,
  validateTimeEntryRequiredFields,
  weekStartOf,
} from './lib/time-entry.js'
import {
  diagnoseRecurringChecklists,
  diagnoseTimeLogging,
  summarizeRecentChanges,
} from './lib/diagnostics.js'
import {
  isClientVisibleToUser,
  isTemplateVisibleToScope,
  isTimeEntryVisibleToScope,
  visibleClientIdsForUser,
} from './lib/data-scope.js'
import { StaleWorkspaceError } from './lib/workspace-version.js'
import {
  templateApplyRoleDenial,
  templateApplyScopeDenial,
} from './lib/template-apply-permission.js'
import {
  checklistWriteDenial,
  pendingNoteWriteDenial,
} from './lib/checklist-write-permission.js'
import {
  clientNoteEditRefusal,
  noteEditOutcomeRefusal,
  pendingNoteEditRefusal,
} from './lib/note-edit-permission.js'
import { checklistMonthLabel, periodLabelFromDates } from './lib/checklist-period-label.js'
import { inactiveClientIds } from './lib/recurring-gate.js'
import { retainedOpening, openingExists } from './lib/retained-opening.js'
import {
  approvalDenial,
  deletionTargetStillExists,
  reuseDuplicateDeletionRequest,
  runSeriesStepDelete,
  seriesDeleteDenial,
} from './lib/series-step-delete.js'
import {
  isPreviewUnsupportedError,
  previewScopedSession as resolvePreviewScope,
} from './lib/preview-scope.js'
import {
  SKIP_ALREADY_SKIPPED_MESSAGE,
  SKIP_NOT_ENABLED_MESSAGE,
  isSkipAllowedForChecklist,
  isChecklistSkipped,
  skipNotificationRecipients,
  skipReasonLabel,
  buildSkipNotice,
  buildPushNotice,
  isStepSkip,
  isStepPush,
  STEP_NOT_OPENED_SUBJECT,
  STEP_PUSHED_SUBJECT,
  STEP_PUSH_NOT_OPENED_SUBJECT,
  stepNotOpenedMessage,
  stepPushNotOpenedMessage,
  stepPushedMessage,
  stepSkippedMessage,
  validatePushRequest,
  validateSkipRequest,
} from './lib/checklist-skip.js'
import { buildQboCsv } from './lib/qbo-export.js'
import { buildAutopayInviteEmail } from './lib/autopay-email.js'
import { autopayMethodWords } from './lib/autopay-copy.js'
import {
  applyAutopaySetupEvent,
  autopayChargeCents,
  autopayChargeDecision,
  autopayChargingEnabled,
  autopayOffersCard,
  autopayRefusalWords,
  autopaySummary,
  classifySetupEvent,
  createAutopaySetupSession,
  emptyAutopay,
  hasActiveAutopayAttempt,
  latestAttemptByInvoice,
  newSetupToken,
  recordAutopayAttemptEvent,
  reconcileAutopayAttempt,
  reportAutopayNotCharged,
  runAutopayCharge,
  turnOffAutopay,
} from './lib/stripe-autopay.js'
import {
  createInvoiceCardCheckoutSession,
  createInvoiceCheckoutSession,
  ensureStripeCustomer,
  expireCheckoutSession,
  retrievePaymentIntentFacts,
  retrievePaymentIntentStatus,
  isStripeConfigured,
  isStripeTestMode,
  isStripeWebhookConfigured,
  resolveWebhookChannel,
  stripeClient,
  verifyStripeEvent,
} from './lib/stripe-rail.js'
import {
  blockerWaitLink,
  canAskWaitingOnQuestion,
  canMarkWaitingOnDone,
  canSendBackWaitingOn,
  canVerifyWaitingOn,
  CLIENT_WAIT_CANNOT_BE_SENT_BACK,
  CLIENT_WAIT_NOBODY_TO_ASK,
  deletionOpenWaitRefusal,
  isClientWait,
  isSelfWait,
  REFUSED_WAITING_ON_ACTIONS,
  REMOVAL_WOULD_COMPLETE_WAITING_STEP,
  removalOpenWaitRefusal,
  removalWouldCompleteWaitingStep,
  SELF_WAIT_REFUSAL,
  stageFinished,
  WAIT_ALREADY_CLOSED,
  WAIT_ALREADY_MARKED_DONE,
  WAIT_NOT_DONE_YET_TO_APPROVE,
  WAIT_NOT_DONE_YET_TO_SEND_BACK,
  WAIT_NOTHING_TO_ASK,
  waitForTaskLinkDenial,
  waitingLockRefusal,
  waitingOnActionRefusal,
  waitingOnStage,
  waitNoticeLink,
} from './lib/waiting-on-state.js'
import {
  caseAllDone,
  nextStageRefusalMessage,
  skipCompletesCase,
  stageHasOpenWait,
} from './lib/open-next-stage.js'
import {
  generateBackupCodes,
  generateSecret,
  verifyBackupCode,
  verifyCode,
} from './lib/totp.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const distDir = path.join(__dirname, 'dist')
const indexFile = path.join(distDir, 'index.html')
// Local dev (vite's proxy, the pbj-api launch entry) expects 4173. The Dockerfile sets
// PORT=8080 for every container host, so the image never relies on this fallback.
const port = Number(process.env.PORT || 4173)
const appDataStore = new AppDataStore()
const qboService = createQboService({ store: appDataStore, env: process.env })
const qboStates = createQboStates()
const feedbackStorage = createAttachmentStorage()
// Pending-notes attach pass (featreq-b688e73c) runs from inside db/store.js
// itself (read()'s guarded write-back, generateChecklistFromTemplate) as well
// as from the bulk-save route below — this hook is the one way any of those
// call sites can ping open tabs without db/store.js importing server.js.
appDataStore.onPendingNotesAttached = () => broadcastDataChanged()
const sessionCookieName = 'pbj_session'
const pendingTwoFactorCookieName = 'pbj_2fa_pending'
// 5-minute pending cookie for the 2FA challenge / forced-setup flow.
const PENDING_2FA_COOKIE_MAX_AGE = 60 * 5

const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.webp': 'image/webp',
}

function sendFile(response, filePath) {
  const extension = path.extname(filePath).toLowerCase()
  response.writeHead(200, {
    'Content-Type': mimeTypes[extension] || 'application/octet-stream',
    'Cache-Control': extension === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
  })
  createReadStream(filePath).pipe(response)
}

function sendJson(response, statusCode, payload, extraHeaders = {}) {
  response.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
    ...extraHeaders,
  })
  response.end(JSON.stringify(payload))
}

function sendEmpty(response, statusCode, headers = {}) {
  response.writeHead(statusCode, headers)
  response.end()
}

function parseCookies(headerValue) {
  if (!headerValue) {
    return {}
  }

  return Object.fromEntries(
    headerValue
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const separatorIndex = part.indexOf('=')
        if (separatorIndex === -1) {
          return [part, '']
        }

        return [part.slice(0, separatorIndex), decodeURIComponent(part.slice(separatorIndex + 1))]
      }),
  )
}

// 30 days in seconds — used for Max-Age on the persistent session cookie. The
// server slides the expiry forward on every authenticated request by re-emitting
// this header.
const SESSION_COOKIE_MAX_AGE = 60 * 60 * 24 * 30

function buildSessionCookie(sessionId) {
  const secureFlag = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  return `${sessionCookieName}=${encodeURIComponent(sessionId)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_COOKIE_MAX_AGE}${secureFlag}`
}

function clearSessionCookie() {
  const secureFlag = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  return `${sessionCookieName}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag}`
}

function buildPendingTwoFactorCookie(token) {
  const secureFlag = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  return `${pendingTwoFactorCookieName}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${PENDING_2FA_COOKIE_MAX_AGE}${secureFlag}`
}

function clearPendingTwoFactorCookie() {
  const secureFlag = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  return `${pendingTwoFactorCookieName}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag}`
}

/**
 * Best-effort client IP extraction, used as a rate-limit key.
 *
 * THE LAST HOP, not the first. `x-forwarded-for` is a list that each proxy
 * APPENDS to, so the entries a client sent are at the FRONT and the one Railway
 * wrote — the only one we did not take on trust — is at the back. Reading the
 * first hop let anyone defeat every per-address limit here by sending a header
 * with a made-up address on each request. Falls back to the socket address.
 */
function getClientIp(request) {
  const forwarded = request.headers['x-forwarded-for']
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    const hops = forwarded
      .split(',')
      .map((hop) => hop.trim())
      .filter(Boolean)
    if (hops.length > 0) return hops[hops.length - 1]
  }
  return request.socket?.remoteAddress || ''
}

function getUserAgent(request) {
  const ua = request.headers['user-agent']
  return typeof ua === 'string' ? ua.slice(0, 200) : ''
}

// In-process rate limiter for /api/auth/request-link. A single Map keyed by
// lowercase email -> array of recent request timestamps (epoch ms). 3 per 5
// minutes. NOTE: per-process state — multiple server instances would each
// allow 3, so a horizontally-scaled deployment should swap this for a Redis-
// backed limiter (e.g., sliding window on `requestlink:{email}`).
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000
const RATE_LIMIT_MAX = 3
const requestLinkAttempts = new Map()

/**
 * The public pay link's own bucket, kept SEPARATE from the sign-in one. The two
 * limits are nothing alike (3 sign-in emails in five minutes versus 30 page
 * opens), and sharing a Map would let a client reloading a payment page lock an
 * owner out of requesting a sign-in link.
 */
const payLinkAttempts = new Map()

/**
 * The public questionnaire's own bucket (featreq-8f139178): 30 opens per source
 * address and 5 submissions per link in five minutes. Separate for the same
 * reason as the pay link's - a prospect reloading a form must never be able to
 * lock an owner out of signing in.
 */
const questionnaireAttempts = new Map()

/**
 * Sliding-window limiter. The defaults are the sign-in link's, so the two
 * callers that predate the options argument are unchanged.
 */
function isRateLimited(
  key,
  { max = RATE_LIMIT_MAX, windowMs = RATE_LIMIT_WINDOW_MS, bucket = requestLinkAttempts } = {},
) {
  if (!key) return false
  const now = Date.now()
  const cutoff = now - windowMs
  const list = (bucket.get(key) || []).filter((ts) => ts > cutoff)
  if (list.length >= max) {
    bucket.set(key, list)
    return true
  }
  list.push(now)
  bucket.set(key, list)
  return false
}

/**
 * Drop the keys whose windows have all expired.
 *
 * These Maps only ever grow otherwise: one entry per source address per bucket,
 * kept forever, and the pay link is a PUBLIC page anyone on the internet can
 * walk. Sweeping hourly keeps a long-lived process from paying for every
 * address that has ever touched it.
 */
function sweepRateLimitBuckets(windowMs = RATE_LIMIT_WINDOW_MS) {
  const cutoff = Date.now() - windowMs
  for (const bucket of [requestLinkAttempts, payLinkAttempts, questionnaireAttempts]) {
    for (const [key, list] of bucket) {
      if (!Array.isArray(list) || list.every((ts) => ts <= cutoff)) bucket.delete(key)
    }
  }
}
const rateLimitSweepJob = registerPeriodicJob('rate-limit-sweep', () => sweepRateLimitBuckets())
const rateLimitSweepTimer = setInterval(() => void runPeriodicJob(rateLimitSweepJob), 60 * 60 * 1000)
rateLimitSweepTimer.unref?.()

/**
 * Carries the workspace staleness fingerprint: served on `GET /api/app-data`,
 * echoed by the tab on `PUT`, and returned again on a successful PUT (the write
 * moves the fingerprint, so the tab needs the new one). Lowercase because Node
 * lowercases inbound header names and HTTP/2 requires it outbound.
 */
const WORKSPACE_VERSION_HEADER = 'x-workspace-version'

// Generous cap for the bulk /api/app-data save while still bounding memory so
// an oversized (multi-GB) body can't OOM the process. Throws past the limit;
// the global request handler catch turns it into a 500.
const MAX_JSON_BODY_BYTES = 10 * 1024 * 1024 // 10 MB

// The public questionnaire form is a few short fields; nothing legitimate comes
// near this, and a stranger gets no more of the server's memory than this.
const MAX_FORM_BODY_BYTES = 64 * 1024 // 64 KB

/**
 * How much of a send-back note or a question is kept. Both are APPENDED to the
 * wait forever and both ride inside the step's JSONB, so an unbounded message
 * is paid for on every read of that checklist, by everyone, permanently.
 */
const WAIT_MESSAGE_MAX_CHARS = 500

/**
 * The waiting-on action route. The three stage moves are listed here, plus
 * `question` — which moves no stage at all, it only appends a message; the
 * removal words come from `REFUSED_WAITING_ON_ACTIONS`, so anything that would
 * erase a saved wait MATCHES and is answered with the reason (409) instead of
 * falling through to a bare 404. Built once at module load rather than per
 * request.
 */
const WAITING_ON_ACTION_ROUTE = new RegExp(
  `^/api/checklists/([^/]+)/waiting-ons/([^/]+)/(done|verify|send-back|question|${REFUSED_WAITING_ON_ACTIONS.join(
    '|',
  )})$`,
)

// True when the request declares a JSON body. Used to return a clean 415
// instead of letting a non-JSON body blow up inside JSON.parse → generic 500.
function isJsonContentType(request) {
  return String(request.headers['content-type'] || '')
    .toLowerCase()
    .includes('application/json')
}

// The fields `PUT /api/firm-settings` accepts (audit L2). The store whitelists
// too — `FIRM_SETTINGS_FIELDS` + `clientDefaults` + `proposalPricing` in
// db/store.js — but the
// handler must not DEPEND on that: passing the raw body through leaves the only
// guard one refactor away from persisting whatever a caller sends.
//
// Unknown keys are DROPPED, never an error. The Settings page sends the whole
// settings object back, and an older tab can legitimately carry a field this
// build no longer knows about; refusing those would break a save over a
// cosmetic mismatch.
//
// Keep this in sync with the store's list — `audit-backlog-hardening.test.ts`
// reads both files and fails if the two drift apart.
const FIRM_SETTINGS_PATCH_FIELDS = [
  'name',
  'tagline',
  'logoUrl',
  'brandColor',
  'sidebarTextColor',
  'sidebarActiveTextColor',
  'addressLine1',
  'addressLine2',
  'city',
  'state',
  'postalCode',
  'phone',
  'email',
  'website',
  'ein',
  'clientDefaults',
  // The proposal pricing catalog (featreq-311473e2). Owner-only like the rest
  // of this route; `/api/firm-settings/public` never carries it.
  'proposalPricing',
  // Her follow-up questionnaire questions (featreq-fccf901f), saved whole.
  'questionnaireCustomQuestions',
]

function pickFirmSettingsPatch(payload) {
  const patch = {}
  if (!payload || typeof payload !== 'object') return patch
  for (const field of FIRM_SETTINGS_PATCH_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(payload, field)) {
      patch[field] = payload[field]
    }
  }
  return patch
}

async function readJsonBody(request) {
  const chunks = []
  let total = 0

  for await (const chunk of request) {
    total += chunk.length
    if (total > MAX_JSON_BODY_BYTES) {
      request.destroy()
      throw Object.assign(new Error('Request body too large'), { statusCode: 413 })
    }
    chunks.push(chunk)
  }

  const body = Buffer.concat(chunks).toString('utf8')
  return body ? JSON.parse(body) : null
}

// Raw-body variant for webhook endpoints that must verify an HMAC signature
// computed over the exact bytes sent (parse AFTER verification).
async function readRawBody(request, maxBytes = MAX_JSON_BODY_BYTES) {
  return (await readRawBytes(request, maxBytes)).toString('utf8')
}

/** The body's exact bytes (a webhook whose signature covers the bytes, not their decoding). */
async function readRawBytes(request, maxBytes = MAX_JSON_BODY_BYTES) {
  const chunks = []
  let total = 0
  for await (const chunk of request) {
    total += chunk.length
    if (total > maxBytes) {
      request.destroy()
      throw Object.assign(new Error('Request body too large'), { statusCode: 413 })
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function requireSession(request, response) {
  const cookies = parseCookies(request.headers.cookie)
  const sessionId = cookies[sessionCookieName]
  const session = await appDataStore.getUserSession(sessionId)
  if (!session) {
    sendJson(response, 401, { error: 'Authentication required' })
    return null
  }
  // Slide the cookie expiry forward on every authenticated request.
  appendSetCookie(response, buildSessionCookie(session.sessionId))
  return session
}

/**
 * Look up the pending-2fa cookie. Returns the token + pending record on
 * success; sends a 401 and returns null otherwise. The caller decides what
 * to do based on `pending.requiresSetup`.
 */
async function requirePendingTwoFactor(request, response) {
  const cookies = parseCookies(request.headers.cookie)
  const token = cookies[pendingTwoFactorCookieName]
  if (!token) {
    sendJson(response, 401, { error: 'No pending two-factor session' })
    return null
  }
  const pending = await appDataStore.getPendingTwoFactor(token)
  if (!pending) {
    sendJson(response, 401, { error: 'Two-factor session expired or invalid' })
    return null
  }
  return { ...pending, token }
}

/**
 * Append a Set-Cookie header without clobbering any cookie that another
 * handler may have already set (Node's `setHeader` would overwrite). Falls
 * back to setting it directly when no prior cookie exists.
 */
function appendSetCookie(response, cookie) {
  const existing = response.getHeader('Set-Cookie')
  if (!existing) {
    response.setHeader('Set-Cookie', cookie)
    return
  }
  if (Array.isArray(existing)) {
    response.setHeader('Set-Cookie', [...existing, cookie])
    return
  }
  response.setHeader('Set-Cookie', [String(existing), cookie])
}

function getPublicAppUrl(request) {
  const configured = process.env.APP_PUBLIC_URL
  if (configured) {
    return configured.replace(/\/$/, '')
  }

  const host = request.headers.host || `localhost:${port}`
  const proto =
    request.headers['x-forwarded-proto'] ||
    (process.env.NODE_ENV === 'production' ? 'https' : 'http')
  return `${proto}://${host}`
}

/**
 * CSRF guard for auth POSTs. Rejects only when the browser sends an `Origin`
 * header whose host doesn't match the host this request was actually served on
 * (or the configured APP_PUBLIC_URL). A genuine same-origin sign-in always
 * passes, so the check no longer hard-depends on APP_PUBLIC_URL being set
 * exactly right — while a cross-site (CSRF) POST from another domain is still
 * blocked. A request with no Origin header (direct API / tooling) is allowed,
 * matching the prior behavior.
 */
// Action proposals filed by the VOICE agent, awaiting the owner's tap on a
// confirm card. The voice surface can only ever ADD here — execution lives
// solely behind the owner-session /api/assistant/action endpoint.
const pendingVoiceActions = createPendingActionStore()
// Reports the VOICE agent generated, awaiting the panel to pop them in a modal.
const pendingVoiceReports = createPendingActionStore()
// Feature-request drafts the VOICE agent created, awaiting the owner's tap.
const pendingVoiceFeatureRequests = createPendingActionStore()

// Assistant rate limit: in-memory sliding window per user (20 messages per
// 5 minutes). A runaway client (or a stuck retry loop) can't burn API spend.
const assistantRateWindows = new Map()
function consumeAssistantRateSlot(userId) {
  const now = Date.now()
  const windowMs = 5 * 60 * 1000
  const recent = (assistantRateWindows.get(userId) ?? []).filter((t) => now - t < windowMs)
  if (recent.length >= 20) {
    assistantRateWindows.set(userId, recent)
    return false
  }
  recent.push(now)
  assistantRateWindows.set(userId, recent)
  return true
}

// Compact, token-cheap snapshot of the firm's setup for the assistant's
// get_workspace_snapshot tool. Names and config only — no time-entry or
// billing line detail.
function buildWorkspaceSnapshot(data) {
  return {
    // Retired clients are deliberately still listed: the assistant is asked
    // "why did X stop generating?" and "what did we bill X last year?", and it
    // can only answer those if it can still find them. The flag is only
    // emitted when true, so the common case costs no tokens.
    clients: (data.clients ?? []).map((client) => ({
      name: client.name,
      ...(client.lifecycleStage === 'inactive' ? { inactive: true } : {}),
      billing: client.billingMode,
      plan: client.planId
        ? ((data.plans ?? []).find((plan) => plan.id === client.planId)?.name ?? null)
        : null,
      assignedTeam: (client.assignedBookkeeperIds ?? [])
        .map((id) => (data.employees ?? []).find((emp) => emp.id === id)?.name)
        .filter(Boolean),
    })),
    recurringTemplates: (data.checklistTemplates ?? []).map((template) => ({
      title: template.title,
      frequency: template.frequency,
      client: (data.clients ?? []).find((client) => client.id === template.clientId)?.name ?? null,
      active: template.active !== false,
    })),
    plans: (data.plans ?? []).map((plan) => ({ name: plan.name, monthlyFee: plan.monthlyFee })),
    team: (data.employees ?? []).map((emp) => ({ name: emp.name, role: emp.role })),
    openTaskCount: (data.checklists ?? []).filter(
      (checklist) => !checklist.deletedAt && (checklist.items ?? []).some((item) => !item.done),
    ).length,
  }
}

// Default weekly hours target for the assistant's capacity analytics; the
// model can override per-call. Configurable via env.
const CAPACITY_TARGET_HOURS =
  Number(process.env.ASSISTANT_CAPACITY_TARGET) > 0
    ? Number(process.env.ASSISTANT_CAPACITY_TARGET)
    : 40

// The app's "today" is the FIRM's day (US Eastern, lib/firm-time.js), not the
// server's UTC day, which is already tomorrow from 8 pm Eastern. Every caller
// below wants a calendar day, never an instant.
function todayIso() {
  return firmToday()
}

/**
 * One invoice, marked `changedSinceSent` when it was edited after its most recent
 * send (see `withChangedSinceSent` in db/store.js). Best effort, like the mark
 * below: the write it follows has committed, so a failed read answers the
 * invoice unmarked and logs, never a 500.
 */
async function withChangedSinceSent(invoice) {
  try {
    return (await appDataStore.withChangedSinceSent([invoice]))[0]
  } catch (error) {
    console.error('[invoices] changed-since-sent mark failed, answering unmarked:', error)
    return invoice
  }
}

/**
 * Answer a REFUSED credit-on-account line change: apply and remove are ordinary
 * line saves underneath, so they can raise the refusals a save can. Each is a FACT
 * about the data, not a failure - the owner gets the sentence (409 and a code), not
 * "please try again". Returns true when it answered; anything else is the caller's
 * 500. (The invoice PATCH answers the same set inline, below.)
 */
function sendCreditLineRefusal(response, error) {
  // Nothing to apply, not a monthly draft, a credit that changed under the save.
  if (error instanceof AccountCreditError) {
    sendJson(response, 409, { error: 'account_credit_refused', message: error.message })
    return true
  }
  // The retainer credit already on the invoice cannot be honored any more.
  if (error instanceof RetainerCreditError) {
    sendJson(response, 409, { error: 'retainer_credit_refused', message: error.message })
    return true
  }
  // The invoice was paid, or is being paid, while the tab sat open.
  if (error instanceof InvoiceLockedError) {
    sendJson(response, 409, { error: 'invoice_locked', message: error.message })
    return true
  }
  // A payment webhook moved the invoice between this save's read and its write.
  if (error instanceof InvoiceChangedError) {
    sendJson(response, 409, { error: 'invoice_changed', message: error.message })
    return true
  }
  return false
}

/**
 * One invoice, marked for the month run's editor the way the list marks it: a
 * recurring line whose covered dates cannot move (a later month is already
 * billed for that expense) says so. Every response the editor merges back into
 * its list goes through here, or the control would reappear after a save.
 */
async function withCoverageChangeable(invoice) {
  // The other derived mark rides the same wrapper, for the same reason: it is
  // the one every editor-bound response already goes through, so no response can
  // say "changed since sent" on the list and forget it on a save.
  invoice = await withChangedSinceSent(invoice)
  // BEST EFFORT. The mark is a courtesy to the editor, and every caller has
  // already committed its write (or delivered its email) by the time it asks:
  // a failure here must never turn that into a 500. Unmarked just means the
  // editor offers the control, and the server's own refusal still guards it.
  try {
    return (await appDataStore.withCoverageChangeable([invoice]))[0]
  } catch (error) {
    console.error('[invoices] covered-dates mark failed, answering unmarked:', error)
    return invoice
  }
}

/**
 * Close the checkout sessions an invoice can no longer be paid through — after
 * Mark paid, a void, and an edit that moved a sent invoice's total. Each id is
 * expired in its own try/catch and a failure (a throw, or the `false` that
 * `expireCheckoutSession` answers instead) is logged loudly, never thrown: the write that retired the invoice
 * has committed and is the truth either way, so a Stripe hiccup must not fail
 * the request. `label` names the caller in the log line.
 */
async function expireInvoiceSessions(sessionIds, invoiceId, label) {
  for (const sessionId of sessionIds) {
    if (!sessionId) continue
    try {
      // `expireCheckoutSession` absorbs Stripe's error and answers `false`, so
      // the catch below never sees a refused expiry: the answer itself is what
      // has to be read.
      const expired = await expireCheckoutSession(sessionId)
      if (expired === false) {
        console.error(
          `[invoices] ${label}: could not expire checkout session ${sessionId} for ${invoiceId} — a live pay link may remain (Stripe did not confirm it)`,
        )
      }
    } catch (error) {
      console.error(
        `[invoices] ${label}: could not expire checkout session ${sessionId} for ${invoiceId} — a live pay link may remain:`,
        error,
      )
    }
  }
}

/**
 * Close the open payment pages on every sent or overdue invoice of these
 * clients. Used when a client is switched to "never email": a pay link already
 * in their inbox must not stay able to take money. Best effort, like the void
 * path's expiry (`expireInvoiceSessions` logs and carries on); the pay page
 * itself also refuses such a client, so this only retires the Stripe sessions.
 */
async function expireOpenSessionsForClients(clientIds, label) {
  if (clientIds.length === 0) return
  try {
    const wanted = new Set(clientIds)
    const open = (await appDataStore.listInvoices()).filter(
      (invoice) =>
        wanted.has(invoice.clientId) && (invoice.status === 'sent' || invoice.status === 'overdue'),
    )
    for (const invoice of open) {
      await expireInvoiceSessions(
        [invoice.stripeCheckoutSessionId, invoice.stripeCardSessionId],
        invoice.id,
        label,
      )
    }
  } catch (error) {
    console.error(`[invoices] ${label}: could not close open payment pages:`, error)
  }
}

/**
 * A fresh read of one invoice, for the send route's mid-send checks: the row as
 * the store holds it right now, or null when it is gone. Reads that invoice's
 * month, not the whole book.
 */
async function readInvoiceNow(invoice) {
  const rows = await appDataStore.listInvoices({ period: invoice.period ?? null })
  return rows.find((entry) => entry.id === invoice.id) ?? null
}

/**
 * The send route's answer when its invoice was voided after it read it: the
 * checkout sessions it minted so far are expired (labeled so the log says they
 * came from a send), nothing is emailed or written, and the month run is told
 * to reload itself so the row shows Void.
 */
async function refuseSendVoidedMidSend(response, invoiceId, sessionIds) {
  await expireInvoiceSessions(sessionIds, invoiceId, 'send (voided mid-send)')
  sendJson(response, 409, {
    error: 'invoice_voided',
    message: 'This invoice was voided while it was being sent. Nothing was emailed.',
  })
}

/**
 * The send route's answer when `swapInvoiceCheckoutSession` came back null.
 * Null does NOT always mean void: the whole-workspace save deletes and
 * re-inserts every invoice inside one transaction, and a swap that waited on it
 * finds no row for a perfectly good invoice. So the invoice is read again.
 *
 *   gone or void -> invoice_voided, and every session this request minted is
 *                   expired (the stored one too: the void's own sweep may have
 *                   missed it).
 *   still live   -> invoice_changed, "try again", and ONLY the session that was
 *                   never stored is expired. A session stored by an earlier
 *                   swap in this request belongs to a valid invoice; expiring it
 *                   would break the link the invoice points at.
 *   read failed  -> nothing is known, so nothing is sent and only the
 *                   never-stored session is expired.
 *
 * Nothing is emailed or recorded in any case.
 */
async function refuseSendOnNullSwap(response, invoice, { unstored = [], stored = [] } = {}) {
  let current
  try {
    current = await readInvoiceNow(invoice)
  } catch (error) {
    console.error('[invoices] send: could not re-read the invoice after a refused swap:', error)
    await expireInvoiceSessions(unstored, invoice.id, 'send (swap refused, state unknown)')
    sendJson(response, 502, {
      error: 'invoice_send_failed',
      message: 'Could not confirm the invoice before sending, so nothing was emailed. Try again.',
    })
    return
  }
  if (!current || current.status === 'void') {
    await refuseSendVoidedMidSend(response, invoice.id, [...stored, ...unstored])
    return
  }
  await expireInvoiceSessions(unstored, invoice.id, 'send (invoice changed mid-send)')
  sendJson(response, 409, {
    error: 'invoice_changed',
    message: 'This invoice changed while it was being sent. Nothing was emailed. Try sending again.',
  })
}

/**
 * The rate history the caller is allowed to see.
 *
 * Replaces the old cost-rate map, which returned one live cost rate per person
 * and so repriced every past month the moment anybody got a raise. Everything
 * downstream now takes the VERSIONS and resolves them through
 * `lib/rate-history.js`.
 *
 * RATES ARE OWNER-ONLY. A staff session gets two empty lists rather than a
 * filtered set: with no versions, `billRateFor` and `costRateFor` answer null,
 * the recap's cost is zero and the invoice falls back exactly as it does for a
 * person with no rate on file. That is the same stance
 * `scopeAppDataForSession` takes with `hourlyRate`, and it means no caller
 * needs a role branch of its own.
 */
async function loadRateVersions(session) {
  if (session?.user?.role !== 'owner') {
    return { billRateVersions: [], costRateVersions: [] }
  }
  const [billRateVersions, costRateVersions] = await Promise.all([
    appDataStore.listBillRateVersions(),
    appDataStore.listCostRateVersions(),
  ])
  return { billRateVersions, costRateVersions }
}

/**
 * Is this id a real team member?
 *
 * Only asked when a version upsert came back EMPTY. The store validates the
 * user itself and answers `[]` for an id that names nobody rather than writing
 * an orphan row, but `[]` is also the honest answer for a real person whose
 * history is empty — so the roster is what separates "nobody" from "nothing
 * yet", and only a genuine miss becomes a 404.
 */
async function isKnownTeamMemberId(userId) {
  const members = await appDataStore.getTeamMembers()
  return members.some((member) => member.id === userId)
}

// Read-only analytics tools handed to the assistant loop (Phase 4, Track A).
// Each fills sensible date defaults the model omitted, then calls a pure
// aggregator in lib/firm-analytics.js. All owner-only via the chat endpoint.
function ownerPractice() {
  return readPractice(appDataStore, firmToday(), () => loadRateVersions({ user: { role: 'owner' } }))
}

function practiceAllowed(request, url) {
  return !request.headers['x-preview-mode'] && !request.headers['x-preview-as'] &&
    !url.searchParams.has('previewAs') && !isCrossSiteOrigin(request)
}

function assistantReadTools() {
  return {
    get_client_profitability: async (input) => {
      const data = await appDataStore.read()
      const month = /^\d{4}-\d{2}$/.test(String(input.month || ''))
        ? input.month
        : todayIso().slice(0, 7)
      // The chat endpoint is owner-only, so the full history is in scope here.
      const { billRateVersions, costRateVersions } = await loadRateVersions({
        user: { role: 'owner' },
      })
      return clientProfitability(data, { month, billRateVersions, costRateVersions })
    },
    get_time_summary: async (input) => {
      const data = await appDataStore.read()
      const today = todayIso()
      const from = /^\d{4}-\d{2}-\d{2}$/.test(String(input.from || ''))
        ? input.from
        : `${today.slice(0, 7)}-01`
      const to = /^\d{4}-\d{2}-\d{2}$/.test(String(input.to || '')) ? input.to : today
      const groupBy = ['client', 'staff', 'both'].includes(input.groupBy) ? input.groupBy : 'both'
      return timeSummary(data, { from, to, groupBy })
    },
    get_deadlines: async (input) => {
      const data = await appDataStore.read()
      const horizonDays = Number(input.horizonDays) > 0 ? Number(input.horizonDays) : 7
      return deadlines(data, { asOf: todayIso(), horizonDays })
    },
    get_capacity: async (input) => {
      const data = await appDataStore.read()
      const targetHours = Number(input.targetHours) > 0 ? Number(input.targetHours) : CAPACITY_TARGET_HOURS
      return capacity(data, { weekStart: weekStartOf(todayIso()), targetHours })
    },
    // ---- Tier 0 diagnostics: "why isn't X working?" ----
    // Read-only explanations of the two config traps this firm has actually
    // hit (a locked timesheet month, a recurring recipe missing an
    // ingredient), plus the activity log as plain English. The rules live in
    // lib/diagnostics.js and are the SAME ones the timer gate and the
    // materializer apply, so an answer here can't contradict the app.
    diagnose_time_logging: async (input) => {
      const data = await appDataStore.read()
      return diagnoseTimeLogging(data, {
        person: String(input.person ?? ''),
        today: todayIso(),
        // The week lock is the third cause (payroll approvals ship 3); it is read
        // from its own table, never from the workspace read.
        payrollLocks: await appDataStore.listPayrollWeekStates(),
      })
    },
    diagnose_recurring_checklist: async (input) => {
      const data = await appDataStore.read()
      return diagnoseRecurringChecklists(data, {
        subject: typeof input.subject === 'string' ? input.subject : '',
        // The firm's day, the same one the materializer and the weekly gate
        // both run on (`todayIso()` is `firmToday()`).
        today: firmToday(),
      })
    },
    recent_changes: async (input) => {
      const days = Number(input.days) > 0 ? Math.min(Math.floor(Number(input.days)), 90) : 7
      const now = new Date()
      const nowStamp = now.toISOString()
      const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString()
      const [entries, members] = await Promise.all([
        appDataStore.getActivityRange(since, nowStamp, 2000),
        appDataStore.getTeamMembers(),
      ])
      return summarizeRecentChanges(entries, {
        subject: typeof input.subject === 'string' ? input.subject : '',
        days,
        now: nowStamp,
        nameById: Object.fromEntries(members.map((member) => [member.id, member.name])),
      })
    },
  }
}

function isCrossSiteOrigin(request) {
  const origin = request.headers.origin
  if (!origin) return false
  let originHost
  try {
    originHost = new URL(origin).host
  } catch {
    return true // unparseable Origin → treat as cross-site
  }
  const allowedHosts = new Set()
  if (request.headers.host) allowedHosts.add(request.headers.host)
  // Behind a reverse proxy / CDN (the app is fronted by a custom domain), the
  // browser-facing host arrives in x-forwarded-host while `Host` may be the
  // internal origin. Trust it for the same-origin comparison so a legitimate
  // proxied request isn't wrongly flagged cross-site (it only ever ADDS an
  // allowed host — it can't loosen the check for a genuinely cross-site Origin).
  const forwardedHost = request.headers['x-forwarded-host']
  if (forwardedHost) {
    // x-forwarded-host can be a comma-separated list; take the first hop.
    allowedHosts.add(String(forwardedHost).split(',')[0].trim())
  }
  if (process.env.APP_PUBLIC_URL) {
    try {
      allowedHosts.add(new URL(process.env.APP_PUBLIC_URL).host)
    } catch {
      // ignore a malformed APP_PUBLIC_URL
    }
  }
  return !allowedHosts.has(originHost)
}

/**
 * VISIBILITY: every client id a session may SEE. Owners always see everything.
 * A non-owner sees the clients whose owner-picked team they are on PLUS every
 * client they hold a task on (a live checklist, a recurring template, or a
 * template stage assigned to them) — `visibleClientIdsForUser` in
 * lib/data-scope.js is the one definition, shared with the frontend so the two
 * cannot drift.
 *
 * This is what gates checklists, time logging, notes and the client dropdowns.
 * It is a deliberate SUPERSET of the team, and it takes the whole workspace
 * (not just `clients`) because the task half is computed from `checklists` and
 * `checklistTemplates`. Handing it an object without those silently narrows
 * every caller back to the team.
 *
 * MONEY DOES NOT READ THIS — see `teamClientIdSet` below.
 * docs/plans/team-visibility-split-2026-09.md.
 */
// `weekStartOf` (the Sun–Sat week anchor) now lives in lib/time-entry.js beside
// the weekly gate that consumes it — imported above.

function visibleClientIdSet(session, data) {
  const clients = data?.clients ?? []
  if (session.user.role === 'owner') {
    return new Set(clients.map((client) => client.id))
  }
  return visibleClientIdsForUser(data, session.user.id)
}

/**
 * TEAM: the client ids whose team an OWNER put this session's user on. Owners
 * bypass it, exactly as they bypass visibility.
 *
 * This is the narrow set, and it GATES MONEY (the Invoice Recap today, any
 * future staff-facing billing surface). No task ever widens it: being handed a
 * checklist on a client shows you the checklist, never the client's invoices.
 * That is the whole point of the split — the two meanings used to share one
 * field, and the implicit task grants made "assigned team" mean "everyone who
 * ever had work here".
 *
 * Takes `clients` (not the workspace) precisely because it must not be able to
 * read a task: there is nothing here for a checklist to widen.
 * docs/plans/team-visibility-split-2026-09.md.
 */
function teamClientIdSet(session, clients) {
  if (session.user.role === 'owner') {
    return new Set((clients ?? []).map((client) => client.id))
  }
  const me = session.user.id
  return new Set(
    (clients ?? [])
      .filter((client) => isClientVisibleToUser(client, me))
      .map((client) => client.id),
  )
}

/**
 * The API reads that are safe to serve while an owner previews somebody else,
 * and the whole of that list. Everything under `/api/` that is NOT here is
 * refused with 403 `preview_unsupported` when the request carries
 * `X-Preview-As` — see the guard in the request handler.
 *
 * Three things earn a place here, and nothing else does:
 *
 *  1. PREVIEW-AWARE. The route scopes through `previewScopedSession`, so it
 *     answers as the previewed person: `/api/app-data` and the five surfaces
 *     that were leaking (`/api/invoice-recap`, `/api/waiting-on-me`, the two
 *     notification reads, and the two checklist approval queues).
 *  2. THE SAME ANSWER FOR EVERYONE. The public branding and the
 *     service-category catalog do not depend on who is asking, so there is
 *     nothing to leak. `/api/session` and `/api/auth/*` / `/api/me/*` are about
 *     the REAL signed-in owner by definition — `/api/me/notification-prefs`
 *     manages the owner's own email toggles and is deliberately NOT scoped to
 *     the previewed person; the banner says whose session it is, and preview
 *     never claims to re-authenticate. The one exception is the GET of
 *     `/api/me/dashboard-layout`: preview shows the previewed person's
 *     Dashboard, so it answers with THEIR saved arrangement (panel names and
 *     flags only; the PUT is refused like every write).
 *  3. ONE EXPLICITLY-NAMED RECORD, reachable only from the previewed
 *     workspace, AND scoped by the previewed person. `/api/team/:id/activity`
 *     gates on the previewed role; `/api/cases/:id` and a client's notes gate
 *     on what the previewed person can see.
 *
 * `GET /api/firm-settings` (the firm's address, EIN and contact details) is
 * 403 for a real staffer, so it is NOT here: in preview it 403s too, which is
 * exactly what the person being previewed would get. The SPA loads it once per
 * sign-in and already keeps its defaults when it fails, and the only page that
 * reads the rest of it — Settings — is owner-only and hidden in preview.
 *
 * Deliberately absent, and therefore refused in preview: `/api/invoices`,
 * `/api/client-recap`, `/api/clients/:id/billed-on-invoices`,
 * `/api/clients/:id/invoice-count`, `/api/checklists/skips`, `/api/feature-requests`, `/api/activity`,
 * `/api/team`, `/api/setup/*` and the assistant routes. Every one of them
 * answers firm-wide for an owner, and every one belongs to a surface an
 * effective-staff preview hides anyway (`OwnerOnly`, or an owner-only card) —
 * so the refusal costs nothing and closes the hole permanently.
 *
 * `/health` is not under `/api/`, so the guard never sees it.
 */
const PREVIEW_AWARE_API_PATHS = new Set([
  '/api/app-data',
  '/api/invoice-recap',
  '/api/waiting-on-me',
  // My Week: while previewing, the plan shown is the previewed person's (read only).
  '/api/week-plan',
  '/api/notifications',
  '/api/notifications/unread-count',
  '/api/checklists/item-deletions',
  '/api/checklists/pending-edits',
  '/api/session',
  '/api/firm-settings/public',
  '/api/service-categories',
  '/api/events',
])

// Credit on account (featreq-110efd15): what the owner may type into the Add
// credit form. The store rounds to cents and refuses the rest.
const MAX_CREDIT_AMOUNT = 1_000_000
const MAX_CREDIT_NOTE = 500
const CREDIT_PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/

// Most checklist ids one batched pending-notes request may ask about.
const PENDING_NOTES_BATCH_LIMIT = 500

// What a month's copy of a repeating note says when it cannot be deleted, or
// dismissed, the way it was asked. A note has no step to remove: it is dismissed
// from that month's checklist. A task became a step: that step is removed.
const REPEAT_NOTE_COPY_NOT_DELETABLE =
  'This note was added by a repeating note. Use Dismiss on the checklist to take it off this month, or stop the repeating note.'
const REPEAT_TASK_COPY_NOT_DELETABLE =
  'This note was added by a repeating note. Remove the step on the checklist instead, or stop the repeating note.'
const NOT_A_REPEAT_COPY_MESSAGE =
  'Only a note that a repeating note added to a checklist can be dismissed.'

/**
 * SEND A TIME ENTRY BACK to the person who logged it: today's reject
 * (`POST /api/time-entries/:id/reject`), and Payroll review's "Send back to
 * fix" reuses it whole, so both make the same status change, tell the person
 * the same way, and leave the same `sent_back` mark on the person's payroll
 * week (so Payroll review can say "Changed, look again" once they change it).
 * The mark is best effort: the send-back stands without it. Entries sent back
 * before this ship simply have no mark. The note is already checked.
 *
 * @returns {Promise<{ updated: object, week: object | null }>}
 */
async function sendTimeEntryBack({ entry, entryId, note, session, request }) {
  const updated = await appDataStore.updateTimeEntry(entryId, {
    approvalStatus: 'rejected',
    approvalNote: note,
    approvedBy: session.user.id,
    approvedAt: new Date().toISOString(),
  })
  await appDataStore.recordActivity(session.user.id, 'time_entry_rejected', entryId)
  // The reject is written: a failed name lookup must not turn it into a 500.
  let owner = null
  try {
    owner = await appDataStore.getTeamMember(session.user.id)
  } catch (error) {
    console.error('[time-entries] reviewer lookup failed:', error?.message || error)
  }
  let week = null
  try {
    const signature = entrySignature(entry)
    week = await appDataStore.savePayrollEntryMark({
      entryId,
      expectedSignature: signature,
      mark: { kind: 'sent_back', by: session.user.id, byName: owner?.name ?? '', at: new Date().toISOString(), note, signature, flags: [] },
    })
  } catch (error) {
    // Without the mark the entry still reads "Sent back"; only "Changed, look again" is lost.
    console.error('[payroll-weeks] send-back mark failed:', error?.message || error)
  }
  // Tell the bookkeeper their time was sent back. Without this the
  // rejection is SILENT — the only trace is a red note partway down their
  // Recent time list, and the weekly submission still reads "pending", so
  // they have no idea anything needs redoing.
  try {
    if (entry.employeeId && entry.employeeId !== session.user.id) {
      await notify(appDataStore, entry.employeeId, 'time_entry_rejected', {
        timeEntryId: entryId,
        clientId: entry.clientId || '',
        message: sentBackMessage({
          ownerName: owner?.name ?? '',
          hours: payrollHoursOf([entry]),
          parts: await payrollNoticeParts([entry]),
          note,
        }),
        link: '/time',
        appPublicUrl: getPublicAppUrl(request),
      })
    }
  } catch (err) {
    console.error('[notify] time_entry_rejected dispatch failed:', err?.message || err)
  }
  return { updated, week }
}

/**
 * Payroll review: answer a store refusal (`PayrollWeekError`, or the week
 * lock's `PayrollWeekLockedError`) in words, or say it is not one. The week
 * lock is 423 with `error: 'payroll_week_locked'` and the sentence in
 * `message` (the shape every time page already reads, like the billing master's
 * refusal); Approve week's holds ride along as `holds`.
 */
function sendPayrollWeekRefusal(response, error, role = 'owner') {
  if (error instanceof PayrollWeekLockedError) {
    // These routes are owner-only; the time routes pick the reader in the outer catch.
    sendJson(response, 423, { error: 'payroll_week_locked', message: lockedWeekMessage(error.info, role) })
    return true
  }
  if (error instanceof PayrollWeekError) {
    sendJson(response, error.status, { error: error.message, ...(error.holds ? { holds: error.holds } : {}) })
    return true
  }
  return false
}

/**
 * The Sunday weekStarts a person's weeks are locked for payroll, so a week an
 * owner approved never gates logging later weeks (`listBlockingWeeks`).
 */
async function payrollLockedWeekStarts(userId) {
  // Locked weeks AND weeks reopened after an approval: a week she has ever approved never gates later weeks.
  return (await appDataStore.listPayrollWeekStates({ userIds: [userId] })).map((state) => state.weekStart)
}

/**
 * The words a notice about time uses: each entry's day, its client (or
 * Administrative) and its task, looked up narrowly (`lookupNoticeNames`), never
 * through the whole-workspace read.
 */
async function payrollNoticeParts(parts) {
  const { clients, tasks } = await appDataStore.lookupNoticeNames({
    clientIds: parts.filter((part) => !part.isAdministrative).map((part) => part.clientId),
    checklistIds: parts.map((part) => part.taskId),
  })
  return parts.map((part) => ({
    date: part.date,
    job: part.isAdministrative || !part.clientId ? 'Administrative' : clients.get(part.clientId) ?? '',
    task: (part.taskId ? tasks.get(part.taskId) : part.taskLabel?.trim()) || '',
  }))
}

/**
 * Answer an owner-only Payroll review write's gate: a session, an owner, the
 * right method, same-origin and a JSON body. Preview never reaches a write:
 * the read-only guard above every route refuses it. Returns the session or null.
 */
async function requirePayrollWeekWriter(request, response) {
  const session = await requireSession(request, response)
  if (!session) return null
  if (request.method !== 'POST') {
    sendJson(response, 405, { error: 'Method not allowed' })
    return null
  }
  if (session.user.role !== 'owner') {
    sendJson(response, 403, { error: 'Only owners can review payroll.' })
    return null
  }
  if (isCrossSiteOrigin(request)) {
    sendJson(response, 403, { error: 'Origin not allowed' })
    return null
  }
  if (!isJsonContentType(request)) {
    sendJson(response, 415, { error: 'application/json required' })
    return null
  }
  return session
}

/**
 * Answer a refusal from lib/note-edit-permission.js (editing a note, featreq-da3801ab).
 * The 409 for a pending note already on a checklist carries a sentence for a person.
 */
function sendNoteEditRefusal(response, refusal) {
  sendJson(
    response,
    refusal.status,
    refusal.message ? { error: refusal.error, message: refusal.message } : { error: refusal.error },
  )
}

// Each of these matches ONE path segment. They used to allow slashes as well,
// which meant any deeper path under a prefix was allowlisted by a parent it has
// nothing to do with. `normalizedPath` carries no query string, but `?` stays
// excluded too so a normalizer change cannot quietly widen them.
const PREVIEW_AWARE_API_PATTERNS = [
  /^\/api\/auth\/[^/?]*$/,
  // Named rather than swept in by the line above: `GET /api/auth/totp/status`
  // is reachable from `/security`, which is not owner-only, and it reports the
  // REAL signed-in owner's two-factor state (the writes beside it are already
  // refused by the read-only guard).
  /^\/api\/auth\/totp\/[^/?]*$/,
  /^\/api\/me\/[^/?]*$/,
  /^\/api\/team\/[^/]+\/activity$/,
  /^\/api\/cases\/[^/]+$/,
  /^\/api\/clients\/[^/]+\/notes$/,
  /^\/api\/clients\/[^/]+\/statement-accounts$/,
  /^\/api\/clients\/[^/]+\/pending-notes$/,
  /^\/api\/pending-notes\/attached$/,
]

function isPreviewAwareApiPath(normalizedPath) {
  return (
    PREVIEW_AWARE_API_PATHS.has(normalizedPath) ||
    PREVIEW_AWARE_API_PATTERNS.some((pattern) => pattern.test(normalizedPath))
  )
}

/**
 * PREVIEW: the session a route should SCOPE BY while an owner is previewing
 * another user. The resolution rule itself lives in `lib/preview-scope.js`
 * (behavior-testable, one copy); this is the HTTP half of it.
 *
 * Shaped exactly like `requireSession`: it answers the refusal itself and
 * returns `null`, so a route is one line plus `if (!scoped) return`. The
 * refusal is a 403 `preview_unsupported` — an id this workspace cannot resolve
 * used to fall through to the caller's own session, which for an owner is the
 * OWNER's data served under somebody else's name.
 *
 * USE IT FOR SCOPE ONLY. The real `session` stays the one that authenticated
 * and the one an audit entry names.
 *
 * EVERY route resolves against the same roster, whether or not it holds the
 * workspace. The JSON-file backend keeps users and workspace employees in
 * separate stores, so resolving against `getTeamMember` alone would honor an
 * identity on one route and refuse it on the next. The workspace fallback is
 * LAZY, though — it is reached only by a request that actually names somebody
 * the user store missed, so the notification badge's sixty-second poll does not
 * read (and materialize) the whole workspace to answer a count. Pass `data`
 * when the route already has it and the fallback costs nothing at all.
 */
async function previewScopedSession(request, session, response, { previewAs = null, data = null } = {}) {
  try {
    return await resolvePreviewScope(request, session, {
      previewAs,
      getTeamMember: async (id) => {
        const member = await appDataStore.getTeamMember(id)
        if (member) return member
        const workspace = data ?? (await appDataStore.read())
        return (workspace?.employees ?? []).find((employee) => employee.id === id) ?? null
      },
    })
  } catch (error) {
    if (isPreviewUnsupportedError(error)) {
      sendJson(response, 403, { error: 'preview_unsupported' })
      return null
    }
    throw error
  }
}

/**
 * True when a checklist belongs to a client outside the caller's visible set
 * (audit L3). The item and sub-item mutation routes call this and answer
 * **404, not 403** — a checklist for a client you are not on has to be
 * indistinguishable from one that does not exist, or the id space can be
 * enumerated one refusal at a time. That is the same answer `GET
 * /api/cases/:id` gives (the audit's H3 fix); the wording matches too, so the
 * two refusals are not tellable apart either.
 *
 * OWNERS ARE UNAFFECTED. `visibleClientIdSet` hands an owner every client id,
 * so this is always false for them.
 *
 * For every route that also runs `checklistWriteDenial`, this changes only the
 * STATUS of a refusal that already happened — client visibility is an AND
 * inside that gate. The toggle route is the one place it refuses something new:
 * that route authorizes on the step's responsible person alone, so a stale
 * assignment on a client the user is no longer on used to be enough to check a
 * step off.
 */
function checklistOutOfScope(checklist, visibleClientIds) {
  return !visibleClientIds.has(checklist?.clientId)
}

/**
 * The body of the 409 a sub-step / sub-sub-step removal is refused with, or null
 * when `error` is not one of the store's removal refusals (an open wait on the
 * node or beneath it, or a waiting parent the removal would roll up to done).
 * The store decides on the row as it is now, so this is the answer that counts;
 * the routes' own early checks give the same bodies from their copy.
 */
function removalRefusalBody(error) {
  if (error instanceof StepHasOpenWaitError || error instanceof StepIsWaitingError) {
    return { error: error.refusal.error, message: error.refusal.message }
  }
  return null
}

/**
 * An owner's OWN skip or push needs nobody's review (featreq-5ad33ce9: "Can we
 * make it to where I do not need to approve my stuff").
 *
 * Every skip and push lands in the owner's "to review" list so she sees what
 * the team set aside. One she made herself only handed her own decision back
 * to her. So it is stamped reviewed, by her, as it is filed: the record, its
 * reason and the history are exactly as before, it just never waits in her
 * list. A team member's skip is untouched. Best effort: if the stamp fails the
 * skip is still saved and shows in the list as it used to.
 */
async function reviewOwnSkipIfOwner(session, record) {
  if (session?.user?.role !== 'owner' || !record?.id) return
  try {
    await appDataStore.reviewChecklistSkip(record.id, session.user.id)
  } catch (error) {
    console.error('[checklist-skip] own-skip review stamp failed:', error?.message || error)
  }
}

/**
 * Non-owner item-deletion flow (item / sub-item / sub-sub-item). Files a
 * deletion REQUEST (capturing the path + a label snapshot) instead of deleting,
 * skipping duplicates, and notifies every owner. Mirrors the whole-checklist
 * deletion-request flow. Returns the created (or existing) request so the
 * handler can 200 it back, or null when the step is gone by now (the handler
 * answers with its own "not found" sentence), or `{ refused }` (the 409 refusal,
 * nothing filed) when the step now carries an open wait. The caller must have already
 * confirmed the client is in the user's visible set.
 */
async function fileItemDeletionRequest(
  request,
  session,
  data,
  checklist,
  { itemId, subItemId, subSubItemId, label, scope },
) {
  // 'series' = "this checklist and all future ones" (top-level steps only).
  const requestScope = scope === 'series' ? 'series' : 'checklist'
  // One request per step: asking again keeps the one already pending. Only the
  // person who filed it can change its scope (her latest choice wins, and the
  // owners are told again so a change is never silent); anyone else gets the
  // pending request back untouched.
  const duplicate = await reuseDuplicateDeletionRequest(
    appDataStore,
    await appDataStore.listItemDeletionRequests(),
    {
      checklistId: checklist.id,
      itemId,
      subItemId,
      subSubItemId,
      scope: requestScope,
      requestedBy: session.user.id,
    },
  )
  if (duplicate && !duplicate.scopeChanged) return duplicate.request

  // About to CREATE a request: the step must still be there. The pending one this
  // is replacing may have been approved a moment ago, which deleted the step;
  // filing a new request for it would hand the owner a 404 and lose the choice.
  // Null tells the caller to answer with its own "not found" sentence.
  if (!duplicate) {
    const current = (await appDataStore.read()).checklists.find((c) => c.id === checklist.id)
    if (!deletionTargetStillExists(current, { itemId, subItemId, subSubItemId })) return null
    // The route's own check read ITS copy; a wait added since would still be
    // caught here, on the step as it is now. The caller answers 409 with it.
    const currentItem = current.items.find((entry) => entry.id === itemId)
    const openWait = deletionOpenWaitRefusal(currentItem, subItemId, subSubItemId)
    if (openWait) return { refused: openWait }
  }

  const requesterName =
    (data.employees ?? []).find((e) => e.id === session.user.id)?.name ??
    session.user.name ??
    'A team member'
  const created =
    duplicate?.request ??
    (await appDataStore.createItemDeletionRequest({
      clientId: checklist.clientId,
      checklistId: checklist.id,
      itemId,
      subItemId: subItemId ?? null,
      subSubItemId: subSubItemId ?? null,
      label,
      requestedBy: session.user.id,
      requestedByName: requesterName,
      scope: requestScope,
    }))
  await appDataStore.recordActivity(
    session.user.id,
    'checklist_item_deletion_requested',
    `${checklist.title}: ${label}${requestScope === 'series' ? ' (this checklist and all future ones)' : ''}`,
  )
  try {
    const members = await appDataStore.getTeamMembers()
    const owners = members.filter((member) => member.role === 'owner')
    for (const owner of owners) {
      await notify(appDataStore, owner.id, 'checklist_item_deletion_requested', {
        checklistId: checklist.id,
        message:
          requestScope === 'series'
            ? `${requesterName} requested deletion of "${label}" in "${checklist.title}" - this checklist and all future ones.`
            : `${requesterName} requested deletion of "${label}" in "${checklist.title}".`,
        link: '/checklists',
        appPublicUrl: getPublicAppUrl(request),
      })
    }
  } catch (err) {
    console.error(
      '[notify] checklist_item_deletion_requested dispatch failed:',
      err?.message || err,
    )
  }
  return created
}

/** Answers 409 with the refusal `fileItemDeletionRequest` returned; false when it filed or found nothing. */
function answerRefusedFiling(response, filed) {
  if (!filed?.refused) return false
  sendJson(response, filed.refused.status, {
    error: filed.refused.error,
    message: filed.refused.message,
  })
  return true
}

/**
 * Human labels for Updates-tracker statuses, so a notification reads
 * "Shipped → Planned" rather than "shipped → planned". Mirrors the status
 * union in src/lib/types.ts (FeatureRequestStatus).
 */
const UPDATE_STATUS_LABELS = {
  new: 'New',
  planned: 'Planned',
  planned_not_eom: 'Planned (not near EOM)',
  in_progress: 'In progress',
  needs_input: 'Needs your answer',
  brainstorm: "Britt's Brain",
  shipped: 'Shipped',
  done: 'Done',
  wont_do: "Won't do",
}
const updateStatusLabel = (status) => UPDATE_STATUS_LABELS[status] ?? String(status ?? 'unknown')

/**
 * The context that makes "Just spitballing" feel continuous: the summaries of
 * her archived brainstorm sessions, and the titles of the ideas already parked
 * in Britt's Brain. Both are hard-capped in `buildSpitballContext` too; the
 * caps here keep the reads small as well.
 *
 * Best-effort by design — a brainstorm must never fail because the recall
 * lookup did, so a failure degrades to "no memory" rather than an error.
 */
async function loadSpitballMemory(userId) {
  try {
    const [pastSummaries, requests] = await Promise.all([
      appDataStore.listSpitballSummaries(userId, SPITBALL_CONTEXT_CAPS.pastSummaries),
      appDataStore.listFeatureRequests(),
    ])
    const brainstormTitles = requests
      .filter((item) => item.status === 'brainstorm')
      .slice(0, SPITBALL_CONTEXT_CAPS.draftTitles)
      .map((item) => item.title)
    return { pastSummaries, brainstormTitles }
  } catch (error) {
    console.error('[updates] spitball memory lookup failed:', error?.message || error)
    return { pastSummaries: [], brainstormTitles: [] }
  }
}

/** The session shape the SpitballModal consumes — turns only, no user ids. */
function serializeSpitballSession(session) {
  if (!session) return null
  return {
    id: session.id,
    messages: session.messages.map((message) => ({ role: message.role, text: message.text })),
  }
}

/**
 * Skip a step (featreq-7e1827e0) and Push a step (featreq-78f09571): open the
 * stage after `checklist` NOW and tell the people who need to know. ONE routine
 * for both, so a pushed step and a skipped step can never report differently:
 *
 *   - opened: the next person gets one notice (who skipped or pushed, and why -
 *     not also task_assigned), and the Activity log gets `case_advanced`;
 *   - already open: its person is told, only when this notice was actually
 *     written onto that step. A PUSH never writes onto a next step whose work is
 *     already finished: that is answered `finished: true` and nobody is told;
 *   - could not open: the answer says why in words, and the OWNER is told
 *     instead of the next person.
 *
 * `open({ stageName })` is the store call (`openNextStageAfterSkip` /
 * `openNextStageAfterPush`). The skip or push itself is already saved, so the
 * opening and the telling never throw. Answers `{ nextStep, toldUserId }`:
 * `nextStep` for the route to send back, and the one person who actually got
 * the step notice (null when nobody did), so the route's ordinary notice skips
 * exactly that person and nobody else.
 */
async function openNextStepAndTell({
  request,
  session,
  data,
  mode,
  checklist,
  template,
  actorName,
  category,
  note,
  newDueDate = null,
  open,
}) {
  const push = mode === 'push'
  const stageIndex = typeof checklist.stageIndex === 'number' ? checklist.stageIndex : 0
  const stageCount = typeof checklist.stageCount === 'number' ? checklist.stageCount : 1
  const recipeStages = Array.isArray(template?.stages) ? template.stages : []
  const stageName = recipeStages[stageIndex]?.name ?? ''
  const nextStageName = recipeStages[stageIndex + 1]?.name ?? ''
  const clientName = (data.clients ?? []).find((entry) => entry.id === checklist.clientId)?.name ?? ''
  const recipeTitle = template?.title || checklist.title
  const caseId = checklist.caseId || checklist.id
  const employeeNameOf = (id) => (data.employees ?? []).find((employee) => employee.id === id)?.name ?? ''
  // The next person's sentence, in the skip's words or the push's.
  const toldMessage = (alreadyOpen) =>
    push
      ? stepPushedMessage({
          pusherName: actorName,
          stageIndex,
          stageCount,
          stageName,
          clientName,
          recipeTitle,
          reasonCategory: category,
          note,
          newDueDate,
          ...(alreadyOpen ? { alreadyOpen: true } : {}),
        })
      : stepSkippedMessage({
          skipperName: actorName,
          stageIndex,
          stageCount,
          stageName,
          clientName,
          recipeTitle,
          reasonCategory: category,
          note,
          ...(alreadyOpen ? { alreadyOpen: true } : {}),
        })
  // A push's notice goes out under its own subject; a skip's keeps the event's.
  const toldSubject = push ? { subject: STEP_PUSHED_SUBJECT } : {}
  // Lets the page word its notice ("Step pushed." rather than "Step skipped.").
  const after = push ? { after: 'push' } : {}

  let advance
  try {
    advance = await open({ stageName })
  } catch (error) {
    console.error(
      `[stage-advance] FAILED after ${mode} ${checklist.id} case ${caseId}: ${error?.message || error}`,
    )
    advance = { spawned: null, reason: 'failed' }
  }

  let nextStep = null
  let toldUserId = null
  try {
    if (advance.spawned) {
      const spawned = advance.spawned
      nextStep = { opened: true, checklist: spawned, assigneeName: employeeNameOf(spawned.assigneeId), ...after }
      await appDataStore.recordActivity(
        session.user.id,
        'case_advanced',
        `${checklist.title} · case ${caseId} · stage ${stageIndex + 1} -> stage ${stageIndex + 2}`,
      )
      if (spawned.assigneeId && spawned.assigneeId !== session.user.id) {
        await notify(appDataStore, spawned.assigneeId, 'checklist_step_skipped', {
          ...toldSubject,
          checklistId: spawned.id,
          caseId,
          stageIndex: spawned.stageIndex,
          stageCount: spawned.stageCount,
          message: toldMessage(false),
          link: `/checklists?focus=${spawned.id}`,
          appPublicUrl: getPublicAppUrl(request),
        })
        toldUserId = spawned.assigneeId
      }
    } else if (advance.reason === 'already_spawned' && advance.existing) {
      // The next step was ALREADY open (Open next step now, an earlier push, or a
      // finishing tick won the race): the store stamped the notice onto it, so its
      // person is told like any step skip. Not a failure - the owner hears nothing extra.
      const existing = advance.existing
      // A push onto a next step whose work is already finished (a second push after
      // the next person is done): the store wrote nothing, so nobody is told, and
      // the page says "already finished" rather than "already open".
      const existingFinished = push && (advance.finished === true || stageFinished(existing))
      nextStep = {
        opened: false,
        alreadyOpen: true,
        checklist: existing,
        assigneeName: employeeNameOf(existing.assigneeId),
        ...(existingFinished ? { finished: true } : {}),
        ...after,
      }
      // Told only when this notice was actually written onto it.
      if (
        advance.stamped === true &&
        !existingFinished &&
        existing.assigneeId &&
        existing.assigneeId !== session.user.id
      ) {
        await notify(appDataStore, existing.assigneeId, 'checklist_step_skipped', {
          ...toldSubject,
          checklistId: existing.id,
          caseId,
          stageIndex: existing.stageIndex,
          stageCount: existing.stageCount,
          message: toldMessage(true),
          link: `/checklists?focus=${existing.id}`,
          appPublicUrl: getPublicAppUrl(request),
        })
        toldUserId = existing.assigneeId
      }
    } else if (advance.reason === 'already_spawned') {
      // The next step exists but is not a live one to tell (it was skipped
      // too, or it moved on): nothing failed, so the owner is not told.
      nextStep = {
        opened: false,
        reason: advance.reason,
        message: `Step ${stageIndex + 2} already exists for this case, so no new step was opened.`,
        ...after,
      }
    } else {
      const why =
        advance.reason === 'billing_master' && advance.message
          ? advance.message
          : advance.reason === 'failed'
            ? 'The next step could not be created (the server log has the detail).'
            : nextStageRefusalMessage(advance.reason, { stageIndex, nextStageName })
      nextStep = { opened: false, reason: advance.reason, message: why, ...after }
      // The owner, never the person who skipped or pushed (they hear it on the page).
      const owners = (data.employees ?? []).filter(
        (employee) => employee?.id && employee.role === 'Owner' && employee.id !== session.user.id,
      )
      for (const owner of owners) {
        await notify(appDataStore, owner.id, 'checklist_step_skipped', {
          // Not the next person's subject: this one says the opening failed.
          subject: push ? STEP_PUSH_NOT_OPENED_SUBJECT : STEP_NOT_OPENED_SUBJECT,
          checklistId: checklist.id,
          caseId,
          message: push
            ? stepPushNotOpenedMessage({
                pusherName: actorName,
                stageIndex,
                stageCount,
                stageName,
                clientName,
                recipeTitle,
                newDueDate,
                why,
              })
            : stepNotOpenedMessage({
                skipperName: actorName,
                stageIndex,
                stageCount,
                stageName,
                clientName,
                recipeTitle,
                why,
              }),
          link: `/cases/${caseId}`,
          appPublicUrl: getPublicAppUrl(request),
        })
      }
    }
  } catch (err) {
    console.error('[notify] checklist_step_skipped dispatch failed:', err?.message || err)
  }
  return { nextStep, toldUserId }
}

/**
 * Tell the OTHER owners about Updates-tracker activity — a new item logged, or
 * one moving status (shipped, sent back to planned, picked up…). The tracker is
 * owner-only and both owners work the queue, so this is how each stays aware of
 * what the other did without watching the page.
 *
 * Never notifies whoever made the change (they already know), and is
 * best-effort: a failure is logged and never breaks the write that triggered it.
 * Email delivery is gated by the 'updatesTracker' preference; the bell is not.
 */
async function notifyOwnersOfUpdateActivity(request, session, event, message) {
  try {
    const members = await appDataStore.getTeamMembers()
    const owners = members.filter(
      (member) => member.role === 'owner' && member.id !== session.user.id,
    )
    for (const owner of owners) {
      await notify(appDataStore, owner.id, event, {
        message,
        link: '/updates',
        appPublicUrl: getPublicAppUrl(request),
      })
    }
  } catch (err) {
    console.error(`[notify] ${event} dispatch failed:`, err?.message || err)
  }
}

/**
 * The covered-date half of a recurring reimbursement body, picked field by
 * field off whatever was posted.
 *
 * Only fields the page actually sends are forwarded, so a PATCH that says
 * nothing about coverage stays a patch about the description. `coverageHistory`
 * is deliberately absent: the ledger is written by generation and by the
 * confirm endpoint, and letting a request body set it would let a stale tab
 * rewrite which windows a client has already been billed for.
 *
 * Shape only — the store does the real validating, once, for both routes.
 */
function readCoverageFields(payload) {
  const out = {}
  if (typeof payload?.coverageEnabled === 'boolean') {
    out.coverageEnabled = payload.coverageEnabled
  }
  if (typeof payload?.coveragePaused === 'boolean') out.coveragePaused = payload.coveragePaused
  if (typeof payload?.coverageTemplate === 'string') {
    out.coverageTemplate = payload.coverageTemplate
  }
  for (const key of ['coverageStart', 'coverageEnd']) {
    const value = payload?.[key]
    if (typeof value === 'string') out[key] = value.trim()
    else if (value === null) out[key] = null
  }
  return out
}

/**
 * Strip data so a non-owner only sees clients they're scoped to and
 * derivative records (checklists, templates, time entries, plans) that
 * reference those clients. Owners get the data unchanged.
 */
function scopeAppDataForSession(session, data, readPrivateReview = false) {
  if (!readPrivateReview && (data.timeEntries ?? []).some(isEmployeeReview)) {
    data = { ...data, timeEntries: (data.timeEntries ?? []).map(payrollOnlyReviewEntry) }
  }
  if (session.user.role === 'owner') return data
  const allowedClientIds = visibleClientIdSet(session, data)
  const me = session.user.id

  // Billing rates are between the owner and the client. Never expose what
  // PB&J charges to non-owners: strip the hourly rate and plan link from
  // every client object the server sends them.
  const clients = (data.clients ?? [])
    .filter((client) => allowedClientIds.has(client.id))
    .map((client) => ({
      ...client,
      // Not secret, but a staff member has no use for a Stripe customer id and
      // nothing on their side of the app reads it. It rides the client object
      // now that Postgres actually selects it, so it is stripped here with the
      // rates rather than being shipped to every phone by accident.
      stripeCustomerId: undefined,
      hourlyRate: 0,
      // The pin and its ledger are rate data: the pin names the month whose
      // bill rates this client is charged at, and the ledger is a record of
      // every price change. Blanked beside the rate itself, for the same
      // reason — what PB&J charges is between the owner and the client.
      hourlyRatePeriod: null,
      hourlyRateHistory: [],
      hourlyRateOverrides: [],
      // The note kept for future invoices is billing copy a staff member has no
      // use for; owner-only like the rates beside it.
      invoiceNote: undefined,
      monthlyRate: undefined,
      customMonthlyFee: null,
      planId: null,
      planIds: [],
      packageIds: null,
      annualRate: undefined,
      annualBillingMonth: undefined,
      monthlyServiceTier: undefined,
    }))
  // A team member sees every task for a client they're assigned to — not
  // only tasks assigned to them personally — so a shared client's whole
  // workload (including get-ahead/upcoming tasks generated by anyone) is
  // visible and time can be logged against it. Edit/complete rights stay
  // gated to the assignee/editor in the write endpoints; this is read scope.
  const checklists = (data.checklists ?? []).filter((checklist) =>
    allowedClientIds.has(checklist.clientId),
  )
  // Client-agnostic "standard" blueprints (no billing data) are visible to
  // every team member; client-bound recurring templates stay scoped to the
  // clients this member is assigned to. See `isTemplateVisibleToScope`.
  const checklistTemplates = (data.checklistTemplates ?? []).filter((template) =>
    isTemplateVisibleToScope(template, allowedClientIds),
  ).map(template => {
    // Active case history is used server-side for handoffs and owner-only Case
    // detail. Staff only need the upcoming opening on their visible client.
    if (!template.retainedOpening) return template
    const {priorCases: _history, ...opening} = template.retainedOpening
    void _history
    if (opening.source && opening.source.clientId !== template.clientId) return {...template,retainedOpening:null}
    return {...template,retainedOpening:opening}
  })
  const timeEntries = (data.timeEntries ?? []).filter((entry) =>
    isTimeEntryVisibleToScope(entry, me, allowedClientIds),
  )
  // Subscription plans carry monthly fees — billing data the owner keeps
  // private. Non-owners receive no plans at all.
  const plans = []
  // A bookkeeper only needs to know about locks on their own timesheet.
  const timesheetLocks = (data.timesheetLocks ?? []).filter((lock) => lock.userId === me)
  // Same for weekly submissions — bookkeepers see their own queue;
  // owners see everyone's via the unscoped return below.
  const weeklySubmissions = (data.weeklySubmissions ?? []).filter(
    (submission) => submission.userId === me,
  )
  // Reimbursements are owner-managed but bookkeepers see them on the
  // invoice / client page for any client they have visibility into.
  // The data is read-only for them client-side; the server-side endpoints
  // already gate writes on role.
  const reimbursements = (data.reimbursements ?? []).filter((reimbursement) =>
    allowedClientIds.has(reimbursement.clientId),
  )
  const recurringReimbursements = (data.recurringReimbursements ?? []).filter((recurring) =>
    allowedClientIds.has(recurring.clientId),
  )
  // The proposal pricing catalog is the firm's pricing, owner-only
  // (featreq-311473e2, spec §6). `read()` carries the whole firm settings row,
  // so it is stripped here rather than trusting every page not to show it.
  // Her follow-up questionnaire questions (featreq-fccf901f) are owner settings too.
  const {
    proposalPricing: _proposalPricing,
    questionnaireCustomQuestions: _questionnaireCustomQuestions,
    ...firmSettings
  } = data.firmSettings ?? {}

  return {
    ...data,
    // Server-owned autopay tables, which only the file backend's whole-file read
    // carries. Enrollment rows hold bearer setup tokens: owners only.
    clientAutopay: undefined,
    autopayAttempts: undefined,
    // The credit-on-account ledger: owners only, like autopay.
    accountCredits: undefined,
    // Payroll review's week rows (her marks, the copies of denied entries):
    // owners only, and read through GET /api/payroll-weeks, never here.
    payrollWeekApprovals: undefined,
    ...(data.firmSettings ? { firmSettings } : {}),
    clients,
    checklists,
    checklistTemplates,
    timeEntries,
    plans,
    timesheetLocks,
    weeklySubmissions,
    reimbursements,
    recurringReimbursements,
    // Soft-deleted team members are owner-only — bookkeepers never see
    // historical analytics data, so they don't need the inactive list.
    inactiveEmployees: [],
    // Recycle bin is owner-only — bookkeepers never see it. Empty array
    // (rather than undefined) so the client code can iterate without a
    // null check, and old front-ends still receive a present field.
    recycledChecklists: [],
  }
}

/**
 * Scrub activity entries when they reference a client name the session
 * cannot see. Best-effort substring match — we'd rather hide than leak.
 */
function scopeActivityEntriesForSession(session, entries, data) {
  if (session.user.role === 'owner') return entries
  const allClients = data?.clients ?? []
  const visible = visibleClientIdSet(session, data)
  const hiddenClientNames = (allClients ?? [])
    .filter((client) => !visible.has(client.id))
    .map((client) => (client.name ?? '').toLowerCase())
    .filter(Boolean)
  if (hiddenClientNames.length === 0) return entries
  return entries.filter((entry) => {
    const target = String(entry.target ?? '').toLowerCase()
    return !hiddenClientNames.some((name) => target.includes(name))
  })
}

/**
 * Strip server-internal fields from a TeamMember row before sending it to the
 * client. The legacy `magicToken`/`magicUrl` fields are intentionally omitted —
 * sign-in is now email-gated and tokens are never surfaced to the owner.
 */
function decorateTeamMember(member) {
  if (!member) {
    return member
  }
  // Strip magicToken (server-only, legacy column we no longer rely on) but
  // keep all of the existing display fields the Team UI uses.
  const { magicToken: _magicToken, ...rest } = member
  return rest
}

/**
 * True when a checklist node — or any of its nested sub-steps — carries real
 * text. Mirrors the client's `pruneEmptyOutlineItems`: a blank top-level row is
 * kept only when it still has a labelled descendant, so a user's typed
 * sub-steps are never silently dropped just because the parent row was left
 * blank. Recurses all three levels (item `label` → sub/sub-sub `title`).
 */
function checklistItemHasText(node) {
  const text =
    typeof node?.label === 'string'
      ? node.label
      : typeof node?.title === 'string'
        ? node.title
        : ''
  if (text.trim()) return true
  const children = Array.isArray(node?.subItems) ? node.subItems : []
  return children.some(checklistItemHasText)
}

function renderVerifyErrorPage() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Sign-in link no longer valid - PB&amp;J Strategic Accounting</title>
<style>
  body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background: #f6f5f1; color: #1f1d1a; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
  .card { background: #fff; padding: 32px 36px; border-radius: 14px; box-shadow: 0 12px 40px rgba(31, 29, 26, 0.08); max-width: 420px; }
  h1 { margin: 0 0 12px 0; font-size: 22px; }
  p { line-height: 1.5; margin: 0 0 12px 0; color: #555049; }
  a { color: #7d2a4d; font-weight: 600; text-decoration: none; }
</style>
</head>
<body>
  <div class="card">
    <h1>This link is no longer valid</h1>
    <p>Sign-in links expire after 15 minutes and can only be used once.</p>
    <p><a href="/staff">Request a new sign-in link</a></p>
  </div>
</body>
</html>`
}

/**
 * Escape a string for safe interpolation into HTML attribute / text content.
 * Used for the verify token in the confirm-sign-in interstitial below. The
 * token is a base64url string (so already safe), but we escape defensively
 * so a malformed/crafted path segment can never break out of the attribute.
 */
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * SECURITY (H6): click-to-consume interstitial served by GET /verify/:token.
 * The GET no longer consumes the token — an email scanner's GET prefetch (or
 * an intercepted link opened by a bot) would otherwise silently burn the link
 * or auto-sign-in. Instead we render this minimal, self-contained page (inline
 * styles, no SPA dependency) with a single button inside a POST form. Only a
 * real click POSTs back and consumes the token. No auto-submit — the explicit
 * click is the whole point. The token is escaped into the form action.
 */
function renderVerifyConfirmPage(token) {
  const safeToken = escapeHtml(token)
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Confirm sign-in - PB&amp;J Strategic Accounting</title>
<style>
  body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background: #f6f5f1; color: #1f1d1a; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
  .card { background: #fff; padding: 32px 36px; border-radius: 14px; box-shadow: 0 12px 40px rgba(31, 29, 26, 0.08); max-width: 420px; text-align: center; }
  h1 { margin: 0 0 12px 0; font-size: 22px; }
  p { line-height: 1.5; margin: 0 0 20px 0; color: #555049; }
  button { font: inherit; font-weight: 600; color: #fff; background: #7d2a4d; border: none; border-radius: 10px; padding: 12px 24px; cursor: pointer; }
  button:hover { background: #6a2342; }
</style>
</head>
<body>
  <div class="card">
    <h1>Confirm sign-in</h1>
    <p>Click the button below to finish signing in to PB&amp;J Strategic Accounting.</p>
    <form method="POST" action="/verify/${safeToken}">
      <button type="submit">Confirm sign-in</button>
    </form>
  </div>
</body>
</html>`
}

/**
 * The public pages behind `GET /pay/:token` — everything a client can see when
 * the link they were emailed cannot take them to a payment page right now.
 *
 * They name the invoice NUMBER and nothing else. The token is bearer
 * authorization, so whoever holds the link sees this page; lines, totals, the
 * client's name and the rest of the month stay off it. Self-contained like the
 * verify interstitial: no SPA, no fonts, nothing to fetch.
 */
function renderPayStatusPage({ heading, body, action = null }) {
  const actionBlock = action
    ? `\n    <p><a class="action" href="${escapeHtml(action.href)}">${escapeHtml(action.label)}</a></p>`
    : ''
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(heading)} - PB&amp;J Strategic Accounting</title>
<style>
  body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background: #f6f5f1; color: #1f1d1a; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; box-sizing: border-box; }
  .card { background: #fff; padding: 32px 36px; border-radius: 14px; box-shadow: 0 12px 40px rgba(31, 29, 26, 0.08); max-width: 460px; text-align: center; }
  h1 { margin: 0 0 12px 0; font-size: 22px; color: #7d2a4d; }
  p { line-height: 1.5; margin: 0 0 20px 0; color: #555049; }
  a.action { display: inline-block; font-weight: 600; color: #fff; background: #7d2a4d; border-radius: 10px; padding: 12px 24px; text-decoration: none; }
  p.footer { margin: 0; font-size: 13px; color: #8a837a; }
</style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(heading)}</h1>
    <p>${escapeHtml(body)}</p>${actionBlock}
    <p class="footer">Questions? billing@pbjsa.com</p>
  </div>
</body>
</html>`
}

/**
 * A token that names nothing and a token that is malformed answer with EXACTLY
 * this page. Distinguishing them would tell a stranger which guesses were warm.
 */
function renderPayNotFoundPage() {
  return renderPayStatusPage({
    heading: 'This payment link is not valid',
    body: 'It may have been mistyped, or the invoice it pointed to was replaced. Ask us for a new link at billing@pbjsa.com.',
  })
}

/**
 * The headers EVERY answer from the pay route carries — the pages and the two
 * redirects alike. One object rather than three literals, because the redirect
 * to Stripe is the response most worth getting right and it is the one that
 * used to be written out by hand.
 *
 * Never cached (the answer changes the moment the invoice is paid), never
 * framed, never sniffed, and no referrer — the URL is bearer authorization, so
 * it must not travel to Stripe or anywhere else in a `Referer` header.
 */
const PAY_RESPONSE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
}

/**
 * Every pay-page response. No cookie is ever set here — this is a public page
 * and nobody is being signed in.
 */
function sendPayPage(response, html, status = 200, extraHeaders = {}) {
  response.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    ...PAY_RESPONSE_HEADERS,
    ...extraHeaders,
  })
  // Node drops the body on a HEAD request by itself, so the status pages
  // double as HEAD answers without a branch here.
  response.end(html)
}

/**
 * Every public-questionnaire response. No cookie is ever set - nobody is being
 * signed in. Node drops the body of a HEAD by itself, so the pages double as
 * HEAD answers.
 */
function sendQuestionnairePage(response, html, status = 200, extraHeaders = {}) {
  response.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    ...QUESTIONNAIRE_RESPONSE_HEADERS,
    ...extraHeaders,
  })
  response.end(html)
}

// ---- Real-time sync: SSE fan-out ------------------------------------------
// Every authenticated client holds an open /api/events stream. After ANY
// successful data mutation we ping all of them so each session refetches the
// shared workspace — so two owners (e.g. Alex + Brittany) see each other's
// edits within a moment instead of working off stale snapshots.
const sseClients = new Set()
// Each open stream's heartbeat timer, so shutdown can stop them all at once.
const sseHeartbeats = new Map()
function broadcastDataChanged() {
  const payload = 'event: data-changed\ndata: {}\n\n'
  for (const client of [...sseClients]) {
    try {
      client.write(payload)
    } catch {
      sseClients.delete(client)
    }
  }
}

/**
 * A Resend delivery event about a PROPOSAL email (featreq-311473e2, spec §5.4):
 * appended to that proposal's email log — idempotently, in the store — and, on
 * a bounce or a spam complaint, told to every owner once. It NEVER touches the
 * proposal's status: a bounce does not un-send a proposal.
 *
 * Reuses the `invoice_email_bounced` event on purpose, so the owners' existing
 * "Invoice alerts" email switch governs it; the subject says it is a proposal.
 *
 * @returns {Promise<boolean>} whether the proposal was found
 */
async function recordProposalDelivery(request, proposalId, deliveryEvent, resendEvent) {
  const eventData = resendEvent?.data ?? {}
  const providerId = typeof eventData.email_id === 'string' ? eventData.email_id : null
  const proposal = await appDataStore.getProposal(proposalId)
  if (!proposal) {
    console.warn('[resend] event for an unknown proposal', resendEvent?.type, proposalId, providerId)
    return false
  }
  const detail =
    deliveryEvent === 'bounced' || deliveryEvent === 'complained'
      ? String(eventData.bounce?.message ?? eventData.bounce?.type ?? '')
      : ''
  const alreadyLogged = proposal.emailLog.some(
    (entry) =>
      entry?.kind === 'delivery' &&
      entry?.event === deliveryEvent &&
      (entry?.providerId ?? null) === providerId,
  )
  await appDataStore.appendProposalEmailEvent(proposal.id, {
    kind: 'delivery',
    event: deliveryEvent,
    at: resendEvent?.created_at ?? null,
    providerId,
    to: Array.isArray(eventData.to) ? eventData.to : [eventData.to].filter(Boolean),
    detail,
  })
  if (!alreadyLogged && (deliveryEvent === 'bounced' || deliveryEvent === 'complained')) {
    const what = deliveryEvent === 'bounced' ? 'bounced' : 'was marked as spam'
    const who = proposal.prospect.company || proposal.prospect.contactName || 'a prospect'
    const members = await appDataStore.getTeamMembers()
    for (const owner of members.filter((member) => member.role === 'owner')) {
      await notify(appDataStore, owner.id, 'invoice_email_bounced', {
        message: `The proposal to ${who} ${what}${detail ? `: ${detail}` : ''}`,
        subject: `Proposal email problem: ${who}`,
        link: `/proposals/${proposal.id}?tab=activity`,
        appPublicUrl: getPublicAppUrl(request),
      })
    }
  }
  return true
}

/**
 * A Resend delivery event about an ENGAGEMENT letter (docs/plans/engagements-2026-10.md):
 * appended to that engagement's email log - idempotently, in the store - and, on a
 * bounce or a spam complaint, told to every owner once. Mirrors
 * `recordProposalDelivery`. It NEVER touches the engagement's status: a bounce does
 * not un-send a letter.
 *
 * The owner notice is the ordinary `invoice_email_bounced` event (the "Invoice
 * alerts" switch governs it) and carries no document - only the party's name and a
 * link - so the rule that the letter goes to the client and nowhere else holds.
 *
 * @returns {Promise<boolean>} whether the engagement was found
 */
async function recordEngagementDelivery(request, engagementId, deliveryEvent, resendEvent) {
  const eventData = resendEvent?.data ?? {}
  const providerId = typeof eventData.email_id === 'string' ? eventData.email_id : null
  const engagement = await appDataStore.getEngagement(engagementId)
  if (!engagement) {
    console.warn('[resend] event for an unknown engagement', resendEvent?.type, engagementId, providerId)
    return false
  }
  const detail =
    deliveryEvent === 'bounced' || deliveryEvent === 'complained'
      ? String(eventData.bounce?.message ?? eventData.bounce?.type ?? '')
      : ''
  const alreadyLogged = engagement.emailLog.some(
    (entry) =>
      entry?.kind === 'delivery' &&
      entry?.event === deliveryEvent &&
      (entry?.providerId ?? null) === providerId,
  )
  await appDataStore.appendEngagementEmailEvent(engagement.id, {
    kind: 'delivery',
    event: deliveryEvent,
    at: resendEvent?.created_at ?? null,
    providerId,
    to: Array.isArray(eventData.to) ? eventData.to : [eventData.to].filter(Boolean),
    detail,
  })
  if (!alreadyLogged && (deliveryEvent === 'bounced' || deliveryEvent === 'complained')) {
    const what = deliveryEvent === 'bounced' ? 'bounced' : 'was marked as spam'
    const who = engagement.party?.company || engagement.party?.contactName || 'a client'
    const members = await appDataStore.getTeamMembers()
    for (const owner of members.filter((member) => member.role === 'owner')) {
      await notify(appDataStore, owner.id, 'invoice_email_bounced', {
        message: `The engagement letter to ${who} ${what}${detail ? `: ${detail}` : ''}`,
        subject: `Engagement letter email problem: ${who}`,
        link: `/engagements/${engagement.id}`,
        appPublicUrl: getPublicAppUrl(request),
      })
    }
  }
  return true
}
// ---- SignWell e-signature (featreq-56d39567; docs/signwell.md) ---------------
// The webhook handler is lib/signwell-webhook.js; these two are the glue it is given.
const SIGNWELL_WEBHOOK_MAX_BYTES = 1024 * 1024

/**
 * Tell every owner that a letter was signed electronically (or that it needs a hand).
 * NAMES ONLY, on the owners' ordinary notice: the signed document is never attached or
 * linked to - it is downloaded in the app - so nothing a client signed ever reaches an
 * owner's mailbox (Alex, 2026-10-08).
 */
async function notifySignwellOwners(request, { message, link }) {
  const members = await appDataStore.getTeamMembers()
  for (const owner of members.filter((member) => member.role === 'owner')) {
    await notify(appDataStore, owner.id, 'engagement_esigned', {
      message,
      subject: message,
      link,
      appPublicUrl: getPublicAppUrl(request),
    })
  }
}

/**
 * What the webhook handler and "Finish e-signature" are both handed: the store, SignWell, the owner
 * notice and the bookkeeping a signing leaves (activity, a broadcast).
 */
function signwellFinishDeps(request) {
  return {
    store: appDataStore,
    signwell,
    notifyOwners: (notice) => notifySignwellOwners(request, notice),
    afterSigned: recordSignwellSigning,
  }
}

/**
 * The same for an eSignatures.io request (task 18; lib/esignatures-webhook.js): its webhook and its "Check
 * eSignatures.io" / "Finish e-signature" are handed eSignatures.io instead of SignWell, and the same notice
 * and signing bookkeeping.
 */
function esignaturesFinishDeps(request) {
  return {
    store: appDataStore,
    esignatures,
    notifyOwners: (notice) => notifySignwellOwners(request, notice),
    afterSigned: recordSignwellSigning,
    // Check eSignatures.io withdraws a request still out whose letter no longer stands (an earlier withdrawal failed).
    withdrawSignatureRequest,
  }
}

/**
 * Withdraw the open e-signature requests of letters that no longer stand (`[engagementId, reason]` pairs:
 * reason 'void', 'signed' or 'superseded'): the void, Mark as signed and the superseding flip call it after
 * their own change is saved. Best-effort through each request's OWN provider; never throws, and a provider
 * failure never undoes the void or the signing (lib/engagement-esign.js `withdrawSignatureRequest`). When
 * a request changed, the other sessions are told.
 */
async function withdrawSignatureRequestsFor(targets) {
  try {
    const results = await withdrawOpenSignatureRequests(targets, { store: appDataStore, esignatures })
    if (results.length > 0) broadcastDataChanged()
  } catch (error) {
    console.error('[esign] could not withdraw the open signature requests:', error?.message || error)
  }
}

/**
 * The same, AFTER the route has answered (each provider call waits up to 8 s per attempt; a 429 retry can stretch
 * one request to about 52 s): never awaited, never throws.
 */
function withdrawSignatureRequestsLater(targets) {
  setImmediate(() => {
    withdrawSignatureRequestsFor(targets).catch(() => {})
  })
}

/** What the sign route records after a signing, for the webhook's signing (the owner who sent the request signs). */
async function recordSignwellSigning(result, signatureRequest, signedBy) {
  const userId = signedBy || signatureRequest.createdBy || 'system'
  const lines = [
    [
      'engagement_signed',
      signatureRequest.provider === 'esignatures'
        ? `${engagementActivityTarget(result.engagement)} via eSignatures.io`
        : `${engagementActivityTarget(result.engagement)} via SignWell`,
    ],
  ]
  if (result.supersededId) {
    lines.push([
      'engagement_superseded',
      engagementActivityTarget({ party: result.engagement.party, id: result.supersededId }),
    ])
  }
  for (const amendmentId of result.supersededAmendmentIds ?? []) {
    lines.push([
      'engagement_amendment_superseded',
      engagementActivityTarget({ party: result.engagement.party, id: amendmentId }),
    ])
  }
  for (const [action, target] of lines) {
    try {
      await appDataStore.recordActivity(userId, action, target)
    } catch (error) {
      console.error('[signwell] could not record the signing:', error?.message || error)
    }
  }
  // The letters this signing superseded can no longer be signed: withdraw their open requests (afterwards).
  withdrawSignatureRequestsLater([
    ...(result.supersededId ? [[result.supersededId, 'superseded']] : []),
    ...(result.supersededAmendmentIds ?? []).map((id) => [id, 'superseded']),
  ])
  broadcastDataChanged()
}
// ---- end of the SignWell glue ------------------------------------------------

// ---- Proposal questionnaires (featreq-8f139178) ----------------------------
// lib/proposal-questionnaire.js. The intake that comes before a proposal; see
// the owner routes below ("Proposal questionnaires (owner)").

/**
 * A questionnaire as an owner's screen gets it: everything on the record EXCEPT
 * the bare token and a sent questionnaire's half-done step 1 (the prospect's
 * until they send it), plus `link` - the public address, for a link that can
 * still be answered (so Copy link works from the inbox) and null for everything else.
 */
function questionnaireView(record, request) {
  if (!record) return null
  const { token, partialAnswers: _partialAnswers, ...rest } = record
  const open = record.mode === 'link' && record.status === 'open' && !record.expired
  return {
    ...rest,
    link: open && token ? `${getPublicAppUrl(request)}/questionnaire/${token}` : null,
  }
}

const QUESTIONNAIRE_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Email a link to the prospect: through the invoice sender, tagged with the
 * questionnaire so the delivery webhook files its events on it. Every attempt,
 * failed ones included, goes on the questionnaire's log. Never throws.
 *
 * `to` is the list the recipient picker settled (featreq-34627da1); the log carries all
 * of it, and the answer names it as one string.
 *
 * @returns {Promise<{ok: boolean, to: string, error: string|null}>}
 */
async function emailQuestionnaireLink(request, record, to) {
  try {
    const link = `${getPublicAppUrl(request)}/questionnaire/${record.token}`
    const firmSettings = await appDataStore.getFirmSettings()
    const email = buildQuestionnaireEmail({ link, firmSettings, expiresAt: record.expiresAt })
    const sendResult = await sendInvoiceEmail({
      to,
      subject: email.subject,
      html: email.html,
      text: email.text,
      fromName: firmSettings?.name || undefined,
      questionnaireId: record.id,
      kind: 'questionnaire',
    })
    await appDataStore.appendProposalQuestionnaireEmailEvent(record.id, {
      kind: 'send',
      ok: sendResult.ok,
      to,
      subject: email.subject,
      providerId: sendResult.providerId ?? null,
      error: sendResult.error ?? null,
    })
    return { ok: sendResult.ok, to: to.join(', '), error: sendResult.error ?? null }
  } catch (error) {
    console.error('[questionnaire] could not email the link:', record.id, error)
    return { ok: false, to: to.join(', '), error: 'The email could not be sent.' }
  }
}

/**
 * A Resend delivery event about a QUESTIONNAIRE email: appended to its own log
 * (idempotently, in the store) and, on a bounce or a spam complaint, told to the
 * owners once. Never touches the questionnaire's status - a bounce does not
 * withdraw a link. Reuses `invoice_email_bounced`, so the owners' "Invoice
 * alerts" switch governs it; the subject says what it is.
 *
 * @returns {Promise<boolean>} whether the questionnaire was found
 */
async function recordQuestionnaireDelivery(request, questionnaireId, deliveryEvent, resendEvent) {
  const eventData = resendEvent?.data ?? {}
  const providerId = typeof eventData.email_id === 'string' ? eventData.email_id : null
  const found = await appDataStore.getProposalQuestionnaire(questionnaireId)
  if (!found) {
    console.warn('[resend] event for an unknown questionnaire', resendEvent?.type, questionnaireId, providerId)
    return false
  }
  const detail =
    deliveryEvent === 'bounced' || deliveryEvent === 'complained'
      ? String(eventData.bounce?.message ?? eventData.bounce?.type ?? '')
      : ''
  // Resend retries until it gets a 200, so the same event arrives more than once.
  // Whether THIS delivery was the one that logged it is the store's conditional
  // append to say (`appended`), not a read beforehand: two retries that land at
  // once both pass a read, and only one of them inserts.
  const logged = await appDataStore.appendProposalQuestionnaireEmailEvent(found.id, {
    kind: 'delivery',
    event: deliveryEvent,
    at: resendEvent?.created_at ?? null,
    providerId,
    to: Array.isArray(eventData.to) ? eventData.to : [eventData.to].filter(Boolean),
    detail,
  })
  if (logged?.appended && (deliveryEvent === 'bounced' || deliveryEvent === 'complained')) {
    const what = deliveryEvent === 'bounced' ? 'bounced' : 'was marked as spam'
    const who = found.sentTo || 'a prospect'
    const members = await appDataStore.getTeamMembers()
    for (const owner of members.filter((member) => member.role === 'owner')) {
      await notify(appDataStore, owner.id, 'invoice_email_bounced', {
        message: `The questionnaire email to ${who} ${what}${detail ? `: ${detail}` : ''}`,
        subject: `Questionnaire email problem: ${who}`,
        link: '/proposals',
        appPublicUrl: getPublicAppUrl(request),
      })
    }
  }
  return true
}

/**
 * The owner-route answer for a store refusal: the questionnaire's own state
 * (already answered, expired, withdrawn) is a 409 with a sentence the page shows
 * as-is; answers that are missing something are a 400.
 */
function sendQuestionnaireRefusal(response, error) {
  sendJson(response, error.reason === 'invalid' ? 400 : error.reason === 'missing' ? 404 : 409, {
    error: 'questionnaire_refused',
    reason: error.reason,
    message: error.message,
    problems: error.problems ?? [],
  })
}

/**
 * Everything every owner questionnaire route checks first: a session, an owner,
 * and for a write a same-origin JSON request. Answers the request itself and
 * returns null when any of it fails.
 */
async function requireQuestionnaireOwner(request, response, { write = false } = {}) {
  const session = await requireSession(request, response)
  if (!session) return null
  if (session.user.role !== 'owner') {
    sendJson(response, 403, { error: 'Only owners can use proposal questionnaires' })
    return null
  }
  if (write && isCrossSiteOrigin(request)) {
    sendJson(response, 403, { error: 'Origin not allowed' })
    return null
  }
  if (write && request.method !== 'DELETE' && !isJsonContentType(request)) {
    sendJson(response, 415, { error: 'application/json required' })
    return null
  }
  return session
}

/**
 * What follows an accepted submission, public link or call sheet: start the
 * DRAFT proposal from the answers and, for a link, tell every owner. Neither may
 * undo the answer the prospect already gave, so each failure is logged and the
 * inbox's "Start draft" button is the retry.
 *
 * @returns {Promise<object|null>} the draft proposal, or null when it could not be made
 */
async function finishQuestionnaireSubmission(request, submitted, { createdBy = null } = {}) {
  let proposal = null
  try {
    const started = await appDataStore.startProposalQuestionnaireDraft(submitted.id, { createdBy })
    proposal = started.proposal
  } catch (error) {
    console.error('[questionnaire] could not start the draft proposal:', submitted.id, error)
  }
  if (submitted.mode === 'link') {
    try {
      const who =
        String(submitted.answers?.company ?? '').trim() ||
        String(submitted.answers?.contactName ?? '').trim() ||
        'A prospect'
      const members = await appDataStore.getTeamMembers()
      for (const owner of members.filter((member) => member.role === 'owner')) {
        await notify(appDataStore, owner.id, 'proposal_questionnaire_answered', {
          message: proposal
            ? `${who} sent back their questionnaire. A draft proposal is waiting for your review.`
            : `${who} sent back their questionnaire. Open Proposals to start the draft.`,
          link: proposal ? `/proposals/${proposal.id}` : '/proposals',
          appPublicUrl: getPublicAppUrl(request),
        })
      }
    } catch (error) {
      console.error('[questionnaire] could not notify the owners:', submitted.id, error)
    }
  }
  broadcastDataChanged()
  return proposal
}

// ---- Consolidated billing (featreq-65f5eac1) ------------------------------
// docs/plans/consolidated-billing-2026-08.md. A BILLING MASTER holds nothing of
// its own — no time, no checklists, no contacts. Everything it shows and
// everything it bills comes from its subs, so the two questions this section
// answers are always the same one: WHICH subs, and WHO reads the email.

/**
 * The master's subs, in the same order and under the same lifecycle rule the
 * generator uses (db/store.js `generateInvoicesForPeriod`): client-name order,
 * ACTIVE only. A retired sub stops being billed and stops being recapped, and
 * must not start again merely because somebody else pays for it.
 *
 * Written once because the recap roll-up and the AI rating's hours summary must
 * agree with the invoice about which four companies are on it — three lists
 * that could drift apart is exactly the kind of number nobody can find later.
 */
function activeSubsOfMaster(clients, masterId) {
  return (Array.isArray(clients) ? clients : [])
    .filter(
      (entry) =>
        entry?.billToClientId === masterId && (entry.lifecycleStage ?? 'active') === 'active',
    )
    .sort((left, right) => String(left.name ?? '').localeCompare(String(right.name ?? '')))
}

// ---- Stripe autopay (featreq-bef42b72) -------------------------------------
// The routes live further down; these are the small pieces they share.

/**
 * Tell every owner something about a client's autopay. One in-app notification
 * each (and the email side, for owners who have not switched the "Automatic
 * payments" group off). Never throws: a notification problem must not undo the
 * enrollment change it is announcing.
 */
async function notifyOwnersAboutAutopay(request, event, { clientId, message }) {
  try {
    const members = await appDataStore.getTeamMembers()
    for (const owner of members.filter((member) => member.role === 'owner')) {
      await notify(appDataStore, owner.id, event, {
        message,
        link: `/clients/${clientId}`,
        clientId,
        appPublicUrl: getPublicAppUrl(request),
      })
    }
  } catch (error) {
    console.error(`[autopay] could not notify the owners (${event}):`, error?.message || error)
  }
}

/** The owner-notification callback `runAutopayCharge` and the webhook hand to lib/stripe-autopay.js. */
function autopayOwnerNotifier(request) {
  return (event, { clientId, message }) =>
    notifyOwnersAboutAutopay(request, event, { clientId, message })
}

/**
 * The charge that follows an autopay send (see the comment at the call). Never
 * throws and never fails the response: the client has already been emailed.
 * Answers the invoice as it stands afterwards (a bank debit reads 'processing'),
 * or `fallback` when anything goes wrong.
 */
async function chargeAfterSend(request, invoiceId, fallback, emailedCents) {
  const notifyOwners = autopayOwnerNotifier(request)
  try {
    // `announced`: the email already told the client they would be charged, so
    // any refusal is written on the invoice and told to the owners, and
    // `emailedCents` is the amount that email quoted.
    await runAutopayCharge({
      store: appDataStore,
      stripe: stripeClient(),
      invoiceId,
      attemptNo: 1,
      emailedCents,
      announced: true,
      notifyOwners,
    })
    const refreshed = (await appDataStore.listInvoices()).find((entry) => entry.id === invoiceId)
    return refreshed ? await withCoverageChangeable(refreshed) : fallback
  } catch (error) {
    console.error('[autopay] the charge step failed after the invoice was sent:', error)
    // Not known whether Stripe was reached, so the sentence does not claim it was not.
    const failedInvoice = fallback ?? { id: invoiceId, clientId: null }
    await notifyOwners('invoice_payment_failed', {
      clientId: failedInvoice.clientId,
      message: `The automatic payment step on invoice ${failedInvoice.number ?? invoiceId} failed after the invoice was emailed (${error?.message || 'unexpected error'}). Check Stripe to see whether the client was charged before doing anything else.`,
    })
    return fallback
  }
}

/**
 * The invoice email said it would be charged automatically, but the send could
 * not be recorded, so no charge was attempted: written on the invoice and told
 * to the owners (see `reportAutopayNotCharged`) so it is re-sent with a Pay link.
 */
async function reportUnrecordedAutopaySend(request, invoice, channel) {
  await reportAutopayNotCharged({
    store: appDataStore,
    invoice,
    reason: 'send_not_recorded',
    channel,
    notifyOwners: autopayOwnerNotifier(request),
  })
}

/**
 * What an autopay send tells the client: the amount that will be debited (a
 * card's includes its fee), from what, and the page that turns it off. Built
 * the same way for the send and for the preview.
 */
function autopayEmailDetails(request, invoice, plan) {
  return {
    chargedAmount: autopayChargeCents(invoice, plan.channel) / 100,
    // A card's charge includes the processing fee: the email names it.
    cardFee:
      plan.channel === 'card'
        ? (autopayChargeCents(invoice, 'card') - autopayChargeCents(invoice, 'ach')) / 100
        : 0,
    methodWords: autopayMethodWords(plan.enrollment),
    withdrawUrl: `${getPublicAppUrl(request)}/autopay/${plan.enrollment.setupToken}/withdraw`,
  }
}

/**
 * Mark an invoice PAID BY CREDIT and close what it leaves behind (stage 1d), for
 * the two places that do it: Send, and a never-email client's Mark reviewed.
 * Returns the paid invoice, or null when it is no longer there. Throws what the
 * store throws (a `ManualPaymentError` is a refusal, anything else a failure).
 *
 * The checkout sessions an earlier send left on it are expired from the row the
 * stamp RETURNED (the truth after the write), like Mark paid does, and the
 * activity line is best-effort: the stamp has committed and is the truth either
 * way, so a failed log write must not turn it into a failed request.
 */
async function markPaidByCreditAndClose(userId, invoice, { paidAt = null } = {}) {
  const paid = await appDataStore.markInvoicePaidByCredit(invoice.id, {
    actorUserId: userId,
    paidAt,
  })
  if (!paid) return null
  await expireInvoiceSessions(
    [paid.stripeCheckoutSessionId, paid.stripeCardSessionId],
    paid.id,
    'paid by credit',
  )
  try {
    await appDataStore.recordActivity(userId, 'invoice_paid_by_credit', `${paid.number ?? paid.id}`)
  } catch (error) {
    console.error('[invoices] paid by credit but its activity line failed:', error)
  }
  return paid
}

/**
 * The 409 body of the billing-period send guard, for every route that would put a
 * later month out as sent: Send, and Mark reviewed on a never-email client (which
 * stamps the invoice sent). One place for the shape, so the sentence and the reason
 * the pages key on cannot drift apart. `allowAnyway` is the request body's
 * `allowUnpaidPrepayment`, honored only as a strict `true`, and it lifts only the
 * 'unpaid' hold: 'processing' and 'not_applied' have no override.
 *
 * @returns {null | {error: string, reason: string, message: string, anchorInvoiceId: string|null, anchorInvoiceNumber: string|null}}
 *   null when the hold (or its absence) lets this call through
 */
function prepaymentHoldRefusal(hold, allowAnyway) {
  if (!hold || (hold.reason === 'unpaid' && allowAnyway === true)) return null
  return {
    error: 'prepayment_unpaid',
    reason: hold.reason,
    message: hold.message,
    anchorInvoiceId: hold.anchorInvoice?.id ?? null,
    anchorInvoiceNumber: hold.anchorInvoice?.number ?? null,
  }
}

/**
 * The send guard for Mark reviewed on a never-email client (which stamps the invoice
 * sent), asked BEFORE the review is written so a refusal changes nothing and the editor
 * can ask on the spot. Null for any other move or client; reads the invoice as stored.
 * The body's `allowUnpaidPrepayment` is the owner's yes; the store ignores the key.
 */
async function neverEmailReviewRefusal(invoiceId, payload) {
  if (payload?.status !== 'reviewed') return null
  const stored = (await appDataStore.listInvoices()).find((entry) => entry.id === invoiceId)
  if (!stored) return null
  const holdClient = await appDataStore.getClientById(stored.clientId)
  if (holdClient?.invoiceNoEmail !== true || holdClient.platformInvoicingOptOut === true) return null
  return prepaymentHoldRefusal(await appDataStore.unpaidPrepaymentFor(stored), payload.allowUnpaidPrepayment)
}

/**
 * FINISHING A NEVER-EMAIL PAID STAMP (stage 1d). Mark reviewed on a never-email
 * client's invoice stamps it sent and then paid by credit; when the second step
 * failed, the invoice is left SENT at $0 and unpaid, and the editor offers Mark
 * reviewed again. A plain review would rewind it to Reviewed and stamp it sent a
 * second time, so for a never-email, SENT, credit-covered invoice the only thing
 * left to do is the paid stamp. A body that carries anything but the status goes
 * the ordinary way.
 *
 * @returns {Promise<null | [number, object]>} null when this does not apply;
 *   otherwise the [status, body] the PATCH route answers with
 */
async function finishUnfinishedCreditPayment(userId, invoiceId, payload) {
  if (payload?.status !== 'reviewed' || !Object.keys(payload).every((key) => key === 'status')) {
    return null
  }
  let finishing = null
  try {
    const existing = (await appDataStore.listInvoices()).find((entry) => entry.id === invoiceId)
    if (existing?.status === 'sent' && invoicePaidByCreditAtSend(existing)) {
      const finishClient = await appDataStore.getClientById(existing.clientId)
      if (finishClient?.invoiceNoEmail === true && finishClient.platformInvoicingOptOut !== true) {
        finishing = existing
      }
    }
  } catch (error) {
    // Not knowing is not a reason to refuse: the ordinary review follows.
    console.error('[invoices] could not check for an unfinished paid stamp:', error)
  }
  if (!finishing) return null
  try {
    const finished = await markPaidByCreditAndClose(userId, finishing)
    if (!finished) return [404, { error: 'Invoice not found' }]
    return [200, { invoice: await withCoverageChangeable(finished) }]
  } catch (error) {
    if (error instanceof ManualPaymentError) {
      return [409, { error: 'invoice_changed', message: error.message }]
    }
    console.error('[invoices] could not finish marking paid by credit:', error)
    return [
      500,
      {
        error: 'not_emailed_paid_failed',
        message:
          'The invoice is marked sent, but could not be marked paid by credit on account. Press Mark reviewed again to finish.',
      },
    ]
  }
}

/**
 * Exactly what the client would receive if this invoice were sent now
 * (featreq-459bdfc2 item 3): the same as-sent invoice, the same autopay
 * decision, the same pay-link shape and the same document builder as the
 * send route - minus everything that has a side effect. Nothing here mints a
 * Stripe session or a pay token, emails, stamps or records anything.
 *
 * The Pay button: the invoice's durable `/pay/<token>` address when a token
 * already exists (an earlier send or payment link), otherwise a marked
 * placeholder on the same path, because the token is minted by the send.
 * Who it goes to is resolved by the same code as the send, for the notes;
 * a client the send would refuse (an unnamed master sub) previews with a
 * note rather than a refusal, since looking is not sending.
 *
 * @returns {Promise<{refusal: [number, object]} | {invoice: object, client: object, docs: object, to: string[], recipientNote: string|null, payLink: "durable"|"placeholder"|"none", datesAsIfSentToday: boolean, delivery: "email"|"never-emailed"|"opted-out"}>}
 */
async function assembleInvoicePreview(request, invoiceId) {
  const invoice = (await appDataStore.listInvoices()).find((entry) => entry.id === invoiceId)
  if (!invoice) return { refusal: [404, { error: 'Invoice not found' }] }
  const data = await appDataStore.read()
  const client = (data.clients ?? []).find((entry) => entry.id === invoice.clientId)
  if (!client) return { refusal: [409, { error: 'This invoice has no client on file.' }] }
  const firmSettings = await appDataStore.getFirmSettings().catch(() => null)

  // The same stamp rule as the send: a first send is built as the record will
  // hold it afterwards; an invoice already sent is built exactly as stored.
  const stamp = new Date().toISOString()
  // An invoice a credit covers in full is marked PAID by Send, so the preview is
  // built from it as paid: the owner sees the paid-in-full email the client gets.
  const coveredByCredit = invoicePaidByCreditAtSend(invoice)
  const asSent = invoiceAsSent(coveredByCredit ? invoiceAsPaidByCredit(invoice, stamp) : invoice, {
    client,
    stamp,
  })
  const settled = invoice.status === 'paid' || invoice.status === 'processing' || coveredByCredit
  const autopaySend = await planAutopaySend(invoice, client)

  let payLink = 'none'
  let payUrl = ''
  let cardPayUrl = ''
  if (
    isStripeConfigured() &&
    invoice.total > 0 &&
    !settled &&
    !autopaySend.plan &&
    !autopaySend.active
  ) {
    const token = typeof invoice.payToken === 'string' && invoice.payToken ? invoice.payToken : null
    payLink = token ? 'durable' : 'placeholder'
    const base = `${getPublicAppUrl(request)}/pay/${token ?? 'created-when-sent'}`
    payUrl = base
    if (client.cardPaymentsEnabled) cardPayUrl = `${base}/card`
  }

  const docs = await buildInvoiceDocuments({
    invoice: asSent,
    client,
    firmSettings,
    payUrl,
    cardPayUrl,
    // The advance the send's links would carry, read the same way Send reads it.
    advance: payUrl ? await invoiceCheckoutAdvance(appDataStore, invoice) : null,
    advanceSettlement: await invoiceAdvanceSettlement(appDataStore, invoice),
    autopay: autopaySend.plan ? autopayEmailDetails(request, invoice, autopaySend.plan) : null,
  })

  const addressee = invoiceEmailAddressee(client, data.clients ?? [])
  const to = addressee.refusal
    ? []
    : resolveInvoiceRecipients({ client: addressee.addressee, contacts: data.contacts ?? [] }).to
  const recipientNote = addressee.refusal ? (addressee.refusal.message ?? null) : null
  // The same order as the send's refusals: opted out first, then never emailed.
  const delivery = client.platformInvoicingOptOut
    ? 'opted-out'
    : client.invoiceNoEmail
      ? 'never-emailed'
      : 'email'
  // Send refuses an invoice whose covered-date window is unanswered; the
  // preview says so instead, with the same read-only check.
  const coverageUnconfirmed = await appDataStore.invoiceHasUnconfirmedCoverage(invoice)
  // The billing-period send guard, read-only and from the SAME helper Send and the month
  // run use: the preview says Send will stop and ask. Looking is not sending, so a read
  // that fails leaves the preview without the line rather than refusing it.
  let prepaymentHold = null
  try {
    prepaymentHold = await appDataStore.unpaidPrepaymentFor(invoice)
  } catch (error) {
    console.error('[invoices] preview could not check the prepayment hold:', error)
  }
  return {
    invoice,
    client,
    docs,
    to,
    recipientNote,
    payLink,
    datesAsIfSentToday: !invoice.sentAt,
    coverageUnconfirmed,
    prepaymentHold,
    delivery,
  }
}

/**
 * What the send route needs to know about autopay BEFORE it mints or emails
 * anything.
 *
 * `plan` is the charge this send will be followed by (or null): it is set only
 * when every gate in `autopayChargeDecision` holds - kill switch on, client
 * enrolled with a saved method, FIRST ok send, nothing attempted yet. `active`
 * is an attempt already claimed, in flight or collected, which makes this send
 * a statement with no pay link.
 *
 * FAILS CLOSED: a read that throws answers "no plan", which sends the ordinary
 * email with its pay link and charges nobody.
 */
/**
 * The advance part of a second payment on an already-paid invoice, for the
 * owners' notice: `{ cents, number }`, or null. Never throws (the notice is
 * worth more than the detail).
 */
async function duplicateAdvanceNote(event, invoice, isCard) {
  try {
    const object = event?.data?.object ?? {}
    const cents = combinedAdvanceCents({ eventType: event.type, object, invoice, isCard })
    if (cents <= 0) return null
    const requestId = object.metadata.advancePaymentRequestId
    const found = (await appDataStore.listAdvancePayments(invoice.clientId)).requests.find((row) => row.id === requestId)
    return { cents, number: found?.number ?? requestId }
  } catch (error) {
    console.error('[stripe] could not describe the advance part of a second payment:', error?.message || error)
    return null
  }
}

/**
 * `{ cents, number }` for the client's payment email when this payment carried an
 * advance (the portion recorded, or on a bank authorization the portion the
 * session collected), else null. Never throws: the email is worth more.
 */
async function paymentAdvanceForEmail(invoice, object, cents) {
  if (!(cents > 0) || !object?.metadata?.advancePaymentRequestId) return null
  try {
    const requestId = object.metadata.advancePaymentRequestId
    const found = (await appDataStore.listAdvancePayments(invoice.clientId)).requests.find((row) => row.id === requestId)
    return { cents, number: found?.number ?? requestId }
  } catch (error) {
    console.error('[stripe] could not name the advance for the payment email:', error?.message || error)
    return { cents, number: object.metadata.advancePaymentRequestId }
  }
}

async function planAutopaySend(invoice, client) {
  try {
    const enrollment = await appDataStore.getClientAutopay(client.id)
    if (!enrollment) return { plan: null, active: false }
    const attempts = await appDataStore.listAutopayAttempts({ invoiceId: invoice.id })
    const decision = autopayChargeDecision({ client, invoice, enrollment, attempts })
    return {
      // Stripe must be connected: an autopay email promises a charge that could
      // not be made without it.
      plan: decision.ok && isStripeConfigured() ? { enrollment, channel: decision.channel } : null,
      active: hasActiveAutopayAttempt(attempts),
    }
  } catch (error) {
    console.error('[autopay] could not plan the send; sending without autopay:', error?.message || error)
    return { plan: null, active: false }
  }
}

// ---- Engagement letters: helpers (featreq-5e195707) ------------------------
// docs/plans/engagement-letters-2026-10.md. The owner keeps a list of letters,
// each an email and a letter with {{placeholders}} and **bold**; the routes below
// preview the chosen one per client and send it with the letter as a PDF. Replies go to the invoice mailbox (Brittany's) and
// the letter goes to the client's addressees only - nothing is copied to anyone.
// The preview and the send themselves live in lib/letter-send.js, which takes the
// store and the mail sender as arguments so each rule is tested by running it.

const letterPause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** The From: and Reply-To: a letter goes out with: the same as an invoice. */
function letterSender(firmSettings) {
  return {
    from: formatInvoiceSender(
      process.env.INVOICE_EMAIL_FROM || process.env.EMAIL_FROM || '',
      firmSettings?.name || '',
    ),
    replyTo: String(process.env.INVOICE_REPLY_TO || process.env.OWNER_EMAIL || '').trim(),
  }
}

/** A letter's name, as typed: 1 to 80 characters once trimmed. Null when it is not one. */
function cleanLetterName(value) {
  if (typeof value !== 'string') return null
  const name = value.trim()
  return name && name.length <= 80 ? name : null
}

/** What every letter view carries around the letters: the placeholders and who letters come from. */
async function letterFrameView() {
  const [firmSettings, teamAddresses] = await Promise.all([
    appDataStore.getFirmSettings().catch(() => null),
    appDataStore
      .getTeamMembers()
      .then((members) => members.map((member) => String(member.email ?? '').trim().toLowerCase()).filter(Boolean))
      .catch(() => []),
  ])
  const sender = letterSender(firmSettings)
  return {
    placeholders: letterPlaceholders,
    sender,
    // What Send will never mail, so the client list shows the same addresses Send uses. A failed
    // read only means the list shows what is on file (Send itself fails closed on the same read).
    teamAddresses: teamAddresses.filter((address) => address !== sender.replyTo.toLowerCase()),
  }
}

/** The saved letters as the page lists them: id, name, subject, last saved and how often each was sent. */
async function letterListView() {
  const [letters, frame] = await Promise.all([appDataStore.listEngagementLetters(), letterFrameView()])
  return {
    letters: letters.map((letter) => ({
      id: letter.id,
      name: letter.name,
      subject: letter.subject,
      updatedAt: letter.updatedAt,
      sendCount: letter.sendCount,
    })),
    ...frame,
  }
}

/**
 * One saved letter as the page edits it: the text, its hash, the placeholders and
 * the sender. Null when there is no letter with that id.
 */
async function letterTemplateView(letterId) {
  const [template, frame] = await Promise.all([appDataStore.getEngagementLetter(letterId), letterFrameView()])
  if (!template) return null
  let updatedByName = null
  if (template.updatedBy) {
    try {
      updatedByName = (await appDataStore.getTeamMember(template.updatedBy))?.name ?? null
    } catch {
      updatedByName = null
    }
  }
  return {
    template: {
      id: template.id,
      name: template.name,
      subject: template.subject,
      emailBody: template.emailBody,
      letterBody: template.letterBody,
      updatedAt: template.updatedAt,
      updatedBy: template.updatedBy,
      updatedByName,
    },
    hash: letterTemplateHash(template),
    warnings: templateWarnings(template),
    ...frame,
  }
}

/**
 * Everything a preview or a send reads once: the stored letter (`template`, null
 * when there is no letter with that id), the workspace, the firm, who is sending,
 * and the addresses of the app's user accounts (no letter goes to a team member's
 * address, the reply-to mailbox excepted). The team read FAILS CLOSED: if it
 * cannot be made, nothing is previewed or sent.
 */
async function loadLetterContext(session, letterId) {
  const [template, data, firmSettings, members] = await Promise.all([
    appDataStore.getEngagementLetter(letterId),
    appDataStore.read(),
    appDataStore.getFirmSettings().catch(() => null),
    appDataStore.getTeamMembers(),
  ])
  return {
    template,
    data,
    firmSettings,
    senderName: session.user.name ?? '',
    now: new Date(),
    teamEmails: new Set(
      members.map((member) => String(member.email ?? '').trim().toLowerCase()).filter(Boolean),
    ),
    replyTo: letterSender(firmSettings).replyTo,
  }
}
// ---- end of the engagement letter helpers ----------------------------------

// ---- Engagements: helpers (docs/plans/engagements-2026-10.md, stage 2B) -----
// An engagement is one letter to one party with a signed state, drafted from a Won
// proposal. The preview and the send live in lib/engagement-send.js, which takes the
// store and the mail sender as arguments so each rule is tested by running it. The
// Letters rules bind: owner-only, the letter goes to the party and nowhere else,
// replies go to the invoice mailbox (Brittany's), never to a team member's address.

const engagementPause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
/**
 * Engagement ids with a Send in flight in THIS process (one Node process serves the app):
 * a second Send for the same letter is refused as "sending" while the first is between its
 * claim and its log. The stored "sending" log entry covers a restart or a second process.
 */
const engagementsBeingSent = new Set()

// The recipient picker's choice (`recipientChoiceOf`) and each route's on-file list and
// decision live in lib/send-recipients.js (featreq-34627da1).

/**
 * Everything an engagement preview or send reads once: the workspace (the linked
 * client and its contacts), the firm, who is sending, and the addresses of the app's
 * user accounts. The team read FAILS CLOSED: if it cannot be made, nothing is
 * previewed or sent.
 */
async function loadEngagementContext(session) {
  const [data, firmSettings, members] = await Promise.all([
    appDataStore.read(),
    appDataStore.getFirmSettings().catch(() => null),
    appDataStore.getTeamMembers(),
  ])
  return {
    data,
    firmSettings,
    senderName: session.user.name ?? '',
    now: new Date(),
    teamEmails: new Set(
      members.map((member) => String(member.email ?? '').trim().toLowerCase()).filter(Boolean),
    ),
    replyTo: letterSender(firmSettings).replyTo,
  }
}

/** One engagement as the editor reads it: the row, its placeholders, warnings, hash and sender. */
async function engagementView(engagement) {
  const firmSettings = await appDataStore.getFirmSettings().catch(() => null)
  return {
    engagement,
    placeholders: placeholdersFor('engagement'),
    warnings: engagementWarnings(engagement),
    hash: engagementHash(engagement),
    sender: letterSender(firmSettings),
    // A sent letter edited since it last went out: Mark as signed warns first ("Mark signed anyway").
    changedSinceSent: engagement.status === 'sent' && engagementChangedSinceSent(engagement),
  }
}

/**
 * Answer a store refusal: a value it cannot take is 400 `engagement_invalid`, a
 * write the engagement's status refuses is 409 `engagement_refused`. Anything else
 * is not a refusal and is rethrown (a 500).
 */
function sendEngagementRefusal(response, error) {
  if (!(error instanceof EngagementStateError)) throw error
  if (error.reason === 'invalid') {
    sendJson(response, 400, { error: 'engagement_invalid', message: error.message })
    return
  }
  if (error.reason === 'changed') {
    sendJson(response, 409, { error: 'engagement_changed', message: error.message })
    return
  }
  sendJson(response, 409, { error: 'engagement_refused', reason: error.reason, message: error.message })
}

/** "Acme Books · eng-1a2b3c4d", for the activity log. */
const engagementActivityTarget = (engagement) =>
  `${engagement.party?.company || engagement.party?.contactName || 'Engagement'} · ${engagement.id}`
// ---- end of the engagement helpers -------------------------------------------

/**
 * The page a client reaches from "Turn off automatic payments". A GET only
 * SHOWS this: mail scanners and link previewers open every URL in an email, and
 * a link that withdrew on GET would turn autopay off for whoever's inbox
 * software read the message first. Only the POST from this button acts.
 */
function renderAutopayWithdrawPage({ token }) {
  const safeToken = escapeHtml(token)
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Turn off automatic payments - PB&amp;J Strategic Accounting</title>
<style>
  body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background: #f6f5f1; color: #1f1d1a; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; box-sizing: border-box; }
  .card { background: #fff; padding: 32px 36px; border-radius: 14px; box-shadow: 0 12px 40px rgba(31, 29, 26, 0.08); max-width: 460px; text-align: center; }
  h1 { margin: 0 0 12px 0; font-size: 22px; color: #7d2a4d; }
  p { line-height: 1.5; margin: 0 0 20px 0; color: #555049; }
  button { font: inherit; font-weight: 600; color: #fff; background: #7d2a4d; border: none; border-radius: 10px; padding: 12px 24px; cursor: pointer; }
  p.footer { margin: 20px 0 0; font-size: 13px; color: #8a837a; }
</style>
</head>
<body>
  <div class="card">
    <h1>Turn off automatic payments?</h1>
    <p>We will stop charging your saved payment method and remove it. Each invoice will come with a link to pay it yourself instead.</p>
    <form method="POST" action="/autopay/${safeToken}/withdraw">
      <button type="submit">Turn off automatic payments</button>
    </form>
    <p class="footer">Questions? billing@pbjsa.com</p>
  </div>
</body>
</html>`
}

// ---- Invoice confidence ratings -------------------------------------------
// docs/plans/invoice-confidence-2026-08.md. The rating is an ADVISORY
// annotation and nothing else: it never feeds lib/invoice-lines.js, never
// changes a status, never blocks a send. Everything below is read-only apart
// from the one `invoice_ai_reviews` row it stores.

/**
 * The statuses worth spending a model call on. A sent, paid or voided invoice
 * has left review, and a verdict on it could only ever arrive too late.
 */
const RATEABLE_INVOICE_STATUSES = new Set(['draft', 'reviewed'])

/**
 * What she is told when the model is overloaded.
 *
 * The lib throws `SPITBALL_CAPACITY_MESSAGE`, which ends "Your notes are safe."
 * — true of the brainstorm feature it was written for and meaningless next to
 * an invoice. Same fact, said about the thing she is actually looking at.
 */
const INVOICE_RATING_CAPACITY_MESSAGE =
  'The AI reviewer is at capacity right now — try again in a minute. ' +
  'The invoice itself is untouched.'

/**
 * The month's billable hours per employee for one client — the numbers the
 * hourly lines were derived from, so the model can check the arithmetic on the
 * lines against their source.
 *
 * READ-ONLY SUMMARY. No money is computed here: hours and bill rates only, the
 * two inputs `buildInvoiceLines` multiplies. Its entry filter and its bill-rate
 * fallback are mirrored exactly (billable, in-period, this client; the rate
 * the RESOLVER gives for this client's pin, then the employee's own
 * `billRate`, then the client's hourly rate) so a mismatch the model reports
 * is a real one rather than two different definitions of "hours".
 */
function buildInvoiceHoursSummary(data, client, period, billRateVersions = []) {
  if (!client) return null
  // A BILLING MASTER holds no time of its own, so asking for ITS rows would
  // return an empty list and have every hourly line on the consolidated invoice
  // reported as unsupported. Its invoice is built from its subs' lines, so the
  // hours it is checked against are theirs. Branching HERE rather than at the
  // one call site keeps a single entry point for "this invoice's hours".
  if (client.isBillingMaster === true) {
    return buildMasterInvoiceHoursSummary(data, client, period, billRateVersions)
  }
  const employees = data.employees ?? []
  const employeeById = new Map(employees.map((employee) => [employee.id, employee]))
  const defaultHourlyRate = Number(client.hourlyRate) || 0
  // The SAME chain `buildInvoiceLines.rateFor` uses — the shared `billRateAt`,
  // then the client's own rate — resolved at THIS client's own pin. A summary
  // that resolved rates differently from the lines would have the model
  // reporting real lines as arithmetic errors — which is the one thing this
  // function exists not to do.
  const ratePeriod = ratePeriodAsOf(client, period)
  const rateFor = (employeeId) =>
    billRateAt(billRateVersions, employeeById.get(employeeId) ?? { id: employeeId }, ratePeriod, period, client) ??
    defaultHourlyRate

  const byEmployee = new Map()
  for (const entry of data.timeEntries ?? []) {
    if (entry.clientId !== client.id || !entry.billable) continue
    if (!isInBillingPeriod(entry, period)) continue
    const bucket = byEmployee.get(entry.employeeId) ?? { scoped: 0, adhoc: 0 }
    // The same partition the lines use: ad hoc time becomes its own per-entry
    // line and is NOT inside the "Billable hours — <name>" total.
    if (entry.isAdhoc) bucket.adhoc += entry.minutes
    else bucket.scoped += entry.minutes
    byEmployee.set(entry.employeeId, bucket)
  }

  const hours = (minutes) => Math.round((minutes / 60) * 100) / 100
  return {
    period,
    // Before the cutover there are no per-employee lines at all — one aggregate
    // at the client's own rate. Said out loud so the model does not report a
    // legacy invoice as missing everybody's name.
    perEmployeeBilling: String(period) >= PER_EMPLOYEE_BILLING_START,
    employees: [...byEmployee.entries()]
      .map(([employeeId, bucket]) => ({
        name: employeeById.get(employeeId)?.name ?? 'Unknown',
        // The person's role, in the two vocabularies an hours line can use: the
        // staff role, and the `roleTier` the line carries (Owner is the CFO).
        // An hours line is titled by role and may name nobody, so this is how
        // the model matches a line to a person's hours.
        ...(employeeById.get(employeeId)
          ? {
              role: employeeById.get(employeeId).role,
              roleTier: recapStaffTier(employeeById.get(employeeId).role),
            }
          : {}),
        billRate: rateFor(employeeId),
        scopedHours: hours(bucket.scoped),
        adhocHours: hours(bucket.adhoc),
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }
}

/**
 * The same summary for a BILLING MASTER's invoice — whose hours are its subs'.
 *
 * A master holds no time of its own, so asking `buildInvoiceHoursSummary` for
 * its rows returns an empty list and the model would report every hourly line
 * on the consolidated invoice as unsupported. The arithmetic check needs the
 * SUBS' hours, so this runs the same helper once per active sub and merges.
 *
 * NO NEW MONEY MATH. Bill rates are whatever the helper already resolved for
 * each sub — this only adds hours together. Which is why a person billing two
 * companies at two different rates stays TWO rows, labeled with the company:
 * merging those would invent a blended rate that priced nothing, and the model
 * would then "correct" a line that was right.
 *
 * Master invoices are not retainers, so they are rated like any other draft.
 *
 * No recursion risk in calling back into the per-client helper: a master may
 * not itself be billed elsewhere (the store refuses the link), so nothing
 * `activeSubsOfMaster` returns is ever a master.
 */
function buildMasterInvoiceHoursSummary(data, master, period, billRateVersions = []) {
  if (!master) return null
  const subs = activeSubsOfMaster(data.clients ?? [], master.id)

  // Every sub's rows, grouped by PERSON. One name, one or more rate/company
  // pairs behind it.
  const byName = new Map()
  for (const sub of subs) {
    for (const row of buildInvoiceHoursSummary(data, sub, period, billRateVersions)?.employees ?? []) {
      if (!byName.has(row.name)) byName.set(row.name, [])
      byName.get(row.name).push({ ...row, subName: String(sub.name ?? '') })
    }
  }

  // Hours are added as whole hundredths — the rows are already rounded to two
  // places, so the total is literally the rows added up, the same contract the
  // per-client summary and the Recap tables carry.
  const addHours = (values) => Math.round(values.reduce((sum, value) => sum + value * 100, 0)) / 100

  const employees = []
  for (const [name, rows] of byName) {
    if (new Set(rows.map((row) => row.billRate)).size <= 1) {
      employees.push({
        name,
        ...(rows[0].role ? { role: rows[0].role, roleTier: rows[0].roleTier } : {}),
        billRate: rows[0].billRate,
        scopedHours: addHours(rows.map((row) => row.scopedHours)),
        adhocHours: addHours(rows.map((row) => row.adhocHours)),
        // Which companies the merged hours came from, so the model can see that
        // one row spans several and does not read it as one company's month.
        sourceClients: rows.map((row) => row.subName),
      })
      continue
    }
    for (const row of rows) {
      employees.push({
        name,
        ...(row.role ? { role: row.role, roleTier: row.roleTier } : {}),
        billRate: row.billRate,
        scopedHours: row.scopedHours,
        adhocHours: row.adhocHours,
        sourceClients: [row.subName],
      })
    }
  }

  return {
    period,
    perEmployeeBilling: String(period) >= PER_EMPLOYEE_BILLING_START,
    /** Says out loud that this is a consolidated invoice, and of what. */
    isBillingMaster: true,
    subClients: subs.map((sub) => String(sub.name ?? '')),
    employees: employees.sort(
      (a, b) => a.name.localeCompare(b.name) || a.billRate - b.billRate,
    ),
  }
}

/**
 * Rate one invoice and store the verdict. The ONE place the rating inputs are
 * assembled — the re-rate endpoint and the after-generate hook both come
 * through here, so they can never drift into rating the same draft differently.
 *
 * Throws whatever the lib throws (503 unconfigured / overloaded, 502 unusable
 * output); each caller decides what that means for its own reply.
 */
async function rateInvoiceAndPersist(invoice, session, preloaded = null) {
  // `appDataStore.read()` is NOT a cheap pure read — it runs the recurring
  // checklist materializer and can enter a guarded bulk-save write-back. One
  // per invoice would mean forty full workspace reads and up to forty
  // background write transactions while she works the month run, so a batch
  // hands its own copy in and this only reads for a single re-rate.
  const data = preloaded?.data ?? (await appDataStore.read())
  const client = (data.clients ?? []).find((entry) => entry.id === invoice.clientId) ?? null

  // Last month's invoices, on the same terms the generator's own true-up uses:
  // monthly, not voided. A withdrawn invoice is not what the month before
  // actually billed. Shared across a batch too — every invoice in one run
  // wants the same period's list.
  const prior = previousPeriod(invoice.period)
  const priorList = !prior
    ? []
    : (preloaded?.priorInvoicesByPeriod?.get(prior) ??
      (await appDataStore.listInvoices({ period: prior })))
  const priorInvoice =
    priorList.find(
      (entry) =>
        entry.clientId === invoice.clientId &&
        entry.kind === 'monthly' &&
        entry.status !== 'void',
    ) ?? null

  // Owner-only by construction — every route that reaches here is owner-gated,
  // and `loadRateVersions` hands anyone else two empty lists anyway, in which
  // case the summary falls back exactly as it did before rate history existed.
  // The SESSION IS THREADED IN from the route rather than synthesized: an owner
  // session invented here would be a second, unguarded way to read the firm's
  // rate history. Shared across a batch for the reason `data` is — a
  // forty-invoice run wants one copy of the history, not forty.
  const billRateVersions =
    preloaded?.billRateVersions ?? (await loadRateVersions(session)).billRateVersions

  const verdict = await rateInvoiceDraft({
    invoice,
    client,
    hoursSummary: buildInvoiceHoursSummary(data, client, invoice.period, billRateVersions),
    employees: data.employees ?? [], // resolves an hours line's `employeeId`
    priorInvoice,
    // Stays per-invoice: it is scoped to the client, and the firm-wide slice it
    // adds deliberately EXCLUDES that client, so no two invoices want the same
    // answer. It is also a plain query with no materializer behind it.
    learningContext: await appDataStore.listInvoiceLearningContext(invoice.clientId, {}),
  })

  return appDataStore.createInvoiceAiReview({
    invoiceId: invoice.id,
    clientId: invoice.clientId,
    period: invoice.period,
    ...verdict,
  })
}

/**
 * Rate a freshly generated month in the background. NOT awaited by the routes
 * that call it: Generate answers as soon as the drafts exist, and the badges
 * fill in behind her over the following minute.
 *
 * Sequential rather than `Promise.all` on purpose — forty invoices are forty
 * Opus calls, and a burst buys nothing here when nobody is waiting on it. Each
 * one is its own try/catch: a client whose rating fails simply stays unrated
 * and can be re-rated from the row, which is the whole reason the feature is
 * advisory. `broadcastDataChanged()` as each lands, so the month run fills in
 * row by row rather than all at once at the end.
 *
 * The shared context is loaded ONCE, above the loop, and handed to every
 * rating. `appDataStore.read()` runs the recurring-checklist materializer and
 * can enter a guarded bulk-save write-back, so a per-invoice read would put
 * forty of those behind her while she works the month run. The snapshot going
 * slightly stale across the batch is the right trade: these invoices were
 * generated from it moments ago.
 */
function scheduleInvoiceRatings(invoices, session) {
  // No key means no rating anywhere — including local development, where
  // Generate must still work. Silent, because there is nobody to tell.
  if (!process.env.ANTHROPIC_API_KEY) return
  const queue = (Array.isArray(invoices) ? invoices : []).filter(
    // Retainers are one agreed line with nothing to check (plan doc).
    (invoice) => invoice && invoice.kind !== 'retainer',
  )
  if (queue.length === 0) return

  void (async () => {
    let preloaded
    try {
      const data = await appDataStore.read()
      // One list per distinct prior period — normally exactly one, since a run
      // is a single month.
      const priorInvoicesByPeriod = new Map()
      for (const prior of new Set(
        queue.map((invoice) => previousPeriod(invoice.period)).filter(Boolean),
      )) {
        priorInvoicesByPeriod.set(prior, await appDataStore.listInvoices({ period: prior }))
      }
      // Once for the whole run, beside the other shared context: the summary
      // needs it per invoice and it does not change across a batch.
      const { billRateVersions } = await loadRateVersions(session)
      preloaded = { data, priorInvoicesByPeriod, billRateVersions }
    } catch (error) {
      // Nothing to rate against, and nobody is waiting on this. Say so once
      // rather than failing the same way forty times below.
      console.warn('[invoices] auto-rating context load failed:', error?.message || error)
      return
    }

    for (const invoice of queue) {
      try {
        await rateInvoiceAndPersist(invoice, session, preloaded)
        broadcastDataChanged()
      } catch (error) {
        console.warn(
          `[invoices] auto-rating ${invoice.number ?? invoice.id} failed:`,
          error?.message || error,
        )
      }
    }
  })()
}

registerPeriodicJob('feedbackAttachmentCleanup', () => appDataStore.feedbackAttachments().cleanup(feedbackStorage))

const server = createServer(async (request, response) => {
  try {
    const requestUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`)
    const normalizedPath = decodeURIComponent(requestUrl.pathname)
    if (servePbjPublicPage(normalizedPath, request.method, response)) return

    if (normalizedPath === '/health') {
      // `stripe` names which money mode this process is running in. It exists
      // for the sandbox->live cutover and for every operator after it: nothing
      // else in the app tells a human whether real money moves, and "live key
      // with the test webhook secret" is the classic silent misconfiguration.
      //
      // This is a READINESS check, not a liveness one: it pings the database
      // (short timeout, via the store so this stays backend-agnostic per
      // cardinal rule 1) so a load balancer or Railway's own healthcheck can
      // tell "process alive" from "can actually serve". A hung or unreachable
      // DB answers 503, not 200.
      let db = 'ok'
      let status = 200
      try {
        await appDataStore.ping()
      } catch (error) {
        db = 'unreachable'
        status = 503
        console.warn('[health] db unreachable:', error?.message || error)
      }
      sendJson(response, status, {
        ok: status === 200,
        mode: appDataStore.mode,
        db,
        stripe: !isStripeConfigured() ? 'unconfigured' : isStripeTestMode() ? 'test' : 'live',
        stripeWebhook: isStripeWebhookConfigured() ? 'configured' : 'missing',
        // Which commit is serving. A session with no Railway login (a claude.ai cloud
        // session, a laptop on the road) or the Cloudflare deploy workflow confirms a
        // deploy by matching this to the commit it pushed. See lib/host-runtime.js for
        // the lookup order; 'unknown' when nothing says.
        commit: resolveAppCommit(),
        // True while the app is being moved between hosts: writes answer 503, no jobs run.
        maintenance: isMaintenanceMode(),
        // The ENV_REVISION stamped by the last secrets upload (scripts/cf/secrets-upload.mjs);
        // scripts/cf/restart.mjs polls it to prove the container started with that upload.
        envRevision: String(process.env.ENV_REVISION || '') || null,
        // Seconds since this process started: scripts/cf/restart.mjs requires it to drop after a
        // restart, which proves the container really restarted.
        uptimeSeconds: Math.round(process.uptime()),
      })
      return
    }

    // POST /internal/tick - the Cloudflare Worker's Cron Trigger calls this to run every
    // periodic job (lib/periodic-jobs.js), because a container host may sleep or restart
    // and cannot be trusted to keep the hourly intervals alive. NOT a browser route:
    // outside session auth and the cross-site check, like the webhooks; the shared
    // TICK_TOKEN header is the boundary, and the route does not exist (404) without it.
    if (normalizedPath === '/internal/tick') {
      const refusal = tickRefusal(process.env, request.headers['x-tick-token'])
      if (refusal || request.method !== 'POST') {
        const answer = refusal || { status: 404, body: { error: 'Not found' } }
        sendJson(response, answer.status, answer.body)
        return
      }
      const result = await runAllPeriodicJobs()
      console.log(
        result.skipped
          ? `[tick] skipped (${result.skipped})`
          : `[tick] ran ${result.ran.join(',') || '-'}; failed ${result.failed.map((job) => job.name).join(',') || '-'}`,
      )
      sendJson(response, 200, result)
      return
    }

    // MAINTENANCE_MODE=1 (host moves): nothing writes - the provider webhooks too, because
    // Stripe, Resend and SignWell retry a non-2xx and the events land after the switch.
    const maintenance = maintenanceRefusal(process.env, request.method, normalizedPath)
    if (maintenance) {
      if (isProviderWebhookPath(normalizedPath)) console.log(`[maintenance] webhook deferred ${normalizedPath}`)
      sendJson(response, maintenance.status, maintenance.body)
      return
    }

    // Preview mode is strictly read-only. The client tags every request with
    // `X-Preview-Mode: 1` while an owner is previewing another user; any
    // write verb carrying that header is rejected before it can mutate
    // anything. This is the server-side belt to the client-side suspenders.
    const method = request.method || 'GET'
    if (
      (request.headers['x-preview-mode'] === '1' || request.headers['x-preview-as']) &&
      method !== 'GET' &&
      method !== 'HEAD' &&
      method !== 'OPTIONS'
    ) {
      // Either header is enough: `X-Preview-As` alone must never reach a write
      // handler, or an allowlisted path below would run the mutation as the
      // real owner.
      sendJson(response, 403, { error: 'Preview mode is read-only' })
      return
    }

    // ...and strictly fail-closed on reads. A route that has not been taught
    // about `X-Preview-As` answers with the OWNER's scope, and the page shows
    // it under the previewed person's name — the Invoice Recap bug, which is
    // silent by nature. So an API read carrying the identity header is
    // REFUSED unless the route is known to honor it. A visible 403 in preview
    // is a bug report; owner data quietly rendered as a staffer's is a leak.
    //
    // AUTHENTICATION IS CHECKED FIRST, deliberately. Answering 403 vs. 404/200
    // before knowing whether there is a session turns this guard into an
    // allowlist oracle: anyone could probe which `/api/` paths exist by adding
    // one header. With no session it is a 401, the same thing every route
    // behind `requireSession` would have said.
    if (request.headers['x-preview-as'] && normalizedPath.startsWith('/api/')) {
      const previewCookies = parseCookies(request.headers.cookie)
      if (!(await appDataStore.getUserSession(previewCookies[sessionCookieName]))) {
        sendJson(response, 401, { error: 'Authentication required' })
        return
      }
      if (!isPreviewAwareApiPath(normalizedPath)) {
        sendJson(response, 403, { error: 'preview_unsupported' })
        return
      }
    }

    // Central real-time hook: after any successful API write, ping every open
    // SSE client. Wrapping response.end once here avoids instrumenting every
    // individual mutation handler.
    const isDataMutation =
      method !== 'GET' &&
      method !== 'HEAD' &&
      method !== 'OPTIONS' &&
      writeBroadcastsDataChange(normalizedPath)
    if (isDataMutation) {
      const originalEnd = response.end.bind(response)
      response.end = (...args) => {
        const result = originalEnd(...args)
        if (response.statusCode >= 200 && response.statusCode < 300) {
          broadcastDataChanged()
        }
        return result
      }
    }

    if (await handleQboReviewPage({ request, response, pathname: normalizedPath, env: process.env })) return

    if (await handleQboRoute({ request, response, pathname: normalizedPath, url: requestUrl, service: qboService,
      states: qboStates, requireSession, isCrossSiteOrigin, isJsonContentType, readJsonBody, sendJson,
      maintenance: isMaintenanceMode() })) return

    if (await handleFeedbackAttachmentRoute({ request, response, pathname: normalizedPath, url: requestUrl,
      ledger: appDataStore.feedbackAttachments(), storage: feedbackStorage, requireSession, isCrossSiteOrigin, sendJson })) return

    if (await handleAdvancePaymentRoute({ request, response, pathname: normalizedPath, url: requestUrl,
      store: appDataStore, requireSession, isCrossSiteOrigin, readJsonBody, sendJson, appUrl: getPublicAppUrl(request),
      // The public advance page is limited exactly like /pay/<token>: same helper, same bucket.
      rateLimited: (key, max) => isRateLimited(key, { max, bucket: payLinkAttempts }), clientIp: getClientIp(request) })) return

    // Legacy persistent magic-link route - replaced by /api/auth/request-link
    // and /verify/:token. Bookkeepers may have bookmarked the old URL; bounce
    // them to the staff sign-in entry page so the owner URL stays unadvertised.
    if (/^\/login(?:\/.*)?$/.test(normalizedPath) && request.method === 'GET') {
      response.writeHead(302, { Location: '/staff', 'Cache-Control': 'no-cache' })
      response.end()
      return
    }

    if (normalizedPath === '/api/session' && request.method === 'GET') {
      const cookies = parseCookies(request.headers.cookie)
      const session = await appDataStore.getUserSession(cookies[sessionCookieName])
      if (session) {
        // Slide cookie expiry forward on session reads too.
        appendSetCookie(response, buildSessionCookie(session.sessionId))
      }
      sendJson(response, 200, { user: session?.user ?? null })
      return
    }

    // ---- AI assistant (owner only) ----
    // Chat proxy: validates and caps the client-held history, runs the
    // tool-use loop in lib/assistant.js, and returns the final text plus any
    // feature-request draft awaiting the owner's confirmation. The Anthropic
    // API key lives server-side only — the browser never sees it.
    if (normalizedPath === '/api/assistant/practice-desk') {
      const session = await requireSession(request,response)
      if (!session) return
      const reply = (code, body) => sendJson(response,code,body,{ 'Cache-Control':'private, no-store' })
      if (session.user.role !== 'owner' || !practiceAllowed(request,requestUrl)) {
        return reply(403,{ error:'Owner access required outside staff preview.' })
      }
      const today = firmToday()
      try {
        if (request.method === 'GET') {
          return reply(200,await readDesk(appDataStore,requestUrl.searchParams.get('view'),
            requestUrl.searchParams.get('month') || today.slice(0,7),today))
        }
        if (request.method !== 'POST') return reply(405,{ error:'Method not allowed.' })
        if (!isJsonContentType(request)) return reply(415,{ error:'JSON required.' })
        if (!consumeAssistantRateSlot(session.user.id)) return reply(429,{ error:'Wait a moment and try again.' })
        const data = await validateDecision(appDataStore,await readJsonBody(request))
        const saved = await appDataStore.appendPracticeEvent(data,session.user.id)
        if (!saved) return reply(409,{ error:'A newer decision exists. Copy your note and refresh to review it.' })
        return reply(201,saved)
      } catch (error) {
        if (error instanceof DeskError) return reply(error.status,{ error:error.message })
        if (error instanceof SyntaxError) return reply(400,{ error:'Invalid JSON.' })
        throw error
      }
    }

    if (normalizedPath === '/api/assistant/practice-manager' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner' || !practiceAllowed(request, requestUrl)) {
        sendJson(response, 403, { error: 'Practice Manager requires an owner outside staff preview.' })
        return
      }
      sendJson(response, 200, await ownerPractice(), { 'Cache-Control': 'private, no-store' })
      return
    }

    if (normalizedPath === '/api/assistant/chat' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The assistant is owner-only' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!consumeAssistantRateSlot(session.user.id)) {
        sendJson(response, 429, {
          error: 'Slow down a moment — too many assistant messages at once.',
        })
        return
      }

      const payload = await readJsonBody(request)
      const rawMessages = Array.isArray(payload?.messages) ? payload.messages : []
      const history = rawMessages
        .filter(
          (entry) =>
            entry &&
            (entry.role === 'user' || entry.role === 'assistant') &&
            typeof entry.text === 'string' &&
            entry.text.trim() !== '',
        )
        .slice(-24)
        .map((entry) => ({ role: entry.role, text: String(entry.text).slice(0, 4000) }))
      if (history.length === 0 || history[history.length - 1].role !== 'user') {
        sendJson(response, 400, { error: 'messages must end with a user message' })
        return
      }

      // Stream the reply as Server-Sent Events over this POST response: the
      // client reads the body incrementally (delta events) and applies the
      // final structured payload (done event). All auth/CSRF/rate-limit
      // checks above run before we commit to a 200 stream head; after that,
      // failures can only be reported in-band as an `error` event.
      response.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      })
      const sendEvent = (obj) => {
        try {
          response.write(`data: ${JSON.stringify(obj)}\n\n`)
        } catch {
          // Client hung up mid-stream — nothing more to do.
        }
      }

      try {
        const result = await runAssistantChat(
          history,
          {
            getSnapshot: async () => buildWorkspaceSnapshot(await appDataStore.read()),
            getUsagePatterns: async () => detectUsagePatterns(await appDataStore.read()),
            readTools: {
              ...assistantReadTools(),
              ...(practiceAllowed(request, requestUrl) && {
                get_practice_manager: async input => {
                  if (input?.focus === 'review' || input?.focus === 'receivables') {
                    const today = firmToday()
                    return deskBrief(await readDesk(appDataStore,input.focus,input.month || today.slice(0,7),today),input)
                  }
                  return practiceBrief(await ownerPractice(), input)
                },
              }),
            },
          },
          (delta) => sendEvent({ type: 'delta', text: delta }),
        )
        sendEvent({ type: 'done', ...result })
        response.end()
        // Persist only the new turn (the client already holds prior history).
        try {
          const turns = [history[history.length - 1]]
          if (result.reply) turns.push({ role: 'assistant', text: result.reply })
          await appDataStore.appendAssistantMessages(session.user.id, turns)
        } catch (persistError) {
          console.error('[assistant] persist failed:', persistError?.message || persistError)
        }
      } catch (error) {
        const configMissing = error?.statusCode === 503
        console.error('[assistant] chat failed:', error?.message || error)
        sendEvent({
          type: 'error',
          error: configMissing
            ? 'The assistant is not configured yet (missing ANTHROPIC_API_KEY).'
            : 'The assistant had trouble answering — try again in a moment.',
        })
        response.end()
      }
      return
    }

    // Persisted conversation (Phase 3): load saved turns on panel open, or
    // clear the whole thread. Owner-only, same guards as the chat endpoint.
    if (normalizedPath === '/api/assistant/history' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The assistant is owner-only' })
        return
      }
      const messages = await appDataStore.getAssistantMessages(session.user.id, 100)
      sendJson(response, 200, { messages })
      return
    }

    if (normalizedPath === '/api/assistant/history' && request.method === 'DELETE') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The assistant is owner-only' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      await appDataStore.clearAssistantMessages(session.user.id)
      sendJson(response, 200, { ok: true })
      return
    }

    // Pending voice-action proposals: the panel polls this during a live
    // voice call and renders each as a confirm card. Listing is read-only;
    // executing still goes through /api/assistant/action below.
    if (normalizedPath === '/api/assistant/pending-actions' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The assistant is owner-only' })
        return
      }
      sendJson(response, 200, { proposals: pendingVoiceActions.list(session.user.id) })
      return
    }

    // Remove one pending proposal (after the owner ran or dismissed its card).
    if (normalizedPath === '/api/assistant/pending-actions/resolve' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The assistant is owner-only' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      const removed = pendingVoiceActions.resolve(session.user.id, String(payload?.id ?? ''))
      sendJson(response, 200, { ok: true, removed })
      return
    }

    // Reports the voice agent generated, awaiting display. The panel polls
    // this during a live call and pops each into the report modal.
    if (normalizedPath === '/api/assistant/pending-reports' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The assistant is owner-only' })
        return
      }
      const reports = pendingVoiceReports
        .list(session.user.id)
        .map((entry) => ({ id: entry.id, report: entry.params }))
      sendJson(response, 200, { reports })
      return
    }

    if (normalizedPath === '/api/assistant/pending-reports/resolve' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The assistant is owner-only' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      const removed = pendingVoiceReports.resolve(session.user.id, String(payload?.id ?? ''))
      sendJson(response, 200, { ok: true, removed })
      return
    }

    // Feature-request drafts the voice agent created, awaiting the owner's tap.
    // The panel polls this during a call and shows each as a confirm card;
    // sending still goes through POST /api/assistant/feature-request.
    if (normalizedPath === '/api/assistant/pending-feature-requests' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The assistant is owner-only' })
        return
      }
      const drafts = pendingVoiceFeatureRequests
        .list(session.user.id)
        .map((entry) => ({ id: entry.id, draft: entry.params }))
      sendJson(response, 200, { drafts })
      return
    }

    if (
      normalizedPath === '/api/assistant/pending-feature-requests/resolve' &&
      request.method === 'POST'
    ) {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The assistant is owner-only' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      const removed = pendingVoiceFeatureRequests.resolve(session.user.id, String(payload?.id ?? ''))
      sendJson(response, 200, { ok: true, removed })
      return
    }

    // Action confirm (Phase 3): runs a workspace change the assistant
    // proposed, only after the owner clicked Run on the confirmation card.
    // The model can only ever PROPOSE — execution lives here behind the
    // owner gate + CSRF + an explicit server-side tool allowlist.
    if (normalizedPath === '/api/assistant/action' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The assistant is owner-only' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const ALLOWED_ACTIONS = new Set([
        'make_template_recurring',
        'assign_client',
        'generate_tasks_now',
        'reenable_recurring_template',
      ])
      const body = await readJsonBody(request)
      const tool = String(body?.tool ?? '')
      const params = body?.params && typeof body.params === 'object' ? body.params : {}
      if (!ALLOWED_ACTIONS.has(tool)) {
        sendJson(response, 400, { error: 'Unknown action' })
        return
      }
      try {
        const data = await appDataStore.read()
        const result = await executeAssistantAction(tool, params, appDataStore, data)
        if (result.ok) {
          await appDataStore.recordActivity(session.user.id, `assistant_action:${tool}`, result.message)
          broadcastDataChanged()
        }
        sendJson(response, 200, result)
      } catch (error) {
        console.error('[assistant] action failed:', error?.message || error)
        sendJson(response, 502, { ok: false, message: 'That action could not be completed.' })
      }
      return
    }

    // Watch-and-learn insights: deterministic pattern detection over the
    // workspace (no model call — lib/usage-patterns.js), minus anything the
    // owner already dismissed. The panel fetches this when it opens.
    if (normalizedPath === '/api/assistant/insights' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The assistant is owner-only' })
        return
      }
      const data = await appDataStore.read()
      const dismissed = new Set(await appDataStore.listDismissedSuggestions(session.user.id))
      const suggestions = detectUsagePatterns(data)
        .filter((suggestion) => !dismissed.has(suggestion.key))
        .slice(0, 3)
      sendJson(response, 200, { suggestions })
      return
    }

    // Dismiss one insight permanently (per user, by stable pattern key).
    if (normalizedPath === '/api/assistant/insights/dismiss' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The assistant is owner-only' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      const key = String(payload?.key ?? '').trim()
      if (!key) {
        sendJson(response, 400, { error: 'key is required' })
        return
      }
      await appDataStore.dismissSuggestion(session.user.id, key)
      sendJson(response, 200, { ok: true })
      return
    }

    // "To 100%" setup-issue ignore list (owner-only, per-user). Reuses the
    // dismissed-suggestions store with `setup:`-prefixed keys, so ignoring a
    // setup item never collides with assistant insights.
    if (normalizedPath === '/api/setup/dismissed') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The setup checklist is owner-only' })
        return
      }
      if (request.method === 'GET') {
        const all = await appDataStore.listDismissedSuggestions(session.user.id)
        const ids = all
          .filter((key) => typeof key === 'string' && key.startsWith('setup:'))
          .map((key) => key.slice('setup:'.length))
        sendJson(response, 200, { ids })
        return
      }
      if (request.method === 'POST') {
        const contentType = String(request.headers['content-type'] || '')
        if (!contentType.toLowerCase().includes('application/json')) {
          sendJson(response, 415, { error: 'application/json required' })
          return
        }
        if (isCrossSiteOrigin(request)) {
          sendJson(response, 403, { error: 'Origin not allowed' })
          return
        }
        const payload = await readJsonBody(request)
        const issueId = String(payload?.issueId ?? '').trim()
        if (!issueId) {
          sendJson(response, 400, { error: 'issueId is required' })
          return
        }
        await appDataStore.dismissSuggestion(session.user.id, `setup:${issueId}`)
        sendJson(response, 200, { ok: true })
        return
      }
      sendJson(response, 405, { error: 'Method not allowed' })
      return
    }
    // Restore (un-ignore) one setup issue.
    const setupRestoreMatch = normalizedPath.match(/^\/api\/setup\/dismissed\/(.+)$/)
    if (setupRestoreMatch && request.method === 'DELETE') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The setup checklist is owner-only' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const issueId = decodeURIComponent(setupRestoreMatch[1])
      await appDataStore.removeDismissedSuggestion(session.user.id, `setup:${issueId}`)
      sendJson(response, 200, { ok: true })
      return
    }

    // Feature-request confirm: records + emails the draft the owner approved
    // in the UI. A separate endpoint so sending is always an explicit human
    // action — the model can only draft, never send.
    if (normalizedPath === '/api/assistant/feature-request' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The assistant is owner-only' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }

      const payload = await readJsonBody(request)
      const title = String(payload?.title ?? '')
        .trim()
        .slice(0, 120)
      const description = String(payload?.description ?? '')
        .trim()
        .slice(0, 2000)
      if (!title || !description) {
        sendJson(response, 400, { error: 'title and description are required' })
        return
      }

      const record = await appDataStore.createFeatureRequest(session.user.id, title, description)
      let emailSent = false
      try {
        emailSent = await sendFeatureRequestEmail({
          fromName: session.user.name,
          title,
          description,
        })
      } catch (error) {
        console.error('[assistant] feature-request email failed:', error?.message || error)
      }
      await appDataStore.recordActivity(session.user.id, 'feature_request_sent', title)
      sendJson(response, 200, { ok: true, id: record.id, emailSent })
      return
    }

    // Email-report confirm: emails an assistant-generated report to the firm
    // owner (OWNER_EMAIL), only after the owner approved the draft on a card.
    // Outward-facing ⇒ explicit human confirm, like feature requests.
    if (normalizedPath === '/api/assistant/email-report' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The assistant is owner-only' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const ownerEmail = process.env.OWNER_EMAIL?.trim()
      if (!ownerEmail) {
        sendJson(response, 200, {
          ok: false,
          emailSent: false,
          message: 'No owner email is configured (OWNER_EMAIL), so I can’t email it.',
        })
        return
      }
      const payload = await readJsonBody(request)
      const subject = String(payload?.subject ?? '').trim().slice(0, 150)
      const body = String(payload?.body ?? '').trim().slice(0, 8000)
      if (!subject || !body) {
        sendJson(response, 400, { error: 'subject and body are required' })
        return
      }
      let emailSent = false
      try {
        const firm = await appDataStore.getFirmSettings().catch(() => null)
        emailSent = await sendReportEmail({
          to: ownerEmail,
          firmName: firm?.firmName,
          subject,
          body,
          appBaseUrl: process.env.APP_PUBLIC_URL,
        })
      } catch (error) {
        console.error('[assistant] report email failed:', error?.message || error)
      }
      if (emailSent) {
        await appDataStore.recordActivity(session.user.id, 'assistant_report_emailed', subject)
      }
      sendJson(response, 200, {
        ok: true,
        emailSent,
        message: emailSent
          ? `Emailed to ${ownerEmail}.`
          : 'I couldn’t get that email to send — the report is still here in chat.',
      })
      return
    }

    // Voice (ElevenLabs Conversational AI): mint a short-lived signed URL so
    // the owner's browser can open a realtime voice session to our agent. The
    // API key stays server-side — the browser only ever sees the signed URL.
    if (normalizedPath === '/api/assistant/voice/signed-url' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The assistant is owner-only' })
        return
      }
      const apiKey = process.env.ELEVENLABS_API_KEY
      const agentId = process.env.ELEVENLABS_AGENT_ID
      if (!apiKey || !agentId) {
        sendJson(response, 503, { error: 'Voice is not configured yet.' })
        return
      }
      try {
        const elResp = await fetch(
          `https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(agentId)}`,
          { headers: { 'xi-api-key': apiKey } },
        )
        if (!elResp.ok) {
          const body = await elResp.text().catch(() => '')
          console.error(`[voice] signed-url ${elResp.status}: ${body}`)
          sendJson(response, 502, { error: 'Could not start a voice session right now.' })
          return
        }
        const data = await elResp.json()
        // Per-session context the agent's prompt references as {{owner_name}},
        // {{today}}, {{memory_digest}} — this is how memory follows her into
        // each new call without a tool round-trip.
        const memories = await appDataStore.listVoiceMemories(session.user.id, 50)
        sendJson(response, 200, {
          signedUrl: data.signed_url,
          dynamicVariables: {
            // First name only — the agent addresses the owner casually.
            owner_name: String(session.user.name || 'Brittany').trim().split(/\s+/)[0],
            today: todayIso(),
            memory_digest: buildMemoryDigest(memories),
            // The signed-in user's id, relayed back by each tool as caller_id
            // so the webhook parks memory/actions/reports under THIS user —
            // not just "the first owner" (the firm can have more than one).
            user_id: session.user.id,
          },
        })
      } catch (error) {
        console.error('[voice] signed-url failed:', error?.message || error)
        sendJson(response, 502, { error: 'Could not start a voice session right now.' })
      }
      return
    }

    // Voice tool webhooks (V2): ElevenLabs calls these mid-conversation when
    // the agent needs live data. No session cookie (the caller is ElevenLabs,
    // not a browser) — authenticated by a shared secret header configured on
    // each tool at provisioning time. Read-only + memory writes only.
    if (normalizedPath.startsWith('/api/voice/tools/') && request.method === 'POST') {
      const secret = process.env.VOICE_TOOL_SECRET
      const presented = String(request.headers['x-voice-secret'] || '')
      if (!secret || !safeEqual(presented, secret)) {
        sendJson(response, 401, { error: 'Unauthorized' })
        return
      }
      const toolName = normalizedPath.slice('/api/voice/tools/'.length)
      let input = {}
      try {
        input = (await readJsonBody(request)) ?? {}
      } catch {
        input = {}
      }
      try {
        // Route memory/actions/reports to the ACTUAL signed-in user (relayed
        // as caller_id from the user_id dynamic variable), not just "the first
        // owner" — the firm can have more than one owner-role account, and the
        // panel polls under the logged-in user. If caller_id is missing or not
        // a known owner we DO NOT fall back to owners[0] — that would park one
        // owner's memory/action/report card under another owner's panel. The
        // write-ish branches below already refuse cleanly when `owner` is null;
        // read-only tools don't need it. Only owner-role ids are honored.
        const members = await appDataStore.getTeamMembers()
        const owners = members.filter((member) => member.role === 'owner')
        const callerId = String(input.caller_id ?? '')
        const owner = owners.find((member) => member.id === callerId) || null
        const readTools = assistantReadTools()
        const analyticsMap = {
          client_profitability: 'get_client_profitability',
          time_summary: 'get_time_summary',
          deadlines: 'get_deadlines',
          capacity: 'get_capacity',
          // Tier 0 diagnostics — same handlers as the text assistant, so a
          // spoken "why can't Lisa log time?" gets the identical answer.
          diagnose_time_logging: 'diagnose_time_logging',
          diagnose_recurring_checklist: 'diagnose_recurring_checklist',
          recent_changes: 'recent_changes',
        }

        let result
        if (analyticsMap[toolName]) {
          result = await readTools[analyticsMap[toolName]](input)
        } else if (toolName === 'workspace_snapshot') {
          result = buildWorkspaceSnapshot(await appDataStore.read())
        } else if (toolName === 'remember_fact') {
          const fact = String(input.fact ?? '').trim()
          if (!fact) {
            sendJson(response, 400, { error: 'fact is required' })
            return
          }
          const saved = owner ? await appDataStore.addVoiceMemory(owner.id, fact, 'voice') : null
          result = saved
            ? { saved: true, fact: saved.fact }
            : { saved: false, note: 'Could not save right now.' }
        } else if (toolName === 'recall_memory') {
          const topic = String(input.topic ?? '').trim().toLowerCase()
          const memories = owner ? await appDataStore.listVoiceMemories(owner.id, 100) : []
          const matched = topic
            ? memories.filter((m) => m.fact.toLowerCase().includes(topic))
            : memories.slice(0, 25)
          result = {
            count: matched.length,
            memories: matched.map((m) => ({ fact: m.fact, noted: m.createdAt.slice(0, 10) })),
          }
        } else if (
          toolName === 'make_template_recurring' ||
          toolName === 'assign_client' ||
          toolName === 'generate_tasks_now' ||
          toolName === 'reenable_recurring_template'
        ) {
          // PROPOSE-ONLY, by design. This branch validates and parks a card
          // for the owner; it must never call executeAssistantAction. The
          // voice surface has no execute path — approval is her tap in the
          // panel, not anything the model says or hears.
          const proposal = buildActionProposal(toolName, input)
          if (!proposal) {
            result = {
              proposed: false,
              note: 'A required detail (name or frequency) was missing — ask the owner to clarify.',
            }
          } else {
            const data = await appDataStore.read()
            const check = validateAssistantAction(toolName, proposal.params, data)
            if (!check.ok) {
              result = { proposed: false, note: check.message }
            } else if (!owner) {
              result = { proposed: false, note: 'Could not find the owner account.' }
            } else {
              pendingVoiceActions.add(owner.id, proposal)
              result = {
                proposed: true,
                summary: proposal.summary,
                note:
                  'Proposal filed. A confirmation card just appeared in the assistant ' +
                  'panel; NOTHING runs unless the owner taps "Run it" there. Tell her ' +
                  'to check the card — never claim the change is done.',
              }
            }
          }
        } else if (toolName === 'build_report') {
          const built = sanitizeReport(input)
          if (!built) {
            result = { built: false, note: 'Need a title and at least one section.' }
          } else if (!owner) {
            result = { built: false, note: 'Could not find the owner account.' }
          } else {
            pendingVoiceReports.add(owner.id, { tool: 'report', label: built.title, params: built })
            result = {
              built: true,
              title: built.title,
              note:
                'Report built. It just opened in a modal in the assistant panel on ' +
                'her screen, where she can read it and save a PDF. Tell her it is ' +
                'ready — do not read the whole report aloud.',
            }
          }
        } else if (toolName === 'send_feature_request') {
          // PROPOSE-ONLY: parks a draft card the owner taps to actually send.
          const title = String(input.title ?? '').trim().slice(0, 120)
          const description = String(input.description ?? '').trim().slice(0, 2000)
          if (!title || !description) {
            result = { drafted: false, note: 'Need a short title and a description.' }
          } else if (!owner) {
            result = { drafted: false, note: 'Could not find the owner account.' }
          } else {
            pendingVoiceFeatureRequests.add(owner.id, {
              tool: 'feature_request',
              label: title,
              params: { title, description },
            })
            result = {
              drafted: true,
              note:
                'A feature-request card just appeared in the assistant panel. She ' +
                'taps "Send to Alex" to send it — do not claim it was sent until she ' +
                'has.',
            }
          }
        } else {
          sendJson(response, 404, { error: `Unknown tool: ${toolName}` })
          return
        }
        sendJson(response, 200, result)
      } catch (error) {
        console.error(`[voice] tool ${toolName} failed:`, error?.message || error)
        sendJson(response, 500, { error: 'Tool failed' })
      }
      return
    }

    // Post-call webhook (V2): ElevenLabs delivers the transcript + summary
    // after each call. HMAC-verified against ELEVENLABS_WEBHOOK_SECRET (set
    // when the webhook is created in the ElevenLabs dashboard); 503 until
    // configured so misconfiguration is loud, not silent.
    if (normalizedPath === '/api/voice/post-call' && request.method === 'POST') {
      const secret = process.env.ELEVENLABS_WEBHOOK_SECRET
      if (!secret) {
        sendJson(response, 503, { error: 'Post-call webhook not configured' })
        return
      }
      const rawBody = await readRawBody(request)
      const signature = String(request.headers['elevenlabs-signature'] || '')
      if (!verifyElevenLabsSignature(rawBody, signature, secret)) {
        sendJson(response, 401, { error: 'Invalid signature' })
        return
      }
      try {
        const payload = JSON.parse(rawBody)
        if (payload?.type === 'post_call_transcription') {
          const turns = (payload.data?.transcript ?? []).map((turn) => ({
            role: turn?.role === 'user' ? 'user' : 'agent',
            message: turn?.message ?? '',
          }))
          await appDataStore.saveVoiceTranscript({
            conversationId: payload.data?.conversation_id || payload.conversation_id || 'unknown',
            summary: payload.data?.analysis?.transcript_summary || '',
            transcript: turns,
          })
        }
        sendJson(response, 200, { ok: true })
      } catch (error) {
        console.error('[voice] post-call failed:', error?.message || error)
        sendJson(response, 500, { error: 'Post-call processing failed' })
      }
      return
    }

    // Server-Sent Events stream: the client subscribes here and refetches the
    // workspace whenever a "data-changed" ping arrives (see broadcastDataChanged).
    if (normalizedPath === '/api/events' && request.method === 'GET') {
      const cookies = parseCookies(request.headers.cookie)
      const session = await appDataStore.getUserSession(cookies[sessionCookieName])
      if (!session) {
        sendJson(response, 401, { error: 'Not authenticated' })
        return
      }
      response.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        // Disable proxy buffering (nginx/Railway) so events flush immediately.
        'X-Accel-Buffering': 'no',
      })
      response.write('retry: 5000\n\n')
      sseClients.add(response)
      // Heartbeat keeps the connection alive through idle proxy timeouts.
      const heartbeat = setInterval(() => {
        try {
          response.write(': ping\n\n')
        } catch {
          clearInterval(heartbeat)
          sseHeartbeats.delete(response)
          sseClients.delete(response)
        }
      }, 25000)
      sseHeartbeats.set(response, heartbeat)
      request.on('close', () => {
        clearInterval(heartbeat)
        sseHeartbeats.delete(response)
        sseClients.delete(response)
      })
      return
    }

    // Email-gated sign-in: request a link. ALWAYS returns the same generic
    // ok response so the endpoint can't be used to enumerate registered
    // emails or distinguish staff vs owner addresses.
    if (normalizedPath === '/api/auth/request-link' && request.method === 'POST') {
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }

      // CSRF guard: block cross-site POSTs, but let any genuine same-origin
      // sign-in through regardless of how APP_PUBLIC_URL is configured.
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }

      const genericOk = {
        ok: true,
        message: "If that email is registered, we've sent a sign-in link.",
      }

      let payload
      try {
        payload = await readJsonBody(request)
      } catch {
        // Invalid JSON: still return the generic ok to avoid leaking shape
        // information. Don't burn a rate-limit slot for malformed payloads.
        sendJson(response, 200, genericOk)
        return
      }
      const email = typeof payload?.email === 'string' ? payload.email.trim().toLowerCase() : ''

      // Rate limit per email regardless of validity (silent — same response).
      if (email && isRateLimited(email)) {
        sendJson(response, 200, genericOk)
        return
      }

      if (email) {
        try {
          const user = await appDataStore.findUserByEmail(email)
          // Unified sign-in: the role is already on the user row, so the
          // request-link endpoint no longer cares which URL the form came
          // from. Anyone with a real account gets a link; everyone else
          // gets the same silent "ok" so the response doesn't leak
          // whether the address exists.
          if (user) {
            const ip = getClientIp(request)
            const { token } = await appDataStore.createLoginToken(user.id, ip)
            const baseUrl = getPublicAppUrl(request)
            const signInUrl = `${baseUrl}/verify/${encodeURIComponent(token)}`
            const firmSettings = await appDataStore.getFirmSettings()
            // Activity log (only when email is real & role-matched, to keep
            // the audit log free of injection noise).
            await appDataStore.recordActivity(user.id, 'login_link_requested', email)
            // Best-effort send. Failures are logged inside notify.js and
            // never surfaced (same response either way).
            await sendLoginLinkEmail({
              to: user.email,
              firmName: firmSettings?.name,
              signInUrl,
            })
          }
        } catch (error) {
          console.error('[auth] request-link error:', error?.message || error)
        }
      }

      sendJson(response, 200, genericOk)
      return
    }

    // One-click handoff INTO the desktop shell. The shell keeps its own
    // cookie jar, so a signed-in browser cannot share its session — instead a
    // signed-in user mints a fresh single-use login token here, and the
    // browser opens pbjsa://verify/<token>, which Windows routes to the
    // installed app. (The email's own pbjsa:// button died in web mail —
    // Gmail strips non-http schemes — which is why the handoff lives in the
    // signed-in app, where a real user click may launch the protocol.) The
    // token goes through the normal /verify flow, TOTP challenge included.
    if (normalizedPath === '/api/auth/desktop-handoff' && request.method === 'POST') {
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const session = await requireSession(request, response)
      if (!session) return
      try {
        const ip = getClientIp(request)
        const { token } = await appDataStore.createLoginToken(session.user.id, ip)
        await appDataStore.recordActivity(
          session.user.id,
          'desktop_handoff_requested',
          session.user.email || '',
        )
        sendJson(response, 200, { url: `pbjsa://verify/${encodeURIComponent(token)}` })
      } catch (error) {
        console.error('[auth] desktop-handoff error:', error?.message || error)
        sendJson(response, 502, { error: 'Could not prepare the desktop sign-in.' })
      }
      return
    }

    // Password sign-in — the bulletproof path that doesn't depend on email
    // delivery (Resend down, address typo, rate-limited, etc.). Mirrors the
    // /verify/:token TOTP branching so a 2FA-enabled user still gets the
    // challenge, and an owner without 2FA still hits the forced-setup flow.
    // Returns JSON with a `next` directive (the React sign-in form acts on
    // it) plus the appropriate Set-Cookie header.
    if (normalizedPath === '/api/auth/sign-in-with-password' && request.method === 'POST') {
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }

      // Origin guard mirrors /api/auth/request-link.
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }

      let payload
      try {
        payload = await readJsonBody(request)
      } catch {
        sendJson(response, 400, { error: 'Invalid request body' })
        return
      }
      const email = typeof payload?.email === 'string' ? payload.email.trim().toLowerCase() : ''
      const password = typeof payload?.password === 'string' ? payload.password : ''
      if (!email || !password) {
        sendJson(response, 400, { error: 'Email and password are required' })
        return
      }

      // Share the request-link rate limiter so a bad actor can't bypass the
      // 3-attempts-per-5-min window by mixing the two endpoints.
      if (isRateLimited(email)) {
        sendJson(response, 429, {
          error: 'Too many attempts. Wait a few minutes and try again.',
        })
        return
      }

      const ip = getClientIp(request)
      const ua = getUserAgent(request)
      const session = await appDataStore.signInWithPassword(email, password, ua, ip)
      if (!session) {
        // Common error so we don't leak whether the email exists.
        sendJson(response, 401, { error: 'Invalid email or password' })
        return
      }

      // Same TOTP gate as /verify/:token: 2FA-enabled users challenge first,
      // owners without 2FA are routed to forced setup, everyone else gets a
      // full session immediately.
      const totpState = await appDataStore.getUserTotpState(session.user.id)
      const isOwner = totpState?.role === 'owner'
      if (totpState?.totpEnabled) {
        // Discard the session we just created — TOTP challenge requires the
        // user to clear 2FA before a full session is issued. We re-issue
        // the pending cookie below; the unused session row will expire on
        // its own and isn't a security concern (cookie was never sent).
        await appDataStore.revokeUserSession(session.sessionId)
        const pending = await appDataStore.createPendingTwoFactor(session.user.id, false)
        await appDataStore.recordActivity(session.user.id, 'login_via_password', '')
        appendSetCookie(response, buildPendingTwoFactorCookie(pending.token))
        sendJson(response, 200, { next: 'two-factor' })
        return
      }
      if (isOwner && !totpState?.totpEnabled) {
        await appDataStore.revokeUserSession(session.sessionId)
        const pending = await appDataStore.createPendingTwoFactor(session.user.id, true)
        await appDataStore.recordActivity(session.user.id, 'login_via_password', '')
        appendSetCookie(response, buildPendingTwoFactorCookie(pending.token))
        sendJson(response, 200, { next: 'two-factor-setup' })
        return
      }

      await appDataStore.recordActivity(session.user.id, 'login_via_password', '')
      appendSetCookie(response, buildSessionCookie(session.sessionId))
      sendJson(response, 200, { next: 'home' })
      return
    }

    // Set or change the caller's own password. The session cookie IS the
    // authorization — anyone who can sign in (magic-link or password) gets
    // to set their own password. Matches the standard "password reset via
    // email" pattern other apps use: prove you can read the inbox, then set
    // a new credential. No current-password check, so a user who signed in
    // via magic link can establish their first password without already
    // knowing one. Minimum 8 chars.
    if (normalizedPath === '/api/auth/change-password' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      let payload
      try {
        payload = await readJsonBody(request)
      } catch {
        sendJson(response, 400, { error: 'Invalid request body' })
        return
      }
      const newPassword = typeof payload?.newPassword === 'string' ? payload.newPassword : ''
      if (newPassword.length < 8) {
        sendJson(response, 400, { error: 'Password must be at least 8 characters' })
        return
      }
      // SECURITY (M4): forward the supplied current password. The store gates
      // on it — required once the user has set their own password, ignored on
      // a first-time set (magic-link user who's still on the random default).
      const currentPassword =
        typeof payload?.currentPassword === 'string' ? payload.currentPassword : ''
      const result = await appDataStore.setUserPassword(
        session.user.id,
        newPassword,
        currentPassword,
      )
      if (!result.ok) {
        sendJson(response, result.status ?? 500, {
          error: result.error ?? 'Could not update password',
        })
        return
      }
      await appDataStore.recordActivity(session.user.id, 'password_changed', '')
      sendJson(response, 200, { ok: true })
      return
    }

    // Email-gated sign-in. SECURITY (H6): split into GET (click-to-consume
    // interstitial, does NOT consume) and POST (consumes + signs in). An email
    // scanner's GET prefetch would otherwise burn the one-time link or
    // auto-sign-in; requiring a real button click (POST) prevents that.
    const verifyMatch = normalizedPath.match(/^\/verify\/([^/]+)$/)
    if (verifyMatch && request.method === 'GET') {
      // Do NOT consume. Render a minimal confirm-sign-in page whose single
      // button POSTs the token back. The token is validated/consumed only on
      // that POST below.
      const token = decodeURIComponent(verifyMatch[1])
      response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        // Defense-in-depth: keep this page out of any framing context.
        'X-Frame-Options': 'DENY',
      })
      response.end(renderVerifyConfirmPage(token))
      return
    }

    // POST /verify/:token — the real consume + sign-in. This is EXACTLY what
    // the old GET handler did (every branch, including the TOTP ones); only
    // the HTTP method changed.
    if (verifyMatch && request.method === 'POST') {
      const token = decodeURIComponent(verifyMatch[1])
      const consumed = await appDataStore.consumeLoginToken(token)
      if (!consumed) {
        response.writeHead(401, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache',
        })
        response.end(renderVerifyErrorPage())
        return
      }

      // TOTP gate: between consuming the email link and issuing the full
      // session, branch on whether the user has 2FA configured / required.
      //   - 2FA enabled  -> /two-factor (challenge for code)
      //   - 2FA disabled, owner role -> /two-factor/setup (forced setup)
      //   - 2FA disabled, non-owner -> issue full session as today
      const totpState = await appDataStore.getUserTotpState(consumed.userId)
      const isOwner = totpState?.role === 'owner'
      if (totpState?.totpEnabled) {
        const pending = await appDataStore.createPendingTwoFactor(consumed.userId, false)
        await appDataStore.recordActivity(consumed.userId, 'login_via_email_link', '')
        response.writeHead(302, {
          'Set-Cookie': buildPendingTwoFactorCookie(pending.token),
          Location: '/two-factor',
          'Cache-Control': 'no-cache',
        })
        response.end()
        return
      }
      if (isOwner) {
        // Owner without 2FA configured — force setup before issuing session.
        const pending = await appDataStore.createPendingTwoFactor(consumed.userId, true)
        await appDataStore.recordActivity(consumed.userId, 'login_via_email_link', '')
        response.writeHead(302, {
          'Set-Cookie': buildPendingTwoFactorCookie(pending.token),
          Location: '/two-factor/setup',
          'Cache-Control': 'no-cache',
        })
        response.end()
        return
      }

      const ip = getClientIp(request)
      const ua = getUserAgent(request)
      const session = await appDataStore.createUserSession(consumed.userId, ua, ip)
      if (!session) {
        response.writeHead(401, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache',
        })
        response.end(renderVerifyErrorPage())
        return
      }

      await appDataStore.recordActivity(consumed.userId, 'login_via_email_link', '')
      response.writeHead(302, {
        'Set-Cookie': buildSessionCookie(session.sessionId),
        Location: '/',
        'Cache-Control': 'no-cache',
      })
      response.end()
      return
    }

    // ---- /esign-logo/<hash>.png - the firm logo as PNG for eSignatures.io (public) ----
    // lib/esign-logo.js. eSignatures.io fetches custom_branding.logo_url with no session, so this is
    // PUBLIC on purpose: the firm logo is on every invoice a client gets. The hash is the stored logo's
    // content hash, compared FIRST (a mismatch is 404 before anything is decoded or converted), answered
    // only while it is the CURRENT logo (nothing to enumerate; a replaced logo's address is 404). Same bytes
    // forever for one address, so cached a year. The answer is lib/esign-logo.js esignLogoResponse's.
    // Above the SPA fallback.
    const esignLogoMatch = normalizedPath.match(ESIGN_LOGO_PATH)
    if (esignLogoMatch && (request.method === 'GET' || request.method === 'HEAD')) {
      const answer = await esignLogoResponse({
        hash: esignLogoMatch[1],
        method: request.method,
        firmSettings: await appDataStore.getFirmSettings().catch(() => null),
      })
      response.writeHead(answer.status, answer.headers)
      response.end(answer.body)
      return
    }

    // ---- /signed-thank-you - where SignWell sends a signer when they finish (public) ----
    // featreq-56d39567. A fixed address that says only "thank you": nothing in the URL,
    // nothing stored behind it. Above the SPA fallback, which would answer it with the app.
    if (normalizedPath === '/signed-thank-you' && (request.method === 'GET' || request.method === 'HEAD')) {
      sendQuestionnairePage(
        response,
        renderQuestionnaireStatusPage({
          heading: 'Thank you - your engagement letter is signed',
          body: 'We have your signature and will be in touch soon. You can close this page.',
        }),
      )
      return
    }

    // ---- /questionnaire/:token — the prospect's questionnaire (public) -------
    //
    // featreq-8f139178. A link a prospect fills in alone, from an email, with no
    // account: the 32-byte token IS the authorization, so everything here says as
    // little as it can. PUBLIC on purpose - no `requireSession` - and above the
    // SPA fallback, which would otherwise answer a questionnaire link with 200 and
    // the app shell.
    //
    //  - Two steps on the one link (Brittany, 2026-10-10): step 1 is about them,
    //    the services they want and their software; step 2 asks only the counts
    //    those services need. A step-1 POST is KEPT on the record (never the
    //    submission) and answers with step 2; a GET lands on step 2 once step 1 is
    //    kept, and `?step=1` (step 2's Back link) re-fills step 1 from it.
    //  - GET/HEAD show the form: the questions, and only the prospect's own kept
    //    step 1 - nothing else stored about anyone.
    //  - The step-2 POST takes the answers ONCE, then 303s to a thank-you page so a
    //    refresh cannot post twice. The one-submission rule itself is a conditional
    //    write in the store; the limits here only keep it from being walked or
    //    hammered (a step-1 POST counts like any other).
    //  - An unknown token and a malformed one get the same page, shape-checked
    //    before the database is ever asked.
    //  - EVERYTHING is a page: the global handler's catch answers JSON, which a
    //    prospect must never be shown.
    const questionnaireMatch = normalizedPath.match(/^\/questionnaire\/([^/]+)$/)
    if (questionnaireMatch) {
      const linkToken = questionnaireMatch[1]
      const isRead = request.method === 'GET' || request.method === 'HEAD'
      const isPost = request.method === 'POST'

      // The thank-you page is the one fixed address: nothing in the URL, nothing
      // stored behind it, so a prospect's history or a proxy log learns nothing.
      if (linkToken === 'thanks' && isRead) {
        sendQuestionnairePage(response, renderQuestionnaireThanksPage())
        return
      }
      if (!isRead && !isPost) {
        sendQuestionnairePage(
          response,
          renderQuestionnaireStatusPage({
            heading: 'This link only opens a questionnaire',
            body: 'Open it in a browser to answer the questions.',
          }),
          405,
          { Allow: 'GET, HEAD, POST' },
        )
        return
      }

      // Shape first, so a scanner walking the path space never reaches the
      // database. 32 base64url bytes is 43 characters; the range is loose enough
      // to survive a change of token length later.
      if (!/^[A-Za-z0-9_-]{20,64}$/.test(linkToken)) {
        sendQuestionnairePage(response, renderQuestionnaireNotFoundPage(), 404)
        return
      }

      try {
        const tooMany = () =>
          sendQuestionnairePage(
            response,
            renderQuestionnaireStatusPage({
              heading: 'Too many attempts',
              body: 'Please wait a few minutes and try the link again.',
            }),
            429,
            { 'Retry-After': '300' },
          )
        // Two limits: 30 opens per source address in five minutes, so nobody can
        // walk the token space, and 10 posts per token (a two-step run is 2; a
        // refusal, Back and a resend reach 5), so one link cannot be used to
        // hammer the store.
        if (isRateLimited(`ip:${getClientIp(request)}`, { max: 30, bucket: questionnaireAttempts })) {
          tooMany()
          return
        }

        const record = await appDataStore.findProposalQuestionnaireByToken(linkToken)
        if (!record || record.mode !== 'link') {
          sendQuestionnairePage(response, renderQuestionnaireNotFoundPage(), 404)
          return
        }
        const closedPage = () =>
          record.status === 'submitted'
            ? sendQuestionnairePage(response, renderQuestionnaireAlreadyPage(), 200)
            : sendQuestionnairePage(response, renderQuestionnaireClosedPage(), 410)

        if (isRead) {
          if (record.status !== 'open' || record.expired) {
            closedPage()
            return
          }
          // Step 1 kept: step 2, unless Back asked for step 1 (re-filled from it).
          if (
            Object.keys(record.partialAnswers).length > 0 &&
            requestUrl.searchParams.get('step') !== '1'
          ) {
            sendQuestionnairePage(
              response,
              renderQuestionnairePage({
                questionnaire: record.questions,
                step: 2,
                saved: record.partialAnswers,
              }),
            )
            return
          }
          sendQuestionnairePage(
            response,
            renderQuestionnairePage({
              questionnaire: record.questions,
              values: formValuesFromAnswers(record.partialAnswers),
            }),
          )
          return
        }

        // ---- POST ----
        if (isRateLimited(`token:${linkToken}`, { max: 10, bucket: questionnaireAttempts })) {
          tooMany()
          return
        }
        if (isCrossSiteOrigin(request)) {
          sendQuestionnairePage(
            response,
            renderQuestionnaireStatusPage({
              heading: 'This form could not be sent from here',
              body: 'Please open the link from your email and send the form from that page.',
            }),
            403,
          )
          return
        }
        if (
          !String(request.headers['content-type'] || '')
            .toLowerCase()
            .includes('application/x-www-form-urlencoded')
        ) {
          sendQuestionnairePage(response, renderQuestionnaireNotFoundPage(), 415)
          return
        }
        let formBody
        try {
          formBody = await readRawBody(request, MAX_FORM_BODY_BYTES)
        } catch (error) {
          if (error?.statusCode === 413) {
            sendQuestionnairePage(
              response,
              renderQuestionnaireStatusPage({
                heading: 'That is more than we can take',
                body: 'Please shorten your answers and send the form again.',
              }),
              413,
            )
            return
          }
          throw error
        }
        if (record.status !== 'open' || record.expired) {
          closedPage()
          return
        }

        const values = readQuestionnaireForm(formBody, record.questions)

        if (postedQuestionnaireStep(formBody) === 1) {
          // ---- POST step 1: KEPT, not sent - the one submission is still to come.
          let kept
          try {
            kept = await appDataStore.saveProposalQuestionnairePartial(
              { token: linkToken },
              answersFromFormValues(values),
            )
          } catch (error) {
            if (!(error instanceof ProposalQuestionnaireError)) throw error
            if (error.reason === 'invalid') {
              // Their own input, put back, with what is missing. Nothing kept.
              sendQuestionnairePage(
                response,
                renderQuestionnairePage({
                  questionnaire: record.questions,
                  errors: error.problems.length > 0 ? error.problems : [error.message],
                  values,
                }),
                400,
              )
              return
            }
            if (error.reason === 'submitted') {
              sendQuestionnairePage(response, renderQuestionnaireAlreadyPage(), 409)
              return
            }
            if (error.reason === 'missing') {
              sendQuestionnairePage(response, renderQuestionnaireNotFoundPage(), 404)
              return
            }
            sendQuestionnairePage(response, renderQuestionnaireClosedPage(), 410)
            return
          }
          sendQuestionnairePage(
            response,
            renderQuestionnairePage({
              questionnaire: kept.questions,
              step: 2,
              saved: kept.partialAnswers,
            }),
          )
          return
        }

        // ---- POST step 2: the one submission. Step 1 as kept, with step 2 on top
        // (a one-page form opened before the steps carries everything itself).
        const sent = { ...formValuesFromAnswers(record.partialAnswers), ...values }
        let submitted
        try {
          submitted = await appDataStore.submitProposalQuestionnaire(
            { token: linkToken },
            answersFromFormValues(sent),
          )
        } catch (error) {
          if (!(error instanceof ProposalQuestionnaireError)) throw error
          if (error.reason === 'invalid') {
            // Their own input, put back with what is missing, on the step where
            // it is: step 1, unless all of step 1 is there and what is missing
            // is one of her required follow-ups on step 2. Nothing stored.
            const refusedStep =
              Object.keys(record.partialAnswers).length > 0
                ? questionnaireRefusalStep(record.questions, sent)
                : 1
            sendQuestionnairePage(
              response,
              renderQuestionnairePage({
                questionnaire: record.questions,
                errors: error.problems.length > 0 ? error.problems : [error.message],
                values: sent,
                step: refusedStep,
                saved: record.partialAnswers,
              }),
              400,
            )
            return
          }
          if (error.reason === 'submitted') {
            sendQuestionnairePage(response, renderQuestionnaireAlreadyPage(), 409)
            return
          }
          if (error.reason === 'missing') {
            sendQuestionnairePage(response, renderQuestionnaireNotFoundPage(), 404)
            return
          }
          sendQuestionnairePage(response, renderQuestionnaireClosedPage(), 410)
          return
        }

        // The answers are in, so the prospect is thanked NOW: the draft and the
        // owner emails are best-effort and slow (an email per owner), and nothing
        // after this may turn a stored submission into an error page or make them
        // wait on it.
        response.writeHead(303, {
          Location: '/questionnaire/thanks',
          ...QUESTIONNAIRE_RESPONSE_HEADERS,
        })
        response.end()
        try {
          await finishQuestionnaireSubmission(request, submitted)
        } catch (error) {
          console.error('[questionnaire] after-submit work failed:', submitted.id, error)
        }
        return
      } catch (error) {
        console.error('[questionnaire] public route failed:', error)
        sendQuestionnairePage(
          response,
          renderQuestionnaireStatusPage({
            heading: 'Something went wrong',
            body: 'Please try the link again in a few minutes.',
          }),
          500,
        )
        return
      }
    }

    // ---- /autopay/:token - the client's autopay page ------------------------
    //
    // PUBLIC on purpose, on exactly the terms /pay/:token is: the client has no
    // account here and the 32-byte token IS the authorization, so every page says
    // as little as it can. A GET opens the setup page (a fresh Stripe setup
    // Checkout each time, hosted URLs die in about a day); a HEAD is NOT an open
    // and mints nothing. /autopay/:token/withdraw is a confirm page on GET and
    // only the POST acts, so a mail scanner opening the link cannot turn anyone's
    // autopay off.
    const autopayLinkMatch = normalizedPath.match(/^\/autopay\/([^/]+)(\/withdraw)?$/)
    if (autopayLinkMatch) {
      const autopayToken = autopayLinkMatch[1]
      const isWithdrawPath = Boolean(autopayLinkMatch[2])
      const allowedMethods = isWithdrawPath ? ['GET', 'HEAD', 'POST'] : ['GET', 'HEAD']
      if (!allowedMethods.includes(request.method)) {
        sendPayPage(
          response,
          renderPayStatusPage({
            heading: 'This link only opens a page',
            body: 'Open it in a browser to manage automatic payments.',
          }),
          405,
          { Allow: allowedMethods.join(', ') },
        )
        return
      }
      try {
        // Shape first, so a scanner walking the path space never reaches the database.
        if (!/^[A-Za-z0-9_-]{20,64}$/.test(autopayToken)) {
          sendPayPage(response, renderPayNotFoundPage(), 404)
          return
        }
        const autopayBusy = () =>
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: 'Too many attempts',
              body: 'Please wait a few minutes and try the link again.',
            }),
            429,
          )
        if (isRateLimited(`apip:${getClientIp(request)}`, { max: 30, bucket: payLinkAttempts })) {
          autopayBusy()
          return
        }
        const autopayRow = await appDataStore.findClientAutopayByToken(autopayToken)
        if (!autopayRow) {
          sendPayPage(response, renderPayNotFoundPage(), 404)
          return
        }
        // A HEAD IS NOT AN OPEN: everything below mints a Stripe customer or
        // session, or changes the enrollment.
        if (request.method === 'HEAD') {
          sendPayPage(response, '', 200)
          return
        }
        if (isRateLimited(`aptoken:${autopayToken}`, { max: 10, bucket: payLinkAttempts })) {
          autopayBusy()
          return
        }
        const autopayPageClient = await appDataStore.getClientById(autopayRow.clientId)
        if (!autopayPageClient) {
          sendPayPage(response, renderPayNotFoundPage(), 404)
          return
        }
        const autopayPagePath = `/autopay/${autopayToken}`

        if (isWithdrawPath) {
          if (request.method === 'GET') {
            sendPayPage(response, renderAutopayWithdrawPage({ token: autopayToken }))
            return
          }
          const withdrawn = await turnOffAutopay({
            store: appDataStore,
            stripe: stripeClient(),
            clientId: autopayRow.clientId,
            by: 'client',
          })
          if (withdrawn.changed) {
            await notifyOwnersAboutAutopay(request, 'autopay_withdrawn', {
              clientId: autopayRow.clientId,
              message: `${autopayPageClient.name} turned off automatic payments. Their invoices will go out with a payment link again.`,
            })
          }
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: 'Automatic payments are turned off',
              body: 'We will no longer charge a saved payment method. Each invoice will come with a link to pay it yourself.',
            }),
          )
          return
        }

        if (autopayRow.status === 'enrolled') {
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: 'Automatic payments are on',
              body: `Your invoices are paid automatically from your ${autopayMethodWords(autopayRow)}. There is nothing more for you to do.`,
              action: { href: `${autopayPagePath}/withdraw`, label: 'Turn off automatic payments' },
            }),
          )
          return
        }
        if (autopayRow.status !== 'invited' && autopayRow.status !== 'pending_verification') {
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: 'Automatic payments are off',
              body: 'To set them up again, contact us at billing@pbjsa.com.',
            }),
          )
          return
        }

        // Invited, or verifying a bank: the client may (re)open the setup page.
        if (requestUrl.searchParams.get('done') === '1') {
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: 'Thank you',
              body: 'Your payment method is being confirmed. There is nothing more for you to do. A bank that verifies with two small deposits can take a day or two.',
            }),
          )
          return
        }
        if (requestUrl.searchParams.get('cancelled') === '1') {
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: 'Nothing was saved',
              body: 'You can start again whenever you are ready.',
              action: { href: autopayPagePath, label: 'Set up automatic payments' },
            }),
          )
          return
        }
        if (!isStripeConfigured()) {
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: 'Setup is unavailable right now',
              body: 'Please contact us at billing@pbjsa.com.',
            }),
            503,
          )
          return
        }
        const autopaySetupFailed = () =>
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: 'We could not open the setup page',
              body: 'Please try again in a few minutes, or contact us at billing@pbjsa.com.',
            }),
            502,
          )
        let autopayCustomerId
        try {
          autopayCustomerId = await ensureStripeCustomer({
            client: autopayPageClient,
            store: appDataStore,
          })
        } catch (error) {
          console.error('[autopay] setup page customer failed:', error?.message || error)
          autopaySetupFailed()
          return
        }
        const autopayFirm = await appDataStore.getFirmSettings().catch(() => null)
        const setupResult = await createAutopaySetupSession({
          stripe: stripeClient(),
          client: autopayPageClient,
          customerId: autopayCustomerId,
          appUrl: getPublicAppUrl(request),
          token: autopayToken,
          firmName: autopayFirm?.name || undefined,
        })
        if (!setupResult.ok) {
          console.error('[autopay] setup session failed:', setupResult.reason)
          autopaySetupFailed()
          return
        }
        response.writeHead(302, { Location: setupResult.session.url, ...PAY_RESPONSE_HEADERS })
        response.end()
        return
      } catch (error) {
        console.error('[autopay] page failed:', error?.message || error)
        sendPayPage(
          response,
          renderPayStatusPage({
            heading: 'We could not open that page',
            body: 'Please try again in a few minutes, or contact us at billing@pbjsa.com.',
          }),
          502,
        )
        return
      }
    }

    // ---- GET /pay/:token — the durable payment link ------------------------
    //
    // WHY IT EXISTS. A Stripe Checkout URL expires in about a day, so the Pay
    // button in an invoice email was dead to anyone who opened the email later
    // in the week — and the client has no way to tell that from "the bill is
    // wrong". This route is a permanent address for the invoice: it mints a
    // FRESH Checkout session on every open and redirects to it, so one link
    // keeps working until the invoice is paid or withdrawn.
    //
    // PUBLIC on purpose — no `requireSession`. The payer is the client, who has
    // no account here; the 32-byte token IS the authorization. Which is why
    // every page below says as little as it possibly can.
    //
    // It sits HERE, above the `/api/` 404 and above the SPA fallback, because
    // the fallback would otherwise answer a pay link with 200 and the app
    // shell — a client staring at a sign-in screen with no idea why.
    const payLinkMatch = normalizedPath.match(/^\/pay\/([^/]+)(\/card)?$/)
    if (payLinkMatch && request.method !== 'GET' && request.method !== 'HEAD') {
      // A matched pay path that is not a read. Answering 405 here rather than
      // falling through keeps a POST to a pay link off the SPA fallback, which
      // would hand a client the app shell.
      sendPayPage(
        response,
        renderPayStatusPage({
          heading: 'This link only opens a payment page',
          body: 'Open it in a browser to pay the invoice.',
        }),
        405,
        { Allow: 'GET, HEAD' },
      )
      return
    }
    if (payLinkMatch && (request.method === 'GET' || request.method === 'HEAD')) {
      const payToken = payLinkMatch[1]
      const wantsCard = Boolean(payLinkMatch[2])
      // The client-facing path this request is on, reused by the return-trip
      // link and by the card return URL Stripe is given below.
      const payPath = `/pay/${payToken}${wantsCard ? '/card' : ''}`

      // Shape first, so a scanner walking the path space never reaches the
      // database. 32 base64url bytes is 43 characters; the range is loose
      // enough to survive a change of token length later.
      if (!/^[A-Za-z0-9_-]{20,64}$/.test(payToken)) {
        sendPayPage(response, renderPayNotFoundPage(), 404)
        return
      }

      // EVERYTHING BELOW IS A PAGE. The global handler's catch answers JSON,
      // which is the one thing a client must never be shown here — so this
      // route keeps its own, and an unexpected throw reads like the Stripe
      // failures do.
      try {

        const tooManyPage = () =>
          renderPayStatusPage({
            heading: 'Too many attempts',
            body: 'Please wait a few minutes and try the link again.',
          })

        // Two limits, both on this bucket: one per source address, so nobody can
        // walk the token space, and a tighter one per token below, so a single
        // link cannot be used to mint Stripe sessions in bulk.
        if (isRateLimited(`ip:${getClientIp(request)}`, { max: 30, bucket: payLinkAttempts })) {
          sendPayPage(response, tooManyPage(), 429)
          return
        }

        const payInvoice = await appDataStore.findInvoiceByPayToken(payToken)
        if (!payInvoice) {
          sendPayPage(response, renderPayNotFoundPage(), 404)
          return
        }

        // An invoice gets its number when it is generated, but a link can be
        // minted before that. "Invoice  was withdrawn" is a sentence with a
        // hole in it; the id is at least something she can look up.
        const payNumber = payInvoice.number ?? payInvoice.id
        if (payInvoice.status === 'void') {
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: 'This invoice was canceled',
              body: `Invoice ${payNumber} was withdrawn and is not owed. If you were expecting a bill, contact us at billing@pbjsa.com.`,
            }),
          )
          return
        }
        if (payInvoice.status === 'processing') {
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: 'A payment is already in progress',
              body: `We have your bank payment for invoice ${payNumber}. Bank transfers take about 4 business days to clear. Nothing more is needed from you.`,
            }),
          )
          return
        }
        if (payInvoice.status === 'paid') {
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: 'Paid, thank you',
              body: `Invoice ${payNumber} was paid in full. Nothing is owed.`,
            }),
          )
          return
        }
        // Draft, reviewed, and anything a later migration adds: FAIL CLOSED. Only
        // an invoice that has actually gone to the client is payable, and being
        // told "not sent yet" about a status nobody has thought about yet is far
        // better than a payment page for a bill that was never issued.
        if (payInvoice.status !== 'sent' && payInvoice.status !== 'overdue') {
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: 'This invoice has not been sent yet',
              body: 'It is still being prepared. You will get an email when it is ready to pay.',
            }),
          )
          return
        }

        // An invoice autopay is charging, or has charged, takes no payment here: a
        // pay link opened now could collect the same invoice a second time. A
        // FAILED attempt does not count - the owner re-sends and this works again.
        if (
          hasActiveAutopayAttempt(await appDataStore.listAutopayAttempts({ invoiceId: payInvoice.id }))
        ) {
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: 'A payment is already on its way',
              body: `Invoice ${payNumber} is being paid automatically from your saved payment method. Nothing more is needed from you.`,
            }),
          )
          return
        }

        // THE RETURN TRIP. Stripe sends the payer back here with a marker on the
        // query, and without these two branches the return walks straight into a
        // NEW Checkout session: a client who has just paid is asked to pay again,
        // and one who pressed "back to merchant" is bounced into the page they
        // just left. The status branches above handle it once the webhook has
        // landed — these handle the seconds before it does.
        if (requestUrl.searchParams.get('paid') === '1') {
          sendPayPage(
            response,
            renderPayStatusPage({
              // Careful with the tense: this page is reached by ANYONE who
              // arrives carrying `?paid=1`. The marker is on Stripe's success
              // URL, not proof that money moved — the invoice is still `sent`
              // here because the webhook has not landed. Asserting payment
              // would be a receipt we cannot back up; the status branches
              // above are what eventually say it.
              heading: 'Thank you',
              body: `If you just finished checkout, we have your payment and are confirming it with the bank. This page will show Paid once it clears — invoice ${payNumber}, and bank transfers take about 4 business days.`,
            }),
          )
          return
        }
        if (requestUrl.searchParams.get('cancelled') === '1') {
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: 'Nothing was charged',
              body: `Invoice ${payNumber} has not been paid. You can start again whenever you are ready.`,
              // Back to this same link with the marker dropped, which is what
              // opens a fresh payment page.
              action: { href: payPath, label: 'Pay invoice' },
            }),
          )
          return
        }

        if (!(Number(payInvoice.total) > 0)) {
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: 'Nothing is owed',
              body: `There is no balance on invoice ${payNumber}.`,
            }),
          )
          return
        }

        if (!isStripeConfigured()) {
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: 'Online payment is unavailable right now',
              body: 'Please contact us at billing@pbjsa.com and we will take payment another way.',
            }),
            503,
          )
          return
        }

        // A HEAD IS NOT AN OPEN. Every branch above is a page and answers one
        // (Node drops the body itself); everything below MINTS — a Stripe
        // session, a Stripe customer, a row in the invoice's log. A link
        // checker, a mail scanner or a preview fetch would otherwise create a
        // live Checkout session, retire the one the client is holding, and
        // leave a "Payment link opened" line saying somebody read the invoice.
        if (request.method === 'HEAD') {
          sendPayPage(response, '', 200)
          return
        }

        // ONE ROW, not the whole workspace. This used to assemble every table
        // in the app, mapped and stitched, to find a single client on a public
        // page that anyone holding the link can reload.
        const payClient = await appDataStore.getClientById(payInvoice.clientId)
        if (!payClient) {
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: 'This invoice cannot be paid online right now',
              body: `Please contact us at billing@pbjsa.com about invoice ${payNumber}.`,
            }),
          )
          return
        }

        // Billed outside the app. A link minted before the opt-out was switched
        // on is still in somebody's inbox; taking money on it here would be a
        // payment the firm is also asking for by the old method. The same page
        // a missing client gets — it says as little as it can, and billing@ is
        // where the answer actually lives.
        if (payClient.platformInvoicingOptOut) {
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: 'This invoice cannot be paid online right now',
              body: `Please contact us at billing@pbjsa.com about invoice ${payNumber}.`,
            }),
          )
          return
        }

        // Delivered outside the app and never emailed from it. A link minted
        // before that switch went on may still be in somebody's inbox; it opens
        // a page that says so and starts nothing.
        if (payClient.invoiceNoEmail) {
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: `This invoice can't be paid online`,
              body: 'Please pay as arranged, or contact billing@pbjsa.com.',
            }),
          )
          return
        }

        // A card link held by a client who is no longer on card payments is a
        // stale link, not an error. Send them to the bank-transfer page.
        if (wantsCard && !payClient.cardPaymentsEnabled) {
          response.writeHead(302, { Location: `/pay/${payToken}`, ...PAY_RESPONSE_HEADERS })
          response.end()
          return
        }

        // AN ADVANCE ON THE LINK (Brittany, 2026-11-01: one link, one payment).
        // The payer is shown, first, what this link collects: the invoice, the
        // advance and (card) the processing fee, adding to Total to pay - the
        // same figures the Stripe page will list. 'Continue to payment' comes
        // back with go=1, which mints (as does this route's own retry=1 round).
        // Read-only until then. An invoice without an advance on its link goes
        // straight to Stripe, as it always has.
        const payAdvance = await invoiceCheckoutAdvance(appDataStore, payInvoice)
        const payChannel = wantsCard ? 'card' : 'ach'
        const payCarried = linkAdvanceFor(payAdvance, payChannel)
        if (payLinkAdvanceStep({ carried: Boolean(payCarried), searchParams: requestUrl.searchParams }) === 'summary') {
          sendPayPage(
            response,
            renderPaySummaryPage({
              number: payNumber,
              rows: advancePaymentRows(advancePaymentSummary({ total: payInvoice.total, advance: payAdvance, channel: payChannel })),
              optional: payCarried.optional,
              continueHref: `${payPath}?go=1`,
            }),
          )
          return
        }

        // The per-link limit counts MINTING passes only (viewing the advance
        // summary above mints nothing), so a single link cannot be used to mint
        // Stripe sessions in bulk.
        if (isRateLimited(`token:${payToken}`, { max: 10, bucket: payLinkAttempts })) {
          sendPayPage(response, tooManyPage(), 429)
          return
        }

        // Reuse the client's Stripe customer, exactly as the send route does, so
        // a repeat payer is one customer in Stripe rather than one per click.
        let payCustomerId = null
        try {
          payCustomerId = await ensureStripeCustomer({ client: payClient, store: appDataStore })
        } catch (error) {
          console.error('[stripe] pay link customer create failed:', error?.message || error)
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: 'We could not open the payment page',
              body: 'Please try again in a few minutes, or contact us at billing@pbjsa.com.',
            }),
            502,
          )
          return
        }

        const payAppUrl = getPublicAppUrl(request)
        const payResult = await (wantsCard
          ? createInvoiceCardCheckoutSession
          : createInvoiceCheckoutSession)({
          invoice: payInvoice,
          client: payClient,
          customerId: payCustomerId,
          appUrl: payAppUrl,
          // Stripe sends the payer back HERE, not to the app they cannot sign
          // into. This page then reads whatever the invoice now says — and it
          // must be THIS page: a card payer returned to the bank-transfer path
          // who presses "back to merchant" gets the ACH page's Pay button, so
          // the retry silently changes how they are charged.
          returnTo: `${payAppUrl}${payPath}`,
          advance: payAdvance,
        })
        if (!payResult.ok) {
          console.error('[stripe] pay link session failed:', payResult.reason)
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: 'We could not open the payment page',
              body: 'Please try again in a few minutes, or contact us at billing@pbjsa.com.',
            }),
            502,
          )
          return
        }

        // PERSIST BEFORE REDIRECT, and this is the load-bearing step of the whole
        // route. `resolveWebhookChannel` retires the sibling channel's session by
        // reading the ids STORED on the invoice — so a session this click minted
        // and did not write down would survive the payment that made it
        // redundant, leaving the invoice payable a second time.
        //
        // The write hands back the id it REPLACED, and that is the only id this
        // route is allowed to expire. `payInvoice` was read before the mint: two
        // clicks a second apart both see S0 there, mint SA and SB, both write
        // (last one wins) and both expire S0 — leaving SA live, and the invoice
        // payable twice by two different Stripe sessions.
        const paySwap = await appDataStore.swapInvoiceCheckoutSession(payInvoice.id, {
          channel: wantsCard ? 'card' : 'ach',
          sessionId: payResult.session.id,
        })
        if (!paySwap) {
          // Refused means the invoice was voided while we were talking to Stripe.
          // The session has not been handed to anyone, so abandoning it is free.
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: 'This invoice was canceled',
              body: `Invoice ${payNumber} was withdrawn and is not owed. If you were expecting a bill, contact us at billing@pbjsa.com.`,
            }),
          )
          return
        }

        // The session the write REPLACED is the superseded one — never an id
        // read before the write. Expired only AFTER the new id is safely
        // persisted, so the invoice never names a dead session.
        if (paySwap.previous && paySwap.previous !== payResult.session.id) {
          await expireCheckoutSession(paySwap.previous)
        }

        // AUTOPAY, AGAIN, now that the new session is STORED. The check before the
        // mint can be stale: a charge claimed while Stripe was building this
        // session retired only the ids it could see, and this one was not stored
        // yet. Either the swap landed before that claim read the invoice (and its
        // retire closed this session) or the claim committed first (and this read
        // sees it). Whichever it was, a link that could collect a second time is
        // closed here rather than handed over.
        if (
          hasActiveAutopayAttempt(await appDataStore.listAutopayAttempts({ invoiceId: payInvoice.id }))
        ) {
          await expireCheckoutSession(payResult.session.id)
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: 'A payment is already on its way',
              body: `Invoice ${payNumber} is being paid automatically from your saved payment method. Nothing more is needed from you.`,
            }),
          )
          return
        }

        // THE EDIT THAT LANDED WHILE THIS PAGE WAS OPENING. `payInvoice` was read
        // before the mint, so the session above carries that total; an edit
        // committed in between has already run its own expiry, against the
        // session ids it could see — not this one, which was stored only just
        // now. Read the invoice again: if the total moved, this session is at the
        // wrong amount, so it is closed and the client is sent round once more
        // (the next pass mints at the new total). `retry=1` marks that second
        // pass: if the total STILL differs there, the invoice is being edited
        // right now and the client is told to try again in a moment rather than
        // looped.
        const freshPayInvoice = await appDataStore.findInvoiceByPayToken(payToken)
        if (freshPayInvoice && totalsDiffer(payInvoice.total, freshPayInvoice.total)) {
          await expireInvoiceSessions(
            [payResult.session.id],
            payInvoice.id,
            'pay link (total changed while the page was opening)',
          )
          if (requestUrl.searchParams.get('retry') !== '1') {
            response.writeHead(302, { Location: `${payPath}?retry=1`, ...PAY_RESPONSE_HEADERS })
            response.end()
            return
          }
          sendPayPage(
            response,
            renderPayStatusPage({
              heading: 'We could not open the payment page',
              body: 'Please try again in a few minutes, or contact us at billing@pbjsa.com.',
            }),
            503,
          )
          return
        }

        // Best effort: the evidence behind "they say they never got the invoice".
        // Tagged, so nothing reads it as a send, and once a day, because a
        // durable link gets reloaded.
        //
        // Only for a request that asked for a page. Mail scanners, link
        // previewers and uptime checks all fetch this URL without an HTML
        // Accept, and a log line saying the client opened their invoice is
        // evidence — it has to be about a person.
        const payWantsHtml = String(request.headers.accept || '').includes('text/html')
        if (payWantsHtml) {
          try {
            await appDataStore.recordInvoicePayLinkOpened(payInvoice.id)
          } catch (error) {
            console.warn('[invoices] could not log a pay link open:', error?.message || error)
          }
        }

        response.writeHead(302, {
          Location: payResult.session.url,
          ...PAY_RESPONSE_HEADERS,
        })
        response.end()
        return
      } catch (error) {
        // A throw here is a bug or an outage, not something the client did.
        // Same sentence the Stripe failures use, so the page never speculates.
        console.error('[pay] pay link failed:', error?.message || error)
        sendPayPage(
          response,
          renderPayStatusPage({
            heading: 'We could not open the payment page',
            body: 'Please try again in a few minutes, or contact us at billing@pbjsa.com.',
          }),
          502,
        )
        return
      }
    }

    if (normalizedPath === '/api/logout' && request.method === 'POST') {
      const cookies = parseCookies(request.headers.cookie)
      const sessionId = cookies[sessionCookieName]
      if (sessionId) {
        // Look up before revoking so we can tag the activity entry.
        const sessionBefore = await appDataStore.getUserSession(sessionId)
        await appDataStore.revokeUserSession(sessionId)
        if (sessionBefore?.user?.id) {
          await appDataStore.recordActivity(sessionBefore.user.id, 'signed_out', '')
        }
      }
      response.setHeader('Set-Cookie', clearSessionCookie())
      sendEmpty(response, 204)
      return
    }

    if (normalizedPath === '/api/auth/status' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Forbidden' })
        return
      }
      const ownerEmailConfigured = Boolean(process.env.OWNER_EMAIL?.trim())
      const adminEmailConfigured = Boolean(process.env.ADMIN_EMAIL?.trim())
      const emailFrom = process.env.EMAIL_FROM?.trim() ?? null
      let sendingDomain = null
      if (emailFrom && emailFrom.includes('@')) {
        sendingDomain = emailFrom.split('@')[1] ?? null
      }
      sendJson(response, 200, {
        ownerEmailConfigured,
        adminEmailConfigured,
        sendingDomain,
        appUrl: getPublicAppUrl(request),
      })
      return
    }

    if (normalizedPath === '/api/firm-settings/public' && request.method === 'GET') {
      const settings = await appDataStore.getFirmSettings()
      sendJson(response, 200, {
        name: settings.name,
        tagline: settings.tagline ?? '',
        logoUrl: settings.logoUrl ?? '',
        brandColor: settings.brandColor ?? '#3c2044',
        // Both sidebar colors are part of the public surface so the
        // pre-sign-in screens (login, magic-link confirmation, etc.)
        // render the same branding as the authenticated app.
        sidebarTextColor: settings.sidebarTextColor ?? '#ffffff',
        sidebarActiveTextColor: settings.sidebarActiveTextColor ?? '#ffffff',
      })
      return
    }

    if (normalizedPath === '/api/firm-settings') {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }

      if (request.method === 'GET') {
        // Full firm settings (address, EIN, contact details) are owner-only.
        // Non-owners read display branding from /api/firm-settings/public.
        if (session.user.role !== 'owner') {
          sendJson(response, 403, { error: 'Only owners can view firm settings' })
          return
        }
        const settings = await appDataStore.getFirmSettings()
        sendJson(response, 200, settings)
        return
      }

      if (request.method === 'PUT') {
        if (session.user.role !== 'owner') {
          sendJson(response, 403, { error: 'Only owners can update firm settings' })
          return
        }
        if (!isJsonContentType(request)) {
          sendJson(response, 415, { error: 'application/json required' })
          return
        }

        // Whitelisted HERE as well as in the store (which validates the colors
        // and keeps the prior value for anything malformed). Two layers on
        // purpose: see FIRM_SETTINGS_PATCH_FIELDS.
        const payload = await readJsonBody(request)
        const firmPatch = pickFirmSettingsPatch(payload)
        // Her follow-up questions (featreq-fccf901f): a list that cannot be
        // asked as written - a blank question, a choice with no options, a
        // condition on a question or answer that does not exist, a loop - is
        // refused with the reasons, never half-saved.
        if (Object.prototype.hasOwnProperty.call(firmPatch, 'questionnaireCustomQuestions')) {
          const list = firmPatch.questionnaireCustomQuestions
          const pricing = (await appDataStore.getFirmSettings()).proposalPricing
          const problems = customQuestionProblems(list, flattenQuestions(buildQuestionnaire(pricing)))
          // Belt and braces: nothing the cleaner would silently drop is saved.
          if (problems.length === 0 && cleanCustomQuestions(list).length !== list.length) {
            problems.push('Some follow-up questions could not be read. Reload the page and try again.')
          }
          if (problems.length > 0) {
            sendJson(response, 400, { error: 'invalid_custom_questions', message: problems[0], problems })
            return
          }
        }
        const updated = await appDataStore.updateFirmSettings(firmPatch)
        await appDataStore.recordActivity(session.user.id, 'firm_settings_updated', 'branding')
        sendJson(response, 200, updated)
        return
      }

      sendJson(response, 405, { error: 'Method not allowed' })
      return
    }

    // ---- Client Recap (per-client monthly/quarterly review) ----
    // Access is scoped server-side: a user can only recap a client in their
    // visible set (403 otherwise). Financials (billing, profitability, sales-
    // tax dollar figures) are owner-only and omitted from the payload entirely
    // for staff — not just hidden in the UI.
    if (normalizedPath === '/api/client-recap' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      const clientId = requestUrl.searchParams.get('clientId') || ''
      const periodType = requestUrl.searchParams.get('periodType') || 'month'
      const periodParam = requestUrl.searchParams.get('period') || ''
      if (!isValidPeriodType(periodType)) {
        sendJson(response, 400, { error: 'Invalid periodType' })
        return
      }
      const data = await appDataStore.read()
      const allowed = visibleClientIdSet(session, data)
      if (!clientId || !allowed.has(clientId)) {
        sendJson(response, 403, { error: 'No access to that client' })
        return
      }
      const period = isValidPeriod(periodType, periodParam)
        ? periodParam
        : currentPeriod(periodType, todayIso())
      const includeFinancials = session.user.role === 'owner'
      const includeEmployeeReview = canLogEmployeeReview(session.user, session.user.id) && request.headers['x-preview-mode'] !== '1' && !request.headers['x-preview-as']
      const { billRateVersions, costRateVersions } = await loadRateVersions(session)
      const salesTaxRecord = includeFinancials
        ? await appDataStore.getSalesTaxRecord(clientId, period)
        : null
      // A BILLING MASTER holds no time, no checklists and no estimates of its
      // own, so there is nothing here to compute from: its Recap is its subs'
      // recaps added up (plan §0, "able to recap at each sub and then master
      // level"). Each sub goes through the ordinary path above, unchanged and
      // untouched — the roll-up SUMS those results, it never re-derives them.
      // A non-master answers exactly as it did before this branch existed.
      const recapClient = (data.clients ?? []).find((entry) => entry.id === clientId)
      // EVIDENCE OF WHEN A CLIENT STARTED (featreq-8dffdff7): a quarter or a
      // year counts only the months the client was active, from its first time
      // entry / invoice / creation. Invoices live outside read(), so the store's
      // NARROW evidence rows (client, period, kind, status, sub ids - no lines,
      // no email log, no pay token) are loaded and handed over as evidence only
      // (lib/client-recap.js clientActiveMonths; nothing is priced from them).
      // Loaded for staff too, so both payloads agree on which months counted,
      // and only once access has been decided (below, after the master check).
      // Narrowed to the client(s) asked about: their own invoices and any master's
      // invoice carrying them on a line.
      const loadActivityInvoices = (clientIds) => appDataStore.listInvoiceEvidence({ clientIds })
      if (recapClient?.isBillingMaster === true) {
        // ACCESS IS PER COMPANY, not per group. Being assigned to the master is
        // not access to Bright Tower's hours, its staff roster or its task
        // list, and this route hands all three back — so every sub is held to
        // the same visible-set check the master was held to above.
        //
        // And it is all-or-nothing: dropping the subs this caller cannot see
        // would answer with a roll-up that presents itself as the whole group
        // while silently summing three companies out of four. A number that is
        // wrong and looks right is worse than a refusal, so the refusal is what
        // this is. Owners see every client, so this never fires for them.
        const masterSubs = activeSubsOfMaster(data.clients ?? [], clientId)
        if (!masterSubs.every((sub) => allowed.has(sub.id))) {
          sendJson(response, 403, {
            error: 'master_subs_not_visible',
            message: 'The combined view needs access to every company in the group.',
          })
          return
        }
        if (includeFinancials) data.clientBillingHistory = await appDataStore.listBillingHistory(masterSubs.map((sub) => sub.id))
        const activityInvoices = await loadActivityInvoices(masterSubs.map((sub) => sub.id))
        const subRecaps = []
        for (const sub of masterSubs) {
          const subRecap = buildClientRecap(data, {
            clientId: sub.id,
            includeEmployeeReview,
            periodType,
            period,
            today: todayIso(),
            includeFinancials,
            billRateVersions,
            costRateVersions,
            salesTaxRecord: includeFinancials
              ? await appDataStore.getSalesTaxRecord(sub.id, period)
              : null,
            activityInvoices,
          })
          if (subRecap) subRecaps.push(subRecap)
        }
        const masterRecap = buildMasterRecap({ master: recapClient, subRecaps })
        if (!masterRecap) {
          // Zero subs is a MISCONFIGURATION someone has to fix, not a quiet
          // month — the same call the generator makes with 'master-without-subs'
          // rather than printing a page of zeros and being waited out.
          sendJson(response, 409, {
            error: 'master_without_subs',
            message:
              'This billing master has no active sub clients yet, so there is nothing to roll up.',
          })
          return
        }
        sendJson(response, 200, masterRecap)
        return
      }

      const activityInvoices = await loadActivityInvoices([clientId])
      // The Billing tile's Invoice is the real invoice once it has been sent
      // (featreq-50a059cd): owner only, this client's (and, for a sub billed on a
      // master's combined invoice, the master's so the tile can name it).
      const recapInvoices = includeFinancials
        ? (
            await Promise.all(
              recapMonths(periodType, period).map((month) =>
                appDataStore.listInvoices({ period: month }),
              ),
            )
          )
            .flat()
            .filter(
              (invoice) =>
                invoice.clientId === clientId ||
                (recapClient?.billToClientId && invoice.clientId === recapClient.billToClientId),
            )
        : []
      if (includeFinancials) data.clientBillingHistory = await appDataStore.listBillingHistory([clientId])
      const recap = buildClientRecap(data, {
        clientId,
        includeEmployeeReview,
        periodType,
        period,
        today: todayIso(),
        includeFinancials,
        billRateVersions,
        costRateVersions,
        salesTaxRecord,
        invoices: recapInvoices,
        activityInvoices,
      })
      if (!recap) {
        sendJson(response, 404, { error: 'Client not found' })
        return
      }
      sendJson(response, 200, recap)
      return
    }

    // Owner-only: record/upsert sales-tax figures for a client + period.
    if (normalizedPath === '/api/client-recap/sales-tax' && request.method === 'PUT') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can record sales tax' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      const clientId = String(payload?.clientId ?? '')
      const periodType = String(payload?.periodType ?? 'month')
      const period = String(payload?.period ?? '')
      if (!isValidPeriodType(periodType) || !isValidPeriod(periodType, period)) {
        sendJson(response, 400, { error: 'Invalid period' })
        return
      }
      // The recap grew a Yearly view; sales tax did not. Tax is filed monthly or
      // quarterly, so a year-keyed record would be a figure with no filing
      // behind it — and it would sit in `sales_tax_records` looking authoritative.
      // `isValidPeriodType` accepts 'year' for the recap's sake, so this route
      // says no on its own.
      if (periodType === 'year') {
        sendJson(response, 400, { error: 'Sales tax is recorded by month or quarter, not by year' })
        return
      }
      const data = await appDataStore.read()
      const allowed = visibleClientIdSet(session, data)
      if (!clientId || !allowed.has(clientId)) {
        sendJson(response, 403, { error: 'No access to that client' })
        return
      }
      const record = await appDataStore.upsertSalesTaxRecord({
        clientId,
        period,
        taxableSales: payload?.taxableSales,
        taxCollected: payload?.taxCollected,
        taxOwed: payload?.taxOwed,
        notes: payload?.notes,
        updatedBy: session.user.id,
      })
      await appDataStore.recordActivity(session.user.id, 'sales_tax_recorded', `${clientId} · ${period}`)
      sendJson(response, 200, { ok: true, record })
      return
    }

    // Active Checklists board: the service categories that make up the board's
    // columns. Read is open to any signed-in user (staff need them to render
    // the board); create/rename/reorder/delete are owner-only + CSRF-guarded.
    if (normalizedPath === '/api/service-categories' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      const categories = await appDataStore.listServiceCategories()
      sendJson(response, 200, { categories })
      return
    }

    // Create ONE client, durably, instead of waiting for the debounced bulk
    // save. Before this, a new client lived only in the creating tab until that
    // save landed — so logging time against it raised a raw foreign-key error,
    // assigning it a team wrote nothing, and staff could not see it. If the save
    // was then overwritten by another tab, the client was simply gone with no
    // error shown. Cardinal rule 4: anything that must actually persist gets its
    // own endpoint.
    // GET /api/invoices?period=YYYY-MM — the month's invoices (owner only).
    // Invoices deliberately do NOT ride on /api/app-data: they are money, and
    // keeping them off the bulk-save payload is what stops a stale owner tab
    // from ever rewriting one.
    if (normalizedPath === '/api/invoices' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see invoices' })
        return
      }
      const period = requestUrl.searchParams.get('period')
      if (period && !/^\d{4}-\d{2}$/.test(period)) {
        sendJson(response, 400, { error: 'period must look like 2026-08' })
        return
      }
      const invoices = await appDataStore.listInvoices({ period: period || null })
      // THE DASHBOARD'S ASK. Its past-due section wants every month, which is
      // every invoice the firm has ever written — lines, original lines and
      // email logs included, all of it jsonb, to render at most a handful of
      // rows. So the filtering happens HERE, with `pastDueInvoice` (the same
      // rule the month run and the notice scheduler use, so the three cannot
      // disagree), and what goes over the wire is the six fields the section
      // actually prints.
      if (requestUrl.searchParams.get('pastDue') === '1') {
        const today = todayIso()
        sendJson(response, 200, {
          invoices: invoices
            .filter((invoice) => pastDueInvoice(invoice, today))
            .map((invoice) => ({
              id: invoice.id,
              number: invoice.number,
              clientId: invoice.clientId,
              status: invoice.status,
              dueDate: invoice.dueDate,
              sentAt: invoice.sentAt,
              total: invoice.total,
            })),
        })
        return
      }
      // The month run is the one reader that needs to know which covered windows
      // can still move. ONE ledger read for the whole list.
      let marked = invoices
      try {
        marked = await appDataStore.withCoverageChangeable(invoices)
      } catch (error) {
        console.error('[invoices] covered-dates mark failed on the list, answering unmarked:', error)
      }
      // And which sent invoices were edited after they went out: ONE read of the
      // review events for the whole month, none when nothing in it is sent. The
      // marks are separate steps so a failure of one leaves the other.
      try {
        marked = await appDataStore.withChangedSinceSent(marked)
      } catch (error) {
        console.error('[invoices] changed-since-sent mark failed on the list, answering unmarked:', error)
      }
      // And which unsent later-month invoices of a billing-period client the send
      // guard would stop (their period's prepayment is not paid).
      try {
        marked = await appDataStore.withUnpaidPrepayment(marked)
      } catch (error) {
        console.error('[invoices] unpaid-prepayment mark failed on the list, answering unmarked:', error)
      }
      // And Push to next month (featreq-40697310): whether each unsent invoice can
      // be pushed, and whether each pushed one can still be undone, with the reason.
      try {
        marked = await appDataStore.withRollForwardState(marked)
      } catch (error) {
        console.error('[invoices] push-to-next-month mark failed on the list, answering unmarked:', error)
      }
      sendJson(response, 200, { invoices: marked })
      return
    }

    // GET /api/invoice-recap?period=YYYY-MM — the STAFF-FACING monthly recap
    // (featreq-0c2d4ce5): for each sent bill the viewer may see, the company's
    // total, the accounting remainder, and every reimbursed expense as its own
    // line, so the deposit can be recorded correctly.
    //
    // MONEY READS THE TEAM. This is the one route scoped through
    // `teamClientIdSet` — the owner-picked list, which no task assignment can
    // widen — and not through `visibleClientIdSet`, which is deliberately a
    // superset (task assignees can see a client's checklists and log time to
    // it without being on its team). That difference is exactly the bug
    // Brittany reported on 2026-09-04: 33 of Lisa's 35 "assigned" clients and
    // 13 of Allison's 15 came from a checklist, and the recap showed their
    // invoices. See docs/plans/team-visibility-split-2026-09.md.
    //
    // NOT owner-only — that is the point of the page. It was owner-only for
    // the hours between the 2026-09-04 report and the production reset of
    // the team lists to explicit picks; with the reset done, a staffer sees
    // exactly the invoices of the clients an owner put them on.
    if (normalizedPath === '/api/invoice-recap' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      const periodParam = requestUrl.searchParams.get('period') || ''
      if (periodParam && !/^\d{4}-\d{2}$/.test(periodParam)) {
        sendJson(response, 400, { error: 'period must look like 2026-08' })
        return
      }
      const period = periodParam || currentPeriod('month', todayIso())
      const data = await appDataStore.read()
      // SCOPE BY THE PREVIEWED PERSON. An owner previewing a staffer is asking
      // "what does she see here", and an owner's own team set is every client
      // — which is how this page came to show all 37 of August's invoices
      // under Allison's name. `session` still holds who actually signed in.
      const scoped = await previewScopedSession(request, session, response, { data })
      if (!scoped) return
      const teamClientIds = teamClientIdSet(scoped, data.clients ?? [])
      const invoices = await appDataStore.listInvoices({ period })
      const rows = buildInvoiceRecap({
        invoices,
        clients: data.clients ?? [],
        // The builder's parameter is still named for what it gates ("which of
        // these may this viewer see"); what we hand it is the TEAM.
        visibleClientIds: teamClientIds,
      })
      sendJson(response, 200, { period, rows })
      return
    }

    // GET /api/invoice-recap/estimate?period=YYYY-MM — the OWNER's estimate of
    // the month's invoices (featreq-a5e14899): sent invoices as they stand,
    // everyone else as the Client Recap projects them. See lib/invoice-estimate.js.
    //
    // OWNER ONLY, and not preview-aware (it is not in PREVIEW_AWARE_API_PATHS,
    // and it refuses a preview header itself): this is firm-wide money before
    // anything has been sent, "not to be seen by others other than me" - the
    // staff recap above only ever shows actuals. Staff get a 403, not a
    // trimmed payload.
    if (normalizedPath === '/api/invoice-recap/estimate' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The invoice estimate is owner-only' })
        return
      }
      if (request.headers['x-preview-mode'] === '1' || request.headers['x-preview-as']) {
        sendJson(response, 403, { error: 'preview_unsupported' })
        return
      }
      const period = resolveEstimatePeriod(requestUrl.searchParams.get('period') || '', todayIso())
      if (!period) {
        sendJson(response, 400, { error: 'period must look like 2026-08' })
        return
      }
      const data = await appDataStore.read()
      data.clientBillingHistory = await appDataStore.listBillingHistory()
      const { billRateVersions } = await loadRateVersions(session)
      const invoices = await appDataStore.listInvoices({ period })
      // Last month's, for work pushed into this month (featreq-40697310).
      const priorInvoices = await appDataStore.listInvoices({ period: previousPeriod(period) })
      // Every invoice's narrow evidence row, once (featreq-8dffdff7): each
      // client's projection asks when it started being billed, so a client
      // created after this month but billed in it keeps its row.
      const activityInvoices = await appDataStore.listInvoiceEvidence()
      sendJson(
        response,
        200,
        buildInvoiceEstimate({
          period,
          data,
          invoices,
          priorInvoices,
          billRateVersions,
          activityInvoices,
          today: todayIso(),
        }),
      )
      return
    }

    // GET /api/autopay — every client's autopay enrollment, as the owner's
    // panel reads it (owner only).
    //
    // Its own endpoint rather than a field on the client object: the enrollment
    // lives in its own table, is server-owned, and the client object is shipped
    // to every team member. What comes back is `autopaySummary` - words and a
    // last four - never the setup token, the payment method id or the mandate.
    if (normalizedPath === '/api/autopay' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see autopay' })
        return
      }
      const enrollments = (await appDataStore.listClientAutopay()).map(autopaySummary)
      sendJson(response, 200, { enrollments })
      return
    }

    // GET /api/clients/:id/credits — what the client has on account: the balance
    // and the ledger, void rows included (owner only).
    // POST /api/clients/:id/credits — record a credit by hand (owner only).
    // POST /api/account-credits/:id/void — take one back off the books.
    //
    // Reference only until a later stage draws on it: nothing here is read by
    // generating, sending or charging anything, and none of it rides the
    // workspace payload (the ledger is server-owned, like autopay).
    const creditsMatch = normalizedPath.match(/^\/api\/clients\/([^/]+)\/credits$/)
    if (creditsMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see credit on account' })
        return
      }
      const creditClientId = decodeURIComponent(creditsMatch[1])
      if (!(await appDataStore.getClientById(creditClientId))) {
        sendJson(response, 404, { error: 'Client not found' })
        return
      }
      const credits = await appDataStore.listAccountCredits(creditClientId)
      const balance = await appDataStore.accountCreditBalance(creditClientId)
      sendJson(response, 200, { balance, credits })
      return
    }

    if (creditsMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can add credit on account' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const creditContentType = String(request.headers['content-type'] || '')
      if (!creditContentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const creditClientId = decodeURIComponent(creditsMatch[1])
      const creditClient = await appDataStore.getClientById(creditClientId)
      if (!creditClient) {
        sendJson(response, 404, { error: 'Client not found' })
        return
      }
      const creditBody = (await readJsonBody(request)) ?? {}
      const amount = typeof creditBody.amount === 'string' ? Number(creditBody.amount.trim()) : creditBody.amount
      // Under half a cent rounds to $0.00, which is no credit at all.
      if (
        typeof amount !== 'number' ||
        !Number.isFinite(amount) ||
        Math.round(amount * 100) < 1 ||
        amount > MAX_CREDIT_AMOUNT
      ) {
        sendJson(response, 400, {
          error: 'invalid_amount',
          message: 'Enter an amount above $0.00 and no more than $1,000,000.',
        })
        return
      }
      const note = creditBody.note === undefined || creditBody.note === null ? '' : creditBody.note
      if (typeof note !== 'string' || note.length > MAX_CREDIT_NOTE) {
        sendJson(response, 400, {
          error: 'invalid_note',
          message: `Keep the reason to ${MAX_CREDIT_NOTE} characters or fewer.`,
        })
        return
      }
      const forPeriod = creditBody.forPeriod === undefined || creditBody.forPeriod === '' ? null : creditBody.forPeriod
      if (forPeriod !== null && !(typeof forPeriod === 'string' && CREDIT_PERIOD.test(forPeriod))) {
        sendJson(response, 400, {
          error: 'invalid_period',
          message: 'The month a credit is meant for must look like 2026-11.',
        })
        return
      }
      let credit
      try {
        credit = await appDataStore.addAccountCredit({
          clientId: creditClientId,
          amount,
          note,
          forPeriod,
          createdBy: session.user.id,
        })
      } catch (error) {
        if (error instanceof AccountCreditError) {
          sendJson(response, 409, { error: 'credit_refused', message: error.message })
          return
        }
        throw error
      }
      await appDataStore.recordActivity(
        session.user.id,
        'account_credit_added',
        `${creditClient.name} $${credit.amount.toFixed(2)}`,
      )
      sendJson(response, 200, credit)
      return
    }

    const voidCreditMatch = normalizedPath.match(/^\/api\/account-credits\/([^/]+)\/void$/)
    if (voidCreditMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can void credit on account' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const voidContentType = String(request.headers['content-type'] || '')
      if (!voidContentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      let voided
      try {
        voided = await appDataStore.voidAccountCredit(decodeURIComponent(voidCreditMatch[1]), session.user.id)
      } catch (error) {
        if (error instanceof AccountCreditError) {
          sendJson(response, 409, { error: 'credit_refused', message: error.message })
          return
        }
        throw error
      }
      if (!voided) {
        sendJson(response, 404, { error: 'Credit not found' })
        return
      }
      // getClientById reads the file without writing it back (the by-name lookup goes through read()).
      const voidedClient = await appDataStore.getClientById(voided.clientId)
      await appDataStore.recordActivity(
        session.user.id,
        'account_credit_voided',
        `${voidedClient?.name ?? voided.clientId} $${voided.amount.toFixed(2)}`,
      )
      sendJson(response, 200, voided)
      return
    }

    // POST /api/clients/:id/autopay/invite  — email the client a link to set up
    // automatic payments (owner only).
    // POST /api/clients/:id/autopay/turn-off — the owner turns it off.
    //
    // NOTHING HERE CHARGES ANYTHING. Invite mints a link and sends it; the
    // client's own Stripe Checkout is what saves a method, and a webhook is what
    // enrolls them.
    const autopayActionMatch = normalizedPath.match(
      /^\/api\/clients\/([^/]+)\/autopay\/(invite|turn-off)$/,
    )
    if (autopayActionMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can change autopay' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const autopayContentType = String(request.headers['content-type'] || '')
      if (!autopayContentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const autopayClientId = decodeURIComponent(autopayActionMatch[1])
      const autopayClient = await appDataStore.getClientById(autopayClientId)
      if (!autopayClient) {
        sendJson(response, 404, { error: 'Client not found' })
        return
      }

      if (autopayActionMatch[2] === 'turn-off') {
        const turnedOff = await turnOffAutopay({
          store: appDataStore,
          stripe: stripeClient(),
          clientId: autopayClientId,
          by: 'owner',
        })
        if (turnedOff.changed) {
          await appDataStore.recordActivity(session.user.id, 'autopay_turned_off', autopayClient.name)
        }
        sendJson(response, 200, {
          enrollment: autopaySummary(turnedOff.row ?? emptyAutopay(autopayClientId)),
        })
        return
      }

      // The invitation's recipients (featreq-34627da1): `to`, the addresses on file she
      // left ticked in the recipient picker, and `extra`, the ones added for this send
      // only. Read before anything slow; decided below by resolveSendRecipients. An
      // empty body still means everyone on file, as before.
      let invitePayload = null
      try {
        invitePayload = await readJsonBody(request)
      } catch {
        sendJson(response, 400, { error: 'Could not read the request body.' })
        return
      }
      const inviteChoice = recipientChoiceOf(invitePayload ?? {})
      if (!inviteChoice) {
        sendJson(response, 400, {
          error: 'invoice_bad_recipients',
          message: 'The chosen recipients were not in a shape this send can read, so nothing was sent.',
        })
        return
      }

      if (!isStripeConfigured()) {
        sendJson(response, 503, {
          error: 'stripe_unavailable',
          message: 'Stripe is not connected yet, so automatic payments cannot be set up.',
        })
        return
      }
      if (autopayClient.platformInvoicingOptOut) {
        sendJson(response, 409, {
          error: 'client_opted_out',
          message: `${autopayClient.name} is invoiced outside the app.`,
        })
        return
      }
      // Never emailed: the invitation IS an email to the client, and nothing
      // would ever charge them (the charge decision refuses this client too).
      if (autopayClient.invoiceNoEmail) {
        sendJson(response, 409, {
          error: 'client_not_emailed',
          message: `${autopayClient.name}'s invoices are delivered outside the app and never emailed, so automatic payments are not offered.`,
        })
        return
      }
      // A company on a billing master's combined invoice has no invoice of its
      // own to charge: the master enrolls, and the invite goes to the master's
      // addressee below.
      if (autopayClient.billToClientId) {
        sendJson(response, 409, {
          error: 'autopay_on_master',
          message: 'This company is billed on a combined invoice. Set up automatic payments on the billing master instead.',
        })
        return
      }
      const priorAutopay = await appDataStore.getClientAutopay(autopayClientId)
      if (priorAutopay?.status === 'enrolled') {
        sendJson(response, 409, {
          error: 'already_enrolled',
          message: `${autopayClient.name} already has automatic payments set up. Turn it off first to start over.`,
        })
        return
      }

      const inviteData = await appDataStore.read()
      // Who it may go to: the invoice addressee's addresses (lib/send-recipients.js).
      const inviteAddressee = autopayAllowedDetails({
        client: autopayClient,
        clients: inviteData.clients ?? [],
        contacts: inviteData.contacts ?? [],
      })
      if (inviteAddressee.refusal) {
        sendJson(response, 409, inviteAddressee.refusal)
        return
      }
      if (inviteAddressee.details.length === 0) {
        sendJson(response, 409, {
          error: 'invoice_no_recipient',
          message: `There is no email address on file for ${autopayClient.name}.`,
        })
        return
      }
      // Her choice, by the invoice Send's own rule, strictly: every `to` still on file
      // (else 409 recipients_changed with the fresh list), at most three valid one-time
      // ones, never alone. Decided before Stripe is asked for a customer or the
      // enrollment is touched.
      const inviteSendTo = chooseSendRecipients({
        details: inviteAddressee.details,
        to: inviteChoice.to,
        extra: inviteChoice.extra,
      })
      if (!inviteSendTo.ok) {
        sendJson(response, inviteSendTo.status, {
          error: inviteSendTo.error,
          message: inviteSendTo.message,
          recipients: inviteSendTo.recipients,
        })
        return
      }

      // The customer is made BEFORE the link goes out, so the client's first
      // click is one hop; Stripe refusing stops the invite with nothing sent.
      try {
        await ensureStripeCustomer({ client: autopayClient, store: appDataStore })
      } catch (error) {
        console.error('[stripe] autopay customer create failed:', error?.message || error)
        sendJson(response, 502, {
          error: 'stripe_customer_failed',
          message: 'Stripe would not create a customer for this client, so nothing was sent.',
        })
        return
      }

      const inviteToken = newSetupToken()
      const invited = await appDataStore.updateClientAutopay(autopayClientId, {
        status: 'invited',
        setupToken: inviteToken,
        invitedAt: new Date().toISOString(),
        withdrawnAt: null,
        paymentMethodId: null,
        methodType: null,
        last4: null,
        bankOrBrand: null,
        mandateId: null,
        consentedAt: null,
      })
      const inviteFirm = await appDataStore.getFirmSettings().catch(() => null)
      const inviteEmail = buildAutopayInviteEmail({
        client: inviteAddressee.addressee,
        setupUrl: `${getPublicAppUrl(request)}/autopay/${inviteToken}`,
        cardsOffered: autopayOffersCard(autopayClient),
        firmName: inviteFirm?.name || undefined,
        firmSettings: inviteFirm,
      })
      const inviteResult = await sendInvoiceEmail({
        to: inviteSendTo.to,
        subject: inviteEmail.subject,
        html: inviteEmail.html,
        text: inviteEmail.text,
        fromName: inviteFirm?.name || undefined,
        kind: 'autopay_invite',
      })
      if (!inviteResult.ok) {
        // Nothing reached the client, so the panel must not say "Invited".
        await appDataStore.updateClientAutopay(autopayClientId, {
          status: priorAutopay?.status ?? 'off',
          setupToken: priorAutopay?.setupToken ?? null,
          invitedAt: priorAutopay?.invitedAt ?? null,
          withdrawnAt: priorAutopay?.withdrawnAt ?? null,
          paymentMethodId: priorAutopay?.paymentMethodId ?? null,
          methodType: priorAutopay?.methodType ?? null,
          last4: priorAutopay?.last4 ?? null,
          bankOrBrand: priorAutopay?.bankOrBrand ?? null,
          mandateId: priorAutopay?.mandateId ?? null,
          consentedAt: priorAutopay?.consentedAt ?? null,
        })
        sendJson(response, 502, { error: 'autopay_invite_failed', message: inviteResult.error })
        return
      }
      await appDataStore.recordActivity(session.user.id, 'autopay_invited', autopayClient.name)
      sendJson(response, 200, { enrollment: autopaySummary(invited) })
      return
    }

    // GET /api/autopay/attempts — the latest autopay attempt per invoice, for the
    // month run's badges (owner only), and whether charging is switched on.
    // Never the intent id: the row says what happened, not how to find it.
    if (normalizedPath === '/api/autopay/attempts' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see autopay' })
        return
      }
      const latestAttempts = [...latestAttemptByInvoice(await appDataStore.listAutopayAttempts()).values()]
      sendJson(response, 200, {
        chargingEnabled: autopayChargingEnabled(),
        attempts: latestAttempts.map((attempt) => ({
          invoiceId: attempt.invoiceId,
          attemptNo: attempt.attemptNo,
          status: attempt.status,
          errorCode: attempt.errorCode,
          error: attempt.error,
          updatedAt: attempt.updatedAt,
        })),
      })
      return
    }

    // POST /api/invoices/:id/autopay/charge-again — the owner's explicit "Charge
    // again" after an autopay attempt FAILED (owner only).
    //
    // Never automatic, and never a retry of the same attempt: it claims the NEXT
    // attempt number, which `claimAutopayAttempt` allows only when the one before
    // it failed and the invoice is still sent for the same amount - so pressing it
    // twice, from two windows, charges once. Behind the same kill switch as the
    // charge on send.
    const autopayChargeAgainMatch = normalizedPath.match(
      /^\/api\/invoices\/([^/]+)\/autopay\/charge-again$/,
    )
    if (autopayChargeAgainMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can charge an invoice' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const chargeAgainContentType = String(request.headers['content-type'] || '')
      if (!chargeAgainContentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (!autopayChargingEnabled()) {
        sendJson(response, 409, {
          error: 'autopay_charging_off',
          message: autopayRefusalWords('charging_off'),
        })
        return
      }
      if (!isStripeConfigured()) {
        sendJson(response, 503, {
          error: 'stripe_unavailable',
          message: 'Stripe is not connected yet, so nothing can be charged.',
        })
        return
      }
      const chargeAgainInvoiceId = decodeURIComponent(autopayChargeAgainMatch[1])
      const chargeAgainAttempts = await appDataStore.listAutopayAttempts({
        invoiceId: chargeAgainInvoiceId,
      })
      const lastAttempt = latestAttemptByInvoice(chargeAgainAttempts).get(chargeAgainInvoiceId)
      if (!lastAttempt || lastAttempt.status !== 'failed') {
        sendJson(response, 409, {
          error: 'autopay_not_failed',
          message: autopayRefusalWords('previous_attempt_not_failed'),
        })
        return
      }
      const chargeAgain = await runAutopayCharge({
        store: appDataStore,
        stripe: stripeClient(),
        invoiceId: chargeAgainInvoiceId,
        attemptNo: Number(lastAttempt.attemptNo) + 1,
        notifyOwners: autopayOwnerNotifier(request),
      })
      if (chargeAgain.reason === 'no_invoice') {
        sendJson(response, 404, { error: 'Invoice not found' })
        return
      }
      if (!chargeAgain.charged) {
        // 'failed' means Stripe was asked and said no: the attempt is recorded
        // and that sentence is on the invoice. Everything else is a refusal
        // before Stripe was asked.
        sendJson(response, 409, {
          error: 'autopay_not_charged',
          message:
            chargeAgain.reason === 'failed'
              ? 'Stripe refused the charge. The reason is on the invoice.'
              : (chargeAgain.message ?? autopayRefusalWords(chargeAgain.reason)),
        })
        return
      }
      await appDataStore.recordActivity(
        session.user.id,
        'autopay_charged_again',
        chargeAgainInvoiceId,
      )
      const chargedAgainInvoice = (await appDataStore.listInvoices()).find(
        (entry) => entry.id === chargeAgainInvoiceId,
      )
      sendJson(response, 200, { invoice: await withCoverageChangeable(chargedAgainInvoice) })
      return
    }

    // POST /api/invoices/:id/autopay/check — "Check with Stripe" on an automatic
    // payment attempt that is stuck at claimed (owner only): the server died
    // between the claim and the charge, or the charge ended in an error that does
    // not say whether it reached Stripe. Asks Stripe what it holds for the invoice
    // (`reconcileAutopayAttempt`): an existing payment is adopted and carried on by
    // the webhook; none means nothing was charged and the attempt is failed, which
    // frees void, the payment link and Charge again. It never creates a charge.
    const autopayCheckMatch = normalizedPath.match(/^\/api\/invoices\/([^/]+)\/autopay\/check$/)
    if (autopayCheckMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can check an automatic payment' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const checkContentType = String(request.headers['content-type'] || '')
      if (!checkContentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (!isStripeConfigured()) {
        sendJson(response, 503, {
          error: 'stripe_unavailable',
          message: 'Stripe is not connected yet, so there is nothing to check.',
        })
        return
      }
      const checkInvoiceId = decodeURIComponent(autopayCheckMatch[1])
      const checked = await reconcileAutopayAttempt({
        store: appDataStore,
        stripe: stripeClient(),
        invoiceId: checkInvoiceId,
      })
      if (checked.outcome === 'not_stuck') {
        sendJson(response, 409, {
          error: 'autopay_not_stuck',
          message: 'There is no unconfirmed automatic payment on this invoice.',
        })
        return
      }
      if (checked.outcome === 'stripe_unreachable') {
        sendJson(response, 502, {
          error: 'stripe_unreachable',
          message: `Stripe could not be reached, so nothing was changed. ${checked.message ?? ''}`.trim(),
        })
        return
      }
      await appDataStore.recordActivity(session.user.id, 'autopay_checked', checkInvoiceId)
      const checkedInvoice = (await appDataStore.listInvoices()).find(
        (entry) => entry.id === checkInvoiceId,
      )
      sendJson(response, 200, {
        outcome: checked.outcome,
        message: checked.message,
        invoice: checkedInvoice ? await withCoverageChangeable(checkedInvoice) : null,
      })
      return
    }

    // POST /api/stripe/webhook — Stripe tells us money moved.
    //
    // UNAUTHENTICATED BY NECESSITY (Stripe cannot hold a session), so the
    // signature check is the entire security boundary. It runs on the RAW bytes
    // before anything is parsed, and an event that fails it is discarded
    // without touching an invoice.
    if (normalizedPath === '/api/stripe/webhook' && request.method === 'POST') {
      if (!isStripeWebhookConfigured()) {
        // No secret means we cannot tell Stripe from anyone else. Refuse rather
        // than trust the body.
        sendJson(response, 503, { error: 'Stripe webhooks are not configured' })
        return
      }
      let rawBody
      try {
        rawBody = await readRawBody(request)
      } catch {
        sendJson(response, 400, { error: 'Could not read body' })
        return
      }
      const event = verifyStripeEvent(rawBody, request.headers['stripe-signature'])
      if (!event) {
        console.warn('[stripe] rejected a webhook with an invalid signature')
        sendJson(response, 400, { error: 'Invalid signature' })
        return
      }

      // Retries and out-of-order delivery are normal. Returning 200 for an
      // event we have already handled stops Stripe retrying forever WITHOUT
      // applying it twice.
      //
      // The id is ledgered BEFORE the payment is applied, on purpose: it is what
      // stops two concurrent deliveries of one event both applying it and both
      // emailing the client. The price is that a delivery which then fails to
      // apply would be answered "duplicate" on Stripe's retry and the payment
      // lost for good - so a failure BEFORE the payment was applied takes the id
      // back out of the ledger (`forgetStripeEvent`, in the catch below) and
      // answers 500, and Stripe's retry applies it.
      const isNewEvent = await appDataStore.recordStripeEventOnce(event.id, event.type)
      if (!isNewEvent) {
        sendJson(response, 200, { received: true, duplicate: true })
        return
      }

      // The invoice AS IT NOW STANDS, once the payment has been applied, plus
      // which channel paid it. Both are read after the try below, by the
      // client-email step — which is deliberately outside it, because an email
      // problem must never turn a payment we have already recorded into a 500
      // that makes Stripe replay it.
      let settledInvoice = null
      let settledByCard = false
      // Set when the payment is one WE charged to a saved method (autopay), which
      // is what puts the way to turn it off on the receipt.
      let settledByAutopay = false
      // Flips the moment an apply call RETURNS (a null answer - the invoice is
      // gone or void - counts: there is nothing a retry could apply). It is what
      // the catch below reads to tell "the payment was not applied, take the
      // event back so Stripe's retry applies it" from "it was applied and
      // something after it failed" - which must NOT be redelivered, or the
      // owners are told twice.
      let paymentApplied = false
      // The invoice the event named, as first found. Read after the try by the
      // voided-invoice step, which needs its id when the apply answered null.
      let lookedUpInvoice = null
      // The advance portion of a combined payment (invoice + advance on one
      // link): what was recorded on `payment_intent.succeeded`, or what the
      // session collected for it on `checkout.session.completed`. The amount
      // check below expects the invoice total PLUS this.
      let settledAdvanceCents = 0
      const applyPayment = async (invoiceId, patch) => {
        const settled = await appDataStore.applyInvoicePayment(invoiceId, patch)
        paymentApplied = true
        return settled
      }

      try {
        // A SETUP event - a client saving a bank account or card for autopay -
        // names a client and never an invoice. It is recognized and handled
        // BEFORE the invoice lookup, and by code that is not handed the means to
        // touch an invoice: a setup that fell into the payment path below could
        // be matched by an id and applied as money. A failure here (Stripe
        // unreachable, the enrollment write failing) falls to the catch, which
        // takes the event back out of the ledger so Stripe's retry applies it.
        if (classifySetupEvent(event)) {
          const setupApplied = await applyAutopaySetupEvent({
            store: appDataStore,
            stripe: stripeClient(),
            event,
          })
          if (setupApplied.notify) {
            const enrolledName =
              (await appDataStore.getClientNameById(setupApplied.notify.clientId).catch(() => '')) ||
              'A client'
            await notifyOwnersAboutAutopay(request, 'autopay_enrolled', {
              clientId: setupApplied.notify.clientId,
              message: `${enrolledName} set up automatic payments (${autopayMethodWords(setupApplied.notify.summary)}).`,
            })
          }
          sendJson(response, 200, { received: true, setup: true })
          return
        }

        // A REFUND or a DISPUTE on a payment we took (`charge.refunded`,
        // `charge.dispute.created`) names a charge and its payment intent - no
        // invoice id - and must never reach the payment path below, which would
        // read it as money arriving. It is handled here, before the invoice
        // lookup, by code that only NOTICES: it tells the owners (and leaves a
        // note on the credit's source invoice when the payment became a credit on
        // account) and never voids a credit or touches an invoice's status or
        // money. The event id was ledgered above, so a redelivery is answered
        // `duplicate` before this; a store failure here falls to the catch, which
        // takes the event back out of the ledger so Stripe's retry runs it again.
        if (isPaymentReversalEvent(event)) {
          const advanceHeld = await appDataStore.recordAdvanceReversal(event)
          const reversal = await flagPaymentReversal({
            store: appDataStore,
            notify,
            event,
            advanceHeld,
            appPublicUrl: getPublicAppUrl(request),
          })
          sendJson(response, 200, { received: true, matched: reversal.matched })
          return
        }

        const object = event.data?.object ?? {}
        // An ADVANCE-ONLY payment (the advance's own page or link) names a request
        // and no invoice. A payment that names BOTH paid an invoice whose link
        // carried the advance (one link, one payment): it runs the invoice path
        // below, which then records the advance portion.
        if (object.metadata?.advancePaymentRequestId && !object.metadata?.invoiceId) {
          if (event.type === 'payment_intent.succeeded') {
            await appDataStore.recordAdvancePayment({ requestId: object.metadata.advancePaymentRequestId, receivedOn: dateOnlyInZone(new Date(event.created * 1000)) }, null, object)
            paymentApplied = true
            // The receipt is durable. Closing old links is retried by collection
            // and cancellation routes if Stripe is temporarily unavailable.
            await closeAdvanceSessions(appDataStore, object.metadata.advancePaymentRequestId).catch((error) => console.error('[advance payments] stale link cleanup failed:', error))
          }
          sendJson(response, 200, { received: true, advancePayment: true })
          return
        }
        const metaInvoiceId = object.metadata?.invoiceId ?? null
        const invoice = await appDataStore.findInvoiceByStripeRef({
          invoiceId: metaInvoiceId,
          checkoutSessionId: event.type === 'checkout.session.completed' ? object.id : null,
          paymentIntentId:
            typeof object.payment_intent === 'string' ? object.payment_intent : object.id ?? null,
        })
        if (!invoice) {
          // Acknowledge anyway: an event for an invoice we cannot find is not
          // something Stripe can fix by retrying.
          console.warn('[stripe] event for an unknown invoice', event.type, metaInvoiceId)
          sendJson(response, 200, { received: true, matched: false })
          return
        }

        lookedUpInvoice = invoice

        // Which channel paid, and which link that leaves stale. A card-enabled
        // client holds two live sessions for one invoice and the two are treated
        // differently — only the card one adds a fee line.
        const { isCard: isCardChannel, siblingSessionId } = resolveWebhookChannel({
          eventType: event.type,
          object,
          invoice,
        })
        // An AGREED advance the card link carried was charged its fee too (worked
        // on invoice + advance); the whole fee goes on the invoice of record.
        const linkAdvanceCents = object.metadata?.advancePaymentRequestId ? Number(object.metadata.advanceCents) || 0 : 0
        // Appended by the store only if the invoice does not already carry one,
        // so the two events a single card payment fires cannot add it twice.
        const cardFeeLines = isCardChannel ? [cardProcessingFeeLine(invoice, linkAdvanceCents)] : []
        settledByCard = isCardChannel
        settledByAutopay = object.metadata?.autopay === '1'

        if (event.type === 'checkout.session.completed') {
          // ACH does not settle here — it clears in about 4 business days, so
          // this is 'processing', not 'paid'. A card payment passes through the
          // same state, just far more briefly.
          settledInvoice = await applyPayment(invoice.id, {
            status: 'processing',
            // The card session must NOT overwrite the ACH column: both ids are
            // needed, and losing one means the sibling below can never be
            // expired.
            ...(isCardChannel
              ? { cardCheckoutSessionId: object.id }
              : { checkoutSessionId: object.id }),
            paymentIntentId:
              typeof object.payment_intent === 'string' ? object.payment_intent : undefined,
            appendLines: cardFeeLines,
          })
          // Nothing is recorded for an advance here (a bank payment has only
          // been authorized); the session's total still includes it.
          settledAdvanceCents = combinedAdvanceCents({ eventType: event.type, object, invoice, isCard: isCardChannel })
          // One of the two links has now been used. Retire the OTHER one: a
          // client holding both emails could otherwise pay the same invoice
          // twice, once per channel. Best effort — an already-expired or
          // already-completed sibling is not a reason to fail the webhook.
          if (siblingSessionId) await expireCheckoutSession(siblingSessionId)
        } else if (event.type === 'payment_intent.succeeded') {
          settledInvoice = await applyPayment(invoice.id, {
            status: 'paid',
            paidAt: new Date((event.created ?? Math.floor(Date.now() / 1000)) * 1000).toISOString(),
            paymentIntentId: object.id,
            paymentMethod: object.payment_method_types?.[0] ?? 'us_bank_account',
            appendLines: cardFeeLines,
          })
          // ONE payment for the invoice and the advance its link carried: the
          // advance portion becomes a receipt (keyed on this intent, so a
          // redelivery writes nothing new). Only when the invoice payment itself
          // applied: a second payment on a paid invoice, or money for a voided
          // one, is flagged whole for the owners below. A failure here takes the
          // event back out of the ledger itself (`...OrRelease`) and tells the
          // owners, so Stripe's retry records the advance; the invoice apply
          // replays harmlessly on the same intent.
          if (settledInvoice && !settledInvoice.duplicatePayment && object.metadata?.advancePaymentRequestId) {
            settledAdvanceCents = await settleCombinedAdvanceOrRelease({
              store: appDataStore,
              event,
              invoice,
              isCard: isCardChannel,
              receivedOn: dateOnlyInZone(new Date((event.created ?? Math.floor(Date.now() / 1000)) * 1000)),
              notifyOwners: async (message) => {
                const members = await appDataStore.getTeamMembers()
                for (const owner of members.filter((member) => member.role === 'owner')) {
                  await notify(appDataStore, owner.id, 'invoice_amount_mismatch', {
                    message,
                    subject: `Advance payment needs a look: invoice ${invoice.number ?? invoice.id}`,
                    link: invoicePeriodLink(invoice),
                    clientId: invoice.clientId,
                    appPublicUrl: getPublicAppUrl(request),
                  })
                }
              },
            })
          }
          // An autopay attempt's own record: settled by Stripe's word, which
          // overrides anything the charge step guessed. Best effort, never throws.
          if (settledByAutopay) {
            await recordAutopayAttemptEvent({
              store: appDataStore,
              stripe: stripeClient(),
              invoice,
              intent: object,
              outcome: 'succeeded',
            })
          }
        } else if (event.type === 'payment_intent.payment_failed') {
          // An autopay attempt that failed is recorded FIRST, whatever the invoice
          // has since become: the attempt's own history is true regardless, and a
          // bank return of debit_not_authorized / account_closed / no_account turns
          // autopay off for the client (best effort, never throws).
          if (settledByAutopay) {
            await recordAutopayAttemptEvent({
              store: appDataStore,
              stripe: stripeClient(),
              invoice,
              intent: object,
              outcome: 'failed',
              notifyOwners: autopayOwnerNotifier(request),
            })
          }
          // Back to 'sent': it was invoiced and is still owed. Owners are told,
          // because a failed ACH debit is something a person has to chase.
          //
          // A failure that was FORGOTTEN and redelivered can arrive hours after
          // the invoice moved on, and then it no longer applies: the invoice is
          // already paid, or the client has since started a different payment
          // that is going through (the invoice is 'processing' on another
          // payment intent). Putting it back to 'sent', pointing it at the dead
          // intent and telling the owners would all be wrong, so it is
          // acknowledged and dropped.
          //
          // A different intent only supersedes while the invoice is MID-PAYMENT.
          // A 'sent' invoice is tied to no live intent: it carries whichever
          // attempt failed last, and the pay link mints a new session (a new
          // intent) on every click, so a client's second decline always arrives
          // on a new intent. That one is genuine - applied, logged, announced -
          // as is a first decline (nothing stored) or one on the same intent.
          if (
            invoice.status === 'paid' ||
            (invoice.status === 'processing' &&
              invoice.stripePaymentIntentId &&
              invoice.stripePaymentIntentId !== object.id)
          ) {
            console.warn(
              `[stripe] ignored a stale payment_failed (${object.id}) for invoice ${invoice.id}: ${invoice.status === 'paid' ? 'already paid' : `now processing on ${invoice.stripePaymentIntentId}`}`,
            )
            // A failure for the intent of a second bank payment we flagged on this
            // PAID invoice means nothing arrived: clear the flag, say so.
            await clearDuplicatePaymentOnFailure({
              store: appDataStore,
              notify,
              event,
              invoice,
              appPublicUrl: getPublicAppUrl(request),
            })
            sendJson(response, 200, { received: true, ignored: 'stale_payment_failure' })
            return
          }
          // `onlyIfPaymentIntent` makes the STORE refuse, on the locked row, to
          // let this failure move an invoice that has since gone 'processing' on
          // another payment intent (the look above is unlocked and can be a save
          // old). The store's refusal looks, to this route, like an invoice that
          // is still on a different intent - a normal apply writes THIS event's
          // intent onto the row - which is what the check below recognizes.
          const failedInvoice = await applyPayment(invoice.id, {
            status: 'sent',
            paymentIntentId: object.id,
            onlyIfPaymentIntent: object.id,
          })
          // The store has the final say (paid is sticky, void is untouched, a
          // superseded intent is left alone): when it left the invoice paid - the
          // payment landed while this ran - or on a different intent, or there is
          // nothing to write on, there is no failure to log or announce.
          if (
            !failedInvoice ||
            failedInvoice.status === 'paid' ||
            failedInvoice.stripePaymentIntentId !== object.id
          ) {
            console.warn(
              `[stripe] ignored a payment_failed (${object.id}) for invoice ${invoice.id}: it no longer applies`,
            )
            // The same, for a payment that landed while this ran: the store's own
            // row is the invoice to look at.
            await clearDuplicatePaymentOnFailure({
              store: appDataStore,
              notify,
              event,
              invoice: failedInvoice,
              appPublicUrl: getPublicAppUrl(request),
            })
            sendJson(response, 200, { received: true, ignored: 'stale_payment_failure' })
            return
          }
          const failureMessage = object.last_payment_error?.message ?? 'the payment was declined'
          // The status move above leaves no trace — once the bell is cleared
          // the row reads "Sent" as if nobody had tried. The log entry is what
          // puts the invoice in the month run's "Payment failed" tab until she
          // sends it again or the client pays another way.
          //
          // Best effort, on purpose: the payment has been applied by now, so
          // the event stays ledgered and a 500 here would NOT be retried into a
          // second chance - Stripe's retry answers `duplicate` and never reaches
          // this line again. A log write that fails must not also cost the
          // owners the notification below, which is the one thing they cannot
          // get back.
          await appDataStore
            .recordInvoicePaymentFailure(invoice.id, {
              at: new Date((event.created ?? Math.floor(Date.now() / 1000)) * 1000).toISOString(),
              paymentIntentId: object.id,
              detail: failureMessage,
            })
            .catch((error) => console.error('[stripe] payment-failure log write failed:', error))
          const failedClientName =
            (await appDataStore.getClientNameById(invoice.clientId).catch(() => '')) || 'a client'
          const members = await appDataStore.getTeamMembers()
          for (const owner of members.filter((member) => member.role === 'owner')) {
            await notify(appDataStore, owner.id, 'invoice_payment_failed', {
              message: `Payment failed on invoice ${invoice.number ?? invoice.id} to ${failedClientName} — ${failureMessage}`,
              link: invoicePeriodLink(invoice),
              clientId: invoice.clientId,
              appPublicUrl: getPublicAppUrl(request),
            })
          }
        }
      } catch (error) {
        console.error('[stripe] webhook handling failed:', error)
        // The event was ledgered before anything was applied, so Stripe's retry
        // of a 500 would be answered "duplicate" and never reach the apply - the
        // payment would be lost. When the payment was NOT applied (the apply
        // threw, or the lookup before it did), take the id back out of the
        // ledger so the retry is processed as new; apply is idempotent on a
        // replay (absolute sets, paid is sticky, the card fee line is added
        // once). When it WAS applied, the event stays ledgered: whatever failed
        // afterwards must not be redelivered into a second notification.
        if (!paymentApplied) {
          try {
            await appDataStore.forgetStripeEvent(event.id)
          } catch (forgetError) {
            console.error(
              `[stripe] could not forget event ${event.id}; its retry will be answered duplicate and the payment is NOT recorded:`,
              forgetError,
            )
          }
        }
        sendJson(response, 500, { error: 'webhook_failed' })
        return
      }

      // What the money that arrived says about the invoice, once the apply has
      // answered. All three steps run only AFTER the apply returned, and never
      // throw: they must not turn a recorded payment into a 500, nor into a forget
      // of the event, so a redelivery cannot flag or notify twice.
      //  - a SECOND payment on an already-paid invoice (the store applied nothing
      //    and says so): recorded as an unhandled payment, reason 'duplicate';
      //  - a normal apply: flagged when what Stripe collected differs from the
      //    invoice as it now stands (lib/payment-amount-mismatch.js);
      //  - an apply that answered null for a payment (the invoice is void, or
      //    gone): money for a voided invoice is logged and the owners told.
      if (event.type === 'checkout.session.completed' || event.type === 'payment_intent.succeeded') {
        if (settledInvoice?.duplicatePayment) {
          await flagDuplicatePayment({
            store: appDataStore,
            notify,
            event,
            invoice: settledInvoice,
            isCard: settledByCard,
            appPublicUrl: getPublicAppUrl(request),
            // A combined payment's advance part is in this amount: say so.
            advanceNote: await duplicateAdvanceNote(event, lookedUpInvoice, settledByCard),
          })
        } else if (settledInvoice) {
          await flagPaymentAmountMismatch({
            store: appDataStore,
            notify,
            event,
            invoice: settledInvoice,
            appPublicUrl: getPublicAppUrl(request),
            // Invoice total (+ card fee) + the advance this payment carried.
            advanceCents: settledAdvanceCents,
          })
        } else if (paymentApplied && lookedUpInvoice) {
          await flagPaymentOnVoidedInvoice({
            store: appDataStore,
            notify,
            event,
            invoice: lookedUpInvoice,
            isCard: settledByCard,
            getInvoice: async (id) =>
              (await appDataStore.listInvoices()).find((entry) => entry.id === id) ?? null,
            appPublicUrl: getPublicAppUrl(request),
            advanceNote: await duplicateAdvanceNote(event, lookedUpInvoice, settledByCard),
          })
        }
      }

      // Tell the CLIENT their money arrived: an acknowledgment when a bank
      // payment is authorized, a receipt — with the PAID invoice attached —
      // when it settles. Card settles at once, so it gets the receipt only.
      //
      // Everything here is best-effort. The payment is already recorded; a mail
      // provider having a bad afternoon is not a reason to make Stripe replay
      // the event, so this cannot fail the webhook.
      // A real status change, or the replay of a combined payment whose advance
      // write failed (released for redelivery): that replay changes no status but
      // may still owe the client the receipt. The email log keeps it to one. A
      // second payment on a paid invoice (a duplicate) is never receipted here.
      const paymentEmailDue =
        Boolean(settledInvoice) &&
        !settledInvoice.duplicatePayment &&
        paymentEmailOwed({ statusChanged: settledInvoice.statusChanged, eventType: event.type, object: event.data?.object })
      if (
        settledInvoice &&
        paymentEmailDue &&
        paymentEmailKindFor(settledInvoice.status, { isCard: settledByCard })
      ) {
        try {
          const paidData = await appDataStore.read()
          const paidClient = (paidData.clients ?? []).find(
            (entry) => entry.id === settledInvoice.clientId,
          )
          // Same addressing rule as Send: a billing master's receipt goes to the
          // sub it names. Unset means nobody is told rather than everybody —
          // said out loud in the log, because a webhook has no one to answer to.
          const paidAddressee = invoiceEmailAddressee(paidClient, paidData.clients ?? [])
          if (paidClient && paidAddressee.refusal) {
            console.warn('[stripe] payment email skipped:', paidAddressee.refusal.message)
          } else if (paidClient?.invoiceNoEmail) {
            // Never emailed means NEVER: not even the receipt for a payment that
            // somehow arrived (a link opened before the switch went on). Said in
            // the log, because a webhook has no one to answer to.
            console.warn(
              `[stripe] payment email skipped: ${paidClient.name} is never emailed (invoice ${settledInvoice.number ?? settledInvoice.id})`,
            )
          } else if (paidClient) {
            const paidFirmSettings = await appDataStore.getFirmSettings().catch(() => null)
            // The receipt for a payment WE charged to a saved method carries the
            // way to turn that off; every other receipt is what it always was.
            const paidEnrollment = settledByAutopay
              ? await appDataStore.getClientAutopay(settledInvoice.clientId).catch(() => null)
              : null
            await sendInvoicePaymentEmail({
              invoice: settledInvoice,
              client: paidAddressee.addressee,
              contacts: paidData.contacts ?? [],
              firmName: paidFirmSettings?.name || undefined,
              statusChanged: paymentEmailDue,
              isCard: settledByCard,
              // What this payment brought toward an advance its link carried, so
              // the email states what was actually charged.
              advance: await paymentAdvanceForEmail(settledInvoice, event.data?.object, settledAdvanceCents),
              // Rebuilt AFTER the payment landed, so it carries the PAID stamp
              // and — for a card payment — the fee line the store just appended.
              buildPdf: async () => [
                {
                  filename: invoicePdfFilename(settledInvoice),
                  content: await buildInvoicePdf({
                    invoice: settledInvoice,
                    client: paidClient,
                    firmSettings: paidFirmSettings,
                    // What THIS payment brought toward an attached advance (none
                    // when the payer removed it or the link did not carry it).
                    advanceText: {
                      settlement: { advanceCents: settledAdvanceCents, pending: settledInvoice.status !== 'paid' },
                    },
                  }),
                },
              ],
              sendEmail: sendInvoiceEmail,
              recordSent: (id, entry) => appDataStore.recordInvoiceSent(id, entry),
              withdrawUrl:
                paidEnrollment?.status === 'enrolled' && paidEnrollment.setupToken
                  ? `${getPublicAppUrl(request)}/autopay/${paidEnrollment.setupToken}/withdraw`
                  : '',
            })
          }
        } catch (error) {
          console.error('[stripe] payment email failed after the payment landed:', error)
        }
      }

      sendJson(response, 200, { received: true })
      return
    }

    // POST /api/resend/webhook — the mail provider tells us what became of an
    // invoice email: delivered, delayed, bounced, or marked as spam.
    //
    // UNAUTHENTICATED BY NECESSITY, on exactly the terms the Stripe webhook
    // above is: Resend cannot hold a session, so the Svix signature over the
    // RAW bytes is the whole security boundary, and it runs before anything is
    // parsed. Without it, anyone on the internet could write "bounced" into a
    // client's invoice history.
    //
    // It NEVER changes an invoice's status. A bounce does not un-send an
    // invoice — it went out, the clock is running, and what is wrong is the
    // address. The store refuses to touch status from here too.
    if (normalizedPath === '/api/resend/webhook' && request.method === 'POST') {
      if (!isResendWebhookConfigured()) {
        // No secret means we cannot tell Resend from anyone else. Refuse rather
        // than trust the body — the same answer the Stripe endpoint gives.
        sendJson(response, 503, { error: 'Resend webhooks are not configured' })
        return
      }
      let rawBody
      try {
        rawBody = await readRawBody(request)
      } catch {
        sendJson(response, 400, { error: 'Could not read body' })
        return
      }
      const resendEvent = verifyResendWebhook(rawBody, request.headers)
      if (!resendEvent) {
        console.warn('[resend] rejected a webhook with an invalid signature')
        sendJson(response, 400, { error: 'Invalid signature' })
        return
      }

      const deliveryEvent = resendDeliveryEventFor(resendEvent.type)
      if (!deliveryEvent) {
        // Opens, clicks, contact changes. Acknowledged so Resend stops asking,
        // and recorded nowhere.
        sendJson(response, 200, { received: true, ignored: true })
        return
      }

      try {
        const eventData = resendEvent.data ?? {}
        const providerId = typeof eventData.email_id === 'string' ? eventData.email_id : null
        // Tags come BACK as an object keyed by name, not as the array we sent —
        // but accept the array form too, so a payload-shape change degrades to
        // the providerId fallback only if BOTH are absent.
        const tagBag = Array.isArray(eventData.tags)
          ? Object.fromEntries(eventData.tags.map((tag) => [tag?.name, tag?.value]))
          : (eventData.tags ?? {})
        // A proposal email carries a proposal_id tag: its events go on the
        // proposal's own log (never its status), and nowhere near an invoice.
        if (typeof tagBag.proposal_id === 'string' && tagBag.proposal_id) {
          const matched = await recordProposalDelivery(
            request,
            tagBag.proposal_id,
            deliveryEvent,
            resendEvent,
          )
          sendJson(response, 200, { received: true, matched })
          return
        }
        // An engagement letter carries an engagement_id tag: its events go on the
        // engagement's own log (never its status), and nowhere near an invoice.
        if (typeof tagBag.engagement_id === 'string' && tagBag.engagement_id) {
          const matched = await recordEngagementDelivery(request, tagBag.engagement_id, deliveryEvent, resendEvent)
          sendJson(response, 200, { received: true, matched })
          return
        }
        // A questionnaire email carries a questionnaire_id tag: its events go on
        // the questionnaire's own log (never its status), and nowhere near an
        // invoice. Before the invoice lookup below, which would otherwise take
        // the first unknown tag for a missing invoice.
        if (typeof tagBag.questionnaire_id === 'string' && tagBag.questionnaire_id) {
          const matched = await recordQuestionnaireDelivery(
            request,
            tagBag.questionnaire_id,
            deliveryEvent,
            resendEvent,
          )
          sendJson(response, 200, { received: true, matched })
          return
        }
        // Internal mail (notifications, sign-in links, reports) carries
        // `kind: internal` and is about no invoice: nothing to file, nothing
        // worth a warning, and no reason to scan the invoices for it.
        if (tagBag.kind === INTERNAL_EMAIL_KIND) {
          sendJson(response, 200, { received: true, matched: false, internal: true })
          return
        }
        const taggedInvoiceId =
          typeof tagBag.invoice_id === 'string' ? tagBag.invoice_id : null
        // The tag is the answer when it is there. The provider id is the
        // fallback for a message sent before tagging existed, or one whose id
        // could not be sanitized into a legal tag value.
        const deliveryInvoice =
          (taggedInvoiceId
            ? ((await appDataStore.listInvoices()).find((entry) => entry.id === taggedInvoiceId) ??
              null)
            : null) ??
          (providerId ? await appDataStore.findInvoiceByEmailProviderId(providerId) : null)
        if (!deliveryInvoice) {
          // Mail that never named an invoice (sent before internal mail was
          // tagged, say) is not a problem to report on every event: answered
          // quietly. Only a tagged invoice id with no invoice behind it warns.
          if (!taggedInvoiceId) {
            sendJson(response, 200, { received: true, matched: false })
            return
          }
          // 200 anyway: an event about a message we cannot place is not
          // something Resend can fix by retrying it for three days.
          console.warn(
            '[resend] event for an unknown invoice',
            resendEvent.type,
            taggedInvoiceId,
            providerId,
          )
          sendJson(response, 200, { received: true, matched: false })
          return
        }

        const bounceDetail =
          deliveryEvent === 'bounced' || deliveryEvent === 'complained'
            ? String(eventData.bounce?.message ?? eventData.bounce?.type ?? '')
            : ''
        // Resend retries until it gets a 200, so the SAME notice arrives more
        // than once. The store is idempotent on (providerId, event); this is
        // the same question asked one step earlier, so a retry cannot notify
        // the owners a second time either.
        const alreadyLogged = (deliveryInvoice.emailLog ?? []).some(
          (entry) =>
            entry?.kind === 'delivery' &&
            entry?.event === deliveryEvent &&
            (entry?.providerId ?? null) === providerId,
        )

        await appDataStore.recordInvoiceDeliveryEvent(deliveryInvoice.id, {
          event: deliveryEvent,
          at: resendEvent.created_at ?? null,
          providerId,
          to: Array.isArray(eventData.to) ? eventData.to : [eventData.to].filter(Boolean),
          detail: bounceDetail,
        })

        // A bounce or a spam complaint is a person's problem, not a log line:
        // the client did not get their bill and somebody has to fix an address
        // or ask them to allow the sender. Every owner is told, once.
        if (!alreadyLogged && (deliveryEvent === 'bounced' || deliveryEvent === 'complained')) {
          const deliveryClientName =
            (await appDataStore.getClientNameById(deliveryInvoice.clientId).catch(() => '')) ||
            'a client'
          const what = deliveryEvent === 'bounced' ? 'bounced' : 'was marked as spam'
          const members = await appDataStore.getTeamMembers()
          for (const owner of members.filter((member) => member.role === 'owner')) {
            await notify(appDataStore, owner.id, 'invoice_email_bounced', {
              message: `Invoice ${deliveryInvoice.number ?? deliveryInvoice.id} to ${deliveryClientName} ${what}${
                bounceDetail ? `: ${bounceDetail}` : ''
              }`,
              link: '/invoices',
              clientId: deliveryInvoice.clientId,
              appPublicUrl: getPublicAppUrl(request),
            })
          }
        }
      } catch (error) {
        // A 500 makes Resend retry, which is right for a transient failure —
        // the idempotency above means the retry cannot double-log or notify
        // twice.
        console.error('[resend] webhook handling failed:', error)
        sendJson(response, 500, { error: 'webhook_failed' })
        return
      }

      sendJson(response, 200, { received: true })
      return
    }

    // POST /api/signwell/webhook - SignWell tells us a document it holds for us moved
    // (featreq-56d39567; lib/signwell-webhook.js, docs/signwell.md).
    //
    // UNAUTHENTICATED BY NECESSITY, on the same terms as the Stripe and Resend webhooks
    // above: SignWell cannot hold a session or send our Origin, so the event hash
    // (HMAC of the type and time, keyed by the webhook id) is the boundary - and since it
    // covers only those two, the handler re-reads the document before it acts. Answers
    // 503 until SIGNWELL_WEBHOOK_ID is set. A finished document's slow part (the signed
    // PDF, marking the engagement signed, telling the owners) runs AFTER the 200 is sent.
    if (normalizedPath === '/api/signwell/webhook' && request.method === 'POST') {
      let rawBody
      try {
        // An event is a few hundred bytes: refuse anything big before reading it all.
        rawBody = await readRawBody(request, SIGNWELL_WEBHOOK_MAX_BYTES)
      } catch (error) {
        if (error?.statusCode === 413) sendJson(response, 413, { error: 'Request body too large' })
        else sendJson(response, 400, { error: 'Could not read body' })
        return
      }
      const handled = await handleSignwellWebhook({
        rawBody,
        webhookId: process.env.SIGNWELL_WEBHOOK_ID,
        deps: signwellFinishDeps(request),
      })
      sendJson(response, handled.status, handled.body)
      // An event that changed something: the open pages read the request again.
      if (handled.body.received && !handled.body.duplicate && !handled.body.ignored && !handled.body.refetch) {
        broadcastDataChanged()
      }
      if (handled.after) {
        setImmediate(() => {
          handled.after().catch((error) => console.error('[signwell] finishing a document failed:', error?.message || error))
        })
      }
      return
    }

    // POST /api/esignatures/webhook - eSignatures.io tells us a contract it holds for us moved
    // (task 18; lib/esignatures-webhook.js, docs/esignatures.md). The URL is set in eSignatures.io's
    // own dashboard (it has no webhook API).
    //
    // UNAUTHENTICATED BY NECESSITY, like the webhooks above: the boundary is the X-Signature-SHA256
    // header, an HMAC-SHA256 of the raw body keyed with ESIGNATURES_SECRET_TOKEN, checked by the handler
    // on the exact bytes before anything is parsed. Answers 503 until the token is set. A signed
    // contract's slow part (the signed PDF, signing the letter, telling the owners) runs AFTER the 200.
    if (normalizedPath === '/api/esignatures/webhook' && request.method === 'POST') {
      let rawBody
      try {
        rawBody = await readRawBytes(request, SIGNWELL_WEBHOOK_MAX_BYTES)
      } catch (error) {
        if (error?.statusCode === 413) sendJson(response, 413, { error: 'Request body too large' })
        else sendJson(response, 400, { error: 'Could not read body' })
        return
      }
      const handled = await handleEsignaturesWebhook({
        rawBody,
        signature: request.headers['x-signature-sha256'],
        token: process.env.ESIGNATURES_SECRET_TOKEN,
        deps: esignaturesFinishDeps(request),
      })
      sendJson(response, handled.status, handled.body)
      if (handled.body.received && !handled.body.duplicate && !handled.body.ignored) {
        broadcastDataChanged()
      }
      if (handled.after) {
        setImmediate(() => {
          handled.after().catch((error) => console.error('[esignatures] finishing a contract failed:', error?.message || error))
        })
      }
      return
    }

    // POST /api/invoices/:id/payment-link — create the ACH Checkout Session.
    // Owner-only, and only for an invoice that has been sent. Does NOT email
    // anything: that is I4.
    //
    // Deliberately ACH-ONLY, even for a client with card payments switched on.
    // The card option is a promise made in words — "includes a $X card
    // processing fee, bank transfer has no fee" — and this route hands back a
    // bare URL to paste into some other message, where that sentence would not
    // travel with it. A client pasted a card link would open Checkout showing a
    // total that does not match their invoice, with nothing explaining why. Card
    // is offered through Send, where the email carries the explanation.
    const invoicePaymentLinkMatch = normalizedPath.match(
      /^\/api\/invoices\/([^/]+)\/payment-link$/,
    )
    if (invoicePaymentLinkMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can take payment on an invoice' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isStripeConfigured()) {
        sendJson(response, 503, {
          error: 'stripe_not_configured',
          message: 'Stripe is not connected yet, so a payment link cannot be created.',
        })
        return
      }

      const invoiceId = decodeURIComponent(invoicePaymentLinkMatch[1])
      const invoice = (await appDataStore.listInvoices()).find((entry) => entry.id === invoiceId)
      if (!invoice) {
        sendJson(response, 404, { error: 'Invoice not found' })
        return
      }
      if (invoice.status === 'void') {
        sendJson(response, 409, { error: 'This invoice is voided, so it cannot be paid.' })
        return
      }
      // A payment link is only for an invoice that has already gone out: all it
      // does is hand back the link again. Decided here, before any Stripe call
      // or store write, so a draft or reviewed invoice can never be marked Sent
      // through this button and skip review and the covered-dates check. Being
      // past due is derived from a `sent` invoice (nothing writes `overdue`), so
      // a late invoice is still allowed — as the pay page also allows. An
      // invoice that WAS sent and has since moved on (a tab still showing it as
      // Sent) gets the sentence that is true of it, under the codes the month
      // run already reloads on.
      if (invoice.status === 'processing') {
        sendJson(response, 409, {
          error: 'invoice_payment_processing',
          message:
            'A bank payment is already going through on this invoice, so it does not need a payment link.',
        })
        return
      }
      if (invoice.status === 'paid') {
        sendJson(response, 409, {
          error: 'invoice_locked',
          message: 'This invoice has been paid, so it does not need a payment link.',
        })
        return
      }
      if (invoice.status !== 'sent' && invoice.status !== 'overdue') {
        sendJson(response, 409, {
          error: 'payment_link_needs_sent',
          message: 'A payment link is only for an invoice that has been sent. Send the invoice first.',
        })
        return
      }
      // Autopay is charging this invoice (or has): a second link is a second way
      // to be charged. A failed attempt does not block - that is when it is wanted.
      if (hasActiveAutopayAttempt(await appDataStore.listAutopayAttempts({ invoiceId: invoice.id }))) {
        sendJson(response, 409, {
          error: 'autopay_in_flight',
          message:
            'An automatic payment is being collected for this invoice, so it does not need a payment link.',
        })
        return
      }
      const appData = await appDataStore.read()
      const invoiceClient = (appData.clients ?? []).find((entry) => entry.id === invoice.clientId)
      if (!invoiceClient) {
        sendJson(response, 409, { error: 'This invoice has no client on file.' })
        return
      }
      // Billed outside the app — the same refusal Send makes, and for the same
      // reason. A pay link is a way to be paid through this app, so it is
      // refused before a Stripe session exists to leak.
      if (invoiceClient.platformInvoicingOptOut) {
        sendJson(response, 409, {
          error: 'client_opted_out',
          message: `${invoiceClient.name} is invoiced outside the app.`,
        })
        return
      }
      // Never emailed, so there is no pay link to hand back either.
      if (invoiceClient.invoiceNoEmail) {
        sendJson(response, 409, {
          error: 'client_not_emailed',
          message: `${invoiceClient.name}'s invoices are delivered outside the app, so there is no payment link.`,
        })
        return
      }

      // Reuse the client's Stripe customer so a repeat payer is one customer in
      // Stripe rather than one per invoice.
      let customerId = null
      try {
        customerId = await ensureStripeCustomer({ client: invoiceClient, store: appDataStore })
      } catch (error) {
        console.error('[stripe] customer create failed:', error?.message || error)
        sendJson(response, 502, {
          error: 'stripe_customer_failed',
          message: 'Stripe would not create a customer for this client.',
        })
        return
      }

      const result = await createInvoiceCheckoutSession({
        invoice,
        client: invoiceClient,
        customerId,
        appUrl: getPublicAppUrl(request),
        // An advance attached to be collected with this invoice rides the link.
        advance: await invoiceCheckoutAdvance(appDataStore, invoice),
      })
      if (!result.ok) {
        sendJson(response, 502, { error: 'stripe_session_failed', message: result.reason })
        return
      }

      // The session id goes down FIRST, in the write that hands back the id it
      // replaced — `invoice` was read before the mint, so the id on it can
      // already be stale by the time this runs (a pay-link click, another
      // window). Retiring a stale id leaves the current one live, and two live
      // sessions for one invoice is two ways to pay it.
      const linkSwap = await appDataStore.swapInvoiceCheckoutSession(invoice.id, {
        channel: 'ach',
        sessionId: result.session.id,
      })
      // Refused means the invoice was voided while we were talking to Stripe —
      // the check at the top of this route passed two round-trips ago. The
      // session exists but has not been handed to anyone, so abandoning it is
      // free, and handing back a pay link for a voided invoice is not.
      if (!linkSwap) {
        sendJson(response, 409, {
          error: 'This invoice was voided while the payment link was being created.',
        })
        return
      }
      // Retire the link this invoice used to point at — but only AFTER the new
      // one is safely persisted, so the invoice never names an expired session.
      if (linkSwap.previous && linkSwap.previous !== result.session.id) {
        await expireCheckoutSession(linkSwap.previous)
      }
      // Autopay again, now the new session is stored (see the pay page): a charge
      // claimed while this link was being built could not retire it.
      if (hasActiveAutopayAttempt(await appDataStore.listAutopayAttempts({ invoiceId: invoice.id }))) {
        await expireCheckoutSession(result.session.id)
        sendJson(response, 409, {
          error: 'autopay_in_flight',
          message:
            'An automatic payment started while the link was being created, so it does not need a payment link.',
        })
        return
      }
      // The invoice is already sent, so the swap above is the only write: this
      // route no longer stamps a status or a sent date.
      const updated = linkSwap.invoice
      await appDataStore.recordActivity(
        session.user.id,
        'invoice_payment_link_created',
        `${invoice.number ?? invoice.id}`,
      )
      // The DURABLE link, the same one the emailed Pay button carries. What she
      // copies out of this box goes into her own message and may sit in an
      // inbox for a week; the Stripe URL minted above would be dead by then.
      // The fallback keeps the button working if the token cannot be minted —
      // guarded, because a failed mint must hand back the Stripe URL rather
      // than 500 a button whose Stripe session already exists.
      const linkPayToken = await appDataStore
        .getOrCreateInvoicePayToken(invoice.id)
        .catch(() => null)
      sendJson(response, 200, {
        url: linkPayToken
          ? `${getPublicAppUrl(request)}/pay/${linkPayToken}`
          : result.session.url,
        invoice: await withCoverageChangeable(updated),
      })
      return
    }

    // POST /api/invoices/:id/mark-paid — record a payment that happened
    // OUTSIDE the app (featreq-602d2c6e): a check, an unlinked bank transfer,
    // an invoice that never went through the system. Owner-only, like every
    // invoice write. The store refuses processing/void/paid with a sentence.
    const markPaidMatch = normalizedPath.match(/^\/api\/invoices\/([^/]+)\/mark-paid$/)
    if (markPaidMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can mark invoices paid' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const invoiceId = decodeURIComponent(markPaidMatch[1])
      let updated
      try {
        updated = await appDataStore.markInvoicePaidManually(invoiceId, {
          actorUserId: session.user.id,
        })
      } catch (error) {
        if (error instanceof ManualPaymentError) {
          sendJson(response, 409, { error: 'manual_payment_refused', message: error.message })
          return
        }
        console.error('[invoices] mark-paid failed:', error)
        sendJson(response, 500, {
          error: 'mark_paid_failed',
          message: 'Could not mark that invoice paid — please try again.',
        })
        return
      }
      if (!updated) {
        sendJson(response, 404, { error: 'Invoice not found' })
        return
      }
      // THE ONE DISASTER THIS FEATURE COULD CAUSE: a pay button still live in
      // the client's inbox after she recorded their check. Both open checkout
      // sessions are expired AFTER the mark commits — best-effort, because the
      // mark is the truth either way and a Stripe hiccup must not unrecord it;
      // a failure is logged loudly instead.
      await expireInvoiceSessions(
        [updated.stripeCheckoutSessionId, updated.stripeCardSessionId],
        invoiceId,
        'mark-paid',
      )
      sendJson(response, 200, { invoice: updated })
      return
    }

    // POST /api/invoices/verify-all-payments — the sweep form of
    // verify-payment: every invoice still 'processing', whatever its month,
    // checked against Stripe in one press. Same contract as the single button —
    // Stripe is asked BEFORE anything is written and only its answer is
    // recorded — and each invoice is handled independently, so one that cannot
    // be checked becomes a line in the summary rather than the end of the
    // sweep.
    if (normalizedPath === '/api/invoices/verify-all-payments' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can verify payments' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const holding = (await appDataStore.listInvoices()).filter(
        (invoice) => invoice.status === 'processing',
      )
      const verified = []
      const stillSettling = []
      const unverifiable = []
      const invoices = []
      for (const invoice of holding) {
        if (!invoice.stripePaymentIntentId) {
          unverifiable.push({ id: invoice.id, number: invoice.number, reason: 'no_intent' })
          continue
        }
        const intent = await retrievePaymentIntentStatus(invoice.stripePaymentIntentId)
        if (!intent) {
          unverifiable.push({
            id: invoice.id,
            number: invoice.number,
            reason: 'stripe_unreachable',
          })
          continue
        }
        if (intent.status !== 'succeeded') {
          stillSettling.push({
            id: invoice.id,
            number: invoice.number,
            stripeStatus: intent.status,
          })
          continue
        }
        try {
          const updated = await appDataStore.reconcileProcessingInvoicePaid(invoice.id, {
            paidAt: intent.chargedAt,
            actorUserId: session.user.id,
          })
          if (updated) {
            verified.push({ id: invoice.id, number: invoice.number })
            invoices.push(updated)
          } else {
            unverifiable.push({ id: invoice.id, number: invoice.number, reason: 'not_found' })
          }
        } catch (error) {
          if (error instanceof ManualPaymentError) {
            // The invoice left 'processing' between the list read and the
            // write — most plausibly the webhook landing mid-sweep. Re-read and
            // report what it actually is now: paid is the outcome she pressed
            // the button for, whoever recorded it first.
            const now = (await appDataStore.listInvoices()).find(
              (entry) => entry.id === invoice.id,
            )
            if (now?.status === 'paid') {
              verified.push({ id: invoice.id, number: invoice.number })
              invoices.push(now)
            } else {
              unverifiable.push({
                id: invoice.id,
                number: invoice.number,
                reason: 'changed_during_sweep',
              })
            }
            continue
          }
          console.error('[invoices] verify-all failed on', invoice.id, error)
          unverifiable.push({ id: invoice.id, number: invoice.number, reason: 'error' })
        }
      }
      sendJson(response, 200, {
        checked: holding.length,
        verified,
        stillSettling,
        unverifiable,
        invoices,
      })
      return
    }

    // POST /api/invoices/:id/verify-payment — ask STRIPE whether a
    // 'processing' payment actually settled, and record its answer. The fix
    // for a lost or out-of-order settle webhook; unlike mark-paid this never
    // trusts the human — Stripe still shows it settling, the invoice stays.
    const verifyPaymentMatch = normalizedPath.match(/^\/api\/invoices\/([^/]+)\/verify-payment$/)
    if (verifyPaymentMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can verify payments' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const invoiceId = decodeURIComponent(verifyPaymentMatch[1])
      const invoice = (await appDataStore.listInvoices()).find((entry) => entry.id === invoiceId)
      if (!invoice) {
        sendJson(response, 404, { error: 'Invoice not found' })
        return
      }
      if (invoice.status !== 'processing') {
        sendJson(response, 409, {
          error: 'verify_not_applicable',
          message: 'Only an invoice with a payment going through can be checked against Stripe.',
        })
        return
      }
      if (!invoice.stripePaymentIntentId) {
        sendJson(response, 409, {
          error: 'verify_no_intent',
          message: 'This invoice has no Stripe payment to check.',
        })
        return
      }
      const intent = await retrievePaymentIntentStatus(invoice.stripePaymentIntentId)
      if (!intent) {
        sendJson(response, 502, {
          error: 'stripe_unreachable',
          message: 'Could not reach Stripe to check — try again in a moment.',
        })
        return
      }
      if (intent.status !== 'succeeded') {
        sendJson(response, 409, {
          error: 'verify_still_settling',
          message: `Stripe still shows this payment as "${intent.status}" — nothing to fix yet.`,
        })
        return
      }
      let updated
      try {
        updated = await appDataStore.reconcileProcessingInvoicePaid(invoiceId, {
          paidAt: intent.chargedAt,
          actorUserId: session.user.id,
        })
      } catch (error) {
        if (error instanceof ManualPaymentError) {
          sendJson(response, 409, { error: 'manual_payment_refused', message: error.message })
          return
        }
        console.error('[invoices] verify-payment failed:', error)
        sendJson(response, 500, {
          error: 'verify_failed',
          message: 'Could not record that — please try again.',
        })
        return
      }
      if (!updated) {
        sendJson(response, 404, { error: 'Invoice not found' })
        return
      }
      sendJson(response, 200, { invoice: updated })
      return
    }

    // POST /api/invoices/:id/unmark-paid — the mis-click escape. Only a MANUAL
    // mark can be taken back (the store enforces it); a webhook-paid invoice is
    // a record of real money and stays what it is.
    const unmarkPaidMatch = normalizedPath.match(/^\/api\/invoices\/([^/]+)\/unmark-paid$/)
    if (unmarkPaidMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can unmark invoices' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const invoiceId = decodeURIComponent(unmarkPaidMatch[1])
      let updated
      try {
        updated = await appDataStore.unmarkManualInvoicePayment(invoiceId, {
          actorUserId: session.user.id,
        })
      } catch (error) {
        if (error instanceof ManualPaymentError) {
          sendJson(response, 409, { error: 'manual_payment_refused', message: error.message })
          return
        }
        console.error('[invoices] unmark-paid failed:', error)
        sendJson(response, 500, {
          error: 'unmark_paid_failed',
          message: 'Could not undo that — please try again.',
        })
        return
      }
      if (!updated) {
        sendJson(response, 404, { error: 'Invoice not found' })
        return
      }
      sendJson(response, 200, { invoice: await withCoverageChangeable(updated) })
      return
    }

    // POST /api/invoices/:id/amount-mismatch/handled — an owner says the
    // difference between what a client paid and the invoice total has been
    // billed or refunded. Appends a log entry (the flag is derived from the log,
    // so it clears); idempotent, and it never touches the invoice's status.
    const amountMismatchMatch = normalizedPath.match(
      /^\/api\/invoices\/([^/]+)\/amount-mismatch\/handled$/,
    )
    if (amountMismatchMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can mark a payment mismatch handled' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const invoiceId = decodeURIComponent(amountMismatchMatch[1])
      let updated
      try {
        updated = await appDataStore.acknowledgeInvoiceAmountMismatch(invoiceId, {
          byUserId: session.user.id,
        })
      } catch (error) {
        console.error('[invoices] amount-mismatch handled failed:', error)
        sendJson(response, 500, {
          error: 'amount_mismatch_handled_failed',
          message: 'Could not mark that handled — please try again.',
        })
        return
      }
      if (!updated) {
        sendJson(response, 404, { error: 'Invoice not found' })
        return
      }
      sendJson(response, 200, { invoice: await withCoverageChangeable(updated) })
      return
    }

    // POST /api/invoices/:id/amount-mismatch/apply-credit — "Apply as credit" on a
    // double payment (credit on account, stage 1e). Owner-only, same gates as
    // Mark as handled. The PaymentIntent is read from STRIPE: it must have
    // succeeded (a bank payment still settling is refused) and name this invoice;
    // the credit is everything the client was charged unless a LOWER amount is
    // asked for. The credit and THAT payment's handled entry are one store step.
    // Idempotent: a replay answers the existing credit.
    const applyCreditMatch = normalizedPath.match(
      /^\/api\/invoices\/([^/]+)\/amount-mismatch\/apply-credit$/,
    )
    if (applyCreditMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can apply a payment as credit' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const applyCreditContentType = String(request.headers['content-type'] || '')
      if (!applyCreditContentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const body = (await readJsonBody(request)) ?? {}
      const invoice = (await appDataStore.listInvoices()).find(
        (entry) => entry.id === decodeURIComponent(applyCreditMatch[1]),
      )
      if (!invoice) {
        sendJson(response, 404, { error: 'Invoice not found' })
        return
      }
      const paymentIntentId = typeof body.paymentIntentId === 'string' ? body.paymentIntentId.trim() : ''
      if (duplicatePaymentLogged(invoice.emailLog, paymentIntentId)) {
        const recorded = await appDataStore.findOverpaymentCredit(paymentIntentId)
        if (recorded) {
          sendJson(response, 200, {
            credit: recorded,
            invoice: await withCoverageChangeable(invoice),
            replayed: true,
          })
          return
        }
      }
      const intent = duplicatePaymentWaiting(invoice.emailLog, paymentIntentId)
        ? await retrievePaymentIntentFacts(paymentIntentId)
        : null
      const plan = planOverpaymentCredit({
        invoice,
        paymentIntentId,
        intent,
        requestedAmount: body.amount,
      })
      if (!plan.ok) {
        sendJson(response, plan.status, { error: plan.code, message: plan.message })
        return
      }
      let result
      try {
        result = await appDataStore.applyOverpaymentAsCredit(invoice.id, {
          paymentIntentId,
          cents: plan.cents,
          byUserId: session.user.id,
        })
      } catch (error) {
        if (error instanceof AccountCreditError) {
          sendJson(response, 409, { error: 'credit_refused', message: error.message })
          return
        }
        throw error
      }
      if (!result) {
        sendJson(response, 404, { error: 'Invoice not found' })
        return
      }
      if (!result.replayed) {
        // The credit is committed: the activity trail is best effort and must not
        // turn a done credit into a 500 (a retry would then only replay it).
        try {
          const creditedClient = await appDataStore.getClientById(result.credit.clientId)
          await appDataStore.recordActivity(
            session.user.id,
            'account_credit_added',
            `${creditedClient?.name ?? 'A client'} $${result.credit.amount.toFixed(2)} (second payment on ${invoice.number ?? invoice.id})`,
          )
        } catch (error) {
          console.error('[invoices] apply-credit activity entry failed:', error)
        }
      }
      sendJson(response, 200, {
        credit: result.credit,
        invoice: await withCoverageChangeable(result.invoice),
        replayed: result.replayed,
      })
      return
    }

    // POST /api/invoices/:id/send — email the invoice to the client (I4).
    // Owner-only. An email cannot be unsent, so everything that can fail is made
    // to fail BEFORE the send: no recipient, no client, or a Stripe that is
    // connected but refusing all stop the request with nothing delivered.
    const invoiceSendMatch = normalizedPath.match(/^\/api\/invoices\/([^/]+)\/send$/)
    if (invoiceSendMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can send an invoice' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const sendContentType = String(request.headers['content-type'] || '')
      if (!sendContentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }

      // Read the recipient choices and any optional send guards before doing work.
      let sendPayload = null
      try {
        sendPayload = await readJsonBody(request)
      } catch {
        sendJson(response, 400, { error: 'Could not read the request body.' })
        return
      }

      const invoiceId = decodeURIComponent(invoiceSendMatch[1])
      // `let`: an invoice a credit covers in full is replaced by its PAID row
      // below, and everything after reads that one.
      let invoice = (await appDataStore.listInvoices()).find((entry) => entry.id === invoiceId)
      if (!invoice) {
        sendJson(response, 404, { error: 'Invoice not found' })
        return
      }
      if (invoice.status === 'void') {
        sendJson(response, 409, {
          error: 'invoice_voided',
          message: 'This invoice is voided, so it cannot be sent.',
        })
        return
      }
      // A list send is only a first send of the exact reviewed invoice.
      // This snapshot is a precondition only. All billing data comes from the store.
      if (sendPayload?.reviewed !== undefined &&
          (invoice.status !== 'reviewed' || invoice.sentAt ||
           !isDeepStrictEqual(sendPayload.reviewed, JSON.parse(JSON.stringify(reviewedInvoiceSnapshot(invoice)))))) {
        sendJson(response, 409, {
          error: 'invoice_changed',
          message: 'This invoice changed or was already sent. Check the latest invoice before sending. Nothing was emailed.',
        })
        return
      }
      try { invoice = await appDataStore.prepareInvoiceCreditStatement(invoice) } catch (error) {
        if (error instanceof AccountCreditError) { sendJson(response, 409, { error: 'account_credit_refused', message: error.message }); return }
        throw error
      }
      // A covered-date window the owner has not answered for must not reach the
      // client. Review already blocks on this, but review is not the only door:
      // this route is reachable directly, and an invoice reviewed BEFORE the
      // question existed carries no flag in its stored lines at all. So the
      // answer is re-derived from the expense's ledger, exactly as the review
      // gate does — the stored line is a copy, and a copy is not evidence.
      if (await appDataStore.invoiceHasUnconfirmedCoverage(invoice)) {
        sendJson(response, 409, {
          error: 'coverage_unconfirmed',
          message:
            'Confirm the covered dates on this invoice before sending it to the client.',
        })
        return
      }

      const sendAppData = await appDataStore.read()
      const sendClient = (sendAppData.clients ?? []).find((entry) => entry.id === invoice.clientId)
      if (!sendClient) {
        sendJson(response, 409, { error: 'This invoice has no client on file.' })
        return
      }
      // Billed outside the app (featreq-006f12f6). Refused BEFORE anything is
      // minted or emailed: an invoice may already exist for this client from
      // before the opt-out was switched on, and sending it would bill them a
      // second time by a channel they never agreed to. Same shape as
      // `invoice_no_recipient` so the month run can say why in the same place.
      if (sendClient.platformInvoicingOptOut) {
        sendJson(response, 409, {
          error: 'client_opted_out',
          message: `${sendClient.name} is invoiced outside the app.`,
        })
        return
      }
      // Generated here but never emailed from here (Rivercity): refused before a
      // recipient is resolved or anything is minted. Their invoice is marked
      // sent by Mark reviewed instead.
      if (sendClient.invoiceNoEmail) {
        sendJson(response, 409, {
          error: 'client_not_emailed',
          message: `${sendClient.name}'s invoices are delivered outside the app and never emailed. Mark the invoice reviewed to mark it sent.`,
        })
        return
      }

      // BILLING PERIOD (stage 2): a later month billed ahead on its period's anchor
      // invoice would be billed a second time, so the route asks first. ALWAYS decided
      // here from the rows as they are NOW (never from a flag the page carried), so a
      // stale "Send anyway" cannot skip it. `allowUnpaidPrepayment: true` lifts only the
      // 'unpaid' hold (the anchor is not paid yet); the 'not_applied' hold (the anchor
      // IS paid but this invoice does not draw it) has no override: Apply credit on
      // account or Void & regenerate. Nothing else about the send changes.
      const prepaymentRefusal = prepaymentHoldRefusal(
        await appDataStore.unpaidPrepaymentFor(invoice),
        sendPayload?.allowUnpaidPrepayment,
      )
      if (prepaymentRefusal) {
        sendJson(response, 409, prepaymentRefusal)
        return
      }

      // A billing master has no contacts of its own: the email goes to the ONE
      // sub it names, and an unnamed one is refused BEFORE anything is sent
      // rather than quietly addressed to every company on the invoice.
      const sendAddressee = invoiceEmailAddressee(sendClient, sendAppData.clients ?? [])
      if (sendAddressee.refusal) {
        sendJson(response, 409, sendAddressee.refusal)
        return
      }
      const recipients = resolveInvoiceRecipients({
        client: sendAddressee.addressee,
        contacts: sendAppData.contacts ?? [],
      })

      // A submitted `to` is a FILTER over the addresses this invoice's own
      // client resolves to — never a list of addresses to email. Anything else
      // is dropped by `chooseInvoiceRecipients`, so a forged body cannot turn
      // an authenticated owner session into an open relay. Omitting the field
      // means "everyone", which is what every caller predating the send dialog
      // does, the webhook's payment emails included.
      //
      // `extra` is the separate list: addresses typed for THIS send only. Each
      // must be a valid single address (at most three), they ride alongside the
      // chosen on-file ones, and they are never saved to the client or its
      // contacts. At least one on-file address must still be on the send, unless
      // the client has none at all (a contact with no email yet), where `extra`
      // alone may be used. "No email on file" is still the 409 she can act on.
      // Everything is decided before a Stripe call or an email, in
      // `resolveSendRecipients`, so a refusal sends nothing.
      const sendRecipients = resolveSendRecipients({
        allowed: recipients.to,
        to: sendPayload?.to,
        extra: sendPayload?.extra,
        // The picker opens before every send (featreq-34627da1): an address it showed
        // that is no longer on file refuses the send (409 recipients_changed).
        strict: true,
      })
      if (!sendRecipients.ok) {
        sendJson(response, sendRecipients.status, {
          error: sendRecipients.error,
          message: sendRecipients.message,
        })
        return
      }
      const sendTo = sendRecipients.to
      // The one-time addresses, so the log can say which of `sendTo` were.
      const sendOneTime = sendRecipients.oneTime

      // A fresh Checkout session on EVERY send — hosted Checkout URLs expire in
      // about a day, so reusing the one from an earlier send would email a dead
      // button. A zero-total invoice gets no link because there is nothing to pay,
      // and with Stripe not connected the email stands on its own by design.
      //
      // Money already in flight gets NO pay button either: a re-send of a 'paid'
      // invoice, or a 'processing' one whose ACH is still the ~4 days it takes to
      // clear, would otherwise invite the client to pay a second time. Those
      // re-sends go out as a statement.
      //
      // An invoice that is $0 BECAUSE a credit line covers it is settled too: it
      // is marked paid just below, and no link is ever minted for it.
      const coveredByCredit = invoicePaidByCreditAtSend(invoice)
      const settled = invoice.status === 'paid' || invoice.status === 'processing' || coveredByCredit
      // THE SEND MOMENT, decided once and used for everything below: the paid
      // stamp, the email, the PDF and the stored `sent_at` all carry this one
      // stamp, so the dates the client reads, a later reprint and the record
      // cannot disagree.
      const sendStamp = new Date().toISOString()
      /** The answer when the invoice was marked paid by credit above and the email then did not leave. */
      const paidNotSent = (paidInvoice, reason) => ({
        error: 'invoice_paid_not_sent',
        message: `The invoice is marked paid by credit on account; press Send again to email the paid copy.${reason ? ` (${reason})` : ''}`,
        invoice: paidInvoice,
      })
      // PAID AT SEND (stage 1d of docs/plans/credit-on-account-and-billing-
      // period-2026-10.md). The invoice is marked PAID, payment method 'credit',
      // BEFORE the documents are built, so the email and the PDF are built from
      // the paid row and say so: "Paid in full - nothing is owed", no pay link. A
      // $0 invoice with no credit line, and a partly covered one, are not covered
      // and go out exactly as before. Done after every refusal above (a send that
      // is refused stamps nothing), before autopay is planned (a paid invoice is
      // never charged) and before the sessions it would otherwise mint. A re-send
      // of an invoice already paid by credit skips it (the store is idempotent
      // either way). The sessions an earlier send left on it are closed, like Mark
      // paid does. From here on the invoice IS paid, so a send that then fails
      // says so (`paidNotSent`) and the row reloads.
      if (coveredByCredit) {
        let paidByCredit
        try {
          paidByCredit = await markPaidByCreditAndClose(session.user.id, invoice, { paidAt: sendStamp })
        } catch (error) {
          // The invoice moved between this route's read and the stamp (voided,
          // a payment started, no longer covered): the same answer as every
          // other "moved under you" refusal, so the row reloads.
          if (error instanceof ManualPaymentError) {
            sendJson(response, 409, { error: 'invoice_changed', message: error.message })
            return
          }
          console.error('[invoices] send: could not mark the invoice paid by credit:', error)
          sendJson(response, 500, {
            error: 'paid_by_credit_failed',
            message: 'Could not mark that invoice paid by credit, so nothing was sent. Try again.',
          })
          return
        }
        if (!paidByCredit) {
          sendJson(response, 404, { error: 'Invoice not found' })
          return
        }
        invoice = paidByCredit
      }
      // STRIPE AUTOPAY (featreq-bef42b72), decided BEFORE anything is minted or
      // emailed. `autopaySend.plan` is set only for the FIRST ok send of an
      // invoice whose client is enrolled, with the kill switch on: that email
      // carries NO pay link (a second way to pay is a second way to be charged)
      // and says it will be debited automatically. `autopaySend.active` is an
      // attempt already claimed, in flight or collected: a re-send then goes out
      // as a statement, exactly like one for a paid invoice. Anything else - a
      // re-send, a changed invoice, the kill switch off - is the email it always
      // was, with its pay link.
      const autopaySend = await planAutopaySend(invoice, sendClient)
      // The advance the links carry, LIVE from the ledger (sessions + email agree).
      const sendAdvance = await invoiceCheckoutAdvance(appDataStore, invoice)
      let payUrl = ''
      let cardPayUrl = ''
      // The checkout sessions THIS request minted, so a void that lands before
      // the email leaves can retire them.
      const mintedSessionIds = []
      if (
        isStripeConfigured() &&
        invoice.total > 0 &&
        !settled &&
        !autopaySend.plan &&
        !autopaySend.active
      ) {
        // Reuse the client's Stripe customer so a repeat payer is one customer
        // in Stripe rather than one per invoice.
        let customerId = null
        try {
          customerId = await ensureStripeCustomer({ client: sendClient, store: appDataStore })
        } catch (error) {
          console.error('[stripe] customer create failed:', error?.message || error)
          sendJson(response, 502, {
            error: 'stripe_customer_failed',
            message: 'Stripe would not create a customer for this client, so nothing was sent.',
          })
          return
        }

        // The invoice's DURABLE address, minted once and kept. What goes in the
        // email is `/pay/<token>` on our own domain, which builds a fresh
        // Stripe page on every open — the Checkout URL below dies in about a
        // day, which is why a client who opened the email next week used to
        // find a dead button.
        //
        // The session is STILL minted here, now: Stripe refusing is still a
        // reason to stop the send rather than email a downgraded invoice, and
        // having one ready makes the client's first click one hop, not two.
        //
        // Guarded, for the same reason the fallback below exists: a token that
        // cannot be minted is a missed durability upgrade, never a failed send.
        const sendAppUrl = getPublicAppUrl(request)
        const payToken = await appDataStore
          .getOrCreateInvoicePayToken(invoice.id)
          .catch(() => null)
        const payReturnTo = payToken ? `${sendAppUrl}/pay/${payToken}` : null

        const linkResult = await createInvoiceCheckoutSession({
          invoice,
          client: sendClient,
          customerId,
          appUrl: sendAppUrl,
          advance: sendAdvance,
          ...(payReturnTo ? { returnTo: payReturnTo } : {}),
        })
        if (!linkResult.ok) {
          // Stripe is connected but refused. Sending a link-less email here would
          // quietly downgrade the invoice, so stop instead and let her retry.
          sendJson(response, 502, { error: 'stripe_session_failed', message: linkResult.reason })
          return
        }
        // The fallback is deliberate: a send must never fail because a
        // durability upgrade could not mint a token. The worst case is the
        // 24-hour link this route emailed before any of this existed.
        payUrl = payToken ? `${sendAppUrl}/pay/${payToken}` : linkResult.session.url
        // Persist the session id only. The status flip belongs to
        // recordInvoiceSent, which refuses to claim "sent" if the email fails.
        //
        // The link the PREVIOUS send emailed is now superseded, and the id to
        // retire is the one this WRITE replaced — `invoice` was read before the
        // mint, so a send racing a pay-link click would expire an id that is no
        // longer current and leave the other side's session live. Expiring only
        // after the new id is persisted keeps the invoice from ever pointing at
        // a dead session; leaving one live would put two working pay buttons in
        // the client's inbox for one invoice, and both of them charge.
        const sendSwap = await appDataStore.swapInvoiceCheckoutSession(invoice.id, {
          channel: 'ach',
          sessionId: linkResult.session.id,
        })
        mintedSessionIds.push(linkResult.session.id)
        // Refused means the invoice is no longer there to swap into: usually a
        // void between this route's read and the swap, but a whole-workspace
        // save in flight looks the same, so the invoice is read again (see
        // `refuseSendOnNullSwap`). The session just minted was never stored, so
        // nothing could ever expire it later: it is expired there, and nothing
        // is sent either way.
        if (!sendSwap) {
          await refuseSendOnNullSwap(response, invoice, {
            unstored: [linkResult.session.id],
          })
          return
        }
        if (sendSwap.previous && sendSwap.previous !== linkResult.session.id) {
          await expireCheckoutSession(sendSwap.previous)
        }

        // The SECOND session, for a client who has card payments switched on.
        // Same rules as the ACH one above, one channel later: minted fresh every
        // send, persisted before the old one is expired, and never minted at all
        // for a settled invoice (the `settled` guard wraps both). It carries the
        // grossed-up processing fee as an extra line so the firm nets the same
        // amount either way.
        if (sendClient.cardPaymentsEnabled) {
          const cardResult = await createInvoiceCardCheckoutSession({
            invoice,
            client: sendClient,
            customerId,
            appUrl: sendAppUrl,
            advance: sendAdvance,
            // The CARD path, not the bank-transfer one. A card payer returned
            // to `/pay/<token>` who presses "back to merchant" is handed the
            // ACH page's Pay button, so their retry silently changes how they
            // are charged — and the fee line they were shown disappears.
            ...(payReturnTo ? { returnTo: `${payReturnTo}/card` } : {}),
          })
          if (!cardResult.ok) {
            // Stop rather than send. Nothing has left yet, and quietly dropping
            // the card option from a client who was promised it is exactly the
            // kind of silent downgrade the ACH branch above refuses to make.
            sendJson(response, 502, {
              error: 'stripe_session_failed',
              message: cardResult.reason,
            })
            return
          }
          // The card channel gets the same durable treatment, one path deeper.
          cardPayUrl = payToken
            ? `${sendAppUrl}/pay/${payToken}/card`
            : cardResult.session.url
          const cardSwap = await appDataStore.swapInvoiceCheckoutSession(invoice.id, {
            channel: 'card',
            sessionId: cardResult.session.id,
          })
          mintedSessionIds.push(cardResult.session.id)
          // Same refusal, one channel later. The bank session WAS stored by the
          // swap above: a void retires it too, a still-live invoice keeps it.
          if (!cardSwap) {
            await refuseSendOnNullSwap(response, invoice, {
              unstored: [cardResult.session.id],
              stored: [linkResult.session.id],
            })
            return
          }
          if (cardSwap.previous && cardSwap.previous !== cardResult.session.id) {
            await expireCheckoutSession(cardSwap.previous)
          }
        }

        // AUTOPAY, AGAIN, now the sessions are STORED. `planAutopaySend` read
        // "no active attempt" before any of this; a charge claimed since (the owner
        // pressed Charge again in another window) retired only the session ids it
        // could see, not the ones minted above. Either the swaps landed before that
        // claim read the invoice (its retire closed them) or the claim committed
        // first (this read sees it). In the second case nothing may be emailed with
        // a Pay link: the sessions are closed and the send is refused.
        if (hasActiveAutopayAttempt(await appDataStore.listAutopayAttempts({ invoiceId: invoice.id }))) {
          await expireInvoiceSessions(mintedSessionIds, invoice.id, 'send (an automatic payment started)')
          sendJson(response, 409, {
            error: 'autopay_in_flight',
            message:
              'An automatic payment started while this invoice was being sent. Nothing was emailed.',
          })
          return
        }
      }

      // The firm's own name, so the client sees who is billing them rather than
      // the builder's default. A settings read that fails is not worth failing a
      // send over — buildInvoiceEmail's default is the fallback.
      const firmSettings = await appDataStore.getFirmSettings().catch(() => null)
      // `sendStamp` (above) is the one moment the email, the PDF and the stored
      // `sent_at` carry. A first send is built as the record will hold it
      // afterwards (its `sentAt` and, for a first send, the due date it is about
      // to store); a resend is built exactly as stored. Nothing is stamped here -
      // the store does that only after the provider accepts the email.
      const sendInvoice = invoiceAsSent(invoice, { client: sendClient, stamp: sendStamp })
      // The email and the PDF, built together by the code the preview route also
      // uses (featreq-459bdfc2 item 3), so what she previewed is what leaves.
      const sendDocuments = await buildInvoiceDocuments({
        invoice: sendInvoice,
        client: sendClient,
        firmSettings,
        payUrl,
        cardPayUrl,
        // What the links carry, for the Total to pay the email shows.
        advance: payUrl ? sendAdvance : null,
        // A re-send of a paid or processing invoice: what its payment brought.
        advanceSettlement: await invoiceAdvanceSettlement(appDataStore, invoice),
        // An invoice that is about to be charged automatically: what will be
        // debited (a card's includes its fee), from what, and the way to turn it
        // off. Null for every other send, which is then the email it always was.
        autopay: autopaySend.plan ? autopayEmailDetails(request, invoice, autopaySend.plan) : null,
      })
      const email = sendDocuments.email
      // The PDF is best-effort on purpose: the email is the payment vehicle and
      // the PDF is a nicety, so a rendering failure sends the email without it
      // rather than holding back the thing the client is waiting for.
      if (sendDocuments.pdfError) {
        console.error('[invoice] PDF attachment failed, sending without it:', sendDocuments.pdfError.message)
      }
      const sendAttachments = sendDocuments.pdf
        ? [{ filename: sendDocuments.pdfFilename, content: sendDocuments.pdf }]
        : []

      // THE LAST LOOK before the email leaves (it cannot be unsent): a void that
      // landed any time since this route read the invoice, including on an
      // invoice that had no checkout session to swap (zero total, already
      // settled, Stripe not connected), stops the send here. The sessions this
      // request minted are retired with it. The instant between this read and the
      // provider call is not covered. A failed read sends nothing: not knowing
      // is not a reason to email.
      let lastLook
      try {
        lastLook = await readInvoiceNow(invoice)
      } catch (error) {
        console.error('[invoices] send: could not re-read the invoice before sending:', error)
        if (coveredByCredit) {
          sendJson(response, 502, paidNotSent(invoice, 'Could not confirm the invoice before sending.'))
          return
        }
        sendJson(response, 502, {
          error: 'invoice_send_failed',
          message: 'Could not confirm the invoice before sending, so nothing was emailed. Try again.',
        })
        return
      }
      if (!lastLook || lastLook.status === 'void') {
        await refuseSendVoidedMidSend(response, invoice.id, mintedSessionIds)
        return
      }
      // The email, the PDF and the pay sessions above were all built from the
      // invoice this route read at the top. An edit committed since then would
      // be emailed in its OLD form, stamped as "before the send" (so never
      // marked changed), with a session minted at the old amount that the edit's
      // own expiry may already have run before. Nothing has left yet, so stop:
      // retire what this request minted (the stored one too — it is at the old
      // amount) and let her send again from what she now has.
      if (invoiceContentChanged(invoice, lastLook)) {
        await expireInvoiceSessions(mintedSessionIds, invoice.id, 'send (invoice edited mid-send)')
        sendJson(response, 409, {
          error: 'invoice_changed',
          message: 'This invoice changed while it was being sent. Nothing was emailed. Try sending again.',
        })
        return
      }

      let delivery
      const sendAttemptId = randomUUID()
      try {
      delivery = await appDataStore.deliverInvoiceWithCreditLock(invoice, {
        to: sendTo, subject: email.subject, stamp: sendStamp, oneTime: sendOneTime, attemptId: sendAttemptId,
      }, () => sendInvoiceEmail({
        to: sendTo,
        subject: email.subject,
        html: email.html,
        text: email.text,
        attachments: sendAttachments,
        // The firm's name on the From: line, and the tags the delivery webhook
        // reads to know which invoice an event is about.
        fromName: firmSettings?.name || undefined,
        invoiceId: invoice.id,
        kind: 'invoice',
        timeoutMs: 15000,
        idempotencyKey: `invoice-${invoice.id}-${sendAttemptId}`,
      }))
      } catch (error) {
        if (error instanceof AccountCreditError) {
          await expireInvoiceSessions(mintedSessionIds, invoice.id, 'send (credit changed before delivery)')
          sendJson(response, 409, { error: 'account_credit_refused', message: error.message })
          return
        }
        throw error
      }
      const sendResult = delivery.result

      if (!sendResult.ok) {
        if (sendResult.uncertain) {
          sendJson(response, 502, { error: 'invoice_delivery_uncertain', message: delivery.recordError || 'Email delivery is uncertain. Reconcile with the mail provider before sending again.' })
          return
        }
        // The failed attempt is still logged — it is the evidence that answers
        // "she says she sent it, the client says it never arrived" — and
        // recordInvoiceSent refuses to mark a failed send as sent.
        // Failed delivery was already recorded inside the credit lock.
        // The invoice WAS marked paid by credit above: say that, and hand back the
        // paid row so the page shows Paid instead of leaving the old row on screen.
        if (coveredByCredit) {
          sendJson(response, 502, paidNotSent(invoice, sendResult.error))
          return
        }
        sendJson(response, 502, { error: 'invoice_send_failed', message: sendResult.error })
        return
      }

      // Past this point the email HAS been delivered, and no bookkeeping failure
      // may make the response say otherwise — telling her the send failed when it
      // did not is how a client ends up billed twice.
      let sentInvoice = invoice
      try {
        sentInvoice = delivery.invoice ?? invoice
        if (delivery.recordError) console.error('[invoice]', delivery.recordError)
        await appDataStore.recordActivity(
          session.user.id,
          'invoice_sent',
          `${invoice.number ?? invoice.id}`,
        )
      } catch (error) {
        console.error('[invoice] send bookkeeping failed after delivery:', error)
      }
      const sendWasRecorded = sentInvoice !== invoice
      // Best-effort by construction (it never throws), so a delivered email
      // cannot become a failed response here.
      sentInvoice = await withCoverageChangeable(sentInvoice)
      // THE CHARGE (featreq-bef42b72). Only for a send that was planned as an
      // autopay send BEFORE the email left (first ok send, enrolled, kill switch
      // on) and only now that the email is out AND recorded: `recordInvoiceSent`
      // answers null for a voided invoice and then `sentInvoice` is still the
      // invoice read at the top. `runAutopayCharge` re-reads everything, claims
      // the attempt (the primary key is the double-charge guard) and looks once
      // more before Stripe is called. Whatever happens in it, the client has
      // already been emailed: it must not fail the response.
      if (autopaySend.plan && sendWasRecorded) {
        sentInvoice = await chargeAfterSend(
          request,
          invoice.id,
          sentInvoice,
          autopayChargeCents(invoice, autopaySend.plan.channel),
        )
      } else if (autopaySend.plan) {
        await reportUnrecordedAutopaySend(request, invoice, autopaySend.plan.channel)
      }
      sendJson(response, 200, { invoice: sentInvoice, ...(delivery.recordError ? { warning: delivery.recordError } : {}) })
      return
    }

    // GET /api/invoices/:id/preview - exactly what the client receives
    // (featreq-459bdfc2 item 3): the email as it will read and whether the PDF
    // built, from the same code as Send. Owner-only, read-only, uncached.
    const invoicePreviewMatch = normalizedPath.match(/^\/api\/invoices\/([^/]+)\/preview$/)
    if (invoicePreviewMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can preview an invoice' })
        return
      }
      const preview = await assembleInvoicePreview(request, decodeURIComponent(invoicePreviewMatch[1]))
      if (preview.refusal) {
        sendJson(response, preview.refusal[0], preview.refusal[1])
        return
      }
      sendJson(
        response,
        200,
        {
          subject: preview.docs.email.subject,
          html: preview.docs.email.html,
          text: preview.docs.email.text,
          to: preview.to,
          recipientNote: preview.recipientNote,
          pdfAvailable: Boolean(preview.docs.pdf),
          pdfFilename: preview.docs.pdfFilename,
          payLink: preview.payLink,
          datesAsIfSentToday: preview.datesAsIfSentToday,
          coverageUnconfirmed: preview.coverageUnconfirmed,
          prepaymentHold: preview.prepaymentHold
            ? { reason: preview.prepaymentHold.reason, message: preview.prepaymentHold.message }
            : null,
          delivery: preview.delivery,
        },
        { 'Cache-Control': 'no-store' },
      )
      return
    }

    // GET /api/invoices/:id/preview.pdf - the PDF the send would attach, built
    // the same way, streamed inline for the preview dialog.
    const invoicePreviewPdfMatch = normalizedPath.match(/^\/api\/invoices\/([^/]+)\/preview\.pdf$/)
    if (invoicePreviewPdfMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can preview an invoice' })
        return
      }
      const preview = await assembleInvoicePreview(request, decodeURIComponent(invoicePreviewPdfMatch[1]))
      if (preview.refusal) {
        sendJson(response, preview.refusal[0], preview.refusal[1])
        return
      }
      if (!preview.docs.pdf) {
        sendJson(response, 502, {
          error: 'pdf_failed',
          message: 'The PDF could not be built. Send would go out without it.',
        })
        return
      }
      response.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${preview.docs.pdfFilename}"`,
        'Cache-Control': 'no-store',
      })
      response.end(preview.docs.pdf)
      return
    }

    // GET /api/invoices/export.csv?period=YYYY-MM — the month's invoices as a
    // QBO import file (owner only). Declared BEFORE the /:id routes so the
    // literal path is never mistaken for an invoice id.
    if (normalizedPath === '/api/invoices/export.csv' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can export invoices' })
        return
      }
      const period = requestUrl.searchParams.get('period') || ''
      if (!/^\d{4}-\d{2}$/.test(period)) {
        sendJson(response, 400, { error: 'period must look like 2026-08' })
        return
      }
      const invoices = await appDataStore.listInvoices({ period })
      const data = await appDataStore.read()
      const clientsById = new Map((data.clients ?? []).map((client) => [client.id, client]))
      const csv = buildQboCsv(invoices, clientsById)
      response.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="invoices-${period}.csv"`,
        'Cache-Control': 'no-store',
      })
      // A BOM so Excel opens it as UTF-8 — client names carry accents and the
      // em dash in our descriptions would otherwise render as mojibake.
      response.end(`\uFEFF${csv}`)
      return
    }

    // GET /api/invoices/unapplied-retainers — the retainers this firm is holding
    // (owner only). Paid, and not yet given back on anybody's invoice.
    //
    // Its own endpoint rather than a field on the month list, because a retainer
    // is not part of any one month: the one issued in January is what the August
    // final invoice credits, and August's list would never contain it. Declared
    // before the /:id routes for the same reason export.csv is.
    if (normalizedPath === '/api/invoices/unapplied-retainers' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see invoices' })
        return
      }
      sendJson(response, 200, { retainers: await appDataStore.listUnappliedRetainers() })
      return
    }

    // GET /api/invoices/ai-reviews?period=YYYY-MM — the month's CURRENT AI
    // ratings, one per invoice (owner only). Superseded rows stay in the table
    // and never come back out here.
    //
    // Declared before the /:id routes for the same reason export.csv and
    // unapplied-retainers are: `ai-reviews` is a literal segment, and a
    // /api/invoices/:id matcher below would otherwise read it as an invoice id.
    // Asked for a whole month at once because ratings land in the background —
    // per-row requests would be forty ways to be told "not rated yet".
    if (normalizedPath === '/api/invoices/ai-reviews' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see invoices' })
        return
      }
      const reviewPeriod = requestUrl.searchParams.get('period')
      if (reviewPeriod && !/^\d{4}-\d{2}$/.test(reviewPeriod)) {
        sendJson(response, 400, { error: 'period must look like 2026-08' })
        return
      }
      sendJson(response, 200, {
        reviews: await appDataStore.listInvoiceAiReviews({ period: reviewPeriod || null }),
      })
      return
    }

    // POST /api/invoices/:id/remind - "Send reminder" (featreq-3f1d63b6): email
    // the client a short reminder carrying the invoice's SAME pay link. Manual
    // only; nothing schedules it. Owner-only, same preamble as Send. Every rule
    // lives in lib/invoice-reminder.js (refusals, the send route's recipient
    // resolver, the coalescing pay token, the last look before the provider call,
    // the `kind: 'reminder'` log entry), which never touches Stripe: no Checkout
    // session, no customer, no sent date, status, due date or autopay change.
    const invoiceRemindMatch = normalizedPath.match(/^\/api\/invoices\/([^/]+)\/remind$/)
    if (invoiceRemindMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can send a reminder' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const remindContentType = String(request.headers['content-type'] || '')
      if (!remindContentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      // The body's fields are `to`, the on-file addresses the owner left ticked in
      // the recipient picker, and `extra`, the ones added for this send only
      // (featreq-34627da1). The reminder goes to exactly those, and refuses if any
      // `to` is no longer on file (lib/invoice-reminder.js); omitted means everyone
      // Send would email.
      let remindPayload = null
      try {
        remindPayload = await readJsonBody(request)
      } catch {
        sendJson(response, 400, { error: 'Could not read the request body.' })
        return
      }

      let reminded
      try {
        reminded = await remindInvoice(
          {
            invoiceId: decodeURIComponent(invoiceRemindMatch[1]),
            now: new Date(),
            appUrl: getPublicAppUrl(request),
            stripeConfigured: isStripeConfigured(),
            userId: session.user.id,
            ...(remindPayload && remindPayload.to !== undefined ? { to: remindPayload.to } : {}),
            ...(remindPayload && remindPayload.extra !== undefined ? { extra: remindPayload.extra } : {}),
          },
          { store: appDataStore, sendEmail: sendInvoiceEmail },
        )
      } catch (error) {
        // Only a read BEFORE the provider call can throw out of it: nothing left.
        console.error('[invoices] reminder failed before sending:', error)
        sendJson(response, 500, {
          error: 'reminder_failed',
          message: 'Could not send the reminder. Nothing was emailed. Try again.',
        })
        return
      }
      if (reminded.status !== 200) {
        sendJson(response, reminded.status, reminded.body)
        return
      }
      // `logged: false` rides along when the email left but its log entry could
      // not be written (lib/invoice-reminder.js retries it once first).
      sendJson(response, 200, {
        ...reminded.body,
        invoice: await withCoverageChangeable(reminded.body.invoice),
      })
      return
    }

    // POST /api/invoices/retainer — issue a retainer invoice for one client
    // (owner only). Since engagements stage 3, marking an engagement letter
    // signed (POST /api/engagements/:id/sign) IS the signing event and drafts the
    // retainer itself; this manual button remains for a client with no engagement
    // in the app (or a second retainer).
    if (normalizedPath === '/api/invoices/retainer' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can issue a retainer invoice' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = await readJsonBody(request)
      const retainerClientId = typeof payload?.clientId === 'string' ? payload.clientId : ''
      const retainerAmount = Number(payload?.amount)
      // Already invoiced and paid outside the app: saved as a PAID retainer, and
      // nothing below can send or charge anything either way.
      const retainerRecordOnly = payload?.recordOnly === true
      // The day it was really paid (record only): a past date files it under
      // that month. A date after today is refused; the store re-checks too.
      const paidOnRaw = retainerRecordOnly ? payload?.paidOn : undefined
      const paidOnPresent = paidOnRaw !== undefined && paidOnRaw !== null
      const retainerPaidOn = typeof paidOnRaw === 'string' && paidOnRaw ? paidOnRaw : null
      if (!retainerClientId) {
        sendJson(response, 400, { error: 'clientId is required' })
        return
      }
      if (!Number.isFinite(retainerAmount) || retainerAmount <= 0) {
        sendJson(response, 400, { error: 'amount must be more than zero' })
        return
      }
      if (paidOnPresent) {
        // Present but not a usable string (a number, an object, empty) is a
        // refusal, not a silent "today".
        const paidOnMs = Date.parse(`${retainerPaidOn}T00:00:00Z`)
        const validDay =
          retainerPaidOn !== null &&
          /^\d{4}-\d{2}-\d{2}$/.test(retainerPaidOn) &&
          Number.isFinite(paidOnMs) &&
          new Date(paidOnMs).toISOString().slice(0, 10) === retainerPaidOn
        if (!validDay) {
          sendJson(response, 400, { error: 'paidOn must be a date (YYYY-MM-DD)' })
          return
        }
        // A date field emits years like 0202 while one is being typed.
        if (retainerPaidOn < RETAINER_PAID_ON_FLOOR) {
          sendJson(response, 400, {
            error: `paidOn cannot be before ${RETAINER_PAID_ON_FLOOR}`,
          })
          return
        }
        if (retainerPaidOn > firmToday()) {
          sendJson(response, 400, { error: 'paidOn cannot be in the future' })
          return
        }
      }

      // Billed outside the app: no document is issued from here. Read the
      // client FIRST so the refusal is a sentence about the opt-out — the store
      // guard below answers null, which the handler would otherwise report as
      // "Client not found".
      const retainerClient = await appDataStore.getClientById(retainerClientId)
      if (retainerClient?.platformInvoicingOptOut) {
        sendJson(response, 409, {
          error: 'client_opted_out',
          message: `${retainerClient.name} is invoiced outside the app.`,
        })
        return
      }

      let retainer
      try {
        retainer = await appDataStore.createRetainerInvoice({
          clientId: retainerClientId,
          amount: retainerAmount,
          note: typeof payload?.note === 'string' ? payload.note : '',
          recordOnly: retainerRecordOnly,
          paidOn: retainerPaidOn,
          actorUserId: session.user.id,
        })
      } catch (error) {
        console.error('[invoices] retainer create failed:', error)
        sendJson(response, 500, {
          error: 'retainer_create_failed',
          message: retainerRecordOnly
            ? 'Could not record the retainer. Nothing was saved.'
            : 'Could not issue the retainer invoice — please try again.',
        })
        return
      }
      if (!retainer) {
        sendJson(response, 404, { error: 'Client not found' })
        return
      }
      // The retainer is COMMITTED by now: a failed activity line must not turn
      // a saved write into a reported failure (a retry would duplicate it).
      try {
        await appDataStore.recordActivity(
          session.user.id,
          retainerRecordOnly ? 'retainer_recorded_paid' : 'retainer_invoice_issued',
          `${retainer.number ?? retainer.id}: ${retainer.total}`,
        )
      } catch (error) {
        console.error('[invoices] retainer saved but its activity line failed:', error)
      }
      sendJson(response, 200, { invoice: retainer })
      return
    }

    // PATCH /api/invoices/:id — edit a draft (owner only).
    // The page sends lines, blurb, due date and review status; the SERVER
    // recomputes subtotal and total from those lines, so a total can never
    // disagree with the lines it is printed next to.
    const invoicePatchMatch = normalizedPath.match(/^\/api\/invoices\/([^/]+)$/)
    if (invoicePatchMatch && request.method === 'PATCH') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can edit invoices' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = await readJsonBody(request)
      const invoiceId = decodeURIComponent(invoicePatchMatch[1])

      // A never-email invoice left Sent at $0 by a failed paid stamp is finished
      // here instead of being reviewed again (see `finishUnfinishedCreditPayment`).
      const unfinished = await finishUnfinishedCreditPayment(session.user.id, invoiceId, payload)
      if (unfinished) {
        sendJson(response, unfinished[0], unfinished[1])
        return
      }

      // BILLING PERIOD, never-email: Mark reviewed asks Send's question, before any write.
      const reviewRefusal = await neverEmailReviewRefusal(invoiceId, payload)
      if (reviewRefusal) {
        sendJson(response, 409, reviewRefusal)
        return
      }

      let updated
      try {
        // The actor comes from the SESSION, never from the body. `updateInvoice`
        // records what changed in `invoice_review_events`, and that record is
        // the trust corpus the ratings are measured against — an omitted actor
        // here writes null into every row of it, silently and forever.
        updated = await appDataStore.updateInvoice(invoiceId, payload ?? {}, {
          actorUserId: session.user.id,
        })
      } catch (error) {
        // A refused retainer credit is a FACT about the data, not a failure —
        // most often "that retainer has already been given back". She needs the
        // sentence, not "please try again".
        if (error instanceof RetainerCreditError) {
          sendJson(response, 409, { error: 'retainer_credit_refused', message: error.message })
          return
        }
        // A refused credit on account (nothing to apply, a credit that changed
        // under the save) is the same kind of fact, with its own code.
        if (error instanceof AccountCreditError) {
          sendJson(response, 409, { error: 'account_credit_refused', message: error.message })
          return
        }
        // An unanswered "confirm the covered dates" standing in front of review.
        // Same treatment as a refused credit: a sentence, not "try again".
        if (error instanceof CoverageConfirmationError) {
          sendJson(response, 409, { error: 'coverage_unconfirmed', message: error.message })
          return
        }
        // An edit aimed at an invoice that has been paid, or is being paid. The
        // editor does not offer the fields, so reaching here means a tab that
        // was open across the payment — she needs to be told the invoice moved
        // under her, not that something went wrong.
        if (error instanceof InvoiceLockedError) {
          sendJson(response, 409, { error: 'invoice_locked', message: error.message })
          return
        }
        // A void aimed at an invoice whose bank payment is still clearing.
        // Nothing was written; the sentence says what to wait for.
        if (error instanceof InvoicePaymentProcessingError) {
          sendJson(response, 409, { error: 'invoice_payment_processing', message: error.message })
          return
        }
        // A scope re-tag the invoice will not carry — it has gone out, or an
        // entry id in the body is not this invoice's month and client. Same
        // treatment as the three above: a sentence, and NOTHING was written, so
        // the lines she is looking at are still the lines on file.
        if (error instanceof EntryTagError) {
          sendJson(response, 409, { error: 'entry_tag_refused', message: error.message })
          return
        }
        // The invoice's status moved between this save's read and its write —
        // a payment webhook landed. Refused, nothing written; the page reloads
        // to show what the invoice is now.
        if (error instanceof InvoiceChangedError) {
          sendJson(response, 409, { error: 'invoice_changed', message: error.message })
          return
        }
        console.error('[invoices] update failed:', error)
        sendJson(response, 500, {
          error: 'invoice_update_failed',
          message: 'Could not save that change — please try again.',
        })
        return
      }
      if (!updated) {
        sendJson(response, 404, { error: 'Invoice not found' })
        return
      }
      // "GENERATE THE INVOICE BUT NEVER EMAIL IT" (Rivercity). For such a client
      // review is the last step: Mark reviewed ALSO marks the invoice sent, with
      // no email, no pay token and no payment sessions - the same first-send
      // bookkeeping a real send writes (status, sent date, the due-date
      // re-stamp), with a log entry of its own kind so nothing reads it as a
      // delivery. Done here, after the review landed, through the one store
      // writer that already owns that bookkeeping on both backends. A client
      // billed outside the app entirely is left alone: nothing is stamped sent
      // for an invoice the app does not own.
      if (updated.status === 'reviewed' && payload?.status === 'reviewed') {
        const stampFailure = {
          error: 'not_emailed_stamp_failed',
          message:
            'The invoice was marked reviewed, but could not be marked sent. Press Mark reviewed again to finish.',
        }
        // A client read that FAILS is not "no switch": answering 200 would leave
        // a never-email invoice Reviewed with nothing saying the stamp was skipped.
        let stampClient
        try {
          stampClient = await appDataStore.getClientById(updated.clientId)
        } catch (error) {
          console.error('[invoices] marked reviewed but the client could not be read:', error)
          sendJson(response, 500, stampFailure)
          return
        }
        if (stampClient?.invoiceNoEmail === true && stampClient.platformInvoicingOptOut !== true) {
          try {
            // The check above ran on the invoice as stored BEFORE this save; a save that
            // carried lines as well can change the answer, so ask again on what was written.
            const stampRefusal = prepaymentHoldRefusal(
              await appDataStore.unpaidPrepaymentFor(updated),
              payload.allowUnpaidPrepayment,
            )
            if (stampRefusal) {
              sendJson(response, 409, stampRefusal)
              return
            }
            // ONE moment for both stamps (sent, then paid by credit).
            const stampAt = new Date().toISOString()
            const stamped = await appDataStore.recordInvoiceSent(updated.id, {
              notEmailed: true,
              subject: 'Marked sent - delivered outside the app',
              stamp: stampAt,
            })
            // Null is a void, or a Back to draft from another tab, that landed in
            // between: the review stands and nothing is claimed.
            if (stamped) {
              updated = { ...updated, ...stamped }
              await appDataStore.recordActivity(
                session.user.id,
                'invoice_marked_sent_not_emailed',
                `${updated.number ?? updated.id}`,
              )
              // A credit-covered invoice is also PAID (stage 1d): sent first (the
              // stamp above needs a reviewed invoice), then paid by credit, the
              // same stamp Send makes. Its own failure sentence: the sent stamp
              // stands, and Mark reviewed again finishes the paid stamp (the
              // finishing branch above the review).
              if (invoicePaidByCreditAtSend(updated)) {
                try {
                  const paidRow = await markPaidByCreditAndClose(session.user.id, updated, {
                    paidAt: stampAt,
                  })
                  if (paidRow) updated = { ...updated, ...paidRow }
                } catch (paidError) {
                  console.error(
                    '[invoices] marked sent but could not be marked paid by credit:',
                    paidError,
                  )
                  sendJson(response, 500, {
                    error: 'not_emailed_paid_failed',
                    message:
                      'The invoice was marked reviewed and sent, but could not be marked paid by credit on account. Press Mark reviewed again to finish.',
                  })
                  return
                }
              }
            }
          } catch (error) {
            console.error('[invoices] marked reviewed but could not be marked sent:', error)
            sendJson(response, 500, stampFailure)
            return
          }
        }
      }
      // A void leaves the client's open payment pages live for up to a day, and
      // money paid on one would arrive against an invoice that no longer
      // exists. Expired AFTER the void commits, same as Mark paid.
      if (updated.status === 'void' && payload?.status === 'void') {
        await expireInvoiceSessions(
          [updated.stripeCheckoutSessionId, updated.stripeCardSessionId],
          invoiceId,
          'void',
        )
      }
      // A sent invoice's payment page the client already opened is a Checkout
      // session minted at the OLD total, and it can still be completed at it —
      // the webhook records whatever Stripe collected against the invoice
      // without comparing amounts. So when this save moved the total, the stored
      // sessions are closed after the write commits (best-effort, like the void
      // above: `expireInvoiceSessions` logs and never throws, so a Stripe
      // hiccup cannot fail a save that has already landed). The emailed Pay
      // button is the durable /pay/<token> link, which mints a fresh session at
      // the new total on its next open.
      if (updated.wasSent && updated.totalChanged) {
        await expireInvoiceSessions(
          [updated.stripeCheckoutSessionId, updated.stripeCardSessionId],
          invoiceId,
          'edit (total changed on a sent invoice)',
        )
      }
      sendJson(response, 200, { invoice: await withCoverageChangeable(updated) })
      return
    }

    // POST /api/invoices/:id/roll-forward and /undo-roll-forward — "Push to next
    // month" (featreq-40697310) and its undo (owner only; preview headers are
    // refused for every write above). Push closes an unsent monthly invoice as
    // "rolled into <next month>" and moves its lines onto that month's invoice;
    // Undo takes them back off while that month has not gone out and builds the
    // pushed month's invoice again. Every rule is the store's
    // (lib/invoice-rollforward.js); a refusal is a sentence, 409, nothing written.
    const rollForwardMatch = normalizedPath.match(
      /^\/api\/invoices\/([^/]+)\/(roll-forward|undo-roll-forward)$/,
    )
    if (rollForwardMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can push invoices' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const rollContentType = String(request.headers['content-type'] || '')
      if (!rollContentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const rollInvoiceId = decodeURIComponent(rollForwardMatch[1])
      const undoing = rollForwardMatch[2] === 'undo-roll-forward'
      let rollResult
      try {
        // The actor comes from the SESSION, never from the body.
        const rollOptions = { actorId: session.user.id, appUrl: getPublicAppUrl(request) }
        rollResult = undoing
          ? await appDataStore.undoInvoiceRollForward(rollInvoiceId, rollOptions)
          : await appDataStore.rollInvoiceForward(rollInvoiceId, rollOptions)
      } catch (error) {
        if (error instanceof InvoiceRollForwardError) {
          sendJson(response, 409, { error: error.code, message: error.message })
          return
        }
        if (error instanceof InvoiceChangedError) {
          sendJson(response, 409, { error: 'invoice_changed', message: error.message })
          return
        }
        console.error('[invoices] push to next month failed:', error)
        sendJson(response, 500, {
          error: undoing ? 'invoice_undo_roll_forward_failed' : 'invoice_roll_forward_failed',
          message: undoing
            ? 'Could not undo the push - nothing was changed. Please try again.'
            : 'Could not push this invoice - nothing was changed. Please try again.',
        })
        return
      }
      if (!rollResult) {
        sendJson(response, 404, { error: 'Invoice not found' })
        return
      }
      // The write is COMMITTED by now: the pushed invoice (or the next month's
      // invoice an undo voided) may still hold open payment pages, closed the
      // same way a void closes them. Best-effort, never throws.
      if (!undoing && rollResult.rolled) {
        await expireInvoiceSessions(
          [rollResult.rolled.stripeCheckoutSessionId, rollResult.rolled.stripeCardSessionId],
          rollInvoiceId,
          'void (pushed to next month)',
        )
      }
      if (undoing && rollResult.carrierVoided && rollResult.carrier) {
        await expireInvoiceSessions(rollResult.carrierSessions ?? [], rollResult.carrier.id, 'void (push undone)')
      }
      try {
        const rolledName = rollResult.rolled?.number ?? rollInvoiceId
        await appDataStore.recordActivity(
          session.user.id,
          undoing ? 'invoice_roll_forward_undone' : 'invoice_rolled_forward',
          undoing
            ? `${rolledName}${rollResult.regenerated ? ` -> ${rollResult.regenerated.number ?? rollResult.regenerated.id}` : ''}`
            : `${rolledName} -> ${rollResult.rolled?.rolledIntoPeriod ?? ''}${rollResult.carrier ? ` (${rollResult.carrier.number ?? rollResult.carrier.id})` : ''}`,
        )
      } catch (error) {
        console.error('[invoices] push saved but its activity entry failed:', error)
      }
      broadcastDataChanged()
      sendJson(response, 200, rollResult)
      return
    }

    // POST /api/invoices/:id/apply-account-credit and /remove-account-credit —
    // draw a client's credit on account onto one invoice by hand, or take that
    // line off again (owner only; stage 1b of docs/plans/credit-on-account-and-
    // billing-period-2026-10.md).
    //
    // Their own endpoints, though both are ordinary line saves underneath: the
    // server decides WHICH credits and HOW MUCH (the caller names neither), so the
    // editor cannot ask for more than the ledger holds. Apply is for a draft or
    // reviewed MONTHLY invoice only, like the retainer credit; the store holds the
    // per-client lock that keeps two drafts from spending the same credit.
    const accountCreditLineMatch = normalizedPath.match(
      /^\/api\/invoices\/([^/]+)\/(apply|remove)-account-credit$/,
    )
    if (accountCreditLineMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can change credit on account' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const creditLineContentType = String(request.headers['content-type'] || '')
      if (!creditLineContentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const creditLineInvoiceId = decodeURIComponent(accountCreditLineMatch[1])
      const applying = accountCreditLineMatch[2] === 'apply'
      let creditLined
      try {
        // The actor comes from the SESSION, for the same reason as the PATCH.
        creditLined = applying
          ? await appDataStore.applyAccountCreditToInvoice(creditLineInvoiceId, {
              actorUserId: session.user.id,
            })
          : await appDataStore.removeAccountCreditFromInvoice(creditLineInvoiceId, {
              actorUserId: session.user.id,
            })
      } catch (error) {
        if (sendCreditLineRefusal(response, error)) return
        console.error('[invoices] credit on account line failed:', error)
        sendJson(response, 500, {
          error: 'account_credit_failed',
          message: 'Could not change the credit on account - please try again.',
        })
        return
      }
      if (!creditLined) {
        sendJson(response, 404, { error: 'Invoice not found' })
        return
      }
      // The line is COMMITTED by now: a failed activity entry must not turn a
      // saved write into a reported failure.
      try {
        await appDataStore.recordActivity(
          session.user.id,
          applying ? 'invoice_account_credit_applied' : 'invoice_account_credit_removed',
          `${creditLined.number ?? creditLined.id}: ${creditLined.total}`,
        )
      } catch (error) {
        console.error('[invoices] credit line saved but its activity entry failed:', error)
      }
      // Removing it from a SENT invoice raised the total: close the payment page
      // that was minted at the old one, as any edit that moves a sent total does.
      if (creditLined.wasSent && creditLined.totalChanged) {
        await expireInvoiceSessions(
          [creditLined.stripeCheckoutSessionId, creditLined.stripeCardSessionId],
          creditLineInvoiceId,
          'edit (total changed on a sent invoice)',
        )
      }
      sendJson(response, 200, { invoice: await withCoverageChangeable(creditLined) })
      return
    }

    // POST /api/invoices/:id/confirm-coverage — answer "confirm the covered
    // dates" on one reimbursed-expense line (owner only).
    //
    // Its own endpoint rather than a field on the invoice PATCH because it
    // writes somewhere the PATCH does not: the expense's ledger, which is what
    // the NEXT cycle advances from. Folding it into the line edit would make
    // every ordinary save a statement about the schedule.
    const coverageConfirmMatch = normalizedPath.match(
      /^\/api\/invoices\/([^/]+)\/confirm-coverage$/,
    )
    if (coverageConfirmMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can confirm covered dates' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const coverageContentType = String(request.headers['content-type'] || '')
      if (!coverageContentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const coveragePayload = await readJsonBody(request)
      const recurringId =
        typeof coveragePayload?.recurringId === 'string' ? coveragePayload.recurringId : ''
      if (!recurringId) {
        sendJson(response, 400, { error: 'recurringId is required' })
        return
      }
      // Absent means "the proposed window is right" — the store keeps what the
      // line already carries. A present-but-not-a-string value is a malformed
      // request, and is refused there rather than silently ignored here.
      const confirmRange = {}
      if (coveragePayload?.coverageStart !== undefined) {
        confirmRange.start = coveragePayload.coverageStart
      }
      if (coveragePayload?.coverageEnd !== undefined) {
        confirmRange.end = coveragePayload.coverageEnd
      }

      let confirmed
      try {
        confirmed = await appDataStore.confirmExpenseCoverage(
          decodeURIComponent(coverageConfirmMatch[1]),
          recurringId,
          confirmRange,
          // Who answered, for the edit record a confirm on a SENT invoice writes.
          { actorUserId: session.user.id },
        )
      } catch (error) {
        if (error instanceof CoverageConfirmationError) {
          sendJson(response, 400, { error: 'coverage_invalid', message: error.message })
          return
        }
        console.error('[invoices] coverage confirm failed:', error)
        sendJson(response, 500, {
          error: 'coverage_confirm_failed',
          message: 'Could not confirm those dates — please try again.',
        })
        return
      }
      if (!confirmed) {
        sendJson(response, 404, { error: 'Invoice not found' })
        return
      }
      await appDataStore.recordActivity(
        session.user.id,
        'invoice_coverage_confirmed',
        `${confirmed.number ?? confirmed.id}: ${recurringId}`,
      )
      sendJson(response, 200, { invoice: await withCoverageChangeable(confirmed) })
      return
    }

    // POST /api/invoices/:id/ai-review — rate, or re-rate, one invoice NOW
    // (owner only).
    //
    // Synchronous and slow: the model reads the whole draft, so this can sit for
    // half a minute. It is a button she presses, and the alternative — a job id
    // to poll — is machinery for a queue of one.
    const invoiceRateMatch = normalizedPath.match(/^\/api\/invoices\/([^/]+)\/ai-review$/)
    if (invoiceRateMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can rate invoices' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const rateContentType = String(request.headers['content-type'] || '')
      if (!rateContentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      // Said before any model call, because "there is no API key on this server"
      // is a configuration fact and would otherwise arrive as a generic failure
      // half a minute later. It is a real state in local development.
      if (!process.env.ANTHROPIC_API_KEY) {
        sendJson(response, 503, {
          error: 'ai_review_unconfigured',
          message: 'The AI reviewer is not set up on this server, so nothing can be rated yet.',
        })
        return
      }

      const rateInvoiceId = decodeURIComponent(invoiceRateMatch[1])
      const invoiceToRate = (await appDataStore.listInvoices()).find(
        (entry) => entry.id === rateInvoiceId,
      )
      if (!invoiceToRate) {
        sendJson(response, 404, { error: 'Invoice not found' })
        return
      }
      // Both refusals happen BEFORE the model is asked anything — a rating that
      // cost thirty seconds and then could not be stored is worse than a
      // sentence. A retainer is one agreed amount with nothing to check.
      if (invoiceToRate.kind === 'retainer') {
        sendJson(response, 409, {
          error: 'retainer_not_rated',
          message:
            'A retainer invoice is a single agreed amount, so there is nothing for the AI to check.',
        })
        return
      }
      if (!RATEABLE_INVOICE_STATUSES.has(invoiceToRate.status)) {
        sendJson(response, 409, {
          error: 'invoice_not_rateable',
          message:
            'This invoice has already left review, so rating it now would not change anything.',
        })
        return
      }

      let review
      try {
        review = await rateInvoiceAndPersist(invoiceToRate, session)
      } catch (error) {
        const status = error?.statusCode ?? error?.status ?? 502
        console.error('[invoices] ai review failed:', error?.message || error)
        if (status === 503) {
          sendJson(response, 503, {
            error: 'ai_review_unavailable',
            message: INVOICE_RATING_CAPACITY_MESSAGE,
          })
          return
        }
        sendJson(response, 502, {
          error: 'ai_review_failed',
          message: 'The AI could not rate this invoice right now — please try again.',
        })
        return
      }
      broadcastDataChanged()
      sendJson(response, 200, { review })
      return
    }

    // POST /api/invoices/:id/ai-review/answer — record her answer to one of the
    // rating's questions, or that she chose to skip it (owner only).
    //
    // A SKIP is stored rather than ignored: "she read this and decided it did
    // not need answering" is a different fact from silence, and the learning
    // corpus wants both.
    const invoiceAnswerMatch = normalizedPath.match(
      /^\/api\/invoices\/([^/]+)\/ai-review\/answer$/,
    )
    if (invoiceAnswerMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can answer AI review questions' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const answerContentType = String(request.headers['content-type'] || '')
      if (!answerContentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const answerPayload = await readJsonBody(request)
      const questionId =
        typeof answerPayload?.questionId === 'string' ? answerPayload.questionId.trim() : ''
      if (!questionId) {
        sendJson(response, 400, { error: 'questionId is required' })
        return
      }
      const skipped = answerPayload?.skipped === true
      const answerText = String(answerPayload?.answer ?? '')
        .trim()
        .slice(0, 2000)
      // An empty answer that is not a skip would mark the question answered and
      // contribute nothing — the card would show it as done and the corpus would
      // gain a blank. Refuse it rather than store it.
      if (!skipped && !answerText) {
        sendJson(response, 400, { error: 'An answer is required unless the question is skipped' })
        return
      }

      let answeredReview
      try {
        answeredReview = await appDataStore.answerInvoiceAiReviewQuestion(
          decodeURIComponent(invoiceAnswerMatch[1]),
          questionId,
          { answer: answerText, skipped },
        )
      } catch (error) {
        // No current review, or no question by that id — both mean a re-rate
        // landed under the page she is looking at. A fact about the data, said
        // in a sentence, exactly like a refused retainer credit.
        if (error instanceof InvoiceAiReviewError) {
          sendJson(response, error.statusCode ?? 404, {
            error: 'ai_review_stale',
            message: error.message,
          })
          return
        }
        console.error('[invoices] ai review answer failed:', error)
        sendJson(response, 500, {
          error: 'ai_review_answer_failed',
          message: 'Could not save that answer — please try again.',
        })
        return
      }
      broadcastDataChanged()
      sendJson(response, 200, { review: answeredReview })
      return
    }

    // POST /api/invoices/generate — build the month's drafts (owner only).
    // Idempotent: a client that already has a live invoice for the period is
    // skipped, never rewritten, so re-running cannot revert an edited draft.
    if (normalizedPath === '/api/invoices/generate' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can generate invoices' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = await readJsonBody(request)
      const period = typeof payload?.period === 'string' ? payload.period : ''
      if (!/^\d{4}-\d{2}$/.test(period)) {
        sendJson(response, 400, { error: 'period must look like 2026-08' })
        return
      }
      // Optional: build just ONE client's invoice. That is how the per-client
      // "Email invoice" button offers to create a missing invoice on the spot
      // without generating the whole month behind her.
      const onlyClientId = typeof payload?.clientId === 'string' ? payload.clientId : null
      let result
      try {
        result = await appDataStore.generateInvoicesForPeriod(period, {
          ...(onlyClientId ? { clientId: onlyClientId } : {}),
          // Only for a pushed invoice's advance re-attached to the new draft.
          actorUserId: session.user.id,
          appUrl: getPublicAppUrl(request),
        })
      } catch (error) {
        console.error('[invoices] generate failed:', error)
        sendJson(response, 500, {
          error: 'invoice_generate_failed',
          message: 'Could not build this month’s invoices — please try again.',
        })
        return
      }
      await appDataStore.recordActivity(
        session.user.id,
        'invoices_generated',
        `${period}: ${result.created.length} created${onlyClientId ? ' (one client)' : ''}`,
      )
      // Deliberately NOT awaited: rating is minutes of model time and Generate
      // has to answer now. The badges arrive behind her over the next minute.
      scheduleInvoiceRatings(result.created, session)
      sendJson(response, 200, result)
      return
    }

    // POST /api/invoices/regenerate — throw away the month's unsent drafts and
    // build them again from current data (owner only).
    //
    // Generate alone cannot do this: it skips a client that already has a live
    // invoice, which is exactly right for "I logged one more hour" and exactly
    // wrong for "this month was built two weeks ago and everything has moved".
    // Voiding first is what frees each client to be generated again.
    //
    // Sent, processing, paid and overdue invoices are never touched — see the
    // store method. Edits on the voided drafts are discarded on purpose.
    if (normalizedPath === '/api/invoices/regenerate' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can generate invoices' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const regenContentType = String(request.headers['content-type'] || '')
      if (!regenContentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const regenPayload = await readJsonBody(request)
      const regenPeriod =
        typeof regenPayload?.period === 'string' ? regenPayload.period : ''
      if (!/^\d{4}-\d{2}$/.test(regenPeriod)) {
        sendJson(response, 400, { error: 'period must look like 2026-08' })
        return
      }

      let voided
      try {
        voided = await appDataStore.voidUnsentInvoicesForPeriod(regenPeriod)
      } catch (error) {
        console.error('[invoices] regenerate void failed:', error)
        sendJson(response, 500, {
          error: 'invoice_regenerate_failed',
          message: 'Could not void this month’s drafts — nothing was changed.',
        })
        return
      }
      // The voided drafts may still hold open payment pages (a draft can be
      // sent back from "sent", or given a Payment link). Closed as soon as the
      // void has committed, before the rebuild: nothing below may skip it.
      // One at a time, each logged against its own invoice if it will not expire.
      for (const { invoiceId, sessionId } of voided.sessions ?? []) {
        await expireInvoiceSessions([sessionId], invoiceId, 'regenerate')
      }

      let rebuilt
      try {
        rebuilt = await appDataStore.generateInvoicesForPeriod(regenPeriod, {
          actorUserId: session.user.id,
          appUrl: getPublicAppUrl(request),
        })
      } catch (error) {
        // The voids have already landed. There is no transaction spanning both
        // halves and inventing one here would mean restructuring generation, so
        // say plainly what state the month is in and what fixes it.
        console.error('[invoices] regenerate rebuild failed:', error)
        sendJson(response, 500, {
          error: 'invoice_regenerate_rebuild_failed',
          message: `Voided ${voided.voided} invoice${voided.voided === 1 ? '' : 's'}, but rebuilding them failed. Nothing sent or paid was touched — press Generate to build the month again.`,
        })
        return
      }

      await appDataStore.recordActivity(
        session.user.id,
        'invoices_regenerated',
        `${regenPeriod}: ${voided.voided} voided, ${rebuilt.created.length} rebuilt`,
      )
      // Same fire-and-forget as Generate. The voided drafts' ratings go with
      // them: a rating is keyed to an invoice id, and these are new ones.
      scheduleInvoiceRatings(rebuilt.created, session)
      sendJson(response, 200, {
        period: regenPeriod,
        voided: voided.voided,
        clearing: voided.clearing ?? 0,
        created: rebuilt.created,
        skipped: rebuilt.skipped,
        carried: rebuilt.carried ?? [],
        advances: rebuilt.advances ?? [],
      })
      return
    }

    if (normalizedPath === '/api/clients' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can add clients' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      let created
      try {
        // The three consolidated-billing fields ride the ordinary payload —
        // `createClient` normalizes them with every other client field, so
        // there is no second admin endpoint to keep in step.
        created = await appDataStore.createClient(payload ?? {})
      } catch (error) {
        // A billing link that does not hold is a fact about the roster said in
        // a sentence, not a server fault: the target is gone, is not a master,
        // or the chosen recipient is not one of this master's own subs.
        if (error instanceof BillingMasterError) {
          sendJson(response, 409, { error: 'billing_master_refused', message: error.message })
          return
        }
        console.error('[clients] createClient failed:', error)
        sendJson(response, 500, {
          error: 'client_create_failed',
          message: 'Could not add the client — please try again.',
        })
        return
      }
      if (!created) {
        sendJson(response, 400, { error: 'A client name is required' })
        return
      }
      await appDataStore.recordActivity(session.user.id, 'client_created', created.name)
      sendJson(response, 201, { client: created })
      return
    }

    if (normalizedPath === '/api/service-categories' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can manage board columns' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = await readJsonBody(request)
      // featreq-54bf39b6: an optional group (string or null; at most 80 chars).
      const groupRefusal = serviceCategoryGroupRefusal(payload?.groupName)
      if (groupRefusal) {
        sendJson(response, 400, { error: groupRefusal })
        return
      }
      const category = await appDataStore.createServiceCategory(payload?.name, {
        groupName: payload?.groupName,
      })
      if (!category) {
        sendJson(response, 400, { error: 'A column name is required' })
        return
      }
      await appDataStore.recordActivity(session.user.id, 'service_category_created', category.name)
      sendJson(response, 201, { category })
      return
    }

    const serviceCategoryMatch = normalizedPath.match(/^\/api\/service-categories\/([^/]+)$/)
    if (serviceCategoryMatch && (request.method === 'PUT' || request.method === 'DELETE')) {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can manage board columns' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const categoryId = decodeURIComponent(serviceCategoryMatch[1])
      if (request.method === 'DELETE') {
        const removed = await appDataStore.deleteServiceCategory(categoryId)
        sendJson(response, removed ? 200 : 404, removed ? { ok: true } : { error: 'Column not found' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = await readJsonBody(request)
      const groupRefusal = serviceCategoryGroupRefusal(payload?.groupName)
      if (groupRefusal) {
        sendJson(response, 400, { error: groupRefusal })
        return
      }
      const updated = await appDataStore.updateServiceCategory(categoryId, {
        name: payload?.name,
        sortOrder: payload?.sortOrder,
        groupName: payload?.groupName,
      })
      if (!updated) {
        sendJson(response, 400, { error: 'Nothing to update' })
        return
      }
      sendJson(response, 200, { category: updated })
      return
    }

    // Owner-only "Updates" tracker (Feature D). The same `feature_requests`
    // table backs the assistant's "send to Alex" flow; here the owner can list,
    // rank (drag), flag urgent, move through statuses, refine wording via the
    // AI, and copy a paste-ready block for Claude Code. All endpoints are
    // owner-only; writes are CSRF + content-type guarded (mirrors service
    // categories). Endpoint-managed (NOT the bulk /api/app-data write).
    if (normalizedPath === '/api/feature-requests' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The Updates tracker is owner-only' })
        return
      }
      const requests = await appDataStore.listFeatureRequests()
      sendJson(response, 200, { requests })
      return
    }

    if (normalizedPath === '/api/feature-requests' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The Updates tracker is owner-only' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      const title = String(payload?.title ?? '').trim().slice(0, 120)
      const description = String(payload?.description ?? '').trim().slice(0, 2000)
      if (!title || !description) {
        sendJson(response, 400, { error: 'A title and description are required' })
        return
      }
      const record = await appDataStore.createFeatureRequest(session.user.id, title, description, {
        type: payload?.type,
        priority: payload?.priority,
        brainstorm: payload?.brainstorm === true,
      })
      await appDataStore.recordActivity(session.user.id, 'feature_request_created', title)
      const creatorName =
        (await appDataStore.getTeamMember(session.user.id))?.name ?? 'Someone'
      await notifyOwnersOfUpdateActivity(
        request,
        session,
        'update_created',
        `${creatorName} logged a new update: "${title}" (${updateStatusLabel(record?.status)}).`,
      )
      sendJson(response, 201, { request: record })
      return
    }

    const featureRequestReorderMatch = normalizedPath === '/api/feature-requests/reorder'
    if (featureRequestReorderMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The Updates tracker is owner-only' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      const orderedIds = Array.isArray(payload?.orderedIds)
        ? payload.orderedIds.map((id) => String(id))
        : null
      if (!orderedIds) {
        sendJson(response, 400, { error: 'orderedIds must be an array' })
        return
      }
      await appDataStore.reorderFeatureRequests(orderedIds)
      const requests = await appDataStore.listFeatureRequests()
      sendJson(response, 200, { requests })
      return
    }

    const featureRequestRefineMatch = normalizedPath.match(
      /^\/api\/feature-requests\/([^/]+)\/refine$/,
    )
    if (featureRequestRefineMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The Updates tracker is owner-only' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const id = decodeURIComponent(featureRequestRefineMatch[1])
      const item = await appDataStore.getFeatureRequest(id)
      if (!item) {
        sendJson(response, 404, { error: 'Update not found' })
        return
      }
      try {
        const suggestion = await refineFeatureRequest(item)
        sendJson(response, 200, { suggestion })
      } catch (error) {
        const status = error?.statusCode ?? error?.status ?? 502
        console.error('[updates] refine failed:', error?.message || error)
        sendJson(response, status === 503 ? 503 : 502, {
          error: error?.message || 'The AI could not refine this right now. Please try again.',
        })
      }
      return
    }

    // GET /api/feature-requests/spitball/session — the owner's ACTIVE
    // brainstorm, so the modal shows the conversation exactly where she left it
    // no matter which window or device closed it. Creates nothing: `session` is
    // null until she actually says something. `pastSummaries` is what lets the
    // UI say the assistant remembers her earlier brainstorms. Declared before
    // the parameterized routes so the literal segment isn't read as an id.
    if (
      normalizedPath === '/api/feature-requests/spitball/session' &&
      request.method === 'GET'
    ) {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The Updates tracker is owner-only' })
        return
      }
      const active = await appDataStore.getActiveSpitballSession(session.user.id)
      const pastSummaries = await appDataStore.listSpitballSummaries(
        session.user.id,
        SPITBALL_CONTEXT_CAPS.pastSummaries,
      )
      sendJson(response, 200, {
        session: serializeSpitballSession(active),
        pastSummaries: pastSummaries.map((entry) => ({ id: entry.id, at: entry.at })),
      })
      return
    }

    // POST /api/feature-requests/spitball — ONE turn of the "Just spitballing"
    // thought-partner chat. Body { text }. The session is server-side, so this
    // takes her message, appends it, answers with the model, persists the
    // reply, and returns { reply, draft|null, sessionId }.
    //
    // Back-compat: a cached bundle may still POST the whole { messages } array.
    // Treat its last user message as the turn rather than 400-ing at her.
    if (normalizedPath === '/api/feature-requests/spitball' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The Updates tracker is owner-only' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      const legacyTurn = Array.isArray(payload?.messages)
        ? [...payload.messages].reverse().find((m) => m?.role === 'user' && m?.text)?.text
        : ''
      const text = String(payload?.text ?? legacyTurn ?? '').trim().slice(0, 2000)
      if (!text) {
        sendJson(response, 400, { error: 'The conversation needs a user message to respond to.' })
        return
      }
      try {
        const active = await appDataStore.ensureActiveSpitballSession(session.user.id)
        const memory = await loadSpitballMemory(session.user.id)
        const history = [...active.messages, { role: 'user', text }]

        const result = await spitballChat(history, {
          summary: active.summary,
          pastSummaries: memory.pastSummaries,
          brainstormTitles: memory.brainstormTitles,
        })

        // Persist BOTH turns together, so the stored conversation can never end
        // on a user message the AI already answered.
        const updated = await appDataStore.appendSpitballTurn(active.id, [
          { role: 'user', text },
          { role: 'assistant', text: result.reply },
        ])

        // Compaction, not truncation: past the threshold the older turns are
        // folded into the session's running summary (which rides along in the
        // system prompt above) instead of being silently dropped.
        const plan = planSpitballCompaction(updated?.messages)
        if (plan.needed) {
          const summary = await summarizeSpitballSession(plan.older, {
            priorSummary: active.summary,
          })
          await appDataStore.compactSpitballSession(active.id, {
            summary,
            keepRecent: plan.keepRecent,
          })
        }

        sendJson(response, 200, { ...result, sessionId: active.id })
      } catch (error) {
        const status = error?.statusCode ?? error?.status ?? 502
        console.error('[updates] spitball failed:', error?.message || error)
        sendJson(response, status === 400 ? 400 : status === 503 ? 503 : 502, {
          error:
            error?.message ||
            'The AI is unavailable right now — your notes can still be saved as-is.',
        })
      }
      return
    }

    // POST /api/feature-requests/spitball/new — "Start fresh". Archives the
    // active session under a summary (so the next one can recall it) and hands
    // back an empty session. The summary call NEVER blocks: on a model failure
    // `summarizeSpitballSession` falls back to a truncated first message.
    if (normalizedPath === '/api/feature-requests/spitball/new' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The Updates tracker is owner-only' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const active = await appDataStore.getActiveSpitballSession(session.user.id)
      if (active && active.messages.length > 0) {
        const summary = await summarizeSpitballSession(active.messages, {
          priorSummary: active.summary,
        })
        await appDataStore.archiveSpitballSession(active.id, summary)
      } else if (active) {
        // An untouched session has nothing to remember — reuse it as-is rather
        // than piling up empty archived rows.
        sendJson(response, 200, {
          session: serializeSpitballSession(active),
          pastSummaries: (
            await appDataStore.listSpitballSummaries(
              session.user.id,
              SPITBALL_CONTEXT_CAPS.pastSummaries,
            )
          ).map((entry) => ({ id: entry.id, at: entry.at })),
        })
        return
      }
      const fresh = await appDataStore.ensureActiveSpitballSession(session.user.id)
      const pastSummaries = await appDataStore.listSpitballSummaries(
        session.user.id,
        SPITBALL_CONTEXT_CAPS.pastSummaries,
      )
      sendJson(response, 200, {
        session: serializeSpitballSession(fresh),
        pastSummaries: pastSummaries.map((entry) => ({ id: entry.id, at: entry.at })),
      })
      return
    }

    // POST /api/feature-requests/:id/confirm-feedback — the owner's "Not
    // approved" reason is restated by the AI for HER confirmation before it's
    // filed (same guards + error contract as /refine). Body: { note }.
    const featureRequestConfirmMatch = normalizedPath.match(
      /^\/api\/feature-requests\/([^/]+)\/confirm-feedback$/,
    )
    if (featureRequestConfirmMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The Updates tracker is owner-only' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const id = decodeURIComponent(featureRequestConfirmMatch[1])
      const item = await appDataStore.getFeatureRequest(id)
      if (!item) {
        sendJson(response, 404, { error: 'Update not found' })
        return
      }
      const payload = await readJsonBody(request)
      const note = typeof payload?.note === 'string' ? payload.note.trim().slice(0, 2000) : ''
      if (!note) {
        sendJson(response, 400, { error: 'A rejection reason is required' })
        return
      }
      try {
        const result = await confirmOwnerFeedback(item, note)
        sendJson(response, 200, result)
      } catch (error) {
        const status = error?.statusCode ?? error?.status ?? 502
        console.error('[updates] confirm-feedback failed:', error?.message || error)
        sendJson(response, status === 503 ? 503 : 502, {
          error:
            error?.message || 'The AI could not review this feedback right now. Please try again.',
        })
      }
      return
    }

    // POST /api/feature-requests/:id/walkthrough — "Walk me through it"
    // (featreq-cb1c5f95). The plain-language tour of what a shipped item
    // changed, so the owner approves or sends it back understanding it. Same
    // guards + error contract as /refine. Body: { regenerate?: true }.
    //
    // The stored walkthrough wins unless she asks for a fresh one: re-reading
    // the card should cost nothing, and — more to the point — it should say the
    // same thing the second time she opens it as it did the first.
    //
    // MUST stay above the generic `/api/feature-requests/:id` matcher below.
    // Approval is never touched by anything in here: a model outage answers
    // with a sentence and the approve buttons carry on working.
    const featureRequestWalkthroughMatch = normalizedPath.match(
      /^\/api\/feature-requests\/([^/]+)\/walkthrough$/,
    )
    if (featureRequestWalkthroughMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The Updates tracker is owner-only' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const id = decodeURIComponent(featureRequestWalkthroughMatch[1])
      const item = await appDataStore.getFeatureRequest(id)
      if (!item) {
        sendJson(response, 404, { error: 'Update not found' })
        return
      }
      const payload = await readJsonBody(request)
      const regenerate = payload?.regenerate === true
      if (!regenerate && item.walkthrough) {
        sendJson(response, 200, {
          walkthrough: item.walkthrough,
          walkthroughAt: item.walkthroughAt ?? null,
        })
        return
      }
      try {
        const walkthrough = await walkthroughFeatureRequest(item)
        const saved = await appDataStore.setFeatureRequestWalkthrough(id, walkthrough)
        sendJson(response, 200, {
          walkthrough: saved?.walkthrough ?? walkthrough,
          walkthroughAt: saved?.walkthroughAt ?? null,
        })
      } catch (error) {
        const status = error?.statusCode ?? error?.status ?? 502
        console.error('[updates] walkthrough failed:', error?.message || error)
        sendJson(response, status === 503 ? 503 : 502, {
          error:
            error?.message ||
            'The AI could not put a walkthrough together right now. Please try again.',
        })
      }
      return
    }

    const featureRequestMatch = normalizedPath.match(/^\/api\/feature-requests\/([^/]+)$/)
    if (featureRequestMatch && (request.method === 'PATCH' || request.method === 'DELETE')) {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'The Updates tracker is owner-only' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const id = decodeURIComponent(featureRequestMatch[1])
      if (request.method === 'DELETE') {
        const removed = await appDataStore.deleteFeatureRequest(id)
        sendJson(response, removed ? 200 : 404, removed ? { ok: true } : { error: 'Update not found' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = await readJsonBody(request)
      // Snapshot the status BEFORE the write so we only notify on a real move
      // (a title tweak or a drag-reorder shouldn't email anyone).
      const priorStatus = (await appDataStore.getFeatureRequest(id))?.status ?? null
      const updated = await appDataStore.updateFeatureRequest(
        id,
        {
          title: payload?.title,
          description: payload?.description,
          type: payload?.type,
          status: payload?.status,
          priority: payload?.priority,
          priorityRank: payload?.priorityRank,
          devNotes: payload?.devNotes,
          reviewNote:
            typeof payload?.reviewNote === 'string'
              ? payload.reviewNote.trim().slice(0, 2000)
              : undefined,
          clarificationQuestion: payload?.clarificationQuestion,
          clarificationAnswer: payload?.clarificationAnswer,
        },
        session.user.id,
      )
      if (!updated) {
        sendJson(response, 400, { error: 'Nothing to update' })
        return
      }
      if (updated.status && priorStatus && updated.status !== priorStatus) {
        const actorName = (await appDataStore.getTeamMember(session.user.id))?.name ?? 'Someone'
        const note =
          typeof updated.reviewNote === 'string' && updated.reviewNote.trim()
            ? ` — "${updated.reviewNote.trim().slice(0, 160)}"`
            : ''
        await notifyOwnersOfUpdateActivity(
          request,
          session,
          'update_status_changed',
          `${actorName} moved "${updated.title}" from ${updateStatusLabel(priorStatus)} to ${updateStatusLabel(updated.status)}${note}.`,
        )
      }
      sendJson(response, 200, { request: updated })
      return
    }

    // Client notes: a timestamped, attributed, append-only log per client.
    // Visible to (and addable by) the owner AND a client's assigned staff —
    // endpoint-managed (NOT the owner-only bulk /api/app-data) so staff can
    // write notes. Access is gated by visibleClientIdSet, same as client recap.
    const clientNotesMatch = normalizedPath.match(/^\/api\/clients\/([^/]+)\/notes$/)
    if (clientNotesMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      const clientId = decodeURIComponent(clientNotesMatch[1])
      const data = await appDataStore.read()
      // Scoped, for the same reason as `/api/cases/:id`: notes open from a link
      // in the previewed workspace, so "may I read these" is the previewed
      // person's question. An owner's set is every client, which is exactly the
      // answer preview must not give.
      const scoped = await previewScopedSession(request, session, response, { data })
      if (!scoped) return
      const allowed = visibleClientIdSet(scoped, data)
      if (!allowed.has(clientId)) {
        sendJson(response, 403, { error: 'No access to that client' })
        return
      }
      const notes = await appDataStore.listClientNotes(clientId)
      sendJson(response, 200, { notes })
      return
    }

    if (clientNotesMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const clientId = decodeURIComponent(clientNotesMatch[1])
      const data = await appDataStore.read()
      const allowed = visibleClientIdSet(session, data)
      if (!allowed.has(clientId)) {
        sendJson(response, 403, { error: 'No access to that client' })
        return
      }
      const payload = await readJsonBody(request)
      const body = String(payload?.body ?? '').trim()
      if (!body) {
        sendJson(response, 400, { error: 'A note body is required' })
        return
      }
      // Author name from the team roster (same lookup other handlers use), so
      // the note keeps a readable byline even if the user is later renamed.
      const member = await appDataStore.getTeamMember(session.user.id)
      const authorName = member?.name ?? session.user.name ?? null
      const note = await appDataStore.addClientNote(clientId, {
        authorId: session.user.id,
        authorName,
        body,
      })
      if (!note) {
        sendJson(response, 400, { error: 'A note body is required' })
        return
      }
      await appDataStore.recordActivity(session.user.id, 'client_note_added', clientId)
      sendJson(response, 201, { note })
      return
    }

    const clientNoteDeleteMatch = normalizedPath.match(
      /^\/api\/clients\/([^/]+)\/notes\/([^/]+)$/,
    )
    if (clientNoteDeleteMatch && request.method === 'DELETE') {
      const session = await requireSession(request, response)
      if (!session) return
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const noteId = decodeURIComponent(clientNoteDeleteMatch[2])
      const note = await appDataStore.getClientNote(noteId)
      if (!note) {
        sendJson(response, 404, { error: 'Note not found' })
        return
      }
      // Owner can delete any note; everyone else only their own.
      if (session.user.role !== 'owner' && note.authorId !== session.user.id) {
        sendJson(response, 403, { error: 'You can only delete your own notes' })
        return
      }
      const removed = await appDataStore.deleteClientNote(noteId)
      sendJson(response, removed ? 200 : 404, removed ? { ok: true } : { error: 'Note not found' })
      return
    }

    // The writer changes the words of their own note (featreq-da3801ab), on the
    // same path as the DELETE above. Only the writer - the OWNER included: she may
    // delete anyone's note, but not change what someone else wrote (her words:
    // "Only the original creator can edit a note"). The store decides the writer
    // again inside its own guarded write.
    if (clientNoteDeleteMatch && request.method === 'PATCH') {
      const session = await requireSession(request, response)
      if (!session) return
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const clientId = decodeURIComponent(clientNoteDeleteMatch[1])
      const noteId = decodeURIComponent(clientNoteDeleteMatch[2])
      const data = await appDataStore.read()
      if (!visibleClientIdSet(session, data).has(clientId)) {
        sendJson(response, 403, { error: 'No access to that client' })
        return
      }
      const existing = await appDataStore.getClientNote(noteId)
      // The note must belong to the client the path names (a 404 otherwise).
      const refusal = clientNoteEditRefusal(existing?.clientId === clientId ? existing : null, session.user.id)
      if (refusal) {
        sendNoteEditRefusal(response, refusal)
        return
      }
      const payload = await readJsonBody(request)
      const outcome = await appDataStore.updateClientNote(noteId, { body: payload?.body, editorId: session.user.id })
      if (!outcome.ok) {
        sendNoteEditRefusal(response, noteEditOutcomeRefusal(outcome.reason))
        return
      }
      await appDataStore.recordActivity(session.user.id, 'client_note_edited', clientId)
      sendJson(response, 200, { note: outcome.note })
      return
    }

    // Statement dates box: a reference-only per-client list of accounts and
    // the day of the month each account's statement usually appears. Nothing
    // else in the app reads it. Visible to (and savable by) the owner AND a
    // client's assigned staff — endpoint-managed (NOT the owner-only bulk
    // /api/app-data) so staff can save it. Gated by visibleClientIdSet, same
    // as client notes.
    const clientStatementAccountsMatch = normalizedPath.match(
      /^\/api\/clients\/([^/]+)\/statement-accounts$/,
    )
    if (clientStatementAccountsMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      const clientId = decodeURIComponent(clientStatementAccountsMatch[1])
      const data = await appDataStore.read()
      // Scoped, for the same reason as client notes: this opens from a link in
      // the previewed workspace, so "may I read these" is the previewed
      // person's question.
      const scoped = await previewScopedSession(request, session, response, { data })
      if (!scoped) return
      const allowed = visibleClientIdSet(scoped, data)
      if (!allowed.has(clientId)) {
        sendJson(response, 403, { error: 'No access to that client' })
        return
      }
      const accounts = await appDataStore.listClientStatementAccounts(clientId)
      sendJson(response, 200, { accounts, version: statementAccountsVersion(accounts) })
      return
    }

    if (clientStatementAccountsMatch && request.method === 'PUT') {
      const session = await requireSession(request, response)
      if (!session) return
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const clientId = decodeURIComponent(clientStatementAccountsMatch[1])
      const data = await appDataStore.read()
      const allowed = visibleClientIdSet(session, data)
      if (!allowed.has(clientId)) {
        sendJson(response, 403, { error: 'No access to that client' })
        return
      }
      const payload = await readJsonBody(request)
      if (!Array.isArray(payload?.accounts)) {
        sendJson(response, 400, { error: 'accounts must be an array' })
        return
      }
      const expectedVersion = typeof payload?.version === 'string' ? payload.version : ''
      let accounts
      try {
        accounts = await appDataStore.saveClientStatementAccounts(
          clientId,
          payload.accounts,
          expectedVersion,
        )
      } catch (error) {
        if (error instanceof StaleStatementAccountsError) {
          sendJson(response, 409, { error: 'stale_statement_accounts', message: error.message })
          return
        }
        throw error
      }
      const client = data.clients.find((entry) => entry.id === clientId)
      await appDataStore.recordActivity(
        session.user.id,
        'client_statements_updated',
        client?.name ?? clientId,
      )
      broadcastDataChanged()
      sendJson(response, 200, { accounts, version: statementAccountsVersion(accounts) })
      return
    }

    // Pending notes for future recurring checklists (featreq-b688e73c): she
    // flags a note against a recurring template before its next checklist has
    // populated; it attaches itself to that checklist once it does (see
    // `attachPendingClientNotes` in db/store.js). Endpoint-managed (NOT the
    // owner-only bulk /api/app-data). GET is gated like client notes; POST's
    // write boundary is wider than "client visible" — see
    // `pendingNoteWriteDenial`.
    const clientPendingNotesMatch = normalizedPath.match(
      /^\/api\/clients\/([^/]+)\/pending-notes$/,
    )
    if (clientPendingNotesMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      const clientId = decodeURIComponent(clientPendingNotesMatch[1])
      const data = await appDataStore.read()
      // Scoped, for the same reason as client notes: this opens from a link in
      // the previewed workspace, so "may I read these" is the previewed
      // person's question.
      const scoped = await previewScopedSession(request, session, response, { data })
      if (!scoped) return
      const allowed = visibleClientIdSet(scoped, data)
      if (!allowed.has(clientId)) {
        sendJson(response, 403, { error: 'No access to that client' })
        return
      }
      const notes = await appDataStore.listClientPendingNotes(clientId)
      sendJson(response, 200, { notes })
      return
    }

    if (clientPendingNotesMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const clientId = decodeURIComponent(clientPendingNotesMatch[1])
      const data = await appDataStore.read()
      const allowed = visibleClientIdSet(session, data)
      if (!allowed.has(clientId)) {
        sendJson(response, 403, { error: 'No access to that client' })
        return
      }
      const payload = await readJsonBody(request)
      const templateId = String(payload?.templateId ?? '')
      const template = (data.checklistTemplates ?? []).find(
        (entry) => entry.id === templateId && entry.clientId === clientId,
      )
      if (!template) {
        sendJson(response, 404, { error: 'Recurring template not found' })
        return
      }
      const templateChecklists = (data.checklists ?? []).filter(
        (checklist) =>
          checklist.templateId === template.id &&
          checklist.clientId === clientId &&
          !checklist.deletedAt,
      )
      // A note rides a RECURRING template: the materializer never spawns from a
      // standard blueprint or an inactive recipe, so a note against one would
      // wait forever. The UI already filters these out; this is the server's
      // own answer for anything that gets past it.
      if (template.isStandard || template.active !== true) {
        sendJson(response, 409, {
          error: 'template_not_recurring',
          message:
            'That template is not an active recurring template, so a note could never attach to it.',
        })
        return
      }
      const denial = pendingNoteWriteDenial({
        user: session.user,
        clientVisible: true,
        template,
        checklists: templateChecklists,
      })
      if (denial) {
        sendJson(response, denial.status, { error: denial.error })
        return
      }
      const kind = payload?.kind === 'task' ? 'task' : payload?.kind === 'note' ? 'note' : null
      if (!kind) {
        sendJson(response, 400, { error: 'kind must be "task" or "note"' })
        return
      }
      const body = String(payload?.body ?? '').trim()
      if (!body) {
        sendJson(response, 400, { error: 'A note body is required' })
        return
      }
      const member = await appDataStore.getTeamMember(session.user.id)
      const authorName = member?.name ?? session.user.name ?? null
      let note
      try {
        note = await appDataStore.createClientPendingNote(clientId, {
          templateId: template.id,
          kind,
          body,
          authorId: session.user.id,
          authorName,
          // Opt-in and strictly boolean: anything but `true` is a one-time note.
          repeats: payload?.repeats === true,
        })
      } catch (error) {
        // The client already holds the most notes it may have waiting.
        if (error instanceof TooManyPendingNotesError) {
          sendJson(response, 409, { error: 'too_many_pending_notes', message: error.message })
          return
        }
        throw error
      }
      if (!note) {
        sendJson(response, 400, { error: 'A note body is required' })
        return
      }
      await appDataStore.recordActivity(session.user.id, 'pending_note_added', template.title)
      broadcastDataChanged()
      sendJson(response, 201, { note })
      return
    }

    const clientPendingNoteDeleteMatch = normalizedPath.match(
      /^\/api\/clients\/([^/]+)\/pending-notes\/([^/]+)$/,
    )
    if (clientPendingNoteDeleteMatch && request.method === 'DELETE') {
      const session = await requireSession(request, response)
      if (!session) return
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const clientId = decodeURIComponent(clientPendingNoteDeleteMatch[1])
      const noteId = decodeURIComponent(clientPendingNoteDeleteMatch[2])
      // A person who cannot see the client gets the same 404 as a missing
      // note, so this route never confirms that a client or note exists.
      const data = await appDataStore.read()
      if (!visibleClientIdSet(session, data).has(clientId)) {
        sendJson(response, 404, { error: 'Note not found' })
        return
      }
      const note = await appDataStore.getClientPendingNote(noteId)
      // The path names a client; the note must belong to it, or this route
      // would delete any client's note through any other client's URL.
      if (!note || note.clientId !== clientId) {
        sendJson(response, 404, { error: 'Note not found' })
        return
      }
      // A copy a repeating note left on a checklist is that checklist's own, and the
      // repeating-note guard ("this checklist already holds a copy") reads it: deleting
      // the row here would leave its step on the checklist and let a later pass add
      // the step again. Refused for everyone; nothing is written.
      if (note.repeatOf) {
        sendJson(response, 409, {
          error: 'REPEAT_COPY_NOT_DELETABLE',
          // Worded by kind: a note has no step to remove, so it is dismissed; a task
          // became a step, so that step is removed.
          message: note.kind === 'note' ? REPEAT_NOTE_COPY_NOT_DELETABLE : REPEAT_TASK_COPY_NOT_DELETABLE,
        })
        return
      }
      // Owner can delete any note; everyone else only their own, and only
      // while it's still unattached — once it has landed on a checklist,
      // deleting it here would silently pull context out from under that task.
      const isOwnUnattached = note.authorId === session.user.id && !note.attachedChecklistId
      if (session.user.role !== 'owner' && !isOwnUnattached) {
        sendJson(response, 403, {
          error: 'You can only delete your own notes, and only before they attach to a checklist.',
        })
        return
      }
      const removed = await appDataStore.deleteClientPendingNote(noteId)
      if (!removed) {
        sendJson(response, 404, { error: 'Note not found' })
        return
      }
      const client = (data.clients ?? []).find((entry) => entry.id === clientId)
      await appDataStore.recordActivity(
        session.user.id,
        'client_pending_note_deleted',
        client?.name ?? clientId,
      )
      broadcastDataChanged()
      sendJson(response, 200, { ok: true })
      return
    }

    // The writer changes the words of their own pending note (featreq-da3801ab),
    // only while it still waits for a checklist: once it is on one (or it is the
    // copy a repeating note left there) it is edited on the checklist - a 409 that
    // says so. Only the writer, the OWNER included. Same gates as the DELETE above;
    // the store decides the writer and "still waiting" again inside its write.
    if (clientPendingNoteDeleteMatch && request.method === 'PATCH') {
      const session = await requireSession(request, response)
      if (!session) return
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const clientId = decodeURIComponent(clientPendingNoteDeleteMatch[1])
      const noteId = decodeURIComponent(clientPendingNoteDeleteMatch[2])
      // A person who cannot see the client gets the same 404 as a missing note.
      const data = await appDataStore.read()
      if (!visibleClientIdSet(session, data).has(clientId)) {
        sendJson(response, 404, { error: 'Note not found' })
        return
      }
      const existing = await appDataStore.getClientPendingNote(noteId)
      // The note must belong to the client the path names (a 404 otherwise).
      const refusal = pendingNoteEditRefusal(existing?.clientId === clientId ? existing : null, session.user.id)
      if (refusal) {
        sendNoteEditRefusal(response, refusal)
        return
      }
      const payload = await readJsonBody(request)
      const outcome = await appDataStore.updateClientPendingNote(noteId, { body: payload?.body, editorId: session.user.id })
      if (!outcome.ok) {
        sendNoteEditRefusal(response, noteEditOutcomeRefusal(outcome.reason))
        return
      }
      const client = (data.clients ?? []).find((entry) => entry.id === clientId)
      await appDataStore.recordActivity(
        session.user.id,
        'pending_note_edited',
        client?.name ?? clientId,
      )
      broadcastDataChanged()
      sendJson(response, 200, { note: outcome.note })
      return
    }

    // Dismiss ONE month's copy of a repeating NOTE: it leaves that checklist's card
    // and the client's list, but its row stays as a hidden tombstone, because the
    // "this checklist already holds a copy" guards read it (see
    // `dismissPendingNoteCopy`). Same gates as the DELETE route beside it, and the
    // same write boundary as adding a note (`pendingNoteWriteDenial`).
    const clientPendingNoteDismissMatch = normalizedPath.match(
      /^\/api\/clients\/([^/]+)\/pending-notes\/([^/]+)\/dismiss$/,
    )
    if (clientPendingNoteDismissMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const clientId = decodeURIComponent(clientPendingNoteDismissMatch[1])
      const noteId = decodeURIComponent(clientPendingNoteDismissMatch[2])
      // A person who cannot see the client gets the same 404 as a missing note.
      const data = await appDataStore.read()
      if (!visibleClientIdSet(session, data).has(clientId)) {
        sendJson(response, 404, { error: 'Note not found' })
        return
      }
      const note = await appDataStore.getClientPendingNote(noteId)
      // The note must belong to the client the path names.
      if (!note || note.clientId !== clientId) {
        sendJson(response, 404, { error: 'Note not found' })
        return
      }
      const denial = pendingNoteWriteDenial({
        user: session.user,
        clientVisible: true,
        template: (data.checklistTemplates ?? []).find(
          (entry) => entry.id === note.templateId && entry.clientId === clientId,
        ),
        checklists: (data.checklists ?? []).filter(
          (checklist) =>
            checklist.templateId === note.templateId &&
            checklist.clientId === clientId &&
            !checklist.deletedAt,
        ),
        error:
          'Only the owner, or a teammate who can see this client, may dismiss a note.',
      })
      if (denial) {
        sendJson(response, denial.status, { error: denial.error })
        return
      }
      const outcome = await appDataStore.dismissPendingNoteCopy(noteId)
      if (!outcome.dismissed && outcome.reason === 'not_found') {
        sendJson(response, 404, { error: 'Note not found' })
        return
      }
      if (!outcome.dismissed && outcome.reason === 'not_a_copy') {
        sendJson(response, 409, { error: 'NOT_A_REPEAT_COPY', message: NOT_A_REPEAT_COPY_MESSAGE })
        return
      }
      if (!outcome.dismissed && outcome.reason === 'task_copy') {
        sendJson(response, 409, { error: 'REPEAT_TASK_COPY', message: REPEAT_TASK_COPY_NOT_DELETABLE })
        return
      }
      // Dismissed now, or already (the second click is the same answer, no second write).
      if (outcome.dismissed) {
        const client = (data.clients ?? []).find((entry) => entry.id === clientId)
        // Name the note (its text, trimmed) and the month's checklist it came off,
        // so "who dismissed November's note" can be answered from the log.
        const noteText = String(note.body ?? '').replace(/\s+/g, ' ').trim()
        const noteChars = Array.from(noteText)
        const shortText = noteChars.length > 80 ? `${noteChars.slice(0, 77).join('')}...` : noteText
        const month = checklistMonthLabel(
          (data.checklists ?? []).find((entry) => entry.id === note.attachedChecklistId),
        )
        await appDataStore.recordActivity(
          session.user.id,
          'client_pending_note_dismissed',
          `${client?.name ?? clientId}: "${shortText}"${month ? ` (${month})` : ''}`,
        )
        broadcastDataChanged()
      }
      sendJson(response, 200, { ok: true, dismissed: true })
      return
    }

    // The attached side of the same feature: what a CHECKLIST shows for notes
    // that landed on it. Kind 'note' renders read-only above the items; kind
    // 'task' is already an ordinary item, returned too so the UI can link back
    // to "added from the client page".
    //
    // ONE request answers a whole page of cards (`?checklistIds=a,b,c`, at most
    // PENDING_NOTES_BATCH_LIMIT ids): the page asks once for the cards it
    // renders, and the cards never fetch. A GET on purpose — a POST here would
    // be treated as a data mutation by the central broadcast hook and ping
    // every tab into refetching, which would ask again.
    if (normalizedPath === '/api/pending-notes/attached' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      const requested = [
        ...new Set(
          String(requestUrl.searchParams.get('checklistIds') ?? '')
            .split(',')
            .map((id) => id.trim())
            .filter(Boolean),
        ),
      ]
      if (requested.length > PENDING_NOTES_BATCH_LIMIT) {
        sendJson(response, 400, {
          error: `Ask for at most ${PENDING_NOTES_BATCH_LIMIT} checklists at a time`,
        })
        return
      }
      if (requested.length === 0) {
        sendJson(response, 200, { notes: [] })
        return
      }
      // One read() for the whole batch (not one per card): the visibility of
      // every id is decided from the same snapshot, scoped to the PREVIEWED
      // person like every other read here. An id the caller cannot see is
      // simply absent from the answer.
      const data = await appDataStore.read()
      const scoped = await previewScopedSession(request, session, response, { data })
      if (!scoped) return
      const allowed = visibleClientIdSet(scoped, data)
      const wanted = new Set(requested)
      const visibleIds = (data.checklists ?? [])
        .filter((checklist) => wanted.has(checklist.id) && allowed.has(checklist.clientId))
        .map((checklist) => checklist.id)
      // A note is also gated by its OWN client: one that rode a checklist the
      // caller can see but belongs to a client they cannot is left out.
      const notes = (await appDataStore.listPendingNotesForChecklists(visibleIds)).filter((note) =>
        allowed.has(note.clientId),
      )
      sendJson(response, 200, { notes })
      return
    }

    if (normalizedPath === '/api/app-data') {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }

      if (request.method === 'GET') {
        // The version comes WITH the data: it was captured before the snapshot
        // we serve was read (see `readWithVersion`), so a write that lands
        // after that can only make this tab's next save 409, never pass the
        // guard and wipe rows the tab never saw.
        const { data, version: workspaceVersion } = await appDataStore.readWithVersion()
        // Preview-as: an owner may request the dataset another user would see.
        // The identity travels as `X-Preview-As` (every route reads it now);
        // the older `?previewAs=<userId>` query is still accepted here, which
        // is the only place it was ever sent. `previewScopedSession` is the
        // one resolution rule — honored only for a real owner, and a 403
        // rather than the owner's own workspace when the target is unknown.
        const scopingSession = await previewScopedSession(request, session, response, {
          previewAs: requestUrl.searchParams.get('previewAs'),
          data,
        })
        if (!scopingSession) return
        // One activity entry per preview LOAD, not per request: `/api/app-data`
        // is the fetch that entering a preview makes, so this names who looked
        // at whose workspace without burying the log under the bell's 60-second
        // poll. It is recorded against the REAL owner — preview never changes
        // who an audit entry names.
        if (scopingSession.user.id !== session.user.id) {
          await appDataStore.recordActivity(
            session.user.id,
            'preview_started',
            scopingSession.user.id,
          )
        }
        // Staleness guard token (`workspaceVersion`, from readWithVersion above):
        // it already reflects any materializer write-back that read just
        // performed, and describes the FULL persisted workspace rather than the
        // scoped view. Staff receive it too and simply never use it (PUT is
        // owner-only).
        // Payroll review's week rows ride the FILE backend's whole-file read
        // (with the full copies of denied entries): never served here, to
        // anyone. The page reads them through GET /api/payroll-weeks.
        const { payrollWeekApprovals: _payrollRows, ...scopedData } = scopeAppDataForSession(scopingSession, data,
          canLogEmployeeReview(session.user, session.user.id) && !requestUrl.searchParams.get('previewAs') &&
          request.headers['x-preview-mode'] !== '1' && !request.headers['x-preview-as'])
        if (session.user.role === 'owner' && scopingSession.user.id === session.user.id &&
            request.headers['x-preview-mode'] !== '1' && !request.headers['x-preview-as'] && !requestUrl.searchParams.get('previewAs')) {
          const candidates = (scopedData.clients ?? []).filter(c => c.billingMode === 'subscription' && c.hourlyRatePeriod)
          if (candidates.length) {
            const recorded = await appDataStore.listBillingHistory(candidates.map(c => c.id))
            for (const candidate of candidates) {
              if (canConfirmHourly(candidate, recorded.filter(r => r.clientId === candidate.id))) candidate.canConfirmPreviousHourly = true
            }
          }
        }
        // THE PERSON'S LOCKED WEEKS (payroll approvals ship 3): a small DERIVED,
        // read-only list, never stored in the workspace and never carried by the
        // bulk save (the PUT below throws a copy away; `payrollWeekApprovals` is
        // endpoint-owned and stripped above). Scoped like time entries are: a
        // team member gets only their own weeks, an owner (or an owner previewing
        // everyone) gets everyone's, because the owner's Time page shows everyone.
        // Facts for the words "Approved for payroll" / "Paid" only.
        const lockRows = await appDataStore.listPayrollWeekStates({
          userIds: scopingSession.user.role === 'owner' ? null : [scopingSession.user.id],
        })
        const served = {
          ...scopedData,
          payrollWeekLocks: lockRows.map((lock) => ({
            userId: lock.userId,
            weekStart: lock.weekStart,
            status: lock.status,
            approvedByName: lock.approvedByName,
            approvedAt: lock.approvedAt,
            paidAt: lock.paidAt,
            reopenedByName: lock.reopenedByName,
            reopenedAt: lock.reopenedAt,
          })),
        }
        sendJson(response, 200, served, {
          [WORKSPACE_VERSION_HEADER]: workspaceVersion,
        })
        return
      }

      if (request.method === 'PUT') {
        if (session.user.role !== 'owner') {
          sendJson(response, 403, { error: 'Only owners can update workspace configuration' })
          return
        }

        const data = await readJsonBody(request)
        // The derived list of locked weeks is read-only: a page sends back what it
        // was given, and it is thrown away here (the lock lives in
        // payroll_week_approvals, which only the approve / reopen / paid routes write).
        if (data && typeof data === 'object') delete data.payrollWeekLocks
        if (Array.isArray(data?.clients) && data.clients.some(c => c?.billingChangeMonth !== undefined &&
          (typeof c.billingChangeMonth !== 'string' || !validBillingMonth.test(c.billingChangeMonth)))) {
          sendJson(response, 400, { error: 'Invalid billing month' })
          return
        }

        // Wipe guard: write() wipes-and-reinserts every table from this
        // payload, so a structurally-empty body (a client glitch, or an
        // autosave that raced an unfinished load) would erase the whole
        // workspace. Refuse a payload that is missing `clients`, or that would
        // drop a populated workspace to zero clients. A brand-new firm (0
        // clients in the DB) can still legitimately save an empty list.
        if (!data || typeof data !== 'object' || !Array.isArray(data.clients)) {
          sendJson(response, 400, {
            error: 'bad_payload',
            message: 'Workspace update was malformed — nothing was saved.',
          })
          return
        }
        if (data.clients.length === 0 && (await appDataStore.clientCount()) > 0) {
          console.error(
            '[bulk-save] REFUSED empty-clients payload that would have wiped a populated workspace',
          )
          sendJson(response, 409, {
            error: 'refused_empty',
            message:
              'That update looked empty and would have erased your data, so it was not saved. Nothing changed — please reload and try again.',
          })
          return
        }

        // STALENESS GUARD. The bulk save wipes and re-inserts fifteen tables
        // from this payload, so a tab holding a snapshot from BEFORE some other
        // change erases everything that landed since — exactly how the Jan-May
        // historical import was wiped hours after it ran (HANDOFF §5).
        //
        // The tab echoes the fingerprint it was served on GET; `write()`
        // re-checks it inside its own transaction and refuses on mismatch.
        //
        // A MISSING token is refused too (fail closed). Tabs left open across
        // this deploy don't send one; they take a single 409 and reload, which
        // is the whole point — an old tab is precisely the dangerous case.
        const expectedVersion = String(request.headers[WORKSPACE_VERSION_HEADER] || '').trim()
        if (!expectedVersion) {
          console.warn('[bulk-save] REFUSED save with no workspace version (tab predates the guard)')
          sendJson(response, 409, {
            error: 'stale_workspace',
            message:
              'This tab has been open since before the last update, so it could not be saved safely. Please reload the page.',
          })
          return
        }

        // The version of the state this save produces comes back FROM write():
        // it is computed inside the save's own transaction, just before the
        // commit, so a single-row write that commits after this save can never
        // be folded into the version the tab is handed without the tab holding
        // its data. (It used to be a separate query after the commit.)
        // Who was never-email BEFORE this save, so the clients it switches ON can
        // have their open payment pages closed afterwards. A failed read just
        // skips that (null): the pay page refuses such a client regardless.
        const noEmailBefore = await appDataStore
          .clientIdsWithNoEmail()
          .then((ids) => new Set(ids))
          .catch(() => null)
        let postWriteVersion = null
        try {
          postWriteVersion = await appDataStore.write(data, { expectedVersion, returnVersion: true })
        } catch (error) {
          if (error instanceof StaleWorkspaceError) {
            // Nothing was written — the transaction rolled back.
            console.warn(
              `[bulk-save] REFUSED stale save from ${session.user.id}: expected ${expectedVersion}, current ${error.currentVersion}`,
            )
            await appDataStore
              .recordActivity(
                session.user.id,
                'bulk_save_refused_stale',
                `expected ${expectedVersion}, current ${error.currentVersion}`,
              )
              .catch(() => {})
            sendJson(
              response,
              409,
              {
                error: 'stale_workspace',
                message:
                  'Someone else changed something while this tab was open, so your last change was not saved. Please reload to get the current data.',
              },
              { [WORKSPACE_VERSION_HEADER]: error.currentVersion },
            )
            return
          }
          // A client with time or invoices on record cannot be deleted by a
          // save, whatever the payload says. Nothing was written. A DIFFERENT
          // code from `stale_workspace` on purpose: the tab's snapshot is not
          // out of date, a delete in it is simply not allowed, and the client
          // shows this sentence rather than the stale-tab one.
          if (error instanceof BillingMonthConflict) {
            sendJson(response, 409, { error: 'billing_month_conflict', message: error.message })
            return
          }
          if (error instanceof ClientHasHistoryError) {
            console.warn(`[bulk-save] REFUSED client delete from ${session.user.id}: ${error.message}`)
            sendJson(response, 409, { error: 'client_has_history', message: error.message })
            return
          }
          // The save could not get its table locks (another write held one
          // for three attempts). Nothing was written. A 503, never the stale-tab
          // notice: the tab's snapshot is fine, so it keeps its edits and its
          // sticky-error retry saves them again a few seconds later.
          if (error instanceof WorkspaceBusyError) {
            console.warn(`[bulk-save] workspace busy for ${session.user.id}; asked the tab to retry`)
            sendJson(response, 503, {
              error: 'workspace_busy',
              message:
                'The workspace is busy saving another change. Your changes are kept and will be saved again in a moment.',
            })
            return
          }
          // A time entry in the payload carries a date that is not a real day
          // (payroll lock: a save cannot carry a date the lock could not place).
          // Nothing was written. Its own code, so the tab says so and stops
          // retrying a save that would be refused again.
          if (error instanceof PayrollWeekError) {
            console.warn(`[bulk-save] REFUSED unreadable time entry date from ${session.user.id}`)
            sendJson(response, error.status ?? 400, { error: 'invalid_save_date', message: error.message })
            return
          }
          // Log the full SQL/JS error server-side (visible in Railway logs);
          // return only a generic message so Postgres internals (schema,
          // constraint names, row data in `detail`) aren't leaked to clients.
          console.error('[bulk-save] write() failed:', error)
          sendJson(response, 500, {
            error: 'bulk_save_failed',
            message: 'Could not save changes — please try again.',
          })
          return
        }

        if (noEmailBefore) {
          await expireOpenSessionsForClients(
            (data.clients ?? [])
              .filter((entry) => entry?.invoiceNoEmail === true && !noEmailBefore.has(entry.id))
              .map((entry) => entry.id),
            'client switched to never-email',
          )
        }

        // `postWriteVersion` is the version of the state this save produced,
        // taken INSIDE write()'s transaction (see above). Nothing below (the
        // label restamp, the attach pass) sits between the write and it.
        //
        // KNOWN, NOT CLOSED HERE: when the period-label restamp below changes
        // rows the version is re-taken after it, outside any transaction, and
        // a concurrent commit landing during the restamp can be folded into
        // it. Only saves that re-labeled something pay that.
        //
        // A save that handed back no version (it cannot today) fails closed:
        // no version header (the tab keeps its old one, so its next save 409s)
        // plus `refetch: true`. Never a failed-save answer: the write
        // COMMITTED.
        let versionFailed = false
        if (!postWriteVersion) {
          postWriteVersion = null
          versionFailed = true
          console.error('[bulk-save] write() returned no workspace version after a committed save')
        }

        // PERIOD LABELS. A recipe's covered-window fields ride this save like
        // every other template edit — there is no per-template PATCH route —
        // so this is where "she corrected the window" lands. `period_label` is
        // stamped once at spawn, so without this the task she is looking at
        // keeps the old wording and only a future occurrence reads right:
        // featreq-053fccba, seen from her side. Restamped for every recipe that
        // CARRIES a window (not only the enabled ones, so switching the label
        // off clears the open instances too), and idempotent — the store writes
        // only rows whose stored label differs — so an ordinary save that
        // touched none of this writes nothing here.
        let restampedLabels = 0
        for (const template of Array.isArray(data.checklistTemplates) ? data.checklistTemplates : []) {
          if (!template || typeof template.id !== 'string') continue
          const carriesWindow =
            template.periodLabelEnabled === true ||
            Boolean(template.periodCoverageStart) ||
            Boolean(template.periodCoverageEnd) ||
            Boolean(template.periodCoverageAnchorDue)
          if (!carriesWindow) continue
          try {
            restampedLabels += await appDataStore.restampPeriodLabelsForTemplate(template.id)
          } catch (error) {
            // The save itself landed; a label is a label. Logged, never fatal.
            console.error(`[bulk-save] period-label restamp failed for ${template.id}:`, error)
          }
        }
        if (restampedLabels > 0) {
          console.log(`[bulk-save] re-stamped ${restampedLabels} period label(s)`)
        }

        // The write changed the workspace, so the fingerprint moved. Hand the
        // new one back or the tab's very next save would 409 against itself.
        // It is the one taken right after write() above — BEFORE the
        // pending-notes attach pass below, on purpose. The attach pass inserts
        // a task-kind note's `item-pn-*` row into `checklist_items`, which
        // this tab's payload does not have; a fingerprint taken after it would
        // let the tab's very next autosave pass the staleness guard and have
        // `write()` delete that item (the note would stay stamped attached
        // with nothing to show for it). With the version taken first, that next
        // save 409s and the tab refetches.
        // The restamp above touches checklists, so when it actually changed
        // rows the version has to be taken again (a fingerprint from before it
        // would 409 the tab against this server's own write). That re-take can
        // observe another request's write that landed during the restamp - a
        // narrow window, and only on saves that re-labeled something.
        let nextVersion = postWriteVersion
        if (restampedLabels > 0 && !versionFailed) {
          try {
            nextVersion = await appDataStore.computeWorkspaceVersion()
          } catch (error) {
            nextVersion = null
            versionFailed = true
            console.error('[bulk-save] workspace version failed after the label restamp:', error)
          }
        }

        // Pending notes for future recurring checklists (featreq-b688e73c): a
        // bulk save can create/change checklists too, not only the
        // materializer, so the attach pass runs here as well — idempotent and
        // cheap when nothing is pending. `onPendingNotesAttached` (set above,
        // near the store's construction) broadcasts for us when it attaches
        // anything.
        let attachedNotes = 0
        try {
          attachedNotes = await appDataStore.attachPendingClientNotes({})
        } catch (error) {
          console.error('[bulk-save] pending-notes attach pass failed:', error)
        }

        // Forensics for accepted saves goes to the SERVER LOG, deliberately not
        // to activity_log: that table is trimmed to the last 200 rows per user,
        // and the autosave fires on every debounced edit — logging each one
        // would evict a working session's real activity (and break the
        // productivity stats, which count `checklist_item_checked` from the
        // same table). Refusals DO go to activity_log below: they are rare and
        // always worth keeping.
        console.log(
          `[bulk-save] ${session.user.id} saved ${data.clients.length} clients, ${Array.isArray(data.timeEntries) ? data.timeEntries.length : 0} time entries (${expectedVersion} -> ${nextVersion})`,
        )
        // `refetch`: the attach pass changed the workspace beyond this tab's
        // payload, so the tab should pick it up as soon as it is clean.
        sendJson(
          response,
          200,
          attachedNotes > 0 || versionFailed ? { ok: true, refetch: true } : { ok: true },
          nextVersion ? { [WORKSPACE_VERSION_HEADER]: nextVersion } : {},
        )
        return
      }

      sendJson(response, 405, { error: 'Method not allowed' })
      return
    }

    // One-shot maintenance: hard-delete orphan rows whose `client_id`
    // points to a client that no longer exists. Built to unstick the
    // "delete never works" symptom that appears after a client deletion
    // leaves dangling checklists/templates/etc. in the DB. Owner-only.
    // One-shot maintenance: set a user's email by id. Built to undo the
    // bulk-save bug that overwrote real email addresses with the
    // synthetic `${id}@pbj.local` placeholder, locking the owner out
    // of magic-link sign-in. Owner-only. Touches only the email column
    // — 2FA, password, sessions all preserved.
    if (normalizedPath === '/api/maintenance/set-user-emails') {
      const session = await requireSession(request, response)
      if (!session) return
      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can update emails' })
        return
      }
      try {
        const body = await readJsonBody(request)
        const updates = Array.isArray(body?.updates) ? body.updates : []
        if (updates.length === 0) {
          sendJson(response, 400, { error: 'Body must include a non-empty `updates` array of {userId, email}' })
          return
        }
        const results = []
        for (const update of updates) {
          if (!update || typeof update.userId !== 'string' || typeof update.email !== 'string') {
            results.push({ userId: update?.userId, ok: false, reason: 'invalid_shape' })
            continue
          }
          const updated = await appDataStore.setUserEmail(update.userId, update.email)
          results.push({ userId: update.userId, ok: !!updated, email: update.email })
        }
        sendJson(response, 200, { ok: true, results })
      } catch (error) {
        console.error('[set-user-emails] failed:', error)
        sendJson(response, 500, { error: 'set_user_emails_failed' })
      }
      return
    }

    if (normalizedPath === '/api/maintenance/cleanup-orphans') {
      const session = await requireSession(request, response)
      if (!session) return
      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can run cleanup' })
        return
      }
      try {
        const counts = await appDataStore.cleanupOrphanedClientData()
        sendJson(response, 200, { ok: true, removed: counts })
      } catch (error) {
        console.error('[cleanup-orphans] failed:', error)
        sendJson(response, 500, { error: 'cleanup_failed' })
      }
      return
    }

    if (normalizedPath === '/api/time-entries') {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }

      if (request.method === 'POST') {
        const payload = await readJsonBody(request)
        const employeeId =
          session.user.role === 'owner'
            ? typeof payload?.employeeId === 'string'
              ? payload.employeeId
              : ''
            : session.user.id

        // Administrative / internal time (company meetings, training, etc.) is
        // not tied to a client: no clientId, no task, never billable — the
        // employee just records hours + notes.
        const isAdministrative = Boolean(payload?.isAdministrative)
        const clientId = isAdministrative
          ? ''
          : typeof payload?.clientId === 'string'
            ? payload.clientId
            : ''
        const date = typeof payload?.date === 'string' ? payload.date : ''
        // The week lock and the month lock read the day: anything but a real yyyy-mm-dd fails closed.
        if (!isRealDate(date)) {
          sendJson(response, 400, { error: 'Pick a valid date.' })
          return
        }
        const minutes = typeof payload?.minutes === 'number' ? payload.minutes : Number(payload?.minutes)
        // Legacy "work type" — the UI no longer surfaces it. We keep the DB
        // column populated so the not-null constraint is satisfied.
        const category =
          typeof payload?.category === 'string' && payload.category.trim()
            ? payload.category
            : 'General'
        const reviewTime = isEmployeeReview({ category })
        if (reviewTime && !canLogEmployeeReview(session.user, employeeId)) {
          sendJson(response, 403, { error: 'Only the firm owner can log employee work review on her own timesheet.' })
          return
        }
        if (reviewTime && (isAdministrative || !clientId || payload?.groupId || payload?.groupClientIds?.length)) {
          sendJson(response, 400, { error: 'Choose one client for employee work review.' })
          return
        }
        const description = typeof payload?.description === 'string' ? payload.description : ''
        const billable = isAdministrative || reviewTime ? false : Boolean(payload?.billable)
        // Ad hoc: a one-off request outside the client's scoped work. Anyone
        // logging time may flag their own; the owner corrects it at review.
        // Administrative time has no client to be out of scope OF, so it can
        // never be ad hoc — the same shape as `billable` on the line above.
        const isAdhoc = isAdministrative || reviewTime ? false : Boolean(payload?.isAdhoc)
        const taskIdRaw = payload?.taskId
        const taskId = isAdministrative || reviewTime
          ? null
          : typeof taskIdRaw === 'string' && taskIdRaw.trim()
            ? taskIdRaw.trim()
            : null
        // Free-text task name — only kept when there's no checklist task and the
        // entry is client-bound (not admin). Length-capped.
        const taskLabel = reviewTime ? 'Employee work review' :
          !isAdministrative && !taskId && typeof payload?.taskLabel === 'string' && payload.taskLabel.trim()
            ? payload.taskLabel.trim().slice(0, 200)
            : undefined
        // Group-time tag: shared across the per-client entries created from one
        // "group" submission. Only meaningful for client-bound (non-admin) time.
        const groupId =
          !isAdministrative && typeof payload?.groupId === 'string' && payload.groupId.trim()
            ? payload.groupId.trim().slice(0, 64)
            : null
        // Unsplit group holding entry: the member clients were chosen up front
        // on the timer; the block is split across them for billing later. Such
        // an entry has NO single client (clientId empty) and is not billable
        // until split. `isGroupPending` relaxes the "client required" rule below.
        const groupClientIds =
          !isAdministrative && Array.isArray(payload?.groupClientIds)
            ? [...new Set(payload.groupClientIds.filter((id) => typeof id === 'string' && id))].slice(
                0,
                50,
              )
            : []
        const isGroupPending = !isAdministrative && !clientId && groupClientIds.length > 0
        // Audit timestamps: exact start/stop of the work, normalized to ISO.
        // Optional — invalid/absent values are simply dropped.
        const toIsoTimestamp = (value) => {
          if (typeof value !== 'string' || !value.trim()) return undefined
          const parsed = new Date(value)
          return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString()
        }
        const startAt = toIsoTimestamp(payload?.startAt)
        const endAt = toIsoTimestamp(payload?.endAt)

        // Capture method: anything other than an explicit 'manual' is a timer
        // entry. A manual entry must carry a non-empty reason; timer-stop and
        // any non-manual creation ignore manualReason entirely.
        const { entryMethod, manualReason, error: methodError } =
          normalizeTimeEntryMethod(payload)

        // Admin time needs no client; an unsplit group holding entry needs no
        // single client (it has members instead); every other entry does.
        if (
          !employeeId ||
          (!isAdministrative && !isGroupPending && !clientId) ||
          !date ||
          Number.isNaN(minutes) ||
          minutes <= 0
        ) {
          sendJson(response, 400, { error: 'Invalid time entry payload' })
          return
        }

        // Client + task + detail are MANDATORY to log time (the firm owner's
        // rule). One shared check with the Time page's inline prompts, so the
        // 400 and the field-level nudge can never disagree; administrative time
        // and a split slice carve out what they genuinely don't have. An unsplit
        // group holding block needs a task like any other entry (the slices cut
        // from it copy that task). See `validateTimeEntryRequiredFields`. This
        // is a clean rejection — the UI shows it under the field, not as a
        // data-loss alarm.
        const requiredFields = validateTimeEntryRequiredFields({
          isAdministrative,
          clientId,
          groupClientIds,
          groupId,
          taskId,
          taskLabel,
          description,
        })
        if (requiredFields.error) {
          // A page loaded before the group timer got its Task box can still
          // press Stop & log on a running group timer: its old validator waived
          // the task, so it sent none. Tell it how to act on the refusal. The
          // current page blocks before sending, so only a stale page sees this.
          const staleGroupHint =
            groupClientIds.length > 0 && requiredFields.missing.includes('task')
              ? " If you don't see a Task box, refresh the page. Your timer is kept."
              : ''
          sendJson(response, 400, { error: requiredFields.error + staleGroupHint })
          return
        }

        if (methodError) {
          sendJson(response, 400, { error: methodError })
          return
        }

        if (startAt && endAt && new Date(endAt).getTime() <= new Date(startAt).getTime()) {
          sendJson(response, 400, { error: 'Stop time must be after the start time.' })
          return
        }

        // Work sessions. When the client sends them, they're authoritative for
        // minutes + the start/stop envelope. Otherwise, synthesize a single
        // session from the start/stop pair and KEEP the typed minutes — a split
        // share carries its block's clock in/out but bills only its allocation.
        // See `resolveCreatedEntryTiming`.
        const sessionsResult = normalizeWorkSessions(payload?.sessions)
        if (sessionsResult.error) {
          sendJson(response, 400, { error: sessionsResult.error })
          return
        }
        const {
          minutes: finalMinutes,
          startAt: finalStartAt,
          endAt: finalEndAt,
          sessions: finalSessions,
        } = resolveCreatedEntryTiming({ minutes, startAt, endAt, sessionsResult })

        // The whole workspace, read once: the timer check just below, the weekly
        // gate, client visibility and the task check all read it.
        const allData = await appDataStore.read()

        // A TIMER IS LOGGED ONCE (see `findAlreadyLoggedTimer`). The same timer
        // arriving again (a second tab or window still showing it, a retry
        // after a reply that never arrived) is answered 409, never saved again.
        // The entry it already made rides along only when the ordinary read
        // would show it to this person: a team member's own entry for a client
        // they can no longer see stays hidden here too.
        const answerTimerAlreadyLogged = (existing) => {
          const visible = (!isEmployeeReview(existing) || canLogEmployeeReview(session.user, existing.employeeId)) &&
            (session.user.role === 'owner' ||
              isTimeEntryVisibleToScope(existing, session.user.id, visibleClientIdSet(session, allData)))
          sendJson(response, 409, {
            error: 'timer_already_logged',
            message: TIMER_ALREADY_LOGGED_MESSAGE,
            ...(visible ? { entry: existing } : {}),
          })
        }
        // Asked here, before every gate below (the month lock included: a month
        // locked since the first save must not leave the repeat stuck behind
        // "this month is locked"): nothing would be saved either way, and "it is
        // already logged" is the true answer. Asked AGAIN at
        // the save (`createTimerEntryOnce`), because this read is several
        // awaits old by then. A share of a split is exempt: the shares of one
        // block carry the same stretches by design.
        const isTimerCapture = entryMethod === 'timer' && !groupId
        if (isTimerCapture) {
          const alreadyLogged = findAlreadyLoggedTimer({
            entries: allData.timeEntries,
            employeeId,
            sessions: finalSessions,
          })
          if (alreadyLogged) {
            answerTimerAlreadyLogged(alreadyLogged)
            return
          }
        }

        // Month-end lock enforcement: a bookkeeper cannot log time dated within
        // a locked period. Owners are exempt (they're the approver/adjuster).
        if (session.user.role !== 'owner') {
          const period = String(date).slice(0, 7)
          if (await appDataStore.isTimesheetLocked(employeeId, period)) {
            sendJson(response, 423, {
              error: 'This timesheet month is locked. Contact an owner to make changes.',
            })
            return
          }
        }

        // Weekly-submission gate: a non-owner must SUBMIT (or resubmit) a PRIOR
        // week that has logged time before logging time in a LATER week. A prior
        // week blocks when it's UN-SUBMITTED (no submission) or REJECTED (sent
        // back). A submitted/pending/approved week does NOT block — once it's
        // submitted it's out of staff's hands, so an awaiting-approval week never
        // locks them out of the timer. Backfilling a week that has already ended
        // never gates — only the current week or later. See `listBlockingWeeks`.
        if (session.user.role !== 'owner') {
          const entryWeekStart = weekStartOf(date)
          const priorWeeksWithTime = (allData.timeEntries ?? [])
            .filter((entry) => entry.employeeId === employeeId)
            .map((entry) => weekStartOf(entry.date))
          // Months the owner has LOCKED for this user: weeks inside a sealed
          // month never gate (locking auto-approves entries but leaves no weekly
          // submission row, which would otherwise look "un-submitted" forever).
          const lockedPeriods = new Set(
            (allData.timesheetLocks ?? [])
              .filter((lock) => lock.userId === employeeId)
              .map((lock) => lock.period),
          )
          const blockingWeeks = listBlockingWeeks(
            entryWeekStart,
            priorWeeksWithTime,
            (allData.weeklySubmissions ?? []).filter((entry) => entry.userId === employeeId),
            lockedPeriods,
            weekStartOf(todayIso()),
            await payrollLockedWeekStarts(employeeId),
          )
          if (blockingWeeks.length > 0) {
            // Name EVERY blocking week so the bookkeeper submits them all in one
            // pass instead of hitting this gate once per skipped week. Single-
            // week wording is preserved for the common case; multi-week lists
            // them explicitly.
            const weeks = blockingWeeks.map((b) => b.weekStart)
            const joinWeeks = (arr) =>
              arr.length <= 1
                ? arr[0] ?? ''
                : arr.length === 2
                  ? `${arr[0]} and ${arr[1]}`
                  : `${arr.slice(0, -1).join(', ')}, and ${arr[arr.length - 1]}`
            let error
            if (weeks.length === 1) {
              error =
                blockingWeeks[0].reason === 'rejected'
                  ? `Your timesheet for the week of ${weeks[0]} was sent back for changes. Fix and resubmit it before logging more time.`
                  : `You have an unsubmitted timesheet for the week of ${weeks[0]}. Submit that week before logging time for a later week.`
            } else {
              const anyRejected = blockingWeeks.some((b) => b.reason === 'rejected')
              error = `Before logging more time you need to submit ${anyRejected ? '(or resubmit) ' : ''}${weeks.length} earlier weeks that have logged time: ${joinWeeks(weeks)}. Open the Timesheet page, pick each week, and submit it.`
            }
            sendJson(response, 423, { error })
            return
          }
        }

        if (isGroupPending) {
          // Every member of a group holding entry must be visible to the user.
          const allowed = visibleClientIdSet(session, allData)
          if (!groupClientIds.every((id) => allowed.has(id))) {
            sendJson(response, 403, { error: 'A group client is not visible to this user' })
            return
          }
        } else if (!isAdministrative) {
          const allowed = visibleClientIdSet(session, allData)
          if (!allowed.has(clientId)) {
            sendJson(response, 403, { error: 'Client not visible to this user' })
            return
          }
        }

        // Validate taskId if provided: it must reference an existing
        // checklist for the same client. Client visibility was already
        // enforced above, so anyone who can log time for this client can log
        // against any of its tasks — matching the shared-client model where a
        // team member assigned to a client works the client's whole board.
        if (taskId) {
          const checklist = (allData.checklists ?? []).find((c) => c.id === taskId)
          if (!checklist || checklist.clientId !== clientId) {
            sendJson(response, 400, { error: 'Invalid taskId for this client' })
            return
          }
        }

        const ownTime = isOwnersOwnTime(session.user, employeeId)
        const newEntry = {
          employeeId,
          clientId,
          isAdministrative,
          isAdhoc,
          date,
          minutes: finalMinutes,
          category,
          description,
          billable,
          taskId,
          entryMethod,
          manualReason: entryMethod === 'manual' ? manualReason : undefined,
          startAt: finalStartAt,
          endAt: finalEndAt,
          sessions: finalSessions,
          groupId,
          groupClientIds,
          taskLabel,
          // An owner's OWN time is saved approved (featreq-5ad33ce9).
          selfApproved: ownTime,
        }
        // A timer capture is saved through the store's one-at-a-time door, so
        // two requests for the same timer in flight together cannot both land.
        let entry
        if (isTimerCapture) {
          const saved = await appDataStore.createTimerEntryOnce(newEntry)
          if (saved.alreadyLogged) {
            answerTimerAlreadyLogged(saved.entry)
            return
          }
          entry = saved.entry
        } else {
          entry = await appDataStore.createTimeEntry(newEntry)
        }

        // Manual entries are deliberately gated: log the submission and ping
        // every owner so they know a non-timer entry is waiting for approval.
        // Timer-stopped entries enter the approval queue silently, as before.
        // An owner's own manual entry is logged the same way but waits for
        // nobody, so nobody is told it "needs approval".
        if (entryMethod === 'manual' && ownTime) {
          const client = (allData.clients ?? []).find((c) => c.id === clientId)
          const clientLabel = reviewTime ? 'Internal work' : isAdministrative ? 'Administrative' : client?.name ?? 'a client'
          const employee = (allData.employees ?? []).find((e) => e.id === employeeId)
          await appDataStore.recordActivity(
            employeeId,
            'time_entry_manual_submitted',
            `${employee?.name ?? 'An owner'} · ${clientLabel}`,
          )
        } else if (entryMethod === 'manual') {
          const client = (allData.clients ?? []).find((c) => c.id === clientId)
          const clientLabel = isAdministrative ? 'Administrative' : client?.name ?? 'a client'
          const employee = (allData.employees ?? []).find((e) => e.id === employeeId)
          const employeeLabel = employee?.name ?? 'An employee'
          const hoursLabel = (minutes / 60).toFixed(2).replace(/\.?0+$/, '')

          await appDataStore.recordActivity(
            employeeId,
            'time_entry_manual_submitted',
            `${employeeLabel} · ${clientLabel}`,
          )

          try {
            const weekStart = sundayOf(date)
            const members = isPayrollTestEmployee(employeeId) ? [] : await appDataStore.getTeamMembers()
            const owners = members.filter((member) => member.role === 'owner')
            for (const owner of owners) {
              // The submitter, if an owner, does not notify themselves — but
              // every other owner is still alerted.
              if (owner.id === session.user.id) continue
              await notify(appDataStore, owner.id, 'time_entry_manual', {
                timeEntryId: entry.id,
                employeeId,
                clientId,
                subject: `Review manual time for ${employeeLabel} (${weekdayDayText(date)})`,
                message: `${employeeLabel} logged ${hoursLabel}h by hand for ${clientLabel} on ${weekdayDayText(date)}. In Time Approvals, review their entry for the week of ${weekdayDayText(weekStart)}. Once the week ends, use Approve week to approve their entire week.`,
                link: payrollReviewLink(weekStart, employeeId, entry.id),
                appPublicUrl: getPublicAppUrl(request),
              })
            }
          } catch (err) {
            console.error('[notify] time_entry_manual dispatch failed:', err?.message || err)
          }
        }

        sendJson(response, 201, entry)
        return
      }

      sendJson(response, 405, { error: 'Method not allowed' })
      return
    }

    // Batch approve — owner only. Defined before the :id routes so the literal
    // path isn't shadowed by the parameterized matcher.
    if (normalizedPath === '/api/time-entries/approve-batch') {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }
      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can approve time entries' })
        return
      }
      // RETIRED (payroll approvals ship 3): see the single-entry approve below.
      sendJson(response, 409, { error: WEEKS_APPROVED_ON_PAYROLL_REVIEW_MESSAGE })
      return
    }

    // Split a time entry into one billable entry per client. Defined before the
    // :id routes so the literal `/split` suffix isn't shadowed by the
    // parameterized matcher.
    //
    // TWO shapes of source entry land here:
    //   - an unsplit GROUP holding block — its `groupClientIds` ARE the allowed
    //     targets (chosen up front on the timer), and the body may not name
    //     others;
    //   - a REGULAR client-billed entry (a slice from an earlier split counts:
    //     its minutes are just minutes) — the body names the target clients in
    //     `clientIds`, and each one is checked against what this actor may bill
    //     with the same `visibleClientIdSet` rule the create endpoint uses.
    //
    // This replaces a client-side loop (N creates, then a delete) that was not
    // transactional: a failure part-way left the slices AND the holding entry
    // both counting toward totals, and the slices were built from scratch so
    // the block's clock-in/out was lost. The store now does the whole thing in
    // one unit of work and copies the sessions across.
    const splitMatch = normalizedPath.match(/^\/api\/time-entries\/([^/]+)\/split$/)
    if (splitMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }

      const entryId = splitMatch[1]
      const holding = await appDataStore.getTimeEntry(entryId)
      if (!holding) {
        sendJson(response, 404, { error: 'Time entry not found' })
        return
      }
      const memberIds = Array.isArray(holding.groupClientIds)
        ? holding.groupClientIds.filter((id) => typeof id === 'string' && id)
        : []
      const targetKind = classifySplitTarget(holding)
      if (targetKind === 'administrative') {
        sendJson(response, 400, {
          error: 'Administrative time has no client to split — assign a client first.',
        })
        return
      }
      if (targetKind === 'unsplittable') {
        sendJson(response, 409, {
          error: 'That entry is not an unsplit group time block — it may have been split already.',
        })
        return
      }
      const isHolding = targetKind === 'holding'

      const isOwner = session.user.role === 'owner'
      if (!isOwner && holding.employeeId !== session.user.id) {
        sendJson(response, 403, { error: 'You can only split your own time entries' })
        return
      }

      const payload = await readJsonBody(request)
      const mode =
        payload?.mode === 'even' || payload?.mode === 'full' || payload?.mode === 'custom'
          ? payload.mode
          : null
      if (!mode) {
        sendJson(response, 400, { error: 'mode must be one of: even, custom, full' })
        return
      }
      const rawCustom =
        payload?.customMinutes && typeof payload.customMinutes === 'object'
          ? payload.customMinutes
          : {}
      // Where the target clients come from: a holding block's members are fixed
      // (they were chosen on the timer), a regular entry's are named by the
      // caller. Same 50-client cap and de-duplication the create endpoint uses
      // for `groupClientIds`.
      const requestedClientIds = Array.isArray(payload?.clientIds)
        ? [...new Set(payload.clientIds.filter((id) => typeof id === 'string' && id))].slice(0, 50)
        : []
      const targetClientIds = isHolding ? memberIds : requestedClientIds

      // Splitting to ONE client is not this feature — that's just re-billing the
      // entry, which the edit form's client dropdown already does.
      if (!isHolding && targetClientIds.length < 2) {
        sendJson(response, 400, {
          error: "To move this time to one other client, just edit the entry's client.",
        })
        return
      }

      // Allocation clients must be EXACTLY the targets — a custom map may not
      // smuggle in a client that was never picked.
      const targetIdSet = new Set(targetClientIds)
      const strayClientId = Object.keys(rawCustom).find((id) => !targetIdSet.has(id))
      if (strayClientId) {
        sendJson(response, 400, {
          error: isHolding
            ? 'A client in this split is not part of the group block.'
            : 'A client in this split was not selected.',
        })
        return
      }

      const allData = await appDataStore.read()

      // Same visibility rule the group-CREATE path enforces: every target client
      // has to be one this user may bill (owners see them all). This is also
      // what keeps an unknown client id out — it can't be in the allowed set.
      const allowed = visibleClientIdSet(session, allData)
      if (!targetClientIds.every((id) => allowed.has(id))) {
        sendJson(response, 403, {
          error: isHolding
            ? 'A group client is not visible to this user'
            : 'Client not visible to this user',
        })
        return
      }

      // Month-end lock + weekly-submission gate, mirroring the create endpoint
      // (owners are exempt from both there, so they are here too).
      if (!isOwner) {
        const period = String(holding.date).slice(0, 7)
        if (await appDataStore.isTimesheetLocked(holding.employeeId, period)) {
          sendJson(response, 423, {
            error: 'This timesheet month is locked. Contact an owner to make changes.',
          })
          return
        }
        const lockedPeriods = new Set(
          (allData.timesheetLocks ?? [])
            .filter((lock) => lock.userId === holding.employeeId)
            .map((lock) => lock.period),
        )
        const blockingWeeks = listBlockingWeeks(
          weekStartOf(holding.date),
          (allData.timeEntries ?? [])
            .filter((entry) => entry.employeeId === holding.employeeId)
            .map((entry) => weekStartOf(entry.date)),
          (allData.weeklySubmissions ?? []).filter(
            (entry) => entry.userId === holding.employeeId,
          ),
          lockedPeriods,
          weekStartOf(todayIso()),
          await payrollLockedWeekStarts(holding.employeeId),
        )
        if (blockingWeeks.length > 0) {
          sendJson(response, 423, {
            error: `You have an unsubmitted or sent-back timesheet for the week of ${blockingWeeks[0].weekStart}. Submit that week before splitting this block.`,
          })
          return
        }
      }

      // Allocate SERVER-side from the shared lib, so what the modal previewed
      // and what gets saved come out of the same function.
      const custom = {}
      for (const id of targetClientIds) custom[id] = Number(rawCustom[id])
      const allocation = allocateGroupMinutes(holding.minutes, targetClientIds, mode, custom)

      // Zero-minute clients are simply dropped (nobody is billed 0), but the
      // sum rule below still measures against the FULL block.
      const allocations = targetClientIds
        .map((clientId) => ({ clientId, minutes: allocation[clientId] ?? 0 }))
        .filter((row) => minutesToSeconds(row.minutes) > 0)

      if (allocations.length === 0) {
        sendJson(response, 400, {
          error:
            mode === 'custom'
              ? 'Enter minutes greater than 0 for at least one client.'
              : 'The tracked time is too short to split.',
        })
        return
      }

      // Re-check after the zero-minute drop: a custom split that gives one
      // selected client everything and the other 0 sums correctly but is still
      // a re-bill, not a split.
      if (!isHolding && allocations.length < 2) {
        sendJson(response, 400, {
          error: "To move this time to one other client, just edit the entry's client.",
        })
        return
      }

      // 'even' and 'custom' divide the block, so they must account for every
      // second of it. 'full' deliberately bills each client the whole block, so
      // its parts are meant to exceed the total.
      if (mode !== 'full') {
        const blockSeconds = minutesToSeconds(holding.minutes)
        const allocatedSeconds = allocations.reduce(
          (sum, row) => sum + minutesToSeconds(row.minutes),
          0,
        )
        if (allocatedSeconds !== blockSeconds) {
          const gap = blockSeconds - allocatedSeconds
          sendJson(response, 400, {
            error: `Allocations add up to ${formatDurationLabel(allocatedSeconds / 60)} but the block is ${formatDurationLabel(
              blockSeconds / 60,
            )} — ${formatDurationLabel(Math.abs(gap) / 60)} ${gap > 0 ? 'unassigned' : 'over'}.`,
          })
          return
        }
      }

      const groupId = `grp-${Math.random().toString(36).slice(2, 9)}`
      try {
        const result = await appDataStore.splitTimeEntry(
          entryId,
          allocations,
          session.user.id,
          groupId,
          mode,
          // An owner dividing her OWN block: the slices are saved approved.
          // Not a block that was sent back to her: only the other owner can
          // have done that, and dividing it must not quietly overrule them.
          {
            selfApproved:
              isOwnersOwnTime(session.user, holding.employeeId) &&
              holding.approvalStatus !== 'rejected',
          },
        )
        sendJson(response, 200, result)
      } catch (error) {
        if (error instanceof TimeEntrySplitError) {
          // 404 gone · 400 the caller asked for something invalid · 409 the
          // entry changed kind under us (someone else split it first).
          const status =
            error.code === 'not_found'
              ? 404
              : error.code === 'not_splittable' || error.code === 'single_allocation'
                ? 400
                : 409
          sendJson(response, status, { error: error.message })
          return
        }
        if (error instanceof PayrollWeekLockedError || error instanceof PayrollWeekError) throw error
        console.error('[time-entry-split] failed:', error)
        sendJson(response, 500, { error: 'Could not split this time entry — please try again.' })
      }
      return
    }

    // Adjust an EXISTING split: replace the whole group with a new distribution,
    // keeping the same `groupId`. This is the way back into a split — before it,
    // a division was permanent unless every slice was deleted and re-entered
    // ("will not let me adjust my time entry without losing the client split I
    // chose"). The group is addressed by its group id rather than one slice
    // because the unit of work is the group: all of its rows go, all of the new
    // ones arrive, in one transaction.
    //
    // Same gates as splitting: your own time (or an owner's), only clients you
    // may bill, and the month lock + weekly-submission gate for non-owners. The
    // one rule that differs on purpose is the client count — see
    // `adjustSplitGroup` for why one client is legitimate here.
    const splitAdjustMatch = normalizedPath.match(
      /^\/api\/time-entries\/split-groups\/([^/]+)\/adjust$/,
    )
    if (splitAdjustMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }

      const groupId = decodeURIComponent(splitAdjustMatch[1])
      const allData = await appDataStore.read()
      // Every slice of a group belongs to one person, one date — the split
      // built them that way — so the first one answers every gate below.
      const slices = (allData.timeEntries ?? []).filter((entry) => entry.groupId === groupId)
      if (slices.length === 0) {
        sendJson(response, 404, { error: 'That split no longer exists.' })
        return
      }
      const first = slices[0]

      const isOwner = session.user.role === 'owner'
      if (!isOwner && first.employeeId !== session.user.id) {
        sendJson(response, 403, { error: 'You can only adjust your own time entries' })
        return
      }

      const payload = await readJsonBody(request)
      const mode =
        payload?.mode === 'even' || payload?.mode === 'full' || payload?.mode === 'custom'
          ? payload.mode
          : null
      if (!mode) {
        sendJson(response, 400, { error: 'mode must be one of: even, custom, full' })
        return
      }

      // The new distribution, as explicit per-client minutes. Unlike creating a
      // split there is no fixed block to check the parts against: the total is
      // allowed to change, because an adjustment is a correction of what gets
      // billed. `sessions` stay as the record of the clock time.
      const seen = new Set()
      const allocations = []
      for (const row of Array.isArray(payload?.allocations) ? payload.allocations : []) {
        const clientId = typeof row?.clientId === 'string' ? row.clientId.trim() : ''
        if (!clientId || seen.has(clientId)) continue
        const minutes = Number(row?.minutes)
        if (!Number.isFinite(minutes) || minutesToSeconds(minutes) <= 0) continue
        seen.add(clientId)
        allocations.push({ clientId, minutes })
        if (allocations.length >= 50) break
      }
      if (allocations.length === 0) {
        sendJson(response, 400, {
          error: 'Give at least one client more than 0 minutes.',
        })
        return
      }

      // Same visibility rule as splitting — an unknown client id can't be in the
      // allowed set, so this covers that too.
      const allowed = visibleClientIdSet(session, allData)
      if (!allocations.every((row) => allowed.has(row.clientId))) {
        sendJson(response, 403, { error: 'Client not visible to this user' })
        return
      }

      // Month-end lock + weekly-submission gate, mirroring the split endpoint
      // (owners are exempt from both there, so they are here too).
      if (!isOwner) {
        const period = String(first.date).slice(0, 7)
        if (await appDataStore.isTimesheetLocked(first.employeeId, period)) {
          sendJson(response, 423, {
            error: 'This timesheet month is locked. Contact an owner to make changes.',
          })
          return
        }
        const lockedPeriods = new Set(
          (allData.timesheetLocks ?? [])
            .filter((lock) => lock.userId === first.employeeId)
            .map((lock) => lock.period),
        )
        const blockingWeeks = listBlockingWeeks(
          weekStartOf(first.date),
          (allData.timeEntries ?? [])
            .filter((entry) => entry.employeeId === first.employeeId)
            .map((entry) => weekStartOf(entry.date)),
          (allData.weeklySubmissions ?? []).filter((entry) => entry.userId === first.employeeId),
          lockedPeriods,
          weekStartOf(todayIso()),
          await payrollLockedWeekStarts(first.employeeId),
        )
        if (blockingWeeks.length > 0) {
          sendJson(response, 423, {
            error: `You have an unsubmitted or sent-back timesheet for the week of ${blockingWeeks[0].weekStart}. Submit that week before adjusting this split.`,
          })
          return
        }
      }

      try {
        const result = await appDataStore.adjustSplitGroup(
          groupId,
          allocations,
          session.user.id,
          mode,
          // Her own split, every share of it, and none of them sent back.
          {
            selfApproved: slices.every(
              (slice) =>
                isOwnersOwnTime(session.user, slice.employeeId) &&
                slice.approvalStatus !== 'rejected',
            ),
          },
        )
        sendJson(response, 200, result)
      } catch (error) {
        if (error instanceof TimeEntrySplitError) {
          sendJson(response, error.code === 'not_found' ? 404 : 400, { error: error.message })
          return
        }
        if (error instanceof PayrollWeekLockedError || error instanceof PayrollWeekError) throw error
        console.error('[time-entry-split-adjust] failed:', error)
        sendJson(response, 500, { error: 'Could not adjust this split — please try again.' })
      }
      return
    }

    // ---- Payroll review, ship 2 (featreq-0b4e42a1) ----
    // What the owner can do to ONE entry on the Payroll review tab: OK it,
    // send it back to fix, deny and remove it (with Undo). Owner only, every
    // body checked here (lib/payroll-week-approvals.js), same-origin. Not on
    // the preview allowlist, so a preview is refused (403 preview_unsupported
    // on the read, "Preview mode is read-only" on a write).
    //
    // GET /api/payroll-weeks?week=<Sunday>: every person's row for that week.
    // `actions` is the capability marker: a page that gets a 404 here (an
    // older server during a deploy hand-over) shows the read-only screen with
    // no buttons, because that server would not keep what she does.
    if (normalizedPath === '/api/payroll-weeks') {
      const session = await requireSession(request, response)
      if (!session) return
      if (request.method !== 'GET') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can review payroll.' })
        return
      }
      const weekStart = requestUrl.searchParams.get('week') || ''
      if (!isWeekStart(weekStart)) {
        sendJson(response, 400, { error: 'week must be a Sunday, like 2026-11-08' })
        return
      }
      const rows = await appDataStore.listPayrollWeekApprovals(weekStart)
      // The full stored copies stay on the server; the page lists `parts`.
      const weeks = rows.map((row) => ({
        ...row,
        deniedEntries: row.deniedEntries.map(({ entries: _stored, ...denial }) => denial),
      }))
      // Which months' invoices already bill whose time: the deny confirm warns
      // about them (read only; nothing about an invoice is written from here).
      const invoiced = invoicedFacts(
        await appDataStore.listInvoiceEvidence({ periods: weekInvoiceMonths(weekStart) }),
        weekStart,
      )
      sendJson(response, 200, { weekStart, weeks, invoiced, actions: { ok: true, sendBack: true, deny: true, undo: true, approve: true, reopen: true, paid: true } })
      return
    }

    // POST /api/payroll-weeks/marks: "OK, looked at" on one entry, or take
    // the tick off. Writes only the week row, never time, so it is exempt
    // from the data-change broadcast (lib/data-change-broadcast.js).
    if (normalizedPath === '/api/payroll-weeks/marks') {
      const session = await requirePayrollWeekWriter(request, response)
      if (!session) return
      const checked = normalizeMarkInput(await readJsonBody(request))
      if (!checked.ok) {
        sendJson(response, checked.status ?? 400, { error: checked.error })
        return
      }
      const { entryId, remove, signature, flags, partners } = checked.value
      const owner = await appDataStore.getTeamMember(session.user.id)
      try {
        const row = await appDataStore.savePayrollEntryMark({
          entryId,
          expectedSignature: signature,
          mark: remove
            ? null
            : { kind: 'ok', by: session.user.id, byName: owner?.name ?? '', at: new Date().toISOString(), note: '', signature, flags, partners },
        })
        sendJson(response, 200, { week: row })
      } catch (error) {
        if (sendPayrollWeekRefusal(response, error)) return
        throw error
      }
      return
    }

    // POST /api/payroll-weeks/send-back: today's reject (the same status
    // change and the same notice to the person, `sendTimeEntryBack`), plus a
    // `sent_back` mark so the screen can say "Changed, look again" once the
    // person edits it. Refuses what the reject refuses (an owner, a note, the
    // entry there), plus an entry that changed since she looked (409).
    if (normalizedPath === '/api/payroll-weeks/send-back') {
      const session = await requirePayrollWeekWriter(request, response)
      if (!session) return
      const checked = normalizeSendBackInput(await readJsonBody(request))
      if (!checked.ok) {
        sendJson(response, checked.status ?? 400, { error: checked.error })
        return
      }
      const { entryId, signature, note } = checked.value
      const entry = await appDataStore.getTimeEntry(entryId)
      if (!entry) {
        sendJson(response, 404, { error: 'Time entry not found' })
        return
      }
      if (isEmployeeReview(entry) && !canLogEmployeeReview(session.user, entry.employeeId)) {
        sendJson(response, 403, { error: 'Only the firm owner can change her employee work review time.' })
        return
      }
      if (entrySignature(entry) !== signature) {
        sendJson(response, 409, { error: ENTRY_CHANGED_MESSAGE })
        return
      }
      // The mark is left by the shared send-back itself, for both routes.
      const { updated, week } = await sendTimeEntryBack({ entry, entryId, note, session, request })
      sendJson(response, 200, { entry: updated, week })
      return
    }

    // POST /api/payroll-weeks/deny: DENY AND REMOVE. The entry (or the whole
    // shared block it is part of) is copied onto the person's week row and
    // deleted from the time, in one transaction (`denyPayrollEntries`). An
    // owner's delete refuses nothing today beyond "not found" (owners are
    // exempt from the month lock), and neither does this; an entry that
    // changed since she looked is refused (409) and nothing changes.
    if (normalizedPath === '/api/payroll-weeks/deny') {
      const session = await requirePayrollWeekWriter(request, response)
      if (!session) return
      const checked = normalizeDenyInput(await readJsonBody(request))
      if (!checked.ok) {
        sendJson(response, checked.status ?? 400, { error: checked.error })
        return
      }
      const { entryId, signatures, note } = checked.value
      const target = await appDataStore.getTimeEntry(entryId)
      if (isEmployeeReview(target)) {
        sendJson(response, 400, { error: 'The firm owner manages her private review time on her own timesheet.' })
        return
      }
      const owner = await appDataStore.getTeamMember(session.user.id)
      let result
      try {
        result = await appDataStore.denyPayrollEntries({
          entryId,
          signatures,
          denial: {
            id: `deny-${randomUUID().slice(0, 12)}`,
            deniedBy: session.user.id,
            deniedByName: owner?.name ?? '',
            deniedAt: new Date().toISOString(),
            note,
          },
        })
      } catch (error) {
        if (sendPayrollWeekRefusal(response, error)) return
        throw error
      }
      const { denial, userId, weekStart } = result
      // The deny is committed: what follows is best effort (logged), and the
      // answer is still 200 with the row, so a retry never meets a confusing 409.
      try {
        await appDataStore.recordActivity(
          session.user.id,
          'time_entry_denied',
          denialAuditTarget({ userId, weekStart, hours: denial.hours, entryIds: denial.parts.map((part) => part.id) }),
        )
      } catch (err) {
        console.error('[payroll-weeks] deny activity failed:', err?.message || err)
      }
      try {
        if (userId !== session.user.id) {
          await notify(appDataStore, userId, 'time_entry_denied', {
            timeEntryId: entryId,
            clientId: denial.parts[0]?.clientId || '',
            message: deniedMessage({
              ownerName: owner?.name ?? '',
              hours: denial.hours,
              parts: await payrollNoticeParts(denial.parts),
              note,
            }),
            link: '/time',
            appPublicUrl: getPublicAppUrl(request),
          })
        }
      } catch (err) {
        console.error('[notify] time_entry_denied dispatch failed:', err?.message || err)
      }
      const { entries: _stored, ...shown } = denial
      sendJson(response, 200, {
        removedIds: denial.parts.map((part) => part.id),
        denial: shown,
        week: { ...result.row, deniedEntries: result.row.deniedEntries.map(({ entries: _copy, ...item }) => item) },
      })
      return
    }

    // POST /api/payroll-weeks/undo: put a denied entry (or block) back exactly
    // as stored, in one transaction (`undoPayrollDenial`). Until ship 3 adds
    // Approve week, always available.
    if (normalizedPath === '/api/payroll-weeks/undo') {
      const session = await requirePayrollWeekWriter(request, response)
      if (!session) return
      const checked = normalizeUndoInput(await readJsonBody(request))
      if (!checked.ok) {
        sendJson(response, checked.status ?? 400, { error: checked.error })
        return
      }
      let result
      try {
        result = await appDataStore.undoPayrollDenial(checked.value)
      } catch (error) {
        if (sendPayrollWeekRefusal(response, error)) return
        throw error
      }
      const { denial, restored } = result
      const { userId, weekStart } = checked.value
      // The undo is committed: what follows is best effort (logged), and the
      // answer is still 200 with the row.
      try {
        await appDataStore.recordActivity(
          session.user.id,
          'time_entry_denial_undone',
          denialAuditTarget({ userId, weekStart, hours: denial.hours, entryIds: restored.map((entry) => entry.id) }),
        )
      } catch (err) {
        console.error('[payroll-weeks] undo activity failed:', err?.message || err)
      }
      try {
        const owner = await appDataStore.getTeamMember(session.user.id)
        if (userId !== session.user.id) {
          await notify(appDataStore, userId, 'time_entry_restored', {
            timeEntryId: restored[0]?.id ?? '',
            clientId: restored[0]?.clientId || '',
            message: restoredMessage({
              ownerName: owner?.name ?? '',
              hours: denial.hours,
              parts: await payrollNoticeParts(denial.parts ?? []),
            }),
            link: '/time',
            appPublicUrl: getPublicAppUrl(request),
          })
        }
      } catch (err) {
        console.error('[notify] time_entry_restored dispatch failed:', err?.message || err)
      }
      sendJson(response, 200, {
        restored,
        week: { ...result.row, deniedEntries: result.row.deniedEntries.map(({ entries: _copy, ...item }) => item) },
      })
      return
    }

    // ---- Payroll review, ship 3 (featreq-2f5e9874): Approve week, Reopen, Mark paid ----
    // Owner only (the same gate as the four routes above), same-origin, never
    // in preview, every body checked in lib/payroll-week-lock.js. The work is
    // ONE transaction in the store, under the person's lock, and the week row
    // it answers has the full copies of denied entries left off.
    const weekRowForPage = (row) => ({
      ...row,
      deniedEntries: row.deniedEntries.map(({ entries: _copy, ...item }) => item),
    })

    // POST /api/payroll-weeks/approve: APPROVE WEEK for one person. The page
    // sends the signature of every entry it looked at and the totals it showed;
    // the store re-reads the week and refuses (409) when anything differs or
    // anything still holds the week. Approving LOCKS the week: nobody changes
    // its time until an owner reopens it.
    if (normalizedPath === '/api/payroll-weeks/approve') {
      const session = await requirePayrollWeekWriter(request, response)
      if (!session) return
      const checked = normalizeApproveInput(await readJsonBody(request))
      if (!checked.ok) {
        sendJson(response, checked.status ?? 400, { error: checked.error })
        return
      }
      const { userId, weekStart, signatures, totals } = checked.value
      // A week still in progress would be locked against the time the person is
      // about to log: only a week that has ended can be approved.
      if (addDaysIso(weekStart, 7) > todayIso()) {
        sendJson(response, 409, { error: weekNotEndedMessage(weekStart) })
        return
      }
      // A former team member's week is still approved and paid: look the person up whether active or not.
      const [owner, personName, activeMember] = await Promise.all([
        appDataStore.getTeamMember(session.user.id),
        appDataStore.getPayrollPersonName(userId),
        appDataStore.getTeamMember(userId),
      ])
      if (personName === null) {
        sendJson(response, 404, { error: 'That person is not on the team.' })
        return
      }
      let result
      try {
        result = await appDataStore.approvePayrollWeek({
          userId,
          weekStart,
          signatures,
          totals,
          by: session.user.id,
          byName: owner?.name ?? '',
          personName,
        })
      } catch (error) {
        if (sendPayrollWeekRefusal(response, error)) return
        throw error
      }
      // Committed: what follows is best effort (logged), and the answer is still 200.
      try {
        await appDataStore.recordActivity(
          session.user.id,
          'payroll_week_approved',
          `${userId} · week of ${weekStart} · ${result.hours.toFixed(2)}h`,
        )
      } catch (err) {
        console.error('[payroll-weeks] approve activity failed:', err?.message || err)
      }
      try {
        // Not told: an owner's own week, a week with no time (nothing to close for them), and a FORMER team
        // member (no sign-in, no email: `getTeamMember` answers only for an active person).
        if (userId !== session.user.id && activeMember && result.hours > 0) {
          await notify(appDataStore, userId, 'payroll_week_approved', {
            message: approvedMessage({ ownerName: owner?.name ?? '', weekStart }),
            link: '/time',
            appPublicUrl: getPublicAppUrl(request),
          })
        }
      } catch (err) {
        console.error('[notify] payroll_week_approved dispatch failed:', err?.message || err)
      }
      sendJson(response, 200, {
        week: weekRowForPage(result.row),
        stampedIds: result.stampedIds,
        approvedBy: session.user.id,
        approvedAt: result.row.approvedAt,
      })
      return
    }

    // POST /api/payroll-weeks/reopen: REOPEN an approved week, with a reason
    // (required). Refused on a week that is not approved and on a PAID week.
    // The history keeps the approval before it; the person is told why.
    if (normalizedPath === '/api/payroll-weeks/reopen') {
      const session = await requirePayrollWeekWriter(request, response)
      if (!session) return
      const checked = normalizeReopenInput(await readJsonBody(request))
      if (!checked.ok) {
        sendJson(response, checked.status ?? 400, { error: checked.error })
        return
      }
      const { userId, weekStart, reason } = checked.value
      const [owner, activeMember] = await Promise.all([appDataStore.getTeamMember(session.user.id), appDataStore.getTeamMember(userId)])
      let result
      try {
        result = await appDataStore.reopenPayrollWeek({
          userId,
          weekStart,
          reason,
          by: session.user.id,
          byName: owner?.name ?? '',
        })
      } catch (error) {
        if (sendPayrollWeekRefusal(response, error)) return
        throw error
      }
      try {
        await appDataStore.recordActivity(session.user.id, 'payroll_week_reopened', `${userId} · week of ${weekStart}`)
      } catch (err) {
        console.error('[payroll-weeks] reopen activity failed:', err?.message || err)
      }
      try {
        // A former team member is not told (no sign-in, no email).
        if (userId !== session.user.id && activeMember) {
          await notify(appDataStore, userId, 'payroll_week_reopened', {
            message: reopenedMessage({ ownerName: owner?.name ?? '', weekStart, reason }),
            link: '/time',
            appPublicUrl: getPublicAppUrl(request),
          })
        }
      } catch (err) {
        console.error('[notify] payroll_week_reopened dispatch failed:', err?.message || err)
      }
      sendJson(response, 200, { week: weekRowForPage(result.row) })
      return
    }

    // POST /api/payroll-weeks/paid: MARK PAY PERIOD PAID for these people. Per
    // person, one transaction under their lock; a person is paid only when every
    // week of the period in which they have time is approved. There is no
    // un-pay and the person is not told. The answer says, per person, what
    // happened (a person who was not ready is named, not an error).
    if (normalizedPath === '/api/payroll-weeks/paid') {
      const session = await requirePayrollWeekWriter(request, response)
      if (!session) return
      const checked = normalizePaidInput(await readJsonBody(request))
      if (!checked.ok) {
        sendJson(response, checked.status ?? 400, { error: checked.error })
        return
      }
      const { userIds, periodStart } = checked.value
      // A pay period still running cannot be marked paid: it would lock the current week against new time for good.
      if (!periodHasEnded(addDaysIso(periodStart, 13), todayIso())) {
        sendJson(response, 409, { error: periodNotEndedMessage(addDaysIso(periodStart, 13)) })
        return
      }
      const owner = await appDataStore.getTeamMember(session.user.id)
      let results
      try {
        results = await appDataStore.markPayrollPeriodPaid({
          userIds,
          weekStarts: periodWeekStarts(periodStart),
          by: session.user.id,
          byName: owner?.name ?? '',
          today: todayIso(),
        })
      } catch (error) {
        if (sendPayrollWeekRefusal(response, error)) return
        throw error
      }
      const periodEnd = addDaysIso(periodStart, 13)
      for (const answer of results.filter((item) => item.ok)) {
        try {
          await appDataStore.recordActivity(
            session.user.id,
            'payroll_period_paid',
            `${answer.userId} · ${periodStart} to ${periodEnd} · ${answer.hours.toFixed(2)}h`,
          )
        } catch (err) {
          console.error('[payroll-weeks] paid activity failed:', err?.message || err)
        }
      }
      const shown = results.map((item) => (item.weeks ? { ...item, weeks: item.weeks.map(weekRowForPage) } : item))
      const paidUserIds = results.filter((item) => item.ok).map((item) => item.userId)
      sendJson(response, paidUserIds.length > 0 ? 200 : 409, {
        ...(paidUserIds.length > 0 ? {} : { error: 'Nobody was marked paid: every week of the period has to be approved first.' }),
        periodStart,
        periodEnd,
        results: shown,
        paidUserIds,
      })
      return
    }

    // Approve / reject / edit / delete a single time entry.
    const timeEntryActionMatch = normalizedPath.match(
      /^\/api\/time-entries\/([^/]+)(?:\/(approve|reject))?$/,
    )
    if (timeEntryActionMatch) {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }

      const entryId = timeEntryActionMatch[1]
      const action = timeEntryActionMatch[2]
      const entry = await appDataStore.getTimeEntry(entryId)
      if (!entry) {
        sendJson(response, 404, { error: 'Time entry not found' })
        return
      }

      if (isEmployeeReview(entry) && !canLogEmployeeReview(session.user, entry.employeeId)) {
        sendJson(response, 403, { error: 'Only the firm owner can change her employee work review time.' })
        return
      }

      // ---- Approve ----
      if (action === 'approve') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' })
          return
        }
        if (session.user.role !== 'owner') {
          sendJson(response, 403, { error: 'Only owners can approve time entries' })
          return
        }
        // RETIRED (payroll approvals ship 3): entries are approved by approving
        // the week on Payroll review, which also locks it. An old tab's button
        // must not approve one entry without that.
        sendJson(response, 409, { error: WEEKS_APPROVED_ON_PAYROLL_REVIEW_MESSAGE })
        return
      }

      // ---- Reject ----
      if (action === 'reject') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' })
          return
        }
        if (session.user.role !== 'owner') {
          sendJson(response, 403, { error: 'Only owners can reject time entries' })
          return
        }
        const payload = await readJsonBody(request)
        const note = typeof payload?.note === 'string' ? payload.note.trim() : ''
        if (!note) {
          sendJson(response, 400, { error: 'A rejection note is required' })
          return
        }
        // The same send-back Payroll review's "Send back to fix" makes.
        const { updated } = await sendTimeEntryBack({ entry, entryId, note, session, request })
        sendJson(response, 200, updated)
        return
      }

      // ---- Edit (PATCH) ----
      if (request.method === 'PATCH') {
        const isOwner = session.user.role === 'owner'
        if (!isOwner && entry.employeeId !== session.user.id) {
          sendJson(response, 403, { error: 'You can only edit your own time entries' })
          return
        }
        // Non-owners may only edit entries for a client they currently have
        // visibility on (parity with the create path) — being un-assigned from
        // a client also removes the ability to mutate its time entries.
        // Administrative entries have no client, so the check is skipped.
        let scopeData = null
        if (!isOwner && entry.clientId) {
          scopeData = await appDataStore.read()
          if (!visibleClientIdSet(session, scopeData).has(entry.clientId)) {
            sendJson(response, 403, { error: 'That client is not in your assigned list.' })
            return
          }
        }
        const payload = await readJsonBody(request)
        if (isEmployeeReview(entry) && (payload?.billable === true || payload?.isAdhoc === true ||
            Boolean(payload?.isAdministrative) || payload?.taskId || (payload?.clientId !== undefined && !payload.clientId) || (payload?.employeeId && payload.employeeId !== entry.employeeId))) {
          sendJson(response, 400, { error: 'Employee work review must stay nonbillable and on the firm owner’s timesheet.' })
          return
        }
        // An edit may not empty a required field that was filled in: blanking
        // the detail on an entry that had one is refused with the same message
        // the create path uses. Legacy rows saved before the rule (blank
        // description) stay fully editable — see `validateTimeEntryEdit`.
        const editFields = validateTimeEntryEdit(entry, payload)
        if (editFields.error) {
          sendJson(response, 400, { error: editFields.error })
          return
        }
        const patch = {}
        // A duration the user actually TYPED, as opposed to one derived from
        // the clock spans. Held separately because the sessions block below has
        // to know which of the two the caller meant — a typed duration is the
        // billed time and wins; see `minutesAfterEntryEdit`.
        let typedMinutes = null
        if (typeof payload?.minutes === 'number' || typeof payload?.minutes === 'string') {
          const m = Number(payload.minutes)
          if (Number.isNaN(m) || m <= 0) {
            sendJson(response, 400, { error: 'Invalid minutes' })
            return
          }
          // Snap to the nearest whole SECOND, not the nearest minute — an
          // entry's minutes can legitimately be fractional (seconds-exact
          // timer stops), and the column is numeric. Same rule the bulk save
          // applies, so a later autosave can't rewrite what we store here.
          patch.minutes = coerceEntryMinutes(m)
          typedMinutes = patch.minutes
        }
        if (typeof payload?.description === 'string') patch.description = payload.description
        if (typeof payload?.billable === 'boolean') patch.billable = payload.billable
        // Re-target the entry to a DIFFERENT client (or to administrative time).
        // Mirrors the create path: admin time carries no client/task and is never
        // billable; a non-owner may only move an entry onto a client they can see.
        let effectiveClientId = entry.clientId
        let effectiveIsAdmin = Boolean(entry.isAdministrative)
        const wantsAdmin = Object.prototype.hasOwnProperty.call(payload ?? {}, 'isAdministrative')
        const wantsClient = Object.prototype.hasOwnProperty.call(payload ?? {}, 'clientId')
        if (wantsAdmin || wantsClient) {
          effectiveIsAdmin = wantsAdmin ? Boolean(payload.isAdministrative) : effectiveIsAdmin
          if (effectiveIsAdmin) {
            patch.isAdministrative = true
            patch.clientId = ''
            patch.taskId = null
            patch.billable = false
            effectiveClientId = ''
          } else {
            const nextClientId =
              wantsClient && typeof payload.clientId === 'string'
                ? payload.clientId.trim()
                : entry.clientId
            if (!nextClientId) {
              sendJson(response, 400, {
                error: 'Pick a client, or mark the entry as administrative.',
              })
              return
            }
            scopeData = scopeData ?? (await appDataStore.read())
            if (!(scopeData.clients ?? []).some((c) => c.id === nextClientId)) {
              sendJson(response, 400, { error: 'Unknown client.' })
              return
            }
            if (!isOwner && !visibleClientIdSet(session, scopeData).has(nextClientId)) {
              sendJson(response, 403, { error: 'That client is not in your assigned list.' })
              return
            }
            patch.clientId = nextClientId
            patch.isAdministrative = false
            effectiveClientId = nextClientId
          }
        }
        // Ad hoc, resolved AFTER the re-target above so it reads where the entry
        // ENDS UP — see `adhocAfterEntryEdit`. Sits beside `taskId` below because
        // the two follow the same rule for the same reason: both belong to a
        // client, and both have to be decided against the effective state, not
        // the state the entry is leaving.
        //
        // No permission check of its own: the gate at the top of this handler
        // already refuses a non-owner any edit to somebody else's entry, which
        // IS the rule — an employee flags their own time, and only an owner may
        // flag or unflag another person's at review. A second check here would
        // be a second place for the two to disagree.
        const nextAdhoc = adhocAfterEntryEdit({
          payload,
          effectiveIsAdministrative: effectiveIsAdmin,
          becameAdministrative: patch.isAdministrative === true,
        })
        if (nextAdhoc !== undefined) patch.isAdhoc = nextAdhoc
        if (Object.prototype.hasOwnProperty.call(payload ?? {}, 'taskId')) {
          patch.taskId =
            effectiveIsAdmin || !(typeof payload.taskId === 'string' && payload.taskId.trim())
              ? null
              : payload.taskId.trim()
          // A re-targeted task must belong to the entry's client AFTER this patch
          // (parity with the create path, which validates taskId->client). Without
          // this a caller could attach an entry to any checklist id firm-wide.
          if (patch.taskId) {
            scopeData = scopeData ?? (await appDataStore.read())
            const checklist = (scopeData.checklists ?? []).find((c) => c.id === patch.taskId)
            if (!checklist || checklist.clientId !== effectiveClientId) {
              sendJson(response, 400, {
                error: 'That task does not belong to this entry’s client.',
              })
              return
            }
          }
        } else if (patch.clientId !== undefined && patch.clientId !== entry.clientId) {
          // Client changed without an explicit task: whatever task was attached
          // belongs to the OLD client, so drop it rather than leave it mismatched.
          patch.taskId = null
        }
        if (payload && Object.prototype.hasOwnProperty.call(payload, 'date') && payload.date !== undefined && payload.date !== null && payload.date !== '') {
          if (typeof payload.date !== 'string' || !isRealDate(payload.date)) {
            sendJson(response, 400, { error: 'Pick a valid date.' })
            return
          }
          patch.date = payload.date
        }
        // Reassign to another team member — owner only. Validate the target is
        // an active user so the user_id FK can never break.
        if (Object.prototype.hasOwnProperty.call(payload ?? {}, 'employeeId')) {
          if (!isOwner) {
            sendJson(response, 403, { error: 'Only owners can reassign time entries.' })
            return
          }
          const targetId = typeof payload.employeeId === 'string' ? payload.employeeId.trim() : ''
          const reassignData = await appDataStore.read()
          const validTarget = (reassignData.employees ?? []).some((e) => e.id === targetId)
          if (!validTarget) {
            sendJson(response, 400, { error: 'Invalid employee for reassignment.' })
            return
          }
          patch.employeeId = targetId
        }
        // Audit timestamps — accept exact start/stop edits (normalized to ISO).
        const toIsoTimestamp = (value) => {
          if (typeof value !== 'string' || !value.trim()) return null
          const parsed = new Date(value)
          return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
        }
        if (Object.prototype.hasOwnProperty.call(payload ?? {}, 'startAt')) {
          patch.startAt = toIsoTimestamp(payload.startAt)
        }
        if (Object.prototype.hasOwnProperty.call(payload ?? {}, 'endAt')) {
          patch.endAt = toIsoTimestamp(payload.endAt)
        }
        if (
          patch.startAt &&
          patch.endAt &&
          new Date(patch.endAt).getTime() <= new Date(patch.startAt).getTime()
        ) {
          sendJson(response, 400, { error: 'Stop time must be after the start time.' })
          return
        }
        // Sessions carry WHEN the work happened; `minutes` is what gets BILLED.
        // Sending sessions rewrites the spans and the start/stop envelope, and
        // — unless the caller also typed a duration — the billed minutes follow
        // them. A typed duration is the deliberate statement of what to bill, so
        // it wins and the spans stay verbatim as the audit trail. See
        // `minutesAfterEntryEdit` for the full rule (including why a split slice
        // moves by the session DELTA rather than being recomputed outright).
        // Keeping the entry pending for re-approval is handled below.
        if (Object.prototype.hasOwnProperty.call(payload ?? {}, 'sessions')) {
          const sessionsResult = normalizeWorkSessions(payload.sessions)
          if (sessionsResult.error) {
            sendJson(response, 400, { error: sessionsResult.error })
            return
          }
          // One stretch, listed once: a resumed timer stopped in two places
          // would append the same stretch twice (see `hasDuplicateSessionStart`).
          if (hasDuplicateSessionStart(sessionsResult.sessions)) {
            sendJson(response, 409, { error: 'duplicate_session', message: DUPLICATE_SESSION_MESSAGE })
            return
          }
          patch.sessions = sessionsResult.sessions
          patch.startAt = sessionsResult.startAt ?? null
          patch.endAt = sessionsResult.endAt ?? null
          patch.minutes = coerceEntryMinutes(
            minutesAfterEntryEdit({
              typedMinutes,
              sessionsMinutes: sessionsResult.minutes,
              isSlice: Boolean(entry.groupId),
              currentMinutes: entry.minutes,
              previousSessions: entry.sessions?.length
                ? entry.sessions
                : entry.startAt && entry.endAt
                  ? [{ startAt: entry.startAt, endAt: entry.endAt }]
                  : [],
              nextSessions: sessionsResult.sessions,
            }),
          )
        }

        // Lock enforcement: bookkeepers cannot edit entries in a locked month.
        // Owners are exempt. Check both the current and any new date.
        if (!isOwner) {
          const periods = new Set([String(entry.date).slice(0, 7)])
          if (patch.date) periods.add(String(patch.date).slice(0, 7))
          for (const period of periods) {
            if (await appDataStore.isTimesheetLocked(entry.employeeId, period)) {
              sendJson(response, 423, {
                error: 'This timesheet month is locked. Contact an owner to make changes.',
              })
              return
            }
          }
        }

        // Editing resubmits the entry for approval — see `editRequiresReapproval`
        // for the rule, including the one thing that does NOT cost an entry its
        // sign-off (an owner flipping only the ad hoc flag at review). An owner
        // editing her OWN entry, approved or still pending, approves it by the
        // edit (stamped by her, now); one that was sent back returns to the
        // queue as before (`approvalAfterEdit`, featreq-5ad33ce9).
        const signOff = approvalAfterEdit({
          approvalStatus: entry.approvalStatus,
          patch,
          user: session.user,
          employeeId: entry.employeeId,
        })
        if (signOff === 'requeue') {
          patch.approvalStatus = 'pending'
          patch.approvalNote = null
          patch.approvedBy = null
          patch.approvedAt = null
        } else if (signOff === 'approve') {
          patch.approvalStatus = 'approved'
          patch.approvalNote = null
          patch.approvedBy = session.user.id
          patch.approvedAt = new Date().toISOString()
        }

        const updated = await appDataStore.updateTimeEntry(entryId, patch)
        sendJson(response, 200, updated)
        return
      }

      // ---- Delete ----
      if (request.method === 'DELETE') {
        const isOwner = session.user.role === 'owner'
        if (!isOwner && entry.employeeId !== session.user.id) {
          sendJson(response, 403, { error: 'You can only delete your own time entries' })
          return
        }
        // Same client-visibility gate as edit: a non-owner can't delete an
        // entry for a client they're no longer assigned to (admin entries have
        // no client and are exempt).
        if (!isOwner && entry.clientId) {
          const delScopeData = await appDataStore.read()
          if (!visibleClientIdSet(session, delScopeData).has(entry.clientId)) {
            sendJson(response, 403, { error: 'That client is not in your assigned list.' })
            return
          }
        }
        if (!isOwner) {
          const period = String(entry.date).slice(0, 7)
          if (await appDataStore.isTimesheetLocked(entry.employeeId, period)) {
            sendJson(response, 423, {
              error: 'This timesheet month is locked. Contact an owner to make changes.',
            })
            return
          }
        }
        const removed = await appDataStore.deleteTimeEntry(entryId)
        if (!removed) {
          sendJson(response, 404, { error: 'Time entry not found' })
          return
        }
        sendJson(response, 200, { ok: true })
        return
      }

      sendJson(response, 405, { error: 'Method not allowed' })
      return
    }

    // Month-end timesheet lock / unlock — owner only.
    if (normalizedPath === '/api/timesheets/lock' || normalizedPath === '/api/timesheets/unlock') {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }
      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can manage timesheet locks' })
        return
      }
      const payload = await readJsonBody(request)
      const userId = typeof payload?.userId === 'string' ? payload.userId : ''
      const period = typeof payload?.period === 'string' ? payload.period.trim() : ''
      if (!userId || !/^\d{4}-\d{2}$/.test(period)) {
        sendJson(response, 400, { error: 'userId and a YYYY-MM period are required' })
        return
      }

      if (normalizedPath === '/api/timesheets/lock') {
        // Month-end sign-off is only for a month that has ALREADY ENDED. Locking
        // the current (in-progress) or a future month would seal it and block
        // everyone from tracking time in it — the outage this guards against.
        // The firm's month: on the last evening of a month the UTC month is
        // already the next one, which would let the month still in progress
        // be locked.
        const currentMonth = firmToday().slice(0, 7)
        if (period >= currentMonth) {
          sendJson(response, 400, {
            error:
              'You can only lock a month that has already ended. The current (or a future) month can’t be locked — that would block everyone from tracking time in it.',
          })
          return
        }
        const lock = await appDataStore.lockTimesheet(userId, period, session.user.id)
        await appDataStore.recordActivity(
          session.user.id,
          'timesheet_locked',
          `${userId} · ${period}`,
        )
        sendJson(response, 200, { ok: true, lock })
        return
      }

      const removed = await appDataStore.unlockTimesheet(userId, period)
      await appDataStore.recordActivity(
        session.user.id,
        'timesheet_unlocked',
        `${userId} · ${period}`,
      )
      sendJson(response, 200, { ok: true, removed })
      return
    }

    // Weekly lock-for-review: the bookkeeper / accountant submits their
    // own Sun-Sat week. The userId always comes from the session — users
    // can never submit on behalf of someone else from this endpoint.
    if (normalizedPath === '/api/timesheets/weekly-submissions') {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }
      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      const weekStart = typeof payload?.weekStart === 'string' ? payload.weekStart.trim() : ''
      if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) {
        sendJson(response, 400, { error: 'weekStart must be a YYYY-MM-DD date' })
        return
      }
      // Sanity: enforce that the date is actually a Sunday so a buggy
      // client can't anchor the row mid-week. JS getDay(): Sun = 0.
      const anchor = new Date(`${weekStart}T12:00:00`)
      if (anchor.getDay() !== 0) {
        sendJson(response, 400, { error: 'weekStart must be a Sunday' })
        return
      }
      const submission = await appDataStore.submitWeeklyTimesheet(session.user.id, weekStart)
      if (!submission) {
        sendJson(response, 404, { error: 'Unable to record submission' })
        return
      }
      await appDataStore.recordActivity(
        session.user.id,
        'weekly_timesheet_submitted',
        `Week of ${weekStart}`,
      )
      sendJson(response, 200, submission)
      return
    }

    // Owner-only weekly approve / reject.
    const weeklyApproveMatch = normalizedPath.match(
      /^\/api\/timesheets\/weekly-submissions\/([^/]+)\/approve$/,
    )
    if (weeklyApproveMatch) {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }
      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can approve weekly timesheets' })
        return
      }
      // RETIRED (payroll approvals ship 3): a week is approved on Payroll review,
      // which locks it. An old tab's button changes nothing.
      sendJson(response, 409, { error: WEEKS_APPROVED_ON_PAYROLL_REVIEW_MESSAGE })
      return
    }

    const weeklyRejectMatch = normalizedPath.match(
      /^\/api\/timesheets\/weekly-submissions\/([^/]+)\/reject$/,
    )
    if (weeklyRejectMatch) {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }
      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can reject weekly timesheets' })
        return
      }
      // RETIRED (payroll approvals ship 3): whole weeks are not sent back any
      // more; an entry is sent back from Payroll review.
      sendJson(response, 409, { error: WEEKS_REVIEWED_ON_PAYROLL_REVIEW_MESSAGE })
      return
    }

    // Owner-only REOPEN of an approved weekly submission — the reverse of
    // approve. Un-seals the week (submission → pending, entries → pending) so it
    // can be edited and re-reviewed.
    const weeklyReopenMatch = normalizedPath.match(
      /^\/api\/timesheets\/weekly-submissions\/([^/]+)\/reopen$/,
    )
    if (weeklyReopenMatch) {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }
      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can reopen weekly timesheets' })
        return
      }
      // RETIRED (payroll approvals ship 3): a week is reopened on Payroll review
      // (with a reason); this route flipped a week's entries back to pending
      // without unlocking anything.
      sendJson(response, 409, { error: WEEKS_REOPENED_ON_PAYROLL_REVIEW_MESSAGE })
      return
    }

    // Owner-only reimbursement create — body { clientId, date, description, amount }.
    // Owner-only subscription plan delete — DELETE /api/plans/:id.
    // The clients.plan_id FK has `on delete set null`, so unlinking is
    // automatic. Response carries the affected client ids so the client
    // can mirror the unlink on local state without a full refetch.
    const planDeleteMatch = normalizedPath.match(/^\/api\/plans\/([^/]+)$/)
    if (planDeleteMatch && request.method === 'DELETE') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can delete plans' })
        return
      }
      const result = await appDataStore.deletePlan(planDeleteMatch[1])
      if (!result) {
        sendJson(response, 404, { error: 'Plan not found' })
        return
      }
      await appDataStore.recordActivity(
        session.user.id,
        'plan_deleted',
        `${result.removedPlanId} (unlinked ${result.unlinkedClientIds.length} client${
          result.unlinkedClientIds.length === 1 ? '' : 's'
        })`,
      )
      sendJson(response, 200, result)
      return
    }

    // ---- Packages (featreq-f890f05b) --------------------------------------
    //
    // A package bundles existing PLANS plus the standard blueprint checklists
    // that come with them, so a new client can be set up in one press instead
    // of a plan at a time and a checklist at a time.
    //
    // Endpoint-managed on purpose (cardinal rule 4): packages never ride
    // `PUT /api/app-data`, so they are outside the bulk save's wipe-and-reinsert
    // and outside the workspace fingerprint — an owner creating a package can
    // never stale out somebody else's open tab.
    //
    // Owner-only, and same-origin on every write: a package is firm setup.
    if (normalizedPath === '/api/packages' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see packages' })
        return
      }
      sendJson(response, 200, { packages: await appDataStore.listPackages() })
      return
    }

    if (normalizedPath === '/api/packages' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can create packages' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      const created = await appDataStore.createPackage({
        name: typeof payload?.name === 'string' ? payload.name : '',
        description: typeof payload?.description === 'string' ? payload.description : '',
        planIds: Array.isArray(payload?.planIds) ? payload.planIds : [],
        templateIds: Array.isArray(payload?.templateIds) ? payload.templateIds : [],
      })
      if (!created) {
        // The two-plan floor is the interesting half: a package IS a
        // combination, so one plan is not one.
        sendJson(response, 400, {
          error: 'A package needs a name and at least two plans to combine.',
        })
        return
      }
      await appDataStore.recordActivity(session.user.id, 'package_created', created.name)
      broadcastDataChanged()
      sendJson(response, 201, created)
      return
    }

    const packageIdMatch = normalizedPath.match(/^\/api\/packages\/([^/]+)$/)
    if (packageIdMatch && request.method === 'PATCH') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can edit packages' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      const patch = {}
      if (typeof payload?.name === 'string') patch.name = payload.name
      if (typeof payload?.description === 'string') patch.description = payload.description
      if (Array.isArray(payload?.planIds)) patch.planIds = payload.planIds
      if (Array.isArray(payload?.templateIds)) patch.templateIds = payload.templateIds
      const updated = await appDataStore.updatePackage(packageIdMatch[1], patch)
      if (!updated) {
        sendJson(response, 400, {
          error: 'Could not save that package — it needs a name and at least two plans.',
        })
        return
      }
      broadcastDataChanged()
      sendJson(response, 200, updated)
      return
    }

    if (packageIdMatch && request.method === 'DELETE') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can delete packages' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const removed = await appDataStore.deletePackage(packageIdMatch[1])
      if (!removed) {
        sendJson(response, 404, { error: 'Package not found' })
        return
      }
      broadcastDataChanged()
      sendJson(response, 200, { removedPackageId: packageIdMatch[1] })
      return
    }

    // ---- The AI half of packages: suggest, then (separately) create --------
    //
    // TWO routes on purpose. The first answers with PROPOSALS and creates
    // nothing; the second creates, and is only ever reached from the owner's
    // explicit confirm. "The AI can suggest checklists based on existing setup,
    // always asks for approval first, and only creates items after the user
    // confirms" (Brittany, featreq-f890f05b) — splitting the two makes that
    // structural rather than a promise in the copy.
    const suggestChecklistsMatch = normalizedPath.match(
      /^\/api\/packages\/([^/]+)\/suggest-checklists$/,
    )
    if (suggestChecklistsMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can use the package assistant' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const packages = await appDataStore.listPackages()
      const pkg = packages.find((row) => row.id === suggestChecklistsMatch[1])
      if (!pkg) {
        sendJson(response, 404, { error: 'Package not found' })
        return
      }
      const data = await appDataStore.read()
      const describe = (template) => ({
        title: template.title,
        frequency: template.frequency,
        steps: (template.stages ?? []).flatMap((stage) =>
          (stage.items ?? []).map((item) => item.label),
        ),
      })
      const standardTemplates = (data.checklistTemplates ?? [])
        .filter((template) => template.isStandard)
        .map(describe)
      const attachedTemplates = pkg.templateIds
        .map((id) => (data.checklistTemplates ?? []).find((template) => template.id === id))
        .filter(Boolean)
        .map(describe)
      let proposals
      try {
        proposals = await suggestPackageChecklists(
          {
            name: pkg.name,
            description: pkg.description,
            plans: pkg.planIds
              .map((planId) => (data.plans ?? []).find((plan) => plan.id === planId))
              .filter(Boolean)
              .map((plan) => ({ name: plan.name, notes: plan.notes })),
          },
          { standardTemplates, attachedTemplates },
        )
      } catch (error) {
        // The assistant's contract: a sentence and a status, never a crash.
        const status = error?.statusCode ?? error?.status ?? 502
        console.error('[packages] suggest-checklists failed:', error?.message || error)
        sendJson(response, status === 503 ? 503 : 502, {
          error: 'package_suggest_failed',
          message: error?.message || 'The AI could not suggest checklists right now.',
        })
        return
      }
      // Proposals only. Nothing is written here — not even a draft.
      sendJson(response, 200, { proposals })
      return
    }

    // POST /api/packages/:id/create-suggested — body { proposals: [...] }.
    // The confirmed half: each proposal becomes a STANDARD blueprint and is
    // attached to the package.
    const createSuggestedMatch = normalizedPath.match(
      /^\/api\/packages\/([^/]+)\/create-suggested$/,
    )
    if (createSuggestedMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can create standard templates' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      const proposals = Array.isArray(payload?.proposals) ? payload.proposals : []
      if (proposals.length === 0) {
        sendJson(response, 400, { error: 'Pick at least one suggested checklist to create.' })
        return
      }
      const result = await appDataStore.createSuggestedPackageChecklists(
        createSuggestedMatch[1],
        proposals,
      )
      if (!result) {
        sendJson(response, 404, { error: 'Package not found' })
        return
      }
      for (const template of result.templates) {
        await appDataStore.recordActivity(
          session.user.id,
          'standard_template_created',
          template.title,
        )
      }
      broadcastDataChanged()
      sendJson(response, 201, result)
      return
    }

    // POST /api/clients/:id/apply-package — body { packageId }. Adds the
    // package's plans to the client and copies its blueprint checklists onto
    // them. Nothing about the invoice amount changes: plans are labels on the
    // service line (lib/invoice-lines.js), and the monthly rate is the client's
    // own. Idempotent — re-applying fills in what is missing.
    const applyPackageMatch = normalizedPath.match(/^\/api\/clients\/([^/]+)\/apply-package$/)
    if (applyPackageMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can apply packages' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      const packageId = typeof payload?.packageId === 'string' ? payload.packageId : ''
      if (!packageId) {
        sendJson(response, 400, { error: 'A package is required' })
        return
      }
      let applied
      try {
        applied = await appDataStore.applyPackageToClient(applyPackageMatch[1], packageId, {
          actorUserId: session.user.id,
        })
      } catch (error) {
        // A retired client refusing new work is a fact about the data, said in
        // a sentence — the same shape as the billing-master refusal the outer
        // handler maps (that one still reaches it from here).
        if (error instanceof PackageApplyError) {
          sendJson(response, 409, { error: 'package_refused', message: error.message })
          return
        }
        throw error
      }
      if (!applied) {
        sendJson(response, 404, { error: 'Package or client not found' })
        return
      }
      broadcastDataChanged()
      sendJson(response, 200, applied)
      return
    }

    // ---- Engagements (docs/plans/engagements-2026-10.md, stage 2B) ------------
    //
    // Endpoint-managed like the letters below: never in `PUT /api/app-data`, so
    // outside the bulk save and the workspace fingerprint. Owner-only, same-origin
    // and JSON on every write. An engagement letter goes to its party and nowhere
    // else (the Letters rule, Alex 2026-10-08): no owner copy of the document.

    if (normalizedPath === '/api/engagement-fee-wording' && request.method === 'PUT') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner' || isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Only owners can edit engagement wording here.' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = await readJsonBody(request)
      const result = await appDataStore.saveFeeWording(payload?.wording, payload?.expected)
      if (result === 'invalid') {
        sendJson(response, 400, { error: 'Check the wording and keep each required field exactly once.' })
        return
      }
      if (result === 'stale') {
        sendJson(response, 409, { error: 'The fee wording changed elsewhere. Copy your edits, then reload to compare.' })
        return
      }
      await appDataStore.recordActivity(session.user.id, 'firm_settings_updated', 'Engagement fee wording')
      sendJson(response, 200, await appDataStore.getFirmSettings(), { 'Cache-Control': 'no-store' })
      return
    }

    // GET /api/engagement-sections - the section library (seeded on the first read).
    if (normalizedPath === '/api/engagement-sections' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see engagement sections' })
        return
      }
      sendJson(response, 200, { sections: await appDataStore.listEngagementSections() }, { 'Cache-Control': 'no-store' })
      return
    }

    // PUT /api/engagement-sections - { sections }: the whole library as edited. A
    // section left out is deactivated, never deleted.
    if (normalizedPath === '/api/engagement-sections' && request.method === 'PUT') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can edit engagement sections' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = await readJsonBody(request)
      if (!Array.isArray(payload?.sections)) {
        sendJson(response, 400, { error: 'sections_invalid', message: 'Send the sections as a list.' })
        return
      }
      // The newest stamp the page loaded: a library saved since then is refused (409), unwritten.
      const loadedAt = payload.expectedUpdatedAt
      if (loadedAt !== undefined && loadedAt !== null && (typeof loadedAt !== 'string' || Number.isNaN(Date.parse(loadedAt)))) {
        sendJson(response, 400, { error: 'sections_invalid', message: 'Send the time the sections were loaded as a date.' })
        return
      }
      let sections
      try {
        sections = await appDataStore.saveEngagementSections(payload.sections, {
          updatedBy: session.user.id,
          expectedUpdatedAt: loadedAt || null,
        })
      } catch (error) {
        if (error instanceof EngagementStateError) {
          if (error.reason === 'stale') {
            sendJson(response, 409, { error: 'stale', code: 'sections_changed', message: error.message })
            return
          }
          sendJson(response, 400, { error: 'sections_invalid', message: error.message })
          return
        }
        throw error
      }
      try {
        await appDataStore.recordActivity(session.user.id, 'engagement_sections_saved', `${sections.length} sections`)
      } catch (error) {
        console.error('[engagements] could not record the library save:', error)
      }
      broadcastDataChanged()
      sendJson(response, 200, { sections })
      return
    }

    // GET /api/engagements?clientId=&proposalId=&status=&kind= - the list (no bodies), newest
    // first, the newest 500 of whatever the filters leave. status and kind are filtered in the
    // store's query, so a filter reaches rows past the cap.
    if (normalizedPath === '/api/engagements' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see engagements' })
        return
      }
      const engagements = await appDataStore.listEngagements({
        clientId: requestUrl.searchParams.get('clientId') || null,
        proposalId: requestUrl.searchParams.get('proposalId') || null,
        status: requestUrl.searchParams.get('status') || null,
        kind: requestUrl.searchParams.get('kind') || null,
      })
      sendJson(response, 200, { engagements }, { 'Cache-Control': 'no-store' })
      return
    }

    // POST /api/engagements - { kind: 'amendment', clientId, letterId } (stage 4, "New
    // amendment" on the client page): a DRAFT amendment for an existing client from one
    // of the saved Letters, its placeholders left for the editor to fill. Nothing is sent.
    if (normalizedPath === '/api/engagements' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can start engagements' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = (await readJsonBody(request)) ?? {}
      if (
        payload.kind !== 'amendment' ||
        typeof payload.clientId !== 'string' ||
        !payload.clientId ||
        typeof payload.letterId !== 'string' ||
        !payload.letterId
      ) {
        sendJson(response, 400, {
          error: 'engagement_invalid',
          message: 'Send kind amendment, the client and the saved letter it starts from.',
        })
        return
      }
      let created
      try {
        created = await appDataStore.createAmendmentFromLetter({
          clientId: payload.clientId,
          letterId: payload.letterId,
          createdBy: session.user.id,
        })
      } catch (error) {
        sendEngagementRefusal(response, error)
        return
      }
      if (!created) {
        sendJson(response, 404, { error: 'Client not found' })
        return
      }
      try {
        await appDataStore.recordActivity(session.user.id, 'engagement_created', engagementActivityTarget(created))
      } catch (error) {
        console.error('[engagements] could not record the new amendment:', error)
      }
      broadcastDataChanged()
      sendJson(response, 201, { engagement: created })
      return
    }

    // GET /api/engagements/:id - the engagement whole, its placeholders, warnings, hash and sender.
    const engagementMatch = normalizedPath.match(/^\/api\/engagements\/([^/]+)$/)
    if (engagementMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see engagements' })
        return
      }
      const engagement = await appDataStore.getEngagement(engagementMatch[1])
      if (!engagement) {
        sendJson(response, 404, { error: 'Engagement not found' })
        return
      }
      sendJson(response, 200, await engagementView(engagement), { 'Cache-Control': 'no-store' })
      return
    }

    // PATCH /api/engagements/:id - { subject?, emailBody?, letterBody?, retainerAmount?, feeMode?,
    // packageId?, planIds?, party? } on a draft or sent engagement.
    if (engagementMatch && request.method === 'PATCH') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can edit engagements' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = (await readJsonBody(request)) ?? {}
      const patch = {}
      for (const key of ['subject', 'emailBody', 'letterBody', 'retainerAmount', 'packageId', 'planIds', 'feeMode', 'party']) {
        if (payload[key] !== undefined) patch[key] = payload[key]
      }
      // The stamp the editor loaded: a letter saved since then is refused (409 engagement_changed), unwritten.
      const loadedAt = payload.expectedUpdatedAt
      if (loadedAt !== undefined && loadedAt !== null && (typeof loadedAt !== 'string' || Number.isNaN(Date.parse(loadedAt)))) {
        sendJson(response, 400, { error: 'engagement_invalid', message: 'Send the time the engagement was loaded as a date.' })
        return
      }
      let updated
      try {
        updated = await appDataStore.updateEngagement(engagementMatch[1], patch, { expectedUpdatedAt: loadedAt || null })
      } catch (error) {
        sendEngagementRefusal(response, error)
        return
      }
      if (!updated) {
        sendJson(response, 404, { error: 'Engagement not found' })
        return
      }
      broadcastDataChanged()
      sendJson(response, 200, await engagementView(updated))
      return
    }

    // POST /api/engagements/:id/reassemble - a draft's text rebuilt from its proposal
    // figures and the current library (her edits are replaced; the page confirms first).
    const engagementReassembleMatch = normalizedPath.match(/^\/api\/engagements\/([^/]+)\/reassemble$/)
    if (engagementReassembleMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can edit engagements' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      let rebuilt
      try {
        rebuilt = await appDataStore.reassembleEngagement(engagementReassembleMatch[1], {})
      } catch (error) {
        sendEngagementRefusal(response, error)
        return
      }
      if (!rebuilt) {
        sendJson(response, 404, { error: 'Engagement not found' })
        return
      }
      broadcastDataChanged()
      sendJson(response, 200, await engagementView(rebuilt))
      return
    }

    // GET /api/engagements/:id/recipients - what the Send picker lists and ticks
    // (featreq-34627da1): the addresses on file (the party's, then the linked client's;
    // never a team member's) and the party's own. Owner-only, same-origin, uncached, and
    // it builds NO document: the send builds the letter once.
    const engagementRecipientsMatch = normalizedPath.match(/^\/api\/engagements\/([^/]+)\/recipients$/)
    if (engagementRecipientsMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can send engagements' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const engagement = await appDataStore.getEngagement(engagementRecipientsMatch[1])
      if (!engagement) {
        sendJson(response, 404, { error: 'Engagement not found' })
        return
      }
      sendJson(response, 200, engagementRecipientList(await loadEngagementContext(session), engagement), {
        'Cache-Control': 'no-store',
      })
      return
    }

    // POST /api/engagements/:id/preview - { to? } - what the party would receive, from the
    // STORED engagement and the same builder as Send. Read-only, uncached. The address she
    // typed rides in the body, never in a URL (history, logs); the GET form with ?to= still
    // answers the same preview.
    // GET /api/engagements/:id/preview.pdf - the PDF Send would attach, inline (it does not
    // depend on the recipient, so it takes no address).
    const engagementPreviewMatch = normalizedPath.match(/^\/api\/engagements\/([^/]+)\/preview(\.pdf)?$/)
    if (
      engagementPreviewMatch &&
      (request.method === 'GET' || (request.method === 'POST' && !engagementPreviewMatch[2]))
    ) {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can preview an engagement' })
        return
      }
      // The recipient picker's choice (featreq-34627da1): `?to=` on a GET, `{ to, extra }`
      // on a POST. Absent, the preview addresses the party, as Send's default does.
      let previewChoice = recipientChoiceOf({ to: requestUrl.searchParams.get('to') || undefined })
      if (request.method === 'POST') {
        if (isCrossSiteOrigin(request)) {
          sendJson(response, 403, { error: 'Origin not allowed' })
          return
        }
        if (!isJsonContentType(request)) {
          sendJson(response, 415, { error: 'application/json required' })
          return
        }
        const payload = (await readJsonBody(request)) ?? {}
        previewChoice = recipientChoiceOf(payload)
      }
      if (!previewChoice) {
        sendJson(response, 400, {
          error: 'engagement_invalid',
          message: 'The chosen recipients were not in a shape this send can read.',
        })
        return
      }
      const engagement = await appDataStore.getEngagement(engagementPreviewMatch[1])
      if (!engagement) {
        sendJson(response, 404, { error: 'Engagement not found' })
        return
      }
      const preview = await assembleEngagementPreview(await loadEngagementContext(session), engagement, previewChoice)
      if (engagementPreviewMatch[2]) {
        if (!preview.docs.pdf) {
          sendJson(response, 502, {
            error: 'pdf_failed',
            message: 'The PDF could not be built, so Send would not send it.',
          })
          return
        }
        response.writeHead(200, {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `inline; filename="${preview.docs.pdfFilename}"`,
          'Cache-Control': 'no-store',
        })
        response.end(preview.docs.pdf)
        return
      }
      sendJson(
        response,
        200,
        {
          subject: preview.docs.email.subject,
          html: preview.docs.email.html,
          text: preview.docs.email.text,
          to: preview.to,
          // What the recipient picker lists (team addresses never) and ticks.
          details: preview.details,
          defaultTo: preview.defaultTo,
          recipientNote: preview.recipientNote,
          missing: preview.missing,
          missingNote: preview.missingNote,
          unknown: preview.unknown,
          retired: preview.retired,
          pdfAvailable: Boolean(preview.docs.pdf),
          pdfFilename: preview.docs.pdfFilename,
          refusal: preview.refusal,
        },
        { 'Cache-Control': 'no-store' },
      )
      return
    }

    // POST /api/engagements/:id/send - { templateHash, to?, extra? }. Every refusal is
    // decided in lib/engagement-send.js before the provider is called; then one send to
    // the party (no `to`), or to the recipient picker's choice - `to` among the addresses
    // on file (the party's, and the linked client's), `extra` for this send only
    // (featreq-34627da1) - logged on the engagement with the list actually used.
    const engagementSendMatch = normalizedPath.match(/^\/api\/engagements\/([^/]+)\/send$/)
    if (engagementSendMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can send engagements' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = (await readJsonBody(request)) ?? {}
      const sendChoice = recipientChoiceOf(payload)
      if (typeof payload.templateHash !== 'string' || !sendChoice) {
        sendJson(response, 400, {
          error: 'engagement_invalid',
          message: 'Send the page hash, and the recipients in a shape this send can read.',
        })
        return
      }
      const engagement = await appDataStore.getEngagement(engagementSendMatch[1])
      if (!engagement) {
        sendJson(response, 404, { error: 'Engagement not found' })
        return
      }
      if (engagementsBeingSent.has(engagement.id)) {
        sendJson(response, 409, {
          error: 'engagement_refused',
          reason: 'sending',
          message: 'A send of this letter is already under way - wait a minute, then check Activity. Nothing more was sent.',
        })
        return
      }
      engagementsBeingSent.add(engagement.id)
      let result
      try {
        result = await sendEngagement(
          await loadEngagementContext(session),
          engagement,
          {
            to: sendChoice.to,
            extra: sendChoice.extra,
            templateHash: payload.templateHash,
            userId: session.user.id,
          },
          {
            store: appDataStore,
            sendMail: sendInvoiceEmail,
            pause: engagementPause,
            configured: Boolean(
              process.env.RESEND_API_KEY && (process.env.INVOICE_EMAIL_FROM || process.env.EMAIL_FROM),
            ),
          },
        )
      } finally {
        engagementsBeingSent.delete(engagement.id)
      }
      if (result.refused) {
        const { status, ...body } = result.refused
        sendJson(response, status, body)
        return
      }
      if (result.ok) {
        try {
          await appDataStore.recordActivity(
            session.user.id,
            'engagement_sent',
            `${engagementActivityTarget(engagement)} -> ${result.to.join(', ')}`,
          )
        } catch (error) {
          console.error('[engagements] could not record the send:', error)
        }
      }
      broadcastDataChanged()
      // `to`: the list it actually went to (the page names it, not what it asked for).
      sendJson(response, 200, { engagement: result.engagement, ok: result.ok, error: result.error, to: result.to })
      return
    }

    // POST /api/engagements/:id/sign - { signedOn: 'YYYY-MM-DD', note?, allowUnsent?, confirmChanged? }.
    // Stage 3: signing is the moment the client side happens - the store creates
    // the client and contact for a prospect, applies the fee, plans, package, plan
    // checklists and software, drafts the retainer, and opens a new client's
    // onboarding checklist at the Onboarding stage. Answers { engagement,
    // clientId, createdClient, clonedTemplateIds, retainerInvoiceId, retainerPeriod,
    // monthlyRate, addedPlanIds, softwareAdded, onboardingCaseId,
    // onboardingChecklistId, skipped }. A superseding letter's body may carry
    // replaceAmendmentIds (featreq-e5ae8279): the client's amendments it replaces along
    // with its predecessor; the answer's supersededAmendmentIds lists the ones that were.
    const engagementSignMatch = normalizedPath.match(/^\/api\/engagements\/([^/]+)\/sign$/)
    if (engagementSignMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can sign engagements' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = (await readJsonBody(request)) ?? {}
      if (
        typeof payload.signedOn !== 'string' ||
        (payload.note !== undefined && payload.note !== null && typeof payload.note !== 'string') ||
        String(payload.note ?? '').length > 2000
      ) {
        sendJson(response, 400, {
          error: 'engagement_invalid',
          message: 'Send the day it was signed, and a note of at most 2,000 characters.',
        })
        return
      }
      if (
        payload.replaceAmendmentIds !== undefined &&
        (!Array.isArray(payload.replaceAmendmentIds) ||
          payload.replaceAmendmentIds.length > 500 ||
          !payload.replaceAmendmentIds.every((id) => typeof id === 'string'))
      ) {
        sendJson(response, 400, {
          error: 'engagement_invalid',
          message: 'Send the amendments to replace as a list of their ids.',
        })
        return
      }
      let result
      try {
        result = await appDataStore.signEngagement(engagementSignMatch[1], {
          signedOn: payload.signedOn,
          note: payload.note ?? '',
          userId: session.user.id,
          allowUnsent: payload.allowUnsent === true,
          // "Mark signed anyway": sign a sent letter changed since it went out (409
          // engagement_refused reason changed_since_sent without it).
          confirmChanged: payload.confirmChanged === true,
          replaceAmendmentIds: payload.replaceAmendmentIds ?? [],
        })
      } catch (error) {
        // A refusal after the store created a client (a lost race, a package
        // write failing) still changed the workspace: tell the other tabs first,
        // even for an error rethrown below as a 500.
        if (error.createdClientId) broadcastDataChanged()
        if (error instanceof BillingMasterError || error instanceof PackageApplyError) {
          sendJson(response, 409, { error: 'engagement_refused', reason: 'client_refused', message: error.message })
          return
        }
        sendEngagementRefusal(response, error)
        return
      }
      if (!result) {
        sendJson(response, 404, { error: 'Engagement not found' })
        return
      }
      try {
        await appDataStore.recordActivity(
          session.user.id,
          'engagement_signed',
          engagementActivityTarget(result.engagement),
        )
      } catch (error) {
        console.error('[engagements] could not record the signature:', error)
      }
      // Stage 4: a superseding letter's predecessor flipped to Superseded in the same
      // unit - its own line, its own try (one failed line never hides the other).
      if (result.supersededId) {
        try {
          await appDataStore.recordActivity(
            session.user.id,
            'engagement_superseded',
            engagementActivityTarget({ party: result.engagement.party, id: result.supersededId }),
          )
        } catch (error) {
          console.error('[engagements] could not record the superseded letter:', error)
        }
      }
      // And one line per amendment it replaced, each in its own try.
      for (const amendmentId of result.supersededAmendmentIds ?? []) {
        try {
          await appDataStore.recordActivity(
            session.user.id,
            'engagement_amendment_superseded',
            engagementActivityTarget({ party: result.engagement.party, id: amendmentId }),
          )
        } catch (error) {
          console.error('[engagements] could not record the replaced amendment:', error)
        }
      }
      broadcastDataChanged()
      sendJson(response, 200, result)
      // Signed by hand: an e-signature request still open on this letter (or on a letter it superseded) is
      // withdrawn after the answer, so the client cannot sign it after all. Best-effort; never undoes the signing.
      withdrawSignatureRequestsLater([
        [result.engagement.id, 'signed'],
        ...(result.supersededId ? [[result.supersededId, 'superseded']] : []),
        ...(result.supersededAmendmentIds ?? []).map((id) => [id, 'superseded']),
      ])
      return
    }

    // POST /api/engagements/:id/void - a draft or sent engagement, never deleted.
    const engagementVoidMatch = normalizedPath.match(/^\/api\/engagements\/([^/]+)\/void$/)
    if (engagementVoidMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can void engagements' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      let voided
      try {
        voided = await appDataStore.voidEngagement(engagementVoidMatch[1], { userId: session.user.id })
      } catch (error) {
        sendEngagementRefusal(response, error)
        return
      }
      if (!voided) {
        sendJson(response, 404, { error: 'Engagement not found' })
        return
      }
      try {
        await appDataStore.recordActivity(session.user.id, 'engagement_voided', engagementActivityTarget(voided))
      } catch (error) {
        console.error('[engagements] could not record the void:', error)
      }
      broadcastDataChanged()
      sendJson(response, 200, { engagement: voided })
      // A voided letter cannot be signed: its open e-signature request is withdrawn after the answer.
      // Best-effort; never undoes the void.
      withdrawSignatureRequestsLater([[voided.id, 'void']])
      return
    }

    // POST /api/engagements/:id/restore - an amendment a superseding letter replaced goes
    // back to the status its dates say (featreq-e5ae8279). Amendments only; it does not
    // bring back a fee or plans the replacing letter took off.
    const engagementRestoreMatch = normalizedPath.match(/^\/api\/engagements\/([^/]+)\/restore$/)
    if (engagementRestoreMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can restore engagements' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      let restored
      try {
        restored = await appDataStore.restoreEngagement(engagementRestoreMatch[1], session.user.id)
      } catch (error) {
        sendEngagementRefusal(response, error)
        return
      }
      if (!restored) {
        sendJson(response, 404, { error: 'Engagement not found' })
        return
      }
      try {
        await appDataStore.recordActivity(session.user.id, 'engagement_restored', engagementActivityTarget(restored))
      } catch (error) {
        console.error('[engagements] could not record the restore:', error)
      }
      broadcastDataChanged()
      sendJson(response, 200, { engagement: restored })
      return
    }
    // ---- end of the engagement routes ---------------------------------------

    // ---- Engagement e-signature routes (featreq-56d39567; docs/signwell.md) ------
    // Owner-only; the writes are same-origin and JSON. Kept OUTSIDE the engagement routes
    // above on purpose: those pin "a letter goes to the client and nowhere else" by their
    // text. SignWell, not the firm, emails the signer; nothing here mails or notifies anyone.

    // GET /api/engagements/:id/esign/preview?hash=<templateHash> - the honest preview at Send for
    // signature: the Markdown an eSignatures.io send of the STORED letter would post (the same function
    // as the send, lib/engagement-esign.js esignLetterMarkdown) and that Markdown as HTML in the
    // provider's plain style, with the logo when one would go with the contract. Owner-only, same auth
    // as the engagement preview (and same-origin, as every route here); a stale page (hash) is 409
    // engagement_changed, as the send says it.
    // Read-only, uncached.
    const engagementEsignPreviewMatch = normalizedPath.match(/^\/api\/engagements\/([^/]+)\/esign\/preview$/)
    if (engagementEsignPreviewMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can preview an engagement' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const templateHash = requestUrl.searchParams.get('hash')
      if (!templateHash) {
        sendJson(response, 400, { error: 'engagement_invalid', message: 'Send the page hash.' })
        return
      }
      const engagement = await appDataStore.getEngagement(engagementEsignPreviewMatch[1])
      if (!engagement) {
        sendJson(response, 404, { error: 'Engagement not found' })
        return
      }
      const shown = await esignLetterPreview(await loadEngagementContext(session), engagement, {
        templateHash,
        publicUrl: getPublicAppUrl(request),
      })
      if (shown.refused) {
        const { status, ...body } = shown.refused
        sendJson(response, status, body)
        return
      }
      sendJson(response, 200, shown, { 'Cache-Control': 'no-store' })
      return
    }

    // POST /api/engagements/:id/esign - { templateHash, signer? }. `signer` = { email, name?,
    // oneTime? }, the one signer she confirmed (the party's address, a client contact's, or one
    // for this send only; lib/esign-signer.js decides it); none = the party's, as before. Every
    // refusal is decided in lib/engagement-esign.js before the provider is called; then ONE
    // document is created for that signer and a signature_requests row written (the party
    // record is never changed). Answers { request, engagement }.
    const engagementEsignMatch = normalizedPath.match(/^\/api\/engagements\/([^/]+)\/esign$/)
    if (engagementEsignMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can send engagements for signature' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = (await readJsonBody(request)) ?? {}
      if (typeof payload.templateHash !== 'string') {
        sendJson(response, 400, { error: 'engagement_invalid', message: 'Send the page hash.' })
        return
      }
      const engagement = await appDataStore.getEngagement(engagementEsignMatch[1])
      if (!engagement) {
        sendJson(response, 404, { error: 'Engagement not found' })
        return
      }
      const sent = await sendEngagementForSignature(
        await loadEngagementContext(session),
        engagement,
        { templateHash: payload.templateHash, userId: session.user.id, signer: payload.signer, markdownHash: payload.markdownHash },
        {
          store: appDataStore,
          signwell,
          esignatures,
          env: process.env,
          publicUrl: getPublicAppUrl(request),
          isPureRecord: (candidate) => AppDataStore._engagementIsPureRecord(candidate),
        },
      )
      if (sent.refused) {
        const { status, ...body } = sent.refused
        sendJson(response, status, body)
        return
      }
      try {
        await appDataStore.recordActivity(
          session.user.id,
          'engagement_esign_sent',
          `${engagementActivityTarget(engagement)}${sent.request.recipients?.[0]?.email ? `, to ${sent.request.recipients[0].email}` : ''}${sent.request.testMode ? ' (test mode)' : ''}`,
        )
      } catch (error) {
        console.error('[esign] could not record the send:', error)
      }
      broadcastDataChanged()
      sendJson(response, 200, { request: sent.request, engagement: sent.engagement, ...(sent.note ? { note: sent.note } : {}) })
      return
    }

    // POST /api/engagements/:id/esign/remind - nudge the signer of the active request, once per firm day.
    const engagementEsignRemindMatch = normalizedPath.match(/^\/api\/engagements\/([^/]+)\/esign\/remind$/)
    if (engagementEsignRemindMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can send engagements for signature' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const engagement = await appDataStore.getEngagement(engagementEsignRemindMatch[1])
      if (!engagement) {
        sendJson(response, 404, { error: 'Engagement not found' })
        return
      }
      // The stored letter goes with it: a void, superseded or signed letter is never reminded.
      const reminded = await remindEngagementSignature(engagement.id, { store: appDataStore, signwell, esignatures, env: process.env, engagement })
      if (reminded.refused) {
        const { status, ...body } = reminded.refused
        sendJson(response, status, body)
        return
      }
      try {
        await appDataStore.recordActivity(session.user.id, 'engagement_esign_reminded', engagementActivityTarget(engagement))
      } catch (error) {
        console.error('[esign] could not record the reminder:', error)
      }
      broadcastDataChanged()
      sendJson(response, 200, { request: reminded.request })
      return
    }

    // POST /api/engagements/:id/esign/:requestId/finish - "Check SignWell" / "Finish e-signature": for any
    // request that has not ended, re-read its document and apply what it says; when it reads Completed, re-run
    // idempotently the work after completion (keep the signed PDF, mark the letter signed). Refuses a request
    // that ended; the activity line says whether the press completed the request or only checked it.
    const engagementEsignFinishMatch = normalizedPath.match(/^\/api\/engagements\/([^/]+)\/esign\/([^/]+)\/finish$/)
    if (engagementEsignFinishMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can finish an e-signature' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const engagement = await appDataStore.getEngagement(engagementEsignFinishMatch[1])
      const signatureRequest = await appDataStore.getSignatureRequest(engagementEsignFinishMatch[2])
      if (!engagement || !signatureRequest || signatureRequest.engagementId !== engagement.id) {
        sendJson(response, 404, { error: 'Signature request not found' })
        return
      }
      // The request's OWN provider (what it was sent with), whatever the environment says now.
      const finished =
        signatureRequest.provider === 'esignatures'
          ? await finishEsignaturesRequest(signatureRequest.id, esignaturesFinishDeps(request))
          : await finishSignatureRequest(signatureRequest.id, signwellFinishDeps(request))
      if (finished.refused) {
        const { status, ...body } = finished.refused
        sendJson(response, status, body)
        return
      }
      try {
        await appDataStore.recordActivity(
          session.user.id,
          finished.request.status === 'completed' ? 'engagement_esign_finished' : 'engagement_esign_checked',
          engagementActivityTarget(engagement),
        )
      } catch (error) {
        console.error('[esign] could not record the finish:', error)
      }
      broadcastDataChanged()
      sendJson(response, 200, {
        request: finished.request,
        signed: finished.signed,
        issues: finished.issues,
        engagement: await appDataStore.getEngagement(engagement.id),
      })
      return
    }

    // GET /api/engagements/:id/esign - this engagement's signature requests, newest first (never the signed bytes).
    const engagementEsignListMatch = normalizedPath.match(/^\/api\/engagements\/([^/]+)\/esign$/)
    if (engagementEsignListMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see signature requests' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const engagement = await appDataStore.getEngagement(engagementEsignListMatch[1])
      if (!engagement) {
        sendJson(response, 404, { error: 'Engagement not found' })
        return
      }
      sendJson(
        response,
        200,
        { requests: await appDataStore.listSignatureRequestsForEngagement(engagement.id) },
        { 'Cache-Control': 'no-store' },
      )
      return
    }

    const comparisonMatch = normalizedPath.match(/^\/api\/clients\/([^/]+)\/scope-comparisons$/)
    if (comparisonMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      const privateHeaders = { 'Cache-Control': 'no-store' }
      if (session.user.role !== 'owner' || request.headers['x-preview-mode'] === '1' ||
          request.headers['x-preview-as'] || isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Scope comparisons are private to owners.' }, privateHeaders)
        return
      }
      if (request.method !== 'GET' && request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed.' }, { ...privateHeaders, Allow: 'GET, POST' })
        return
      }
      if (request.method === 'POST' && !isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' }, privateHeaders)
        return
      }
      const clientId = comparisonMatch[1]
      try {
        const comparisons = request.method === 'GET'
          ? await appDataStore.getClientScopeComparisons(clientId)
          : await appDataStore.saveClientScopeComparison(clientId, await readJsonBody(request), session.user.id)
        sendJson(response, 200, { comparisons }, privateHeaders)
      } catch (error) {
        if (error instanceof SyntaxError) sendJson(response, 400, { error: 'Invalid JSON.' }, privateHeaders)
        else if ([400, 404, 409, 413].includes(error?.statusCode)) sendJson(response, error.statusCode, { error: error.message }, privateHeaders)
        else throw error
      }
      return
    }

    const scopeBaselineMatch = normalizedPath.match(/^\/api\/clients\/([^/]+)\/scope-baseline(\/requote)?$/)
    if (scopeBaselineMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner' || request.headers['x-preview-mode'] === '1' || request.headers['x-preview-as'] || isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Only owners can access original proposals.' })
        return
      }
      const [, clientId, requote] = scopeBaselineMatch
      const privateHeaders = { 'Cache-Control': 'no-store' }
      if (!requote && request.method === 'GET') {
        sendJson(response, 200, await appDataStore.getClientScopeBaseline(clientId), privateHeaders)
        return
      }
      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed.' }, { Allow: requote ? 'POST' : 'GET, POST' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      try {
        const input = await readJsonBody(request)
        const result = requote
          ? await appDataStore.startClientRequote(clientId, input?.sourceId, session.user.id, input?.requestId)
          : await appDataStore.saveClientScopeBaseline(clientId, input, session.user.id)
        broadcastDataChanged()
        sendJson(response, 201, result, privateHeaders)
      } catch (error) {
        if (error instanceof SyntaxError) sendJson(response, 400, { error: 'Invalid JSON.' })
        else if ([400, 404, 409, 413].includes(error.statusCode)) sendJson(response, error.statusCode, { error: error.message })
        else throw error
      }
      return
    }

    const dueScopeReviews = normalizedPath === '/api/client-scope-reviews/due'
    const clientScopeReview = normalizedPath.match(/^\/api\/clients\/([^/]+)\/scope-review$/)
    if (dueScopeReviews || clientScopeReview) {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner' || request.headers['x-preview-mode'] === '1' || isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Client scope reviews are private to owners.' })
        return
      }
      const privateHeaders = { 'Cache-Control': 'no-store' }
      if (request.method === 'GET') {
        if (dueScopeReviews) {
          sendJson(response, 200, await appDataStore.getClientScopeReviewRoster(), privateHeaders)
          return
        }
        const review = await appDataStore.getClientScopeReview(clientScopeReview[1])
        if (!review) sendJson(response, 404, { error: 'Client not found.' }, privateHeaders)
        else sendJson(response, 200, { review }, privateHeaders)
        return
      }
      if (request.method !== 'POST' || !clientScopeReview) {
        sendJson(response, 405, { error: 'Method not allowed.' }, { Allow: dueScopeReviews ? 'GET' : 'GET, POST' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      let input
      try {
        input = await readJsonBody(request)
      } catch (error) {
        if (error instanceof SyntaxError) sendJson(response, 400, { error: 'Invalid JSON.' })
        else if (error?.statusCode === 413) sendJson(response, 413, { error: 'Request body too large.' })
        else throw error
        return
      }
      try {
        const review = await appDataStore.saveClientScopeReview(clientScopeReview[1], input, session.user.id)
        sendJson(response, 200, { review }, privateHeaders)
      } catch (error) {
        if (![400, 404, 409, 422].includes(error?.statusCode)) throw error
        sendJson(response, error.statusCode, { error: error.message }, privateHeaders)
      }
      return
    }

    // GET /api/clients/:id/esign - the NEWEST signature request of each of this client's letters in one call
    // (the client card's badges), never the signed bytes. The same visibility as the per-engagement list.
    const clientEsignListMatch = normalizedPath.match(/^\/api\/clients\/([^/]+)\/esign$/)
    if (clientEsignListMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see signature requests' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      // normalizedPath is decoded already: the id is used as it is.
      const clientId = clientEsignListMatch[1]
      if (!(await appDataStore.getClientById(clientId))) {
        sendJson(response, 404, { error: 'Client not found' })
        return
      }
      const engagements = await appDataStore.listEngagements({ clientId })
      sendJson(
        response,
        200,
        { requests: await appDataStore.latestSignatureRequestsForEngagements(engagements.map((row) => row.id)) },
        { 'Cache-Control': 'no-store' },
      )
      return
    }

    // GET /api/clients/:id/signed-documents - the Signed documents list on the client's page
    // (featreq-d4548b2c): every letter of this client that was completed through Send for signature,
    // and whose signed PDF is kept, with its name and size, newest first, and how many signed letters
    // have no PDF kept (signed by hand, or the PDF could not be kept). Never the bytes: each PDF is
    // downloaded through the engagement's own route below.
    // Owner-only and same-origin, like every e-signature route (a letter carries the client's fees).
    const clientSignedDocumentsMatch = normalizedPath.match(/^\/api\/clients\/([^/]+)\/signed-documents$/)
    if (clientSignedDocumentsMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see signed documents' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      // normalizedPath is decoded already: the id is used as it is.
      const clientId = clientSignedDocumentsMatch[1]
      if (!(await appDataStore.getClientById(clientId))) {
        sendJson(response, 404, { error: 'Client not found' })
        return
      }
      const engagements = await appDataStore.listEngagements({ clientId })
      const kept = await appDataStore.listSignedDocumentsForEngagements(engagements.map((row) => row.id))
      sendJson(response, 200, clientSignedDocuments({ engagements, kept }), { 'Cache-Control': 'no-store' })
      return
    }

    // GET /api/engagements/:id/esign/:requestId/pdf - the signed PDF, downloaded in the app (it is
    // never emailed). 404 unless the request is this engagement's, completed, and its PDF was kept.
    const engagementEsignPdfMatch = normalizedPath.match(/^\/api\/engagements\/([^/]+)\/esign\/([^/]+)\/pdf$/)
    if (engagementEsignPdfMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can download a signed letter' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const signatureRequest = await appDataStore.getSignatureRequest(engagementEsignPdfMatch[2])
      const signed =
        signatureRequest &&
        signatureRequest.engagementId === engagementEsignPdfMatch[1] &&
        signatureRequest.status === 'completed' &&
        signatureRequest.signedDocumentId
          ? await appDataStore.getSignedDocument(signatureRequest.signedDocumentId)
          : null
      // The document must be THIS request's own (the Signed documents list reads it the same way): a
      // request pointing at another request's PDF serves nothing.
      if (!signed || signed.signatureRequestId !== signatureRequest.id) {
        sendJson(response, 404, { error: 'No signed letter for that request' })
        return
      }
      const safeName = String(signed.fileName).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[.-]+/, '') || 'signed-letter.pdf'
      response.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${safeName}"`,
        'Content-Length': signed.bytes.length,
        'Cache-Control': 'no-store',
      })
      response.end(signed.bytes)
      return
    }

    // GET /api/signwell/status - what the page needs to decide whether to offer Send for
    // signature: is SignWell set up (a key), and is it in test mode. Owner-only; reveals neither
    // the key nor the webhook id.
    if (normalizedPath === '/api/signwell/status' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see the e-signature settings' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      sendJson(
        response,
        200,
        { configured: signwell.signwellConfigured(process.env), testMode: signwell.isTestMode(process.env) },
        { 'Cache-Control': 'no-store' },
      )
      return
    }

    // GET /api/esign/status - the same for whichever provider a send would use now (task 18;
    // lib/esign-provider.js): { configured, provider: 'esignatures' | 'signwell' | null, testMode }.
    // The engagement page reads this one; /api/signwell/status above stays for anything older.
    // Owner-only; reveals no token, key or webhook id.
    if (normalizedPath === '/api/esign/status' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see the e-signature settings' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      sendJson(
        response,
        200,
        { configured: esignConfigured(process.env), provider: esignProvider(process.env), testMode: esignTestMode(process.env) },
        { 'Cache-Control': 'no-store' },
      )
      return
    }
    // ---- end of the engagement e-signature routes ---------------------------------

    // ---- Engagement letters (featreq-5e195707) -----------------------------
    //
    // docs/plans/engagement-letters-2026-10.md. Endpoint-managed like proposals:
    // never in `PUT /api/app-data`, so outside the bulk save and the workspace
    // fingerprint. Owner-only, same-origin and JSON on every write. A letter goes
    // to the client's addressees and nowhere else (Alex, 2026-10-08): the send log
    // is the record, so there is no owner summary and no copy of the document.

    // GET /api/letters - the saved letters (id, name, subject, last saved, how
    // often each was sent), the placeholders and who letters come from.
    if (normalizedPath === '/api/letters' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see letters' })
        return
      }
      sendJson(response, 200, await letterListView(), { 'Cache-Control': 'no-store' })
      return
    }

    // POST /api/letters - { name }: a new, blank letter. Names are unique, ignoring case,
    // so the list and the Send button can never name two letters alike.
    if (normalizedPath === '/api/letters' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can add letters' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = await readJsonBody(request)
      const name = cleanLetterName(payload?.name)
      if (!name) {
        sendJson(response, 400, { error: 'letter_invalid', message: 'Give the letter a name of up to 80 characters.' })
        return
      }
      const existing = await appDataStore.listEngagementLetters()
      if (existing.some((letter) => letter.name.trim().toLowerCase() === name.toLowerCase())) {
        sendJson(response, 409, { error: 'letter_name_taken', message: `There is already a letter named "${name}".` })
        return
      }
      const created = await appDataStore.createEngagementLetter({ name, createdBy: session.user.id })
      try {
        await appDataStore.recordActivity(session.user.id, 'engagement_letter_created', created.name)
      } catch (error) {
        console.error('[letters] could not record the new letter:', error)
      }
      broadcastDataChanged()
      sendJson(response, 201, await letterTemplateView(created.id))
      return
    }

    // /api/letters/:id - one letter: GET reads it, PUT saves its three boxes, PATCH
    // renames it, DELETE removes it when it was never sent. The v1 letter's id
    // ('default') is one of these ids like any other.
    // The one-letter page's paths (before the list of letters). A tab still showing that page
    // after a deploy is told to reload: "template" or "send" is never read as a letter id.
    const legacyLetterMatch = normalizedPath.match(/^\/api\/letters\/(template|preview|preview\.pdf|sends|send)$/)
    if (legacyLetterMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      sendJson(response, 404, { error: 'app_updated', message: 'The app was updated - reload the page.' })
      return
    }

    const letterMatch = normalizedPath.match(/^\/api\/letters\/([A-Za-z0-9_-]+)$/)

    // GET /api/letters/:id - the saved letter, its hash, the placeholders and the sender.
    if (letterMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see letters' })
        return
      }
      const view = await letterTemplateView(letterMatch[1])
      if (!view) {
        sendJson(response, 404, { error: 'letter_not_found', message: 'This letter is no longer on file.' })
        return
      }
      sendJson(response, 200, view, { 'Cache-Control': 'no-store' })
      return
    }

    // PUT /api/letters/:id - { subject, emailBody, letterBody }. An unknown
    // placeholder warns, it does not refuse: Send is what refuses it.
    if (letterMatch && request.method === 'PUT') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can edit letters' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = await readJsonBody(request)
      const texts = ['subject', 'emailBody', 'letterBody'].map((key) => payload?.[key])
      if (texts.some((value) => typeof value !== 'string')) {
        sendJson(response, 400, {
          error: 'letter_invalid',
          message: 'Send the subject, the email and the letter as text.',
        })
        return
      }
      if (texts[0].trim().length > 200) {
        sendJson(response, 400, { error: 'letter_invalid', message: 'The subject can be at most 200 characters.' })
        return
      }
      if (texts[1].trim().length > 20000 || texts[2].trim().length > 20000) {
        sendJson(response, 400, {
          error: 'letter_invalid',
          message: 'The email and the letter can each be at most 20,000 characters.',
        })
        return
      }
      const saved = await appDataStore.saveEngagementLetter({
        id: letterMatch[1],
        subject: texts[0],
        emailBody: texts[1],
        letterBody: texts[2],
        updatedBy: session.user.id,
      })
      if (!saved) {
        sendJson(response, 404, {
          error: 'letter_not_found',
          message: 'This letter was deleted, so nothing was saved. Copy your text, then add a new letter.',
        })
        return
      }
      try {
        await appDataStore.recordActivity(session.user.id, 'engagement_letter_saved', saved.name)
      } catch (error) {
        console.error('[letters] could not record the save:', error)
      }
      broadcastDataChanged()
      sendJson(response, 200, await letterTemplateView(saved.id))
      return
    }

    // PATCH /api/letters/:id - { name }: rename. The text, the hash and the send
    // history are untouched, so a rename never blocks a Send.
    if (letterMatch && request.method === 'PATCH') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can rename letters' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = await readJsonBody(request)
      const name = cleanLetterName(payload?.name)
      if (!name) {
        sendJson(response, 400, { error: 'letter_invalid', message: 'Give the letter a name of up to 80 characters.' })
        return
      }
      // The original letter reads its column-default name as "not named yet", so that name
      // would never stick to it (it would show the subject again).
      if (isReservedEngagementLetterName(letterMatch[1], name)) {
        sendJson(response, 400, { error: 'letter_invalid', message: 'Pick another name for this letter.' })
        return
      }
      const existing = await appDataStore.listEngagementLetters()
      if (
        existing.some(
          (letter) => letter.id !== letterMatch[1] && letter.name.trim().toLowerCase() === name.toLowerCase(),
        )
      ) {
        sendJson(response, 409, { error: 'letter_name_taken', message: `There is already a letter named "${name}".` })
        return
      }
      const renamed = await appDataStore.renameEngagementLetter(letterMatch[1], name)
      if (!renamed) {
        sendJson(response, 404, { error: 'letter_not_found', message: 'This letter is no longer on file.' })
        return
      }
      try {
        await appDataStore.recordActivity(session.user.id, 'engagement_letter_renamed', renamed.name)
      } catch (error) {
        console.error('[letters] could not record the rename:', error)
      }
      broadcastDataChanged()
      sendJson(response, 200, await letterTemplateView(renamed.id))
      return
    }

    // DELETE /api/letters/:id - only a letter that was never sent: the send log keeps
    // naming the letter it sent, so a sent letter stays (rename it instead).
    if (letterMatch && request.method === 'DELETE') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can delete letters' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const letter = await appDataStore.getEngagementLetter(letterMatch[1])
      const outcome = await appDataStore.deleteEngagementLetter(letterMatch[1])
      if (!outcome.deleted && outcome.reason === 'has_sends') {
        sendJson(response, 409, {
          error: 'letter_has_sends',
          message: `"${letter?.name ?? 'This letter'}" has been sent (${outcome.sendCount} send${outcome.sendCount === 1 ? '' : 's'} on record), so it stays: its send history points at it. Rename it instead if it is no longer used.`,
        })
        return
      }
      if (!outcome.deleted) {
        sendJson(response, 404, { error: 'letter_not_found', message: 'This letter is no longer on file.' })
        return
      }
      try {
        await appDataStore.recordActivity(session.user.id, 'engagement_letter_deleted', letter?.name ?? letterMatch[1])
      } catch (error) {
        console.error('[letters] could not record the delete:', error)
      }
      broadcastDataChanged()
      sendJson(response, 200, { ok: true })
      return
    }

    // GET /api/letters/:id/preview?clientId= - what this client would receive, from
    // the STORED letter and the same builder as Send. Read-only, uncached.
    const letterPreviewMatch = normalizedPath.match(/^\/api\/letters\/([A-Za-z0-9_-]+)\/preview$/)
    if (letterPreviewMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can preview a letter' })
        return
      }
      const clientId = requestUrl.searchParams.get('clientId') || ''
      if (!clientId) {
        sendJson(response, 400, { error: 'clientId is required' })
        return
      }
      const context = await loadLetterContext(session, letterPreviewMatch[1])
      if (!context.template) {
        sendJson(response, 404, { error: 'letter_not_found', message: 'This letter is no longer on file.' })
        return
      }
      // `batch` (optional, comma-separated client ids): the clients ticked together with this one,
      // so the preview can say a billing master's letter covers it.
      const batchClientIds = (requestUrl.searchParams.get('batch') || '')
        .split(',')
        .slice(0, LETTER_MAX_CLIENTS_PER_SEND)
        .filter((id) => /^[A-Za-z0-9_-]+$/.test(id))
      const preview = await assembleLetterPreview({ ...context, batchClientIds }, clientId)
      if (preview.notFound) {
        sendJson(response, 404, { error: 'Client not found' })
        return
      }
      sendJson(
        response,
        200,
        {
          subject: preview.docs.email.subject,
          html: preview.docs.email.html,
          text: preview.docs.email.text,
          to: preview.to,
          recipientDetails: preview.details,
          recipientNote: preview.recipientNote,
          pdfAvailable: Boolean(preview.docs.pdf),
          pdfFilename: preview.docs.pdfFilename,
          missing: preview.missing,
          missingNote: preview.missingNote,
          unknown: preview.unknown,
          retired: preview.retired,
          flags: preview.flags,
          refusal: preview.refusal,
          batchNote: preview.batchNote,
        },
        { 'Cache-Control': 'no-store' },
      )
      return
    }

    // GET /api/letters/:id/preview.pdf?clientId= - the PDF the send would attach,
    // streamed inline for the preview dialog.
    const letterPreviewPdfMatch = normalizedPath.match(/^\/api\/letters\/([A-Za-z0-9_-]+)\/preview\.pdf$/)
    if (letterPreviewPdfMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can preview a letter' })
        return
      }
      const clientId = requestUrl.searchParams.get('clientId') || ''
      if (!clientId) {
        sendJson(response, 400, { error: 'clientId is required' })
        return
      }
      const context = await loadLetterContext(session, letterPreviewPdfMatch[1])
      if (!context.template) {
        sendJson(response, 404, { error: 'letter_not_found', message: 'This letter is no longer on file.' })
        return
      }
      const preview = await assembleLetterPreview(context, clientId)
      if (preview.notFound) {
        sendJson(response, 404, { error: 'Client not found' })
        return
      }
      if (!preview.docs.pdf) {
        sendJson(response, 502, {
          error: 'pdf_failed',
          message: 'The PDF could not be built, so Send would skip this client.',
        })
        return
      }
      response.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${preview.docs.pdfFilename}"`,
        'Cache-Control': 'no-store',
      })
      response.end(preview.docs.pdf)
      return
    }

    // GET /api/letters/:id/sends - this letter's send log, newest first ("Last sent"
    // on the page is the latest `sent` row per client, for the chosen letter).
    const letterSendsMatch = normalizedPath.match(/^\/api\/letters\/([A-Za-z0-9_-]+)\/sends$/)
    if (letterSendsMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see letters' })
        return
      }
      sendJson(
        response,
        200,
        { sends: await appDataStore.listEngagementLetterSends({ letterId: letterSendsMatch[1] }) },
        { 'Cache-Control': 'no-store' },
      )
      return
    }

    // POST /api/letters/:id/send - { clientIds (1..50), templateHash, resendToday? }.
    // Sends THIS letter; the send log is keyed by its id, so "already sent today"
    // is per letter. Everything that can refuse the whole batch does so BEFORE the
    // first client; after that it is one client at a time, a claim row before each
    // provider call, and the answer is always 200 with a result per client (some
    // mail has left by then, so the page must be told what happened to each).
    const letterSendMatch = normalizedPath.match(/^\/api\/letters\/([A-Za-z0-9_-]+)\/send$/)
    if (letterSendMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can send letters' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = await readJsonBody(request)
      const clientIds = [
        ...new Set(
          (Array.isArray(payload?.clientIds) ? payload.clientIds : []).filter(
            (id) => typeof id === 'string' && id.trim(),
          ),
        ),
      ]
      if (
        !Array.isArray(payload?.clientIds) ||
        clientIds.length === 0 ||
        payload.clientIds.length > LETTER_MAX_CLIENTS_PER_SEND ||
        clientIds.length !== payload.clientIds.length
      ) {
        sendJson(response, 400, {
          error: 'letter_invalid',
          message: `Choose between 1 and ${LETTER_MAX_CLIENTS_PER_SEND} clients to send to.`,
        })
        return
      }
      // `recipients` (featreq-34627da1): { [clientId]: { to, extra } } for the clients
      // whose recipient picker she changed. Each `to` filters that client's on-file
      // addresses and `extra` adds one-time ones (lib/letter-send.js letterRecipients);
      // a client left out goes to everyone on file, as before. A shape it cannot
      // read refuses the whole send before anything is claimed.
      const letterRecipientChoices = payload.recipients
      if (
        letterRecipientChoices !== undefined &&
        (letterRecipientChoices === null ||
          typeof letterRecipientChoices !== 'object' ||
          Array.isArray(letterRecipientChoices) ||
          Object.keys(letterRecipientChoices).length > LETTER_MAX_CLIENTS_PER_SEND ||
          Object.values(letterRecipientChoices).some(
            (choice) =>
              !choice ||
              typeof choice !== 'object' ||
              Array.isArray(choice) ||
              (choice.to !== undefined &&
                (!Array.isArray(choice.to) || choice.to.some((address) => typeof address !== 'string'))) ||
              (choice.extra !== undefined && !Array.isArray(choice.extra)),
          ))
      ) {
        sendJson(response, 400, {
          error: 'letter_invalid',
          message: 'The chosen recipients were not in a shape this send can read. Nothing was sent.',
        })
        return
      }
      const context = await loadLetterContext(session, letterSendMatch[1])
      if (!context.template) {
        sendJson(response, 404, {
          error: 'letter_not_found',
          message: 'This letter is no longer on file. Nothing was sent.',
        })
        return
      }
      const templateHash = letterTemplateHash(context.template)
      if (payload.templateHash !== templateHash) {
        sendJson(response, 409, {
          error: 'letter_changed',
          message: 'The letter changed since this page loaded. Nothing was sent. Reload and send again.',
        })
        return
      }
      // An unknown placeholder (a typo) and a retired one ({{hourly_rate}}) are refused alike: the
      // letter would go out with a hole in a sentence. Nothing has been claimed or sent yet.
      const { unknown: unknownPlaceholders, retired: retiredPlaceholderKeys } = templateWarnings(context.template)
      if (unknownPlaceholders.length > 0 || retiredPlaceholderKeys.length > 0) {
        // A key that reads as an e-sign field tag (in the email, a second signer, spaces) says why instead.
        const tokens = unknownPlaceholders.filter((key) => !esignTagProblem(key)).map((key) => `{{${key}}}`)
        const sentences = []
        if (tokens.length > 0) {
          sentences.push(
            tokens.length > 1
              ? `${tokens.join(', ')} are not placeholders the app fills in`
              : `${tokens[0]} is not a placeholder the app fills in`,
          )
        }
        sentences.push(...new Set(unknownPlaceholders.map(esignTagProblem).filter(Boolean)))
        if (retiredPlaceholderKeys.length > 0) sentences.push(retiredSentence(retiredPlaceholderKeys))
        sendJson(response, 409, {
          error: 'unknown_placeholder',
          unknown: unknownPlaceholders,
          retired: retiredPlaceholderKeys,
          message: `${sentences.join('. ')}. Nothing was sent.`,
        })
        return
      }
      if (![context.template.subject, context.template.emailBody, context.template.letterBody].every((text) => text.trim())) {
        sendJson(response, 409, {
          error: 'letter_empty',
          message: 'Write the email and the letter before sending.',
        })
        return
      }
      if (!process.env.RESEND_API_KEY || !(process.env.INVOICE_EMAIL_FROM || process.env.EMAIL_FROM)) {
        sendJson(response, 502, {
          error: 'letter_send_failed',
          message: 'Email is not configured yet (no sending address set).',
        })
        return
      }

      // One client at a time; a throw while handling one client is that client's failure
      // (sendLetterBatch catches it), so the answer below is always 200 with every result.
      const results = await sendLetterBatch(
        context,
        clientIds,
        {
          templateHash,
          firmDay: firmToday(context.now),
          resend: payload.resendToday === true,
          userId: session.user.id,
          // Her picker choices, per client (checked above); absent = everyone on file.
          recipients: letterRecipientChoices,
          // The whole send when the page splits it into requests of ten (ids only, capped).
          batch: (Array.isArray(payload.batch) ? payload.batch : [])
            .filter((id) => typeof id === 'string' && /^[A-Za-z0-9_-]+$/.test(id))
            .slice(0, 1000),
        },
        { store: appDataStore, sendMail: sendInvoiceEmail, pause: letterPause },
      )
      const sent = results.filter((result) => result.status === 'sent').length
      const failed = results.filter((result) => result.status === 'failed').length
      const skipped = results.filter((result) => result.status === 'skipped').length
      try {
        await appDataStore.recordActivity(
          session.user.id,
          'engagement_letters_sent',
          `${context.template.name}: ${sent} of ${clientIds.length}`,
        )
      } catch (error) {
        console.error('[letters] could not record the send:', error)
      }
      broadcastDataChanged()
      sendJson(response, 200, { results, sent, failed, skipped })
      return
    }

    // ---- Proposal questionnaires (owner) -----------------------------------
    //
    // featreq-8f139178. Endpoint-managed like proposals: never in the bulk
    // save. Owner-only, same-origin JSON on every write. A questionnaire never
    // leaves here with its token (`questionnaireView`).
    if (normalizedPath === '/api/proposal-questionnaires' && request.method === 'GET') {
      if (!(await requireQuestionnaireOwner(request, response))) return
      const proposalId = requestUrl.searchParams.get('proposalId') || null
      const list = await appDataStore.listProposalQuestionnaires({ proposalId })
      sendJson(response, 200, { questionnaires: list.map((entry) => questionnaireView(entry, request)) })
      return
    }

    if (normalizedPath === '/api/proposal-questionnaires' && request.method === 'POST') {
      const session = await requireQuestionnaireOwner(request, response, { write: true })
      if (!session) return
      const payload = (await readJsonBody(request)) ?? {}
      if (payload.mode !== 'call' && payload.mode !== 'link') {
        sendJson(response, 400, {
          error: 'invalid_mode',
          message: 'A questionnaire is a link ("link") or a call sheet ("call").',
        })
        return
      }
      // An address is only for a link, and the owner chooses it on every send in the
      // recipient picker (featreq-34627da1). A new link has nothing on file - there is
      // no prospect yet - so its addresses are the ones added for this send (`extra`,
      // at most three, valid). A single `to` string from an older page is the same
      // thing: one address typed for this send. Decided before anything is made.
      const createChoice = recipientChoiceOf(payload)
      const legacyTo = typeof payload.to === 'string' ? payload.to.trim() : ''
      if (
        !createChoice ||
        (legacyTo && (payload.mode !== 'link' || legacyTo.length > 320 || !QUESTIONNAIRE_EMAIL_PATTERN.test(legacyTo)))
      ) {
        sendJson(response, 400, { error: 'A valid email address is required.' })
        return
      }
      let to = null
      if (createChoice.to !== undefined || createChoice.extra !== undefined) {
        if (payload.mode !== 'link') {
          sendJson(response, 400, { error: 'A valid email address is required.' })
          return
        }
        const createRecipients = chooseSendRecipients({
          details: questionnaireAllowedDetails({}),
          to: legacyTo ? [] : createChoice.to,
          extra: legacyTo ? [legacyTo] : createChoice.extra,
        })
        if (!createRecipients.ok) {
          sendJson(response, createRecipients.status, {
            error: createRecipients.error,
            message: createRecipients.message,
            recipients: createRecipients.recipients,
          })
          return
        }
        to = createRecipients.to
      }
      let created
      try {
        created = await appDataStore.createProposalQuestionnaire({
          mode: payload.mode,
          createdBy: session.user.id,
        })
      } catch (error) {
        if (error instanceof ProposalQuestionnaireError) {
          sendQuestionnaireRefusal(response, error)
          return
        }
        throw error
      }
      // A failed email still leaves the link made: the page says so and offers it
      // to copy, rather than losing it.
      const emailed = to ? await emailQuestionnaireLink(request, created, to) : null
      const latest = (await appDataStore.getProposalQuestionnaire(created.id)) ?? created
      sendJson(response, 201, { questionnaire: questionnaireView(latest, request), emailed })
      return
    }

    const questionnaireIdMatch = normalizedPath.match(
      /^\/api\/proposal-questionnaires\/([^/]+)(?:\/(submit|withdraw|start-draft|new-link))?$/,
    )
    if (questionnaireIdMatch) {
      const questionnaireId = questionnaireIdMatch[1]
      const action = questionnaireIdMatch[2] ?? ''
      const isRead = request.method === 'GET' && action === ''
      const isSave = request.method === 'PUT' && action === ''
      const isAction = request.method === 'POST' && action !== ''
      if (isRead || isSave || isAction) {
        const session = await requireQuestionnaireOwner(request, response, { write: !isRead })
        if (!session) return
        try {
          if (isRead) {
            const found = await appDataStore.getProposalQuestionnaire(questionnaireId)
            if (!found) {
              sendJson(response, 404, { error: 'Questionnaire not found' })
              return
            }
            sendJson(response, 200, { questionnaire: questionnaireView(found, request) })
            return
          }

          // PUT /:id { answers } - a call sheet saves as it goes.
          if (isSave) {
            const payload = (await readJsonBody(request)) ?? {}
            const saved = await appDataStore.saveProposalQuestionnaireAnswers(
              questionnaireId,
              payload.answers,
            )
            if (!saved) {
              sendJson(response, 404, { error: 'Questionnaire not found' })
              return
            }
            sendJson(response, 200, { questionnaire: questionnaireView(saved, request) })
            return
          }

          // POST /:id/submit { answers } - an owner submitting a call sheet. The
          // store takes the answers once; then the draft proposal starts.
          if (action === 'submit') {
            const payload = (await readJsonBody(request)) ?? {}
            const submitted = await appDataStore.submitProposalQuestionnaire(
              { id: questionnaireId },
              payload.answers,
            )
            const proposal = await finishQuestionnaireSubmission(request, submitted, {
              createdBy: session.user.id,
            })
            if (proposal) {
              await appDataStore.recordActivity(
                session.user.id,
                'proposal_created',
                proposal.prospect.company || proposal.id,
              )
            }
            const latest = (await appDataStore.getProposalQuestionnaire(submitted.id)) ?? submitted
            sendJson(response, 200, { questionnaire: questionnaireView(latest, request), proposal })
            return
          }

          // POST /:id/new-link { to? } - a fresh link and thirty days for one that
          // was never answered; the old link names nothing from this moment.
          if (action === 'new-link') {
            const payload = (await readJsonBody(request)) ?? {}
            // featreq-34627da1: who it goes to is chosen among the addresses on file -
            // where the link went before, and the prospect of the proposal it started -
            // plus at most three for this send only. Decided before the link is renewed.
            const renewChoice = recipientChoiceOf(payload)
            if (!renewChoice) {
              sendJson(response, 400, { error: 'A valid email address is required.' })
              return
            }
            let to = null
            if (renewChoice.to !== undefined || renewChoice.extra !== undefined) {
              const current = await appDataStore.getProposalQuestionnaire(questionnaireId)
              if (!current) {
                sendJson(response, 404, { error: 'Questionnaire not found' })
                return
              }
              const renewData = current.proposalId ? await appDataStore.read() : null
              const renewRecipients = chooseSendRecipients({
                details: questionnaireAllowedDetails({
                  questionnaire: current,
                  proposal: current.proposalId ? await appDataStore.getProposal(current.proposalId) : null,
                  clients: renewData?.clients ?? [],
                  contacts: renewData?.contacts ?? [],
                }),
                to: renewChoice.to ?? [],
                extra: renewChoice.extra,
              })
              if (!renewRecipients.ok) {
                sendJson(response, renewRecipients.status, {
                  error: renewRecipients.error,
                  message: renewRecipients.message,
                  recipients: renewRecipients.recipients,
                })
                return
              }
              to = renewRecipients.to
            }
            const renewed = await appDataStore.renewProposalQuestionnaireLink(questionnaireId)
            if (!renewed) {
              sendJson(response, 404, { error: 'Questionnaire not found' })
              return
            }
            const emailed = to ? await emailQuestionnaireLink(request, renewed, to) : null
            const latest = (await appDataStore.getProposalQuestionnaire(renewed.id)) ?? renewed
            sendJson(response, 200, { questionnaire: questionnaireView(latest, request), emailed })
            return
          }

          // POST /:id/withdraw - take back a link (or abandon a call sheet).
          if (action === 'withdraw') {
            const withdrawn = await appDataStore.withdrawProposalQuestionnaire(questionnaireId)
            if (!withdrawn) {
              sendJson(response, 404, { error: 'Questionnaire not found' })
              return
            }
            sendJson(response, 200, { questionnaire: questionnaireView(withdrawn, request) })
            return
          }

          // POST /:id/start-draft - the inbox's retry when the draft did not get made.
          const started = await appDataStore.startProposalQuestionnaireDraft(questionnaireId, {
            createdBy: session.user.id,
          })
          if (started.created && started.proposal) {
            await appDataStore.recordActivity(
              session.user.id,
              'proposal_created',
              started.proposal.prospect.company || started.proposal.id,
            )
          }
          broadcastDataChanged()
          const latest = await appDataStore.getProposalQuestionnaire(questionnaireId)
          sendJson(response, 200, { questionnaire: questionnaireView(latest, request), proposal: started.proposal })
          return
        } catch (error) {
          if (error instanceof ProposalQuestionnaireError) {
            sendQuestionnaireRefusal(response, error)
            return
          }
          throw error
        }
      }
    }

    // ---- Proposals (featreq-311473e2 / featreq-ef18a38e) -------------------
    //
    // docs/plans/proposals-2026-09.md. Endpoint-managed like packages: never in
    // `PUT /api/app-data`, so outside the bulk save and the workspace
    // fingerprint. Owner-only, and same-origin on every write. Every price in a
    // response comes from the store's `priceProposal` snapshot.
    if (normalizedPath === '/api/proposals' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see proposals' })
        return
      }
      const clientId = requestUrl.searchParams.get('clientId') || null
      sendJson(response, 200, { proposals: await appDataStore.listProposals({ clientId }) }, { 'Cache-Control': 'no-store' })
      return
    }

    if (normalizedPath === '/api/proposals' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can create proposals' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = await readJsonBody(request)
      const created = await appDataStore.createProposal({
        prospect: payload?.prospect,
        clientId: typeof payload?.clientId === 'string' ? payload.clientId : null,
        inputs: payload?.inputs,
        selections: payload?.selections,
        createdBy: session.user.id,
      })
      await appDataStore.recordActivity(
        session.user.id,
        'proposal_created',
        created.prospect.company || created.id,
      )
      broadcastDataChanged()
      sendJson(response, 201, created)
      return
    }

    const proposalIdMatch = normalizedPath.match(/^\/api\/proposals\/([^/]+)$/)
    if (proposalIdMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see proposals' })
        return
      }
      const proposal = await appDataStore.getProposal(proposalIdMatch[1])
      if (!proposal) {
        sendJson(response, 404, { error: 'Proposal not found' })
        return
      }
      sendJson(response, 200, proposal)
      return
    }

    if (proposalIdMatch && request.method === 'PATCH') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can edit proposals' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = (await readJsonBody(request)) ?? {}
      const patch = {}
      for (const field of ['prospect', 'clientId', 'inputs', 'selections', 'letterText', 'expectedSelections', 'expectedUpdatedAt']) {
        if (Object.prototype.hasOwnProperty.call(payload, field)) patch[field] = payload[field]
      }
      let updated
      try {
        updated = await appDataStore.updateProposal(proposalIdMatch[1], patch)
      } catch (error) {
        if (error instanceof ProposalStateError) {
          sendJson(response, 409, { error: 'proposal_refused', message: error.message })
          return
        }
        throw error
      }
      if (!updated) {
        sendJson(response, 404, { error: 'Proposal not found' })
        return
      }
      broadcastDataChanged()
      sendJson(response, 200, updated)
      return
    }

    if (proposalIdMatch && request.method === 'DELETE') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can delete proposals' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      let removed
      try {
        removed = await appDataStore.deleteProposal(proposalIdMatch[1])
      } catch (error) {
        if (error instanceof ProposalStateError) {
          sendJson(response, 409, { error: 'proposal_refused', message: error.message })
          return
        }
        throw error
      }
      if (!removed) {
        sendJson(response, 404, { error: 'Proposal not found' })
        return
      }
      await appDataStore.recordActivity(session.user.id, 'proposal_deleted', proposalIdMatch[1])
      broadcastDataChanged()
      sendJson(response, 200, { removedProposalId: proposalIdMatch[1] })
      return
    }

    // POST /api/proposals/:id/copy — a new draft from this one, priced at
    // today's catalog (spec §5.5). How a declined prospect is reopened.
    const proposalCopyMatch = normalizedPath.match(/^\/api\/proposals\/([^/]+)\/copy$/)
    if (proposalCopyMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can copy proposals' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const copy = await appDataStore.copyProposal(proposalCopyMatch[1], {
        createdBy: session.user.id,
      })
      if (!copy) {
        sendJson(response, 404, { error: 'Proposal not found' })
        return
      }
      await appDataStore.recordActivity(
        session.user.id,
        'proposal_copied',
        `${proposalCopyMatch[1]} -> ${copy.id}`,
      )
      broadcastDataChanged()
      sendJson(response, 201, copy)
      return
    }

    // POST /api/proposals/:id/split - { serviceIds } (featreq-23b26bb1): the named
    // lines move off a Draft or Sent proposal into a new draft for the same
    // prospect; the proposal keeps the rest. Answers both: { proposal, part }.
    const proposalSplitMatch = normalizedPath.match(/^\/api\/proposals\/([^/]+)\/split$/)
    if (proposalSplitMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can split proposals' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = (await readJsonBody(request)) ?? {}
      const serviceIds = Array.isArray(payload.serviceIds)
        ? payload.serviceIds.filter((entry) => typeof entry === 'string' && entry).slice(0, 200)
        : []
      let split
      try {
        split = await appDataStore.splitProposal(proposalSplitMatch[1], {
          serviceIds,
          createdBy: session.user.id,
        })
      } catch (error) {
        if (error instanceof ProposalStateError) {
          sendJson(response, 409, { error: 'proposal_refused', message: error.message })
          return
        }
        throw error
      }
      if (!split) {
        sendJson(response, 404, { error: 'Proposal not found' })
        return
      }
      // The split is saved by now: a failed activity line must not answer as a failed split.
      try {
        await appDataStore.recordActivity(
          session.user.id,
          'proposal_split',
          `${split.proposal.prospect.company || split.proposal.id}: ${split.part.selections.length} of ${split.part.selections.length + split.proposal.selections.length} lines moved to ${split.part.id}`,
        )
      } catch (error) {
        console.error('[proposals] could not record the split of', proposalSplitMatch[1], error)
      }
      broadcastDataChanged()
      sendJson(response, 201, split)
      return
    }

    // POST /api/proposals/:id/reprice — "Reprice at today's catalog": an edit
    // that changes nothing but the snapshot.
    const proposalRepriceMatch = normalizedPath.match(/^\/api\/proposals\/([^/]+)\/reprice$/)
    if (proposalRepriceMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can reprice proposals' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      let repriced
      try {
        repriced = await appDataStore.updateProposal(proposalRepriceMatch[1], {})
      } catch (error) {
        if (error instanceof ProposalStateError) {
          sendJson(response, 409, { error: 'proposal_refused', message: error.message })
          return
        }
        throw error
      }
      if (!repriced) {
        sendJson(response, 404, { error: 'Proposal not found' })
        return
      }
      broadcastDataChanged()
      sendJson(response, 200, repriced)
      return
    }

    // POST /api/proposals/:id/letter — Opus 5.5 drafts the letter from the
    // priced snapshot (spec §5.3). The AI writes; the validator in
    // `draftProposalLetter` refuses any dollar figure the snapshot lacks.
    const proposalLetterMatch = normalizedPath.match(/^\/api\/proposals\/([^/]+)\/letter$/)
    if (proposalLetterMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can draft proposal letters' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const proposal = await appDataStore.getProposal(proposalLetterMatch[1])
      if (!proposal) {
        sendJson(response, 404, { error: 'Proposal not found' })
        return
      }
      if (proposal.status === 'accepted' || proposal.status === 'declined') {
        sendJson(response, 409, {
          error: 'proposal_refused',
          message: `This proposal is ${proposalOutcomeWords(proposal.status)} — copy it to write a new letter.`,
        })
        return
      }
      if (allowedLetterCents(proposal.pricingSnapshot).size === 0) {
        sendJson(response, 409, {
          error: 'proposal_refused',
          message: 'Price at least one line before drafting the letter.',
        })
        return
      }
      let letter
      try {
        letter = await draftProposalLetter(proposal, await appDataStore.getFirmSettings())
      } catch (error) {
        const status = error?.statusCode ?? error?.status ?? 502
        console.error('[proposals] letter draft failed:', error?.message || error)
        sendJson(response, status === 503 ? 503 : 502, {
          error: 'proposal_letter_failed',
          message: error?.message || 'The AI could not draft the letter right now.',
        })
        return
      }
      let saved
      try {
        saved = await appDataStore.setProposalLetter(proposal.id, letter)
      } catch (error) {
        if (error instanceof ProposalStateError) {
          sendJson(response, 409, { error: 'proposal_refused', message: error.message })
          return
        }
        throw error
      }
      if (!saved) {
        sendJson(response, 404, { error: 'Proposal not found' })
        return
      }
      await appDataStore.recordActivity(
        session.user.id,
        'proposal_letter_drafted',
        proposal.prospect.company || proposal.id,
      )
      broadcastDataChanged()
      sendJson(response, 200, saved)
      return
    }

    // GET /api/proposals/:id/pdf — "Preview PDF": exactly the document Send
    // attaches, rendered from the stored snapshot and the edited letter.
    const proposalPdfMatch = normalizedPath.match(/^\/api\/proposals\/([^/]+)\/pdf$/)
    if (proposalPdfMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see proposals' })
        return
      }
      const proposal = await appDataStore.getProposal(proposalPdfMatch[1])
      if (!proposal) {
        sendJson(response, 404, { error: 'Proposal not found' })
        return
      }
      const pdf = await buildProposalPdf({
        proposal,
        firmSettings: await appDataStore.getFirmSettings(),
      })
      response.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${proposalPdfFilename(proposal)}"`,
        'Cache-Control': 'no-store',
      })
      response.end(pdf)
      return
    }

    // POST /api/proposals/:id/send — { to } (spec §5.4). The owner confirms the
    // address on every send; the prospect's email only pre-fills that prompt.
    // Sent through the invoice Resend path, tagged with the proposal so the
    // delivery webhook files its events here. Draft -> sent on the first
    // successful send; every attempt, failed ones included, is logged.
    const proposalSendMatch = normalizedPath.match(/^\/api\/proposals\/([^/]+)\/send$/)
    if (proposalSendMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can send proposals' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = await readJsonBody(request)
      // The recipient picker's choice (featreq-34627da1): `to`, the addresses on file
      // she left ticked, and `extra`, the ones added for this send only. A send with
      // neither is refused, as one with no address always was.
      const proposalChoice = recipientChoiceOf(payload)
      if (!proposalChoice || (proposalChoice.to === undefined && proposalChoice.extra === undefined)) {
        sendJson(response, 400, { error: 'A valid email address is required.' })
        return
      }
      const proposal = await appDataStore.getProposal(proposalSendMatch[1])
      if (!proposal) {
        sendJson(response, 404, { error: 'Proposal not found' })
        return
      }
      // On file: the prospect's own address, then (when the proposal is for a client)
      // that client's addresses - the list the picker showed. `to` may only choose
      // among them; at most three one-time addresses ride alongside, never alone while
      // anything is on file. It used to accept any one typed address.
      const proposalSendData = await appDataStore.read()
      const proposalAllowed = proposalAllowedDetails({
        proposal,
        clients: proposalSendData.clients ?? [],
        contacts: proposalSendData.contacts ?? [],
      })
      const proposalRecipients = chooseSendRecipients({
        details: proposalAllowed,
        to: proposalChoice.to ?? [],
        extra: proposalChoice.extra,
      })
      if (!proposalRecipients.ok) {
        sendJson(response, proposalRecipients.status, {
          error: proposalRecipients.error,
          message: proposalRecipients.message,
          recipients: proposalRecipients.recipients,
        })
        return
      }
      const to = proposalRecipients.to
      if (proposal.status === 'accepted' || proposal.status === 'declined') {
        sendJson(response, 409, {
          error: 'proposal_refused',
          message: `This proposal is ${proposalOutcomeWords(proposal.status)} — copy it to send a new one.`,
        })
        return
      }
      if (!String(proposal.letter?.text ?? '').trim()) {
        sendJson(response, 409, {
          error: 'proposal_refused',
          message: 'Draft the letter before sending the proposal.',
        })
        return
      }
      // Important 1 (final fix wave): the letter was valid when drafted, but
      // the estimate may have changed since — a stale letter would quote
      // prices the priced table no longer shows. `confirmStaleFigures: true`
      // is how the UI sends anyway after she confirms.
      const staleFigures = staleLetterFigures(proposal.letter.text, proposal.pricingSnapshot)
      if (staleFigures.length > 0 && payload?.confirmStaleFigures !== true) {
        sendJson(response, 409, {
          error: 'stale_letter_figures',
          figures: staleFigures,
          message:
            `The letter quotes figures the estimate no longer has: ${staleFigures.join(', ')}. ` +
            'Regenerate the letter, or send anyway.',
        })
        return
      }
      // A line not yet priced (a count only asked on a call, a rate at zero) is
      // left out of the quote the prospect gets; she confirms before it goes.
      // `confirmUnpriced: true` is how the UI sends anyway.
      const unpricedLines = unpricedProposalLines(proposal.pricingSnapshot)
      if (unpricedLines.length > 0 && payload?.confirmUnpriced !== true) {
        const count = unpricedLines.length
        sendJson(response, 409, {
          error: 'unpriced_lines',
          unpriced: unpricedLines.map((line) => line.name),
          message: `${count} ${count === 1 ? 'line is' : 'lines are'} not yet priced and will be left out of the quote - send anyway?`,
        })
        return
      }
      const firmSettings = await appDataStore.getFirmSettings()
      // The PDF IS the proposal, so it is built before anything is sent: a
      // render failure sends nothing rather than an email with no proposal.
      const pdf = await buildProposalPdf({ proposal, firmSettings })
      const email = buildProposalEmail({ proposal, firmSettings })
      const sendResult = await sendInvoiceEmail({
        to,
        subject: email.subject,
        html: email.html,
        text: email.text,
        attachments: [{ filename: proposalPdfFilename(proposal), content: pdf }],
        fromName: firmSettings?.name || undefined,
        proposalId: proposal.id,
        kind: 'proposal',
      })
      await appDataStore.appendProposalEmailEvent(proposal.id, {
        kind: 'send',
        ok: sendResult.ok,
        // The list actually used, one-time addresses included.
        to,
        subject: email.subject,
        providerId: sendResult.providerId ?? null,
        error: sendResult.error ?? null,
      })
      if (!sendResult.ok) {
        broadcastDataChanged()
        sendJson(response, 502, { error: 'proposal_send_failed', message: sendResult.error })
        return
      }
      // Past this point the email HAS gone out, so no bookkeeping failure may
      // make the answer say otherwise.
      let sent = proposal
      try {
        sent =
          (proposal.status === 'draft'
            ? await appDataStore.setProposalStatus(proposal.id, 'sent')
            : await appDataStore.getProposal(proposal.id)) ?? proposal
        await appDataStore.recordActivity(
          session.user.id,
          'proposal_sent',
          `${proposal.prospect.company || proposal.id} -> ${to.join(', ')}`,
        )
      } catch (error) {
        console.error('[proposals] send bookkeeping failed after delivery:', error)
      }
      broadcastDataChanged()
      sendJson(response, 200, sent)
      return
    }

    // POST /api/proposals/:id/engagement - draft the engagement letter of a Won proposal
    // that has none (the draft failed at Accept, or it was Won before engagements
    // existed). docs/plans/engagements-2026-10.md, stage 2. Refused (409
    // engagement_refused) unless the proposal is accepted and has no engagement that
    // is not void; the existing one is named by engagementId.
    const proposalEngagementMatch = normalizedPath.match(/^\/api\/proposals\/([^/]+)\/engagement$/)
    if (proposalEngagementMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can draft engagement letters' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      let engagement
      try {
        engagement = await appDataStore.draftEngagementForProposal(proposalEngagementMatch[1], {
          createdBy: session.user.id,
        })
      } catch (error) {
        if (error instanceof EngagementStateError) {
          sendJson(response, 409, {
            error: 'engagement_refused',
            reason: error.reason,
            message: error.message,
            engagementId: error.engagementId ?? null,
          })
          return
        }
        throw error
      }
      if (!engagement) {
        sendJson(response, 404, { error: 'Proposal not found' })
        return
      }
      try {
        await appDataStore.recordActivity(
          session.user.id,
          'engagement_created',
          `${engagement.party?.company || engagement.party?.contactName || 'Engagement'} · ${engagement.id}`,
        )
      } catch (error) {
        console.error('[engagements] could not record the draft:', error)
      }
      broadcastDataChanged()
      sendJson(response, 200, { engagement })
      return
    }

    // POST /api/proposals/:id/accept — { packageId?, planIds?, mode? } (spec §5.5). The
    // proposal is marked Won and its engagement letter drafted, carrying the
    // package and plans. Nothing is written to any client: since engagements
    // stage 3 the client is created (or an upsell's fee, plans and software
    // applied) when the letter is marked signed - POST /api/engagements/:id/sign.
    const proposalAcceptMatch = normalizedPath.match(/^\/api\/proposals\/([^/]+)\/accept$/)
    if (proposalAcceptMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can accept proposals' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = (await readJsonBody(request)) ?? {}
      // Engagements stage 4: an upsell's letter amends the client's current engagement
      // ('amend', the default) or supersedes it ('supersede').
      if (payload.mode !== undefined && payload.mode !== null && !['amend', 'supersede'].includes(payload.mode)) {
        sendJson(response, 400, {
          error: 'proposal_invalid',
          message: "Choose whether the letter amends or supersedes the current engagement.",
        })
        return
      }
      // A line not yet priced (a count only asked on a call, a role rate at zero)
      // would make the client's fee a partial total: refused until it is priced.
      const toAccept = await appDataStore.getProposal(proposalAcceptMatch[1])
      const blockers = unpricedProposalLines(toAccept?.pricingSnapshot)
      if (blockers.length > 0) {
        const unpriced = blockers.map((line) => line.tier ? `${line.name} (${line.tier})` : line.name)
        sendJson(response, 409, { error: 'not_priced', unpriced, message: `${PROPOSAL_NOT_PRICED_MESSAGE} ${unpriced.join(', ')}` })
        return
      }
      let result
      try {
        result = await appDataStore.acceptProposal(proposalAcceptMatch[1], {
          actorUserId: session.user.id,
          packageId: typeof payload.packageId === 'string' ? payload.packageId : null,
          planIds: Array.isArray(payload.planIds) ? payload.planIds : [],
          mode: payload.mode === 'supersede' ? 'supersede' : 'amend',
        })
      } catch (error) {
        if (error instanceof ProposalStateError || error instanceof PackageApplyError) {
          sendJson(response, 409, { error: 'proposal_refused', message: error.message })
          return
        }
        throw error
      }
      if (!result) {
        sendJson(response, 404, { error: 'Proposal not found' })
        return
      }
      broadcastDataChanged()
      sendJson(response, 200, result)
      return
    }

    // POST /api/proposals/:id/decline — { note? } (spec §5.5). The button reads
    // "Close as lost" and the status shows as Closed/Lost (engagements stage 1;
    // stored as `declined`). The note is optional: missing, empty or blank all
    // close it with no note; the store caps it at 2000. A closed proposal stays
    // on the list and is reopened as a copy.
    const proposalDeclineMatch = normalizedPath.match(/^\/api\/proposals\/([^/]+)\/decline$/)
    if (proposalDeclineMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can close proposals as lost' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = await readJsonBody(request)
      const current = await appDataStore.getProposal(proposalDeclineMatch[1])
      if (!current) {
        sendJson(response, 404, { error: 'Proposal not found' })
        return
      }
      if (current.status === 'accepted' || current.status === 'declined') {
        sendJson(response, 409, {
          error: 'proposal_refused',
          message: `This proposal is already ${proposalOutcomeWords(current.status)}.`,
        })
        return
      }
      let declined
      try {
        declined = await appDataStore.setProposalStatus(current.id, 'declined', {
          note: typeof payload?.note === 'string' ? payload.note : '',
        })
      } catch (error) {
        if (error instanceof ProposalStateError) {
          sendJson(response, 409, { error: 'proposal_refused', message: error.message })
          return
        }
        throw error
      }
      await appDataStore.recordActivity(
        session.user.id,
        'proposal_declined',
        current.prospect.company || current.id,
      )
      broadcastDataChanged()
      sendJson(response, 200, declined)
      return
    }

    // POST /api/proposals/:id/chat — { text } (spec §5.2). One intake turn:
    // Opus 5.5 answers and proposes a patch; ONLY the validated patch reaches
    // the store, through the same re-pricing write the form uses. The chat
    // never sends email and never changes a status.
    const proposalChatMatch = normalizedPath.match(/^\/api\/proposals\/([^/]+)\/chat$/)
    if (proposalChatMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can use the proposal assistant' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const payload = await readJsonBody(request)
      const text = typeof payload?.text === 'string' ? payload.text.trim().slice(0, 8000) : ''
      if (!text) {
        sendJson(response, 400, { error: 'Say something about the prospect first.' })
        return
      }
      let proposal = await appDataStore.getProposal(proposalChatMatch[1])
      if (!proposal) {
        sendJson(response, 404, { error: 'Proposal not found' })
        return
      }
      if (proposal.status === 'accepted' || proposal.status === 'declined') {
        sendJson(response, 409, {
          error: 'proposal_refused',
          message: `This proposal is ${proposalOutcomeWords(proposal.status)} — copy it to keep working on it.`,
        })
        return
      }
      const pricing = (await appDataStore.getFirmSettings()).proposalPricing
      let turn
      try {
        turn = await proposalChat(proposal, text, { catalog: pricing })
      } catch (error) {
        const status = error?.statusCode ?? error?.status ?? 502
        console.error('[proposals] chat failed:', error?.message || error)
        sendJson(response, status === 503 ? 503 : status === 400 ? 400 : 502, {
          error: 'proposal_chat_failed',
          message: error?.statusCode ? error.message : 'The AI could not answer right now.',
        })
        return
      }
      // `proposalChat` takes seconds — a manual save, or an accept/decline,
      // may have landed on this proposal while it ran. Re-read so the patch
      // applies to whatever is there NOW, never the stale copy read before
      // the AI call, and a proposal decided in the meantime refuses the
      // whole turn rather than silently losing either side's change.
      proposal = await appDataStore.getProposal(proposal.id)
      if (!proposal) {
        sendJson(response, 404, { error: 'Proposal not found' })
        return
      }
      if (proposal.status === 'accepted' || proposal.status === 'declined') {
        sendJson(response, 409, {
          error: 'proposal_refused',
          message: `This proposal is ${proposalOutcomeWords(proposal.status)} — copy it to keep working on it.`,
        })
        return
      }
      let saved
      try {
        if (turn.patch) {
          // Important 2(a) (final fix wave): `applyProposalPatch` always
          // returns full `inputs`/`selections` (it has to, to merge a chat
          // patch onto what is already there) — but that shape reprices on
          // EVERY turn, even a prospect-only one, if handed to
          // `updateProposal` as-is. Only forward the fields this turn's patch
          // actually touched, so a prospect-only turn leaves the snapshot
          // alone the same way a prospect-only manual save does.
          const applied = applyProposalPatch(proposal, turn.patch, pricing.services)
          const touchedProspect = Object.keys(turn.patch.prospect ?? {}).length > 0
          const touchedInputs = Object.keys(turn.patch.inputs ?? {}).length > 0
          const touchedSelections =
            (turn.patch.selections?.add?.length ?? 0) > 0 || (turn.patch.selections?.remove?.length ?? 0) > 0
          const storePatch = { ...applied }
          // N3 (final fix wave round 2): same scoping as inputs/selections —
          // a turn that never touched the prospect must not re-assert it
          // either, so a concurrent prospect edit elsewhere can't be
          // silently clobbered by this turn's own unchanged copy.
          if (!touchedProspect) delete storePatch.prospect
          if (!touchedInputs) delete storePatch.inputs
          if (!touchedSelections) delete storePatch.selections
          await appDataStore.updateProposal(proposal.id, storePatch)
        }
        saved = await appDataStore.appendProposalMessages(proposal.id, [
          { role: 'user', text },
          { role: 'assistant', text: turn.reply, patch: turn.patch },
        ])
      } catch (error) {
        if (error instanceof ProposalStateError) {
          sendJson(response, 409, { error: 'proposal_refused', message: error.message })
          return
        }
        throw error
      }
      if (!saved) {
        sendJson(response, 404, { error: 'Proposal not found' })
        return
      }
      broadcastDataChanged()
      sendJson(response, 200, {
        reply: turn.reply,
        applied: turn.patch,
        snapshot: saved.pricingSnapshot ?? null,
        proposal: saved,
      })
      return
    }

    if (normalizedPath === '/api/reimbursements' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can add reimbursements' })
        return
      }
      const payload = await readJsonBody(request)
      const created = await appDataStore.addReimbursement({
        clientId: typeof payload?.clientId === 'string' ? payload.clientId : '',
        date: typeof payload?.date === 'string' ? payload.date.trim() : '',
        description: typeof payload?.description === 'string' ? payload.description : '',
        amount: payload?.amount,
      })
      if (!created) {
        sendJson(response, 400, {
          error:
            'Invalid reimbursement. Need clientId, YYYY-MM-DD date, description, and positive amount.',
        })
        return
      }
      await appDataStore.recordActivity(
        session.user.id,
        'reimbursement_added',
        `${created.description} ($${created.amount})`,
      )
      sendJson(response, 201, created)
      return
    }

    // Owner-only recurring reimbursement create.
    if (normalizedPath === '/api/recurring-reimbursements' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can add recurring reimbursements' })
        return
      }
      const payload = await readJsonBody(request)
      const created = await appDataStore.addRecurringReimbursement({
        clientId: typeof payload?.clientId === 'string' ? payload.clientId : '',
        description: typeof payload?.description === 'string' ? payload.description : '',
        amount: payload?.amount,
        frequency: payload?.frequency,
        startDate: typeof payload?.startDate === 'string' ? payload.startDate.trim() : '',
        ...(payload?.category !== undefined ? { category: payload.category } : {}),
        ...readCoverageFields(payload),
      })
      if (!created) {
        sendJson(response, 400, {
          error:
            'Invalid recurring reimbursement. Need clientId, description, positive amount, frequency (monthly/quarterly/annually), and YYYY-MM-DD startDate. Covered dates, when used, need a start and a later end.',
        })
        return
      }
      await appDataStore.recordActivity(
        session.user.id,
        'recurring_reimbursement_added',
        `${created.description} ($${created.amount} ${created.frequency})`,
      )
      sendJson(response, 201, created)
      return
    }

    // Owner-only recurring reimbursement update / delete.
    const recurringReimbMatch = normalizedPath.match(
      /^\/api\/recurring-reimbursements\/([^/]+)$/,
    )
    if (recurringReimbMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can change recurring reimbursements' })
        return
      }
      const id = recurringReimbMatch[1]
      if (request.method === 'PATCH') {
        const payload = await readJsonBody(request)
        const patch = {}
        if (typeof payload?.description === 'string') patch.description = payload.description
        if (payload?.amount !== undefined) patch.amount = payload.amount
        if (typeof payload?.frequency === 'string') patch.frequency = payload.frequency
        if (typeof payload?.startDate === 'string') patch.startDate = payload.startDate.trim()
        if (payload?.category !== undefined) patch.category = payload.category
        Object.assign(patch, readCoverageFields(payload))
        const updated = await appDataStore.updateRecurringReimbursement(id, patch)
        if (!updated) {
          sendJson(response, 400, { error: 'Recurring reimbursement not found or update invalid.' })
          return
        }
        await appDataStore.recordActivity(
          session.user.id,
          'recurring_reimbursement_updated',
          updated.id,
        )
        sendJson(response, 200, updated)
        return
      }
      if (request.method === 'DELETE') {
        const removed = await appDataStore.deleteRecurringReimbursement(id)
        if (!removed) {
          sendJson(response, 404, { error: 'Recurring reimbursement not found' })
          return
        }
        await appDataStore.recordActivity(
          session.user.id,
          'recurring_reimbursement_deleted',
          id,
        )
        sendEmpty(response, 204)
        return
      }
      sendJson(response, 405, { error: 'Method not allowed' })
      return
    }

    // Owner-only reimbursement update / delete — /api/reimbursements/:id.
    const reimbursementMatch = normalizedPath.match(/^\/api\/reimbursements\/([^/]+)$/)
    if (reimbursementMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can change reimbursements' })
        return
      }
      const id = reimbursementMatch[1]
      if (request.method === 'PATCH') {
        const payload = await readJsonBody(request)
        const patch = {}
        if (typeof payload?.date === 'string') patch.date = payload.date.trim()
        if (typeof payload?.description === 'string') patch.description = payload.description
        if (payload?.amount !== undefined) patch.amount = payload.amount
        const updated = await appDataStore.updateReimbursement(id, patch)
        if (!updated) {
          sendJson(response, 400, { error: 'Reimbursement not found or update invalid.' })
          return
        }
        await appDataStore.recordActivity(session.user.id, 'reimbursement_updated', updated.id)
        sendJson(response, 200, updated)
        return
      }
      if (request.method === 'DELETE') {
        const removed = await appDataStore.deleteReimbursement(id)
        if (!removed) {
          sendJson(response, 404, { error: 'Reimbursement not found' })
          return
        }
        await appDataStore.recordActivity(session.user.id, 'reimbursement_deleted', id)
        sendEmpty(response, 204)
        return
      }
      sendJson(response, 405, { error: 'Method not allowed' })
      return
    }

    if (normalizedPath === '/api/checklists') {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }

      if (request.method === 'POST') {
        if (isCrossSiteOrigin(request)) {
          sendJson(response, 403, { error: 'Origin not allowed' })
          return
        }

        const payload = await readJsonBody(request)
        const title = typeof payload?.title === 'string' ? payload.title.trim() : ''
        const clientId = typeof payload?.clientId === 'string' ? payload.clientId : ''
        const assigneeId = typeof payload?.assigneeId === 'string' ? payload.assigneeId : ''
        const dueDate = typeof payload?.dueDate === 'string' ? payload.dueDate : ''
        const categoryId =
          typeof payload?.categoryId === 'string' && payload.categoryId ? payload.categoryId : null
        const items = Array.isArray(payload?.items)
          ? payload.items
              .map((item) => ({
                id: typeof item?.id === 'string' ? item.id : undefined,
                label: typeof item?.label === 'string' ? item.label.trim() : '',
                done: Boolean(item?.done),
                // Nested sub-steps / sub-sub-steps from the outliner-style
                // create form. `appDataStore.createChecklist` normalizes these
                // (fresh ids, roll-up done) — we just pass the raw tree through.
                ...(Array.isArray(item?.subItems) ? { subItems: item.subItems } : {}),
              }))
              // Keep a blank-label item when it still has labelled sub-steps —
              // matches the client's prune so typed sub-steps are never dropped
              // just because the parent row was left blank.
              .filter(checklistItemHasText)
          : []

        if (!title || !clientId || !assigneeId || !dueDate || items.length === 0) {
          sendJson(response, 400, { error: 'Invalid checklist payload' })
          return
        }

        const data = await appDataStore.read()
        const clientExists = data.clients.some((client) => client.id === clientId)
        // Any employee (any role, including Owner) can be assigned to a checklist —
        // the owner needs to be able to assign tasks to themselves.
        const assigneeExists = data.employees.some((employee) => employee.id === assigneeId)

        if (!clientExists || !assigneeExists) {
          sendJson(response, 400, { error: 'Checklist references an invalid client or assignee' })
          return
        }

        // Non-owners may create checklists only for clients they're assigned to
        // (owners can create for anyone). Mirrors the item-edit scoping.
        if (
          session.user.role !== 'owner' &&
          !visibleClientIdSet(session, data).has(clientId)
        ) {
          sendJson(response, 403, {
            error: 'You can only create checklists for your assigned clients',
          })
          return
        }

        const checklist = await appDataStore.createChecklist({
          title,
          clientId,
          assigneeId,
          dueDate,
          categoryId,
          items,
          // Stamp the creator for task-edit approval routing. System-created
          // instances (recurring / template / onboarding) go through other
          // paths and leave this null, routing their edits to the owner.
          createdBy: session.user.id,
        })

        // Auto-grant: a non-owner being assigned a task on this client gains
        // visibility into the client (idempotent; owners are skipped).
        await appDataStore.grantClientVisibility(checklist.clientId, checklist.assigneeId)

        await appDataStore.recordActivity(session.user.id, 'checklist_created', checklist.title)

        // Phase 5: notify the assignee if it's not the creator (no self-notify).
        if (checklist.assigneeId && checklist.assigneeId !== session.user.id) {
          await notify(appDataStore, checklist.assigneeId, 'task_assigned', {
            checklistId: checklist.id,
            message: `New task: ${checklist.title}`,
            link: `/checklists?focus=${checklist.id}`,
            appPublicUrl: getPublicAppUrl(request),
          })
        }

        // Quiet skip, part 1: "If another employee creates a task, I get
        // notified so I can add whether skipping is acceptable." This is the
        // only task-creation path a non-owner has — recurring TEMPLATES (where
        // `skipAllowed` actually lives) are written through the owner-only bulk
        // /api/app-data save, so the owner is already the only person who can
        // set the flag. This notice is what tells her there is a new task to
        // make that call on. Best-effort: a notification failure must never
        // fail the creation the user just watched succeed.
        if (session.user.role !== 'owner') {
          try {
            const creatorName =
              (data.employees ?? []).find((employee) => employee.id === session.user.id)?.name ??
              session.user.name ??
              'A team member'
            const members = await appDataStore.getTeamMembers()
            for (const owner of members.filter((member) => member.role === 'owner')) {
              await notify(appDataStore, owner.id, 'task_created_by_staff', {
                checklistId: checklist.id,
                clientId: checklist.clientId,
                message: `${creatorName} created "${checklist.title}" — decide whether skipping it should be allowed.`,
                link: `/checklists?focus=${checklist.id}`,
                appPublicUrl: getPublicAppUrl(request),
              })
            }
          } catch (err) {
            console.error('[notify] task_created_by_staff dispatch failed:', err?.message || err)
          }
        }

        sendJson(response, 201, checklist)
        return
      }

      sendJson(response, 405, { error: 'Method not allowed' })
      return
    }

    // DELETE /api/checklists/recycle-bin — owner-only "empty the bin".
    // Must be checked BEFORE the generic `:id` matcher below, otherwise the
    // `:id` regex would treat "recycle-bin" as a checklist id and 404.
    if (normalizedPath === '/api/checklists/recycle-bin') {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }

      if (request.method !== 'DELETE') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }

      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can empty the recycle bin' })
        return
      }

      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }

      const removed = await appDataStore.emptyChecklistRecycleBin()
      if (removed > 0) {
        await appDataStore.recordActivity(
          session.user.id,
          'checklist_bin_emptied',
          `${removed} task${removed === 1 ? '' : 's'}`,
        )
      }
      sendJson(response, 200, { ok: true, removed })
      return
    }

    // POST /api/checklists/:id/restore — owner-only restore from the bin.
    const checklistRestoreMatch = normalizedPath.match(
      /^\/api\/checklists\/([^/]+)\/restore$/,
    )
    if (checklistRestoreMatch) {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }

      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }

      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can restore a checklist' })
        return
      }

      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }

      const checklistId = checklistRestoreMatch[1]
      // A step removed with its case (POST /api/cases/:id/remove) comes back
      // with every step removed alongside it; the response stays this row.
      let restored
      try {
        restored = await appDataStore.restoreChecklist(checklistId)
      } catch (error) {
        // One of the steps' cycles is live again (generated since the removal).
        if (error instanceof RestoreConflictError) {
          sendJson(response, 409, { error: 'restore_conflict', message: error.message })
          return
        }
        throw error
      }
      if (!restored) {
        sendJson(response, 404, { error: 'Recycled checklist not found' })
        return
      }

      await appDataStore.recordActivity(session.user.id, 'checklist_restored', restored.title)
      sendJson(response, 200, restored)
      return
    }

    // POST /api/checklists/:id/deletion/(approve|reject) — owner-only.
    // Approve = soft-delete to the bin; reject = clear the staff request.
    // Checked BEFORE the generic `:id` matcher below so the more-specific
    // path isn't poached by the DELETE handler.
    const checklistDeletionDecisionMatch = normalizedPath.match(
      /^\/api\/checklists\/([^/]+)\/deletion\/(approve|reject)$/,
    )
    if (checklistDeletionDecisionMatch) {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }

      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }

      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can resolve deletion requests' })
        return
      }

      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }

      const checklistId = checklistDeletionDecisionMatch[1]
      const decision = checklistDeletionDecisionMatch[2]
      const existing = await appDataStore.read()
      const target = existing.checklists.find((entry) => entry.id === checklistId)
      if (!target) {
        sendJson(response, 404, { error: 'Checklist not found' })
        return
      }

      if (decision === 'approve') {
        const removed = await appDataStore.deleteChecklist(checklistId)
        if (!removed) {
          sendJson(response, 404, { error: 'Checklist not found' })
          return
        }
        // A pending note stamped onto this checklist is waiting again now (the
        // store clears a stale stamp lazily); re-run the attach pass for the client
        // so the client page shows it right away, or moves it to the next one.
        try {
          await appDataStore.attachPendingClientNotes({ clientId: target.clientId })
        } catch (error) {
          console.error('[checklist-delete] pending-notes attach pass failed:', error)
        }
        await appDataStore.recordActivity(session.user.id, 'checklist_deleted', target.title)
        sendJson(response, 200, { ok: true, removed: checklistId })
        return
      }

      // reject
      const cleared = await appDataStore.clearChecklistDeletionRequest(checklistId)
      if (!cleared) {
        sendJson(response, 404, { error: 'Checklist not found' })
        return
      }
      await appDataStore.recordActivity(
        session.user.id,
        'checklist_deletion_rejected',
        target.title,
      )
      sendJson(response, 200, cleared)
      return
    }

    // GET /api/checklists/item-deletions — list pending item-deletion requests.
    // Owners see all; a non-owner sees only requests for clients in their
    // visible set (so they can show "Deletion requested" badges). Checked
    // BEFORE the generic `:id` matcher so it isn't poached.
    if (normalizedPath === '/api/checklists/item-deletions' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      const all = await appDataStore.listItemDeletionRequests()
      // The owner branch answers firm-wide, so previewing a staffer had to
      // narrow here too or the badges stayed the owner's.
      const scoped = await previewScopedSession(request, session, response)
      if (!scoped) return
      if (scoped.user.role === 'owner') {
        sendJson(response, 200, { requests: all })
        return
      }
      const data = await appDataStore.read()
      const visible = visibleClientIdSet(scoped, data)
      sendJson(response, 200, {
        requests: all.filter((req) => visible.has(req.clientId)),
      })
      return
    }

    // GET /api/week-plan?week=YYYY-MM-DD[&user=<id>] — My Week (featreq-f0e8046b):
    // one person's stored plan for one week (the days she put each client on,
    // her notes, the marks she set on tasks). The page derives everything else
    // from the checklists it already holds (lib/week-plan.js).
    //
    // WHOSE: your own. A plan is a person's own notes about her own week, so a
    // team member is refused anyone else's (403, on the server, not by hiding a
    // control). An owner may read anyone's (`user=`). While an owner previews
    // somebody, "your own" is the previewed person's, like every preview read.
    if (normalizedPath === '/api/week-plan' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      const scoped = await previewScopedSession(request, session, response)
      if (!scoped) return
      const weekStart = requestUrl.searchParams.get('week') || ''
      if (!isMonday(weekStart)) {
        sendJson(response, 400, { error: 'week must be a Monday, like 2026-11-16' })
        return
      }
      let userId = scoped.user.id
      const asked = (requestUrl.searchParams.get('user') || '').trim()
      if (asked && asked !== scoped.user.id) {
        if (scoped.user.role !== 'owner') {
          sendJson(response, 403, { error: 'You can only see your own week.' })
          return
        }
        const member = await appDataStore.getTeamMember(asked)
        if (!member) {
          sendJson(response, 404, { error: 'That person was not found.' })
          return
        }
        userId = asked
      }
      const entries = await appDataStore.listWeekPlanEntries({ userId, weekStart })
      // `daysPerTask`: this server keeps days on each task. The page checks
      // for it and will not show (or let her change) a week answered without
      // it, which is what yesterday's server sends during a deploy hand-over:
      // it reads a per-task row as "the client is on these days".
      // `weekMoves`: this server keeps "brought into this week" and "pushed to
      // next week" on a task (its `/week` address). A page answered without it
      // hides those controls, since the server it is talking to would not
      // keep them.
      sendJson(response, 200, { weekStart, userId, entries, daysPerTask: true, weekMoves: true })
      return
    }

    // PUT /api/week-plan/:clientId — where the FIRST version of the page saved
    // (days on the client). Kept only to answer it: a page left open from
    // before the days moved onto each task misreads the new rows and would
    // write the client's days back over her per-task ones, so it may not save.
    // It is told to reload (409), and nothing is read or written.
    const weekPlanOldSaveMatch = normalizedPath.match(/^\/api\/week-plan\/([^/]+)$/)
    if (weekPlanOldSaveMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (request.method !== 'PUT') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      sendJson(response, 409, { error: WEEK_PLAN_RELOAD_MESSAGE })
      return
    }

    // PUT /api/week-plan/:clientId/week (and .../row, .../tasks) — save MY row for one
    // client and one week: `{ weekStart, note, taskMarks }`, the whole row each
    // time, with the days on each task (`taskMarks[checklistId].days`) and,
    // under the key '*', the days of work for the client that is not a task
    // (featreq-f8ebbfc4; any client she can see, with or without a checklist).
    //
    // Three addresses, one handler, because two versions of the page and of the
    // server are alive at once around every deploy:
    //  - `/row` is where the page saved until "this week's tasks only" (and
    //    still does when the server it read from did not say `weekMoves`). The server from before "work with
    //    no task" does not have it, so during a hand-over (or after a rollback)
    //    a save from this page finds no route there and is not written. That
    //    server DOES have `/tasks`, and would accept the row and drop the '*'
    //    key without a word, taking her other work with it.
    //  - `/tasks` is where a page left open from before that still saves. It
    //    sends back every mark it was given, '*' included, so nothing is lost
    //    by taking its saves here. (`/tasks` was itself the address the very
    //    first server did not have; see the route above.)
    //  - `/week` (featreq-f0e8046b send-back, 2026-11-17) is where the page
    //    saves now: the same row plus, on a task's mark, `brought` (brought
    //    into this week) and `pushed` (pushed to next week). No earlier server
    //    has it, so a save from this page is never half-understood: a server
    //    with `/row` would answer 200 and drop the two flags after writing.
    //    On `/row` and `/tasks` (pages that know nothing of the flags, and
    //    drop them when they read a row) the flags STORED on the row are kept
    //    (`withStoredWeekFlags`), so an old tab cannot erase a push or a bring.
    //
    // Always the signed-in person's own plan: there is no `user` to name, so
    // nobody, an owner included, can write another person's week. The client
    // must be one she can see (a client she cannot see is "not found", the same
    // answer as one that does not exist). A preview never reaches here: writes
    // are refused while previewing.
    const weekPlanSaveMatch = normalizedPath.match(/^\/api\/week-plan\/([^/]+)\/(row|tasks|week)$/)
    if (weekPlanSaveMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (request.method !== 'PUT') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      // `normalizedPath` is already decoded once; decoding it again would let
      // a stray percent sign throw.
      const clientId = weekPlanSaveMatch[1]
      const data = await appDataStore.read()
      if (!visibleClientIdSet(session, data).has(clientId)) {
        sendJson(response, 404, { error: 'Client not found' })
        return
      }
      const payload = await readJsonBody(request)
      const clientChecklistIds = (data.checklists ?? [])
        .filter((checklist) => checklist.clientId === clientId)
        .map((checklist) => checklist.id)
      const checked = normalizeWeekPlanInput(payload, { checklistIds: clientChecklistIds })
      if (!checked.ok) {
        sendJson(response, 400, { error: checked.error })
        return
      }
      let row = checked.value
      if (weekPlanSaveMatch[2] !== 'week') {
        // A page that does not know the week flags: keep the stored ones.
        const storedEntries = await appDataStore.listWeekPlanEntries({
          userId: session.user.id,
          weekStart: checked.value.weekStart,
        })
        const stored = storedEntries.find((entry) => entry.clientId === clientId) ?? null
        row = withStoredWeekFlags(checked.value, stored, { checklistIds: clientChecklistIds })
      }
      const entry = await appDataStore.saveWeekPlanEntry({
        userId: session.user.id,
        clientId,
        ...row,
      })
      sendJson(response, 200, { weekStart: row.weekStart, entry })
      return
    }

    // GET /api/waiting-on-me — every pending structured blocker where the caller
    // is the person being waited on. Any authed user; returns just the minimal
    // step context so a blocker sees what they're holding up (even across client
    // scope). Its own path, checked before the generic `:id` matcher.
    if (normalizedPath === '/api/waiting-on-me' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      // "Waiting on ME" — and while previewing, "me" is the previewed person.
      const scoped = await previewScopedSession(request, session, response)
      if (!scoped) return
      const items = await appDataStore.listWaitingOnMe(scoped.user.id)
      sendJson(response, 200, { items })
      return
    }

    // POST /api/checklists/item-deletions/:requestId/(approve|reject) — owner-only.
    // approve = execute the real delete by the stored path, then drop the
    // request; reject = drop the request only. Returns the updated checklist
    // (approve) or { ok } (reject).
    const itemDeletionDecisionMatch = normalizedPath.match(
      /^\/api\/checklists\/item-deletions\/([^/]+)\/(approve|reject)$/,
    )
    if (itemDeletionDecisionMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can resolve deletion requests' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }

      const requestId = decodeURIComponent(itemDeletionDecisionMatch[1])
      const decision = itemDeletionDecisionMatch[2]
      const req = await appDataStore.getItemDeletionRequest(requestId)
      if (!req) {
        sendJson(response, 404, { error: 'Deletion request not found' })
        return
      }

      if (decision === 'reject') {
        await appDataStore.deleteItemDeletionRequest(requestId)
        sendJson(response, 200, { ok: true, removed: requestId })
        return
      }

      // The owner approves the scope she was SHOWN: the page sends it with the
      // approval (none reads as 'checklist'). A request that changed since, or a
      // series request naming a sub-step, is refused before anything is done and
      // the request stays.
      let shownScope = null
      try {
        shownScope = (await readJsonBody(request))?.scope ?? null
      } catch {
        shownScope = null
      }
      const approvalRefusal = approvalDenial(req, shownScope)
      if (approvalRefusal) {
        sendJson(response, approvalRefusal.status, approvalRefusal.body)
        return
      }

      // A "This + all future" request: approving runs the SAME series delete the
      // owner's own route runs, with the same stops. A refusal (no longer
      // recurring, a shared or another client's recurring checklist, the last
      // first-stage step) answers 409 and the request STAYS, so it can be
      // rejected; a step that is already gone drops the request.
      if (req.scope === 'series') {
        const seriesData = await appDataStore.read()
        const seriesChecklist = seriesData.checklists.find((entry) => entry.id === req.checklistId)
        const seriesStep = seriesChecklist?.items.find((entry) => entry.id === req.itemId)
        if (!seriesChecklist || !seriesStep) {
          await appDataStore.deleteItemDeletionRequest(requestId)
          sendJson(response, 404, { error: 'Target item no longer exists' })
          return
        }
        const seriesDenial = seriesDeleteDenial(seriesChecklist, seriesData.checklistTemplates)
        if (seriesDenial) {
          sendJson(response, 409, { error: seriesDenial.error })
          return
        }
        // An open wait on the step refuses the approval and the request stays;
        // the store re-decides inside the series delete (409, nothing written).
        const seriesOpenWait = deletionOpenWaitRefusal(seriesStep)
        if (seriesOpenWait) {
          sendJson(response, seriesOpenWait.status, {
            error: seriesOpenWait.error,
            message: seriesOpenWait.message,
          })
          return
        }
        const removal = await runSeriesStepDelete({
          store: appDataStore,
          actorId: session.user.id,
          broadcast: broadcastDataChanged,
          checklist: seriesChecklist,
          itemId: req.itemId,
          label: seriesStep.label ?? req.label,
        })
        if (removal.status === 409) {
          sendJson(response, 409, removal.body)
          return
        }
        await appDataStore.deleteItemDeletionRequest(requestId)
        if (removal.status === 404) {
          sendJson(response, 404, { error: 'Target item no longer exists' })
          return
        }
        sendJson(response, removal.status, removal.body)
        return
      }

      // A removal that would roll a WAITING step up to done is refused the same
      // way the DELETE routes refuse it (the simulation runs the store's own
      // removal). The request stays in place so it can be approved once the wait
      // is cleared, and the approver is told why nothing happened.
      {
        const approvalData = await appDataStore.read()
        const approvalChecklist = approvalData.checklists.find(
          (entry) => entry.id === req.checklistId,
        )
        const approvalItem = approvalChecklist?.items.find((entry) => entry.id === req.itemId)
        // A whole step is judged too (an open wait on it or beneath it).
        const approvalOpenWait = deletionOpenWaitRefusal(approvalItem, req.subItemId, req.subSubItemId)
        if (approvalOpenWait) {
          sendJson(response, approvalOpenWait.status, {
            error: approvalOpenWait.error,
            message: approvalOpenWait.message,
          })
          return
        }
        // (False for a whole step: it only reads a sub-step or sub-sub-step removal.)
        if (removalWouldCompleteWaitingStep(approvalItem, req.subItemId, req.subSubItemId)) {
          sendJson(response, 409, {
            error: 'STEP_IS_WAITING',
            message: REMOVAL_WOULD_COMPLETE_WAITING_STEP,
          })
          return
        }
      }

      // approve → execute the real delete by the stored path. The store re-decides
      // the two removal refusals on the row as it is now; a refusal here leaves the
      // request in place, exactly like the early checks above.
      let updated = null
      try {
        if (req.subSubItemId) {
          updated = await appDataStore.removeChecklistSubSubItem(
            req.checklistId,
            req.itemId,
            req.subItemId,
            req.subSubItemId,
          )
        } else if (req.subItemId) {
          updated = await appDataStore.removeChecklistSubItem(
            req.checklistId,
            req.itemId,
            req.subItemId,
          )
        } else {
          updated = await appDataStore.deleteChecklistItem(req.checklistId, req.itemId)
        }
      } catch (error) {
        const refusalBody = removalRefusalBody(error)
        if (!refusalBody) throw error
        sendJson(response, 409, refusalBody)
        return
      }
      // Drop the request regardless — if the target is already gone the request
      // is stale and should not linger.
      await appDataStore.deleteItemDeletionRequest(requestId)
      if (!updated) {
        sendJson(response, 404, { error: 'Target item no longer exists' })
        return
      }
      await appDataStore.recordActivity(
        session.user.id,
        'checklist_item_removed',
        `${updated.title}: ${req.label}`,
      )
      sendJson(response, 200, updated)
      return
    }

    // GET /api/checklists/pending-edits — the approver queue. Owners see all
    // pending edits; a non-owner sees only edits routed to them. Checked BEFORE
    // the generic `:id` matcher so "pending-edits" isn't treated as an id.
    if (normalizedPath === '/api/checklists/pending-edits' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      // The queue is "edits routed to you" (everything, for an owner), so a
      // preview has to ask it as the previewed person.
      const scoped = await previewScopedSession(request, session, response)
      if (!scoped) return
      const edits = await appDataStore.listPendingTaskEdits(scoped)
      sendJson(response, 200, { edits })
      return
    }

    // POST /api/checklists/pending-edits/:id/(approve|reject) — allowed for the
    // request's approver OR the owner. Approve applies `proposed` to the task /
    // item / appends a step, drops the request, records activity, and notifies
    // the editor. Reject drops the request and notifies the editor. Returns the
    // updated checklist (approve) or { ok } (reject).
    const pendingEditDecisionMatch = normalizedPath.match(
      /^\/api\/checklists\/pending-edits\/([^/]+)\/(approve|reject)$/,
    )
    if (pendingEditDecisionMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }

      const editId = decodeURIComponent(pendingEditDecisionMatch[1])
      const decision = pendingEditDecisionMatch[2]
      const edit = await appDataStore.getPendingTaskEdit(editId)
      if (!edit) {
        sendJson(response, 404, { error: 'Pending edit not found' })
        return
      }
      // Only the routed approver or the owner may resolve it.
      if (session.user.role !== 'owner' && edit.approverId !== session.user.id) {
        sendJson(response, 403, { error: 'You cannot resolve this edit' })
        return
      }

      const data = await appDataStore.read()
      const checklist = data.checklists.find((c) => c.id === edit.checklistId)
      const editorName =
        (data.employees ?? []).find((e) => e.id === edit.requestedBy)?.name ??
        edit.requestedByName ??
        'A team member'
      const checklistTitle = checklist?.title ?? 'a task'

      if (decision === 'reject') {
        await appDataStore.deletePendingTaskEdit(editId)
        await appDataStore.recordActivity(
          session.user.id,
          'task_edit_rejected',
          `${checklistTitle}: ${edit.summary}`,
        )
        try {
          if (edit.requestedBy && edit.requestedBy !== session.user.id) {
            await notify(appDataStore, edit.requestedBy, 'task_edit_rejected', {
              checklistId: edit.checklistId,
              message: `Your edit to "${checklistTitle}" was declined (${edit.summary}).`,
              link: '/checklists',
              appPublicUrl: getPublicAppUrl(request),
            })
          }
        } catch (err) {
          console.error('[notify] task_edit_rejected dispatch failed:', err?.message || err)
        }
        sendJson(response, 200, { ok: true, removed: editId })
        return
      }

      // approve → apply the proposed edit by scope.
      if (!checklist) {
        // Target task is gone; drop the stale request.
        await appDataStore.deletePendingTaskEdit(editId)
        sendJson(response, 404, { error: 'Target task no longer exists' })
        return
      }
      const proposed = edit.proposed ?? {}
      let updated = null
      if (edit.scope === 'details') {
        updated = await appDataStore.updateChecklistMeta(edit.checklistId, {
          ...('title' in proposed ? { title: proposed.title } : {}),
          ...('dueDate' in proposed ? { dueDate: proposed.dueDate } : {}),
          ...('assigneeId' in proposed ? { assigneeId: proposed.assigneeId } : {}),
          ...('categoryId' in proposed ? { categoryId: proposed.categoryId } : {}),
        })
      } else if (edit.scope === 'add_item') {
        const label = String(proposed.title ?? proposed.label ?? '').trim()
        if (label) {
          updated = await appDataStore.appendChecklistItems(edit.checklistId, [label])
        }
      } else if (edit.scope === 'item' && edit.itemId) {
        const patch = {}
        if ('title' in proposed) patch.title = proposed.title
        if ('dueDate' in proposed) patch.dueDate = proposed.dueDate
        if ('assigneeId' in proposed) patch.assigneeId = proposed.assigneeId
        updated = await appDataStore.updateChecklistItem(edit.checklistId, edit.itemId, patch)
      }
      // Drop the request regardless — applied or not, it's resolved.
      await appDataStore.deletePendingTaskEdit(editId)
      if (!updated) {
        sendJson(response, 404, { error: 'Could not apply the edit' })
        return
      }
      await appDataStore.recordActivity(
        session.user.id,
        'task_edit_approved',
        `${updated.title}: ${edit.summary}`,
      )
      try {
        if (edit.requestedBy && edit.requestedBy !== session.user.id) {
          await notify(appDataStore, edit.requestedBy, 'task_edit_approved', {
            checklistId: edit.checklistId,
            message: `Your edit to "${updated.title}" was approved (${edit.summary}).`,
            link: '/checklists',
            appPublicUrl: getPublicAppUrl(request),
          })
        }
      } catch (err) {
        console.error('[notify] task_edit_approved dispatch failed:', err?.message || err)
      }
      sendJson(response, 200, updated)
      return
    }

    // ---- Quiet skip for recurring checklist tasks ----
    //
    // Three endpoints, all checked BEFORE the generic `:id` matchers below so
    // "skips" is never read as a checklist id. Endpoint-managed (NOT the
    // owner-only bulk /api/app-data write) so staff can actually file a skip.

    // GET /api/checklists/skips — the owner's review queue. Owner-only: this is
    // firm-wide oversight, and a bookkeeper has no business reading every other
    // bookkeeper's skips. Returns EVERY record (reviewed included) with its
    // review state; the dashboard shows this year's unreviewed ones. The record
    // is an audit trail and is never deleted.
    if (normalizedPath === '/api/checklists/skips' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can review skipped tasks' })
        return
      }
      const skips = await appDataStore.listChecklistSkips()
      sendJson(response, 200, { skips })
      return
    }

    // POST /api/checklists/skips/:id/review — owner-only "Reviewed". Stamps the
    // record so it clears off the dashboard; nothing is deleted.
    const skipReviewMatch = normalizedPath.match(/^\/api\/checklists\/skips\/([^/]+)\/review$/)
    if (skipReviewMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can review skipped tasks' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const skipId = decodeURIComponent(skipReviewMatch[1])
      const reviewed = await appDataStore.reviewChecklistSkip(skipId, session.user.id)
      if (!reviewed) {
        sendJson(response, 404, { error: 'That skip was not found, or it was already reviewed.' })
        return
      }
      await appDataStore.recordActivity(session.user.id, 'checklist_skip_reviewed', reviewed.title)
      sendJson(response, 200, { skip: reviewed })
      return
    }

    // POST /api/checklists/:id/skip — the skip action itself. Body:
    // { category, explanation }. Both required; an empty explanation is refused
    // here (not only in the dialog) with the same friendly wording.
    const checklistSkipMatch = normalizedPath.match(/^\/api\/checklists\/([^/]+)\/skip$/)
    if (checklistSkipMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }

      const checklistId = decodeURIComponent(checklistSkipMatch[1])
      const data = await appDataStore.read()
      const checklist = (data.checklists ?? []).find((entry) => entry.id === checklistId)
      if (!checklist || checklist.deletedAt) {
        sendJson(response, 404, { error: 'Checklist not found' })
        return
      }

      // Same write boundary as every other structural change to a task: the
      // owner, the assignee, or a named editor.
      const denial = checklistWriteDenial({
        user: session.user,
        checklist,
        visibleClientIds: visibleClientIdSet(session, data),
        error: 'This task belongs to someone else — only its assignee or an editor can skip it.',
      })
      if (denial) {
        sendJson(response, denial.status, { error: denial.error })
        return
      }

      // Skippability is a property set when the recurring template was created.
      // A task whose template has it off is refused here as well as hidden in
      // the UI — "they don't necessarily know skipping is an option unless
      // enabled" only holds if the endpoint agrees.
      if (!isSkipAllowedForChecklist(checklist, data.checklistTemplates ?? [])) {
        sendJson(response, 403, { error: SKIP_NOT_ENABLED_MESSAGE })
        return
      }
      if (isChecklistSkipped(checklist)) {
        sendJson(response, 409, { error: SKIP_ALREADY_SKIPPED_MESSAGE })
        return
      }

      const payload = await readJsonBody(request)
      const validated = validateSkipRequest({
        category: payload?.category,
        explanation: payload?.explanation,
      })
      if (!validated.ok) {
        sendJson(response, 400, { error: validated.error })
        return
      }

      const skipperName =
        (data.employees ?? []).find((employee) => employee.id === session.user.id)?.name ??
        session.user.name ??
        'A team member'

      // Skip a step (featreq-7e1827e0): on a recipe set to 'step', a stage with a
      // stage after it skips only ITSELF and the next step opens for the next
      // person. Every 'whole' recipe, and a step recipe's last stage, is the
      // whole-cycle skip exactly as before.
      const skipTemplate =
        (data.checklistTemplates ?? []).find((entry) => entry.id === checklist.templateId) ?? null
      const stepSkip = isStepSkip(skipTemplate, checklist)

      const skipped = await appDataStore.skipChecklistInstance(checklistId, session.user.id)
      if (!skipped) {
        sendJson(response, 409, { error: SKIP_ALREADY_SKIPPED_MESSAGE })
        return
      }
      const record = await appDataStore.createChecklistSkip({
        checklistId,
        templateId: checklist.templateId ?? null,
        clientId: checklist.clientId ?? null,
        title: checklist.title,
        skippedBy: session.user.id,
        skippedByName: skipperName,
        reasonCategory: validated.category,
        reasonNote: validated.explanation,
        // Skip a step: the mode AT SKIP TIME - the recipe's setting can change later.
        stepSkip,
      })
      await reviewOwnSkipIfOwner(session, record)
      // The case page reads it off the row (`_withStepSkipMarks` on the next load).
      if (stepSkip) skipped.stepSkipped = true

      await appDataStore.recordActivity(session.user.id, 'checklist_skipped', checklist.title)

      // A note attached to this checklist is waiting again now (a skipped cycle
      // never runs): re-run the attach pass for the client so the client page
      // shows it right away, or moves it to the next checklist.
      try {
        await appDataStore.attachPendingClientNotes({ clientId: checklist.clientId })
      } catch (error) {
        console.error('[checklist-skip] pending-notes attach pass failed:', error)
      }

      // Skip a step: open the next stage NOW, carrying who skipped this one and
      // why, and tell the next person (one notice - not also task_assigned). The
      // skip is already saved, so a next step that cannot open is answered in words
      // (`nextStep.opened: false`) and the OWNER is told instead of the next person.
      let nextStep = null
      if (stepSkip) {
        ;({ nextStep } = await openNextStepAndTell({
          request,
          session,
          data,
          mode: 'skip',
          checklist,
          template: skipTemplate,
          actorName: skipperName,
          category: validated.category,
          note: validated.explanation,
          open: ({ stageName }) =>
            appDataStore.openNextStageAfterSkip(
              checklistId,
              buildSkipNotice({
                checklist,
                stageName,
                skippedBy: session.user.id,
                skippedByName: skipperName,
                reasonCategory: validated.category,
                note: validated.explanation,
                at: skipped.skippedAt ?? new Date().toISOString(),
                skipId: record?.id ?? null,
              }),
            ),
        }))
      }

      // Quiet for the person skipping; loud for the people who need to know.
      // Recipients come from the shared-client substitution in
      // lib/checklist-skip.js (owner always; an Accountant only for a
      // Bookkeeper's skip on a client that Accountant is assigned to).
      try {
        const client = (data.clients ?? []).find((entry) => entry.id === checklist.clientId) ?? null
        const recipients = skipNotificationRecipients({
          client,
          employees: data.employees ?? [],
          skipperId: session.user.id,
        })
        // Skip a step: whoever holds the next step already got the step notice,
        // which says the same and more - one notice, not two.
        const nextHolderId =
          nextStep && (nextStep.opened || nextStep.alreadyOpen) ? nextStep.checklist?.assigneeId ?? null : null
        for (const userId of recipients) {
          if (nextHolderId && userId === nextHolderId) continue
          await notify(appDataStore, userId, 'checklist_skipped', {
            checklistId,
            clientId: checklist.clientId,
            message:
              `${skipperName} skipped "${checklist.title}" this cycle ` +
              `(${skipReasonLabel(validated.category)}): ${validated.explanation}`,
            link: '/',
            appPublicUrl: getPublicAppUrl(request),
          })
        }
      } catch (err) {
        console.error('[notify] checklist_skipped dispatch failed:', err?.message || err)
      }

      // Skipping the last unfinished stage of a staged case (the earlier stage
      // that was waiting, after the final stage already finished) is what ends
      // the case: the tick path never runs for it, so the same check runs here,
      // said once per case. Best effort - the skip is already saved.
      try {
        // Only a staged case can end this way; a single-stage skip (most of them)
        // does not pay for a workspace read.
        const staged = typeof skipped.stageCount === 'number' && skipped.stageCount > 1
        const after = staged ? await appDataStore.read() : null
        const caseId = skipped.caseId || skipped.id
        if (staged && skipCompletesCase(after, skipped) && !(await appDataStore.hasCaseCompletedActivity(caseId))) {
          await appDataStore.recordActivity(session.user.id, 'case_completed', `${skipped.title} · case ${caseId}`)
          const template = (after.checklistTemplates ?? []).find((entry) => entry.id === skipped.templateId)
          const openerId = template?.stages?.[0]?.assigneeId || template?.assigneeId
          if (openerId && openerId !== session.user.id) {
            await notify(appDataStore, openerId, 'case_completed', {
              checklistId: skipped.id,
              caseId,
              message: `Workflow completed: ${skipped.title}`,
              link: `/cases/${caseId}`,
              appPublicUrl: getPublicAppUrl(request),
            })
          }
        }
      } catch (err) {
        console.error('[checklist-skip] case_completed check failed:', err?.message || err)
      }

      if (nextStep) {
        // Skip a step: what happened to the next step, so the dialog can say it.
        sendJson(response, 200, { checklist: skipped, skip: record, nextStep })
        return
      }
      sendJson(response, 200, { checklist: skipped, skip: record })
      return
    }

    // POST /api/checklists/:id/push — move this occurrence to a NEW due date
    // instead of stepping past it (featreq-68638ed2). Body:
    // { category, explanation, newDueDate }. All three required.
    //
    // Modeled line for line on the skip route above, and deliberately so: the
    // same write boundary, the same template gate (skipping and pushing are one
    // permission), the same refusal once an occurrence has been skipped, the
    // same required reason, the same audit record and the same recipients. The
    // ONLY difference is the outcome — the task stays alive, due later. It
    // completes nothing.
    //
    // Push a step (featreq-78f09571): on a recipe set to 'step' (the Skip a step
    // setting), pushing a stage that has a stage after it ALSO opens the next
    // stage for the next person, exactly as skipping it would - the pushed stage
    // stays open on its new date. Everywhere else a push still unblocks nothing.
    const checklistPushMatch = normalizedPath.match(/^\/api\/checklists\/([^/]+)\/push$/)
    if (checklistPushMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }

      const checklistId = decodeURIComponent(checklistPushMatch[1])
      const data = await appDataStore.read()
      const checklist = (data.checklists ?? []).find((entry) => entry.id === checklistId)
      if (!checklist || checklist.deletedAt) {
        sendJson(response, 404, { error: 'Checklist not found' })
        return
      }

      const denial = checklistWriteDenial({
        user: session.user,
        checklist,
        visibleClientIds: visibleClientIdSet(session, data),
        error: 'This task belongs to someone else — only its assignee or an editor can push it.',
      })
      if (denial) {
        sendJson(response, denial.status, { error: denial.error })
        return
      }

      // NO per-template opt-in gate here — deliberately, and unlike the skip
      // route above. Pushing moves a date on a task that stays open, so it
      // needs no owner permission per recipe and works on a one-off too
      // (featreq-68638ed2: "I cannot find the push button" — the flag is on 6 of
      // 150 templates). `checklistWriteDenial` above is the whole permission
      // boundary; the already-skipped 409 still stands, because an occurrence
      // closed out for its cycle has nothing left to move.
      if (isChecklistSkipped(checklist)) {
        sendJson(response, 409, { error: SKIP_ALREADY_SKIPPED_MESSAGE })
        return
      }

      const pushPayload = await readJsonBody(request)
      const validatedPush = validatePushRequest(
        {
          category: pushPayload?.category,
          explanation: pushPayload?.explanation,
          newDueDate: pushPayload?.newDueDate,
        },
        checklist,
      )
      if (!validatedPush.ok) {
        sendJson(response, 400, { error: validatedPush.error })
        return
      }

      const pusherName =
        (data.employees ?? []).find((employee) => employee.id === session.user.id)?.name ??
        session.user.name ??
        'A team member'

      let pushResult
      try {
        pushResult = await appDataStore.pushChecklistInstance(
          checklistId,
          session.user.id,
          validatedPush.newDueDate,
        )
      } catch (error) {
        // Every step on this occurrence is already done — a push would carry
        // nothing forward (featreq-fbab3370). A fact about the data, not a
        // failure: the UI hides Push on a complete checklist, so reaching this
        // means a stale render or a direct call.
        if (error instanceof NothingToPushError) {
          sendJson(response, 409, { error: 'NOTHING_TO_PUSH', message: error.message })
          return
        }
        // The split lost a race it could not see coming (a unique violation on
        // the occurrence index: another request already took this cycle's
        // identity). A clean conflict, not a 500.
        if (error instanceof PushConflictError) {
          sendJson(response, 409, { error: 'PUSH_CONFLICT', message: error.message })
          return
        }
        // The row is the completed record a split push left behind: the live
        // copy carries the open work. A stale render (the UI hides Push here)
        // or a direct call.
        if (error instanceof PushedRecordError) {
          sendJson(response, 409, { error: 'PUSHED_RECORD', message: error.message })
          return
        }
        throw error
      }
      if (!pushResult || !pushResult.checklist) {
        // NOT the already-skipped refusal above: that one is checked and
        // answered before we get here. Reaching this means the row changed
        // underneath us between the read and the update — someone else skipped
        // or deleted it in the same seconds — and telling the person it was
        // "already skipped" would send them looking for a skip they made.
        sendJson(response, 409, {
          error:
            'Someone else changed this task while you were filling this in — reload and take another look.',
        })
        return
      }
      const { checklist: pushed, completed } = pushResult
      // The skip-ledger `push` entry follows whichever checklist carries the
      // open work forward — the same row for a plain push, the NEW row for a
      // split — so next-occurrence rules keep reading identity off the row
      // that actually owns the cycle now (see checklist-push-next-occurrence).
      const pushRecord = await appDataStore.createChecklistSkip({
        checklistId: pushed.id,
        templateId: checklist.templateId ?? null,
        clientId: checklist.clientId ?? null,
        title: checklist.title,
        skippedBy: session.user.id,
        skippedByName: pusherName,
        reasonCategory: validatedPush.category,
        reasonNote: validatedPush.explanation,
        kind: 'push',
        newDueDate: validatedPush.newDueDate,
      })
      await reviewOwnSkipIfOwner(session, pushRecord)

      await appDataStore.recordActivity(session.user.id, 'checklist_pushed', checklist.title)

      // Push a step (featreq-78f09571): on a 'step' recipe the next stage opens
      // now for the next person, carrying who pushed this one and why. Read off
      // the row that holds the open work (the new copy, after a split). The push
      // is already saved, so a next step that cannot open is answered in words.
      const pushTemplate =
        (data.checklistTemplates ?? []).find((entry) => entry.id === checklist.templateId) ?? null
      let nextStep = null
      // Who actually got the step notice (null when nobody did).
      let stepNoticeToldId = null
      if (isStepPush(pushTemplate, pushed)) {
        try {
          ;({ nextStep, toldUserId: stepNoticeToldId } = await openNextStepAndTell({
            request,
            session,
            data,
            mode: 'push',
            checklist: pushed,
            template: pushTemplate,
            actorName: pusherName,
            category: validatedPush.category,
            note: validatedPush.explanation,
            newDueDate: validatedPush.newDueDate,
            open: ({ stageName }) =>
              appDataStore.openNextStageAfterPush(
                pushed.id,
                buildPushNotice({
                  checklist: pushed,
                  stageName,
                  pushedBy: session.user.id,
                  pushedByName: pusherName,
                  reasonCategory: validatedPush.category,
                  note: validatedPush.explanation,
                  at: pushed.pushedAt ?? new Date().toISOString(),
                  skipId: pushRecord?.id ?? null,
                  newDueDate: validatedPush.newDueDate,
                }),
              ),
          }))
        } catch (error) {
          // The push is saved: whatever went wrong opening the next step is logged,
          // and the push still answers as a push.
          console.error(
            `[stage-advance] FAILED after push ${pushed.id}: ${error?.message || error}`,
          )
          nextStep = null
          stepNoticeToldId = null
        }
      }

      try {
        const client = (data.clients ?? []).find((entry) => entry.id === checklist.clientId) ?? null
        const recipients = skipNotificationRecipients({
          client,
          employees: data.employees ?? [],
          skipperId: session.user.id,
        })
        // Push a step: whoever was TOLD about their step already has a notice that
        // says the same and more - one notice, not two. Only that person is left
        // out: a next person who was not told (their step was already finished)
        // still hears about the push the ordinary way.
        for (const userId of recipients) {
          if (stepNoticeToldId && userId === stepNoticeToldId) continue
          await notify(appDataStore, userId, 'checklist_pushed', {
            // The checklist that now holds the open work (the new row on a
            // split, the same row otherwise) - not the done-only original.
            checklistId: pushed.id,
            clientId: checklist.clientId,
            message:
              `${pusherName} pushed "${checklist.title}" to ${validatedPush.newDueDate} ` +
              `(${skipReasonLabel(validatedPush.category)}): ${validatedPush.explanation}`,
            link: '/',
            appPublicUrl: getPublicAppUrl(request),
          })
        }
      } catch (err) {
        console.error('[notify] checklist_pushed dispatch failed:', err?.message || err)
      }

      if (nextStep) {
        // Push a step: what happened to the next step, so the page can say it.
        sendJson(response, 200, { checklist: pushed, completed, nextStep })
        return
      }
      sendJson(response, 200, { checklist: pushed, completed })
      return
    }

    // PATCH /api/checklists/:id — edit task DETAILS (title / due date /
    // assignee / board column / covered dates). Authorized like the item endpoints (owner / assignee / editor /
    // client-visible). Owner + the task's own creator apply directly; every
    // other authorized editor's change is ROUTED as a pending edit to the
    // approver. Handled before the DELETE `:id` block below (same matcher).
    const checklistMetaPatchMatch = normalizedPath.match(/^\/api\/checklists\/([^/]+)$/)
    if (checklistMetaPatchMatch && request.method === 'PATCH') {
      const session = await requireSession(request, response)
      if (!session) return
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }

      const checklistId = checklistMetaPatchMatch[1]
      const data = await appDataStore.read()
      const checklist = data.checklists.find((c) => c.id === checklistId)
      if (!checklist) {
        sendJson(response, 404, { error: 'Checklist not found' })
        return
      }

      // Authorization mirrors the item endpoints: owner / assignee / editor.
      // Sharing the client is READ scope only — see checklist-write-permission.
      const metaDenial = checklistWriteDenial({
        user: session.user,
        checklist,
        visibleClientIds: visibleClientIdSet(session, data),
        error: 'You do not have permission to edit this task',
      })
      if (metaDenial) {
        sendJson(response, metaDenial.status, { error: metaDenial.error })
        return
      }

      const payload = await readJsonBody(request)
      const proposed = {}
      const prev = {}
      if ('title' in payload && typeof payload.title === 'string') {
        const trimmed = payload.title.trim()
        if (!trimmed) {
          sendJson(response, 400, { error: 'title cannot be blank' })
          return
        }
        proposed.title = trimmed
        prev.title = checklist.title
      }
      if ('dueDate' in payload) {
        proposed.dueDate = payload.dueDate === null ? '' : String(payload.dueDate ?? '')
        prev.dueDate = checklist.dueDate
      }
      if ('assigneeId' in payload) {
        const incoming = payload.assigneeId === null ? '' : String(payload.assigneeId ?? '')
        if (incoming && !data.employees.some((e) => e.id === incoming)) {
          sendJson(response, 400, { error: 'Invalid assigneeId' })
          return
        }
        proposed.assigneeId = incoming
        prev.assigneeId = checklist.assigneeId
      }
      // Board column (service category). Empty/null = Uncategorized, which is a
      // valid target (this is how an uncategorized checklist is re-tagged so it
      // moves to the right column). A non-empty id must be a real category.
      if ('categoryId' in payload) {
        const incoming =
          payload.categoryId === null || payload.categoryId === ''
            ? null
            : String(payload.categoryId)
        if (incoming) {
          const categories = await appDataStore.listServiceCategories()
          if (!categories.some((c) => c.id === incoming)) {
            sendJson(response, 400, { error: 'Invalid categoryId' })
            return
          }
        }
        proposed.categoryId = incoming
        prev.categoryId = checklist.categoryId ?? null
      }
      // Covered dates, set by hand on this checklist (featreq-6678d532: "there
      // is not a way for us to update once it becomes active"). `{ start, end }`
      // sets them; `null` hands them back to the recipe. `undefined` = not asked.
      // Whoever may edit the task may edit its covered dates - it is a label.
      let coveredDates
      if ('coveredDates' in payload) {
        if (payload.coveredDates === null) {
          coveredDates = null
        } else {
          const start = String(payload.coveredDates?.start ?? '')
          const end = String(payload.coveredDates?.end ?? '')
          if (!periodLabelFromDates(start, end)) {
            sendJson(response, 400, {
              error: 'Pick both covered dates, with the first on or before the second.',
            })
            return
          }
          coveredDates = { start, end }
        }
      }
      if (Object.keys(proposed).length === 0 && coveredDates === undefined) {
        sendJson(response, 400, { error: 'No editable fields provided' })
        return
      }

      // Edits apply directly for anyone authorized to edit this task — only
      // DELETES route to the owner for approval. (The permission gate above
      // still decides who may edit at all.)
      let updated = checklist
      if (Object.keys(proposed).length > 0) {
        updated = await appDataStore.updateChecklistMeta(checklistId, proposed)
        if (!updated) {
          sendJson(response, 404, { error: 'Checklist not found' })
          return
        }
      }
      // A non-owner assignee change should keep client visibility coherent.
      if (proposed.assigneeId) {
        await appDataStore.grantClientVisibility(updated.clientId, proposed.assigneeId)
      }
      // The covered dates belong to the CASE, so every step of it changes with
      // this one. The answer names those steps by id and label only: the page
      // applies them to the steps it already holds, and nothing about a step
      // this person cannot see travels here beyond the label they just set.
      let caseLabels = null
      if (coveredDates !== undefined) {
        const relabeled = await appDataStore.setCasePeriodLabel(checklistId, coveredDates)
        if (!relabeled) {
          sendJson(response, 404, { error: 'Checklist not found' })
          return
        }
        updated = relabeled.checklist
        caseLabels = relabeled.caseChecklists.map((entry) => ({
          id: entry.id,
          periodLabel: entry.periodLabel ?? null,
          periodLabelManual: entry.periodLabelManual === true,
        }))
      }
      await appDataStore.recordActivity(session.user.id, 'checklist_edited', updated.title)
      sendJson(response, 200, caseLabels ? { checklist: updated, caseLabels } : { checklist: updated })
      return
    }

    // DELETE /api/checklists/:id — soft delete (move to bin) for owners, or a
    // deletion REQUEST for an authorized non-owner. The matcher's trailing `$`
    // keeps it from poaching the more-specific /items/... routes below; those
    // still resolve to their own handlers.
    const checklistDeleteMatch = normalizedPath.match(/^\/api\/checklists\/([^/]+)$/)
    if (checklistDeleteMatch) {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }

      if (request.method !== 'DELETE') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }

      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }

      const checklistId = checklistDeleteMatch[1]
      // Capture the title for the activity log before the row is gone.
      const existing = await appDataStore.read()
      const target = existing.checklists.find((entry) => entry.id === checklistId)
      if (!target) {
        sendJson(response, 404, { error: 'Checklist not found' })
        return
      }

      // Non-owner path: only a user who can EDIT the checklist (its client is
      // in their visible set AND they're the assignee or an editor) may request
      // deletion. Mirror the PATCH-item authorization. Everyone else → 403.
      if (session.user.role !== 'owner') {
        const visible = visibleClientIdSet(session, existing)
        const editorIds = Array.isArray(target.editorIds) ? target.editorIds : []
        const canRequest =
          visible.has(target.clientId) &&
          (target.assigneeId === session.user.id || editorIds.includes(session.user.id))
        if (!canRequest) {
          sendJson(response, 403, { error: 'You can only request deletion of your assigned checklists' })
          return
        }

        const requested = await appDataStore.requestChecklistDeletion(checklistId, session.user.id)
        if (!requested) {
          sendJson(response, 404, { error: 'Checklist not found' })
          return
        }

        await appDataStore.recordActivity(
          session.user.id,
          'checklist_deletion_requested',
          target.title,
        )

        // Notify every owner that a deletion was requested.
        try {
          const requesterName =
            (existing.employees ?? []).find((e) => e.id === session.user.id)?.name ??
            session.user.name ??
            'A team member'
          const members = await appDataStore.getTeamMembers()
          const owners = members.filter((member) => member.role === 'owner')
          for (const owner of owners) {
            await notify(appDataStore, owner.id, 'checklist_deletion_requested', {
              checklistId,
              message: `${requesterName} requested deletion of "${target.title}".`,
              link: '/checklists',
              appPublicUrl: getPublicAppUrl(request),
            })
          }
        } catch (err) {
          console.error('[notify] checklist_deletion_requested dispatch failed:', err?.message || err)
        }

        sendJson(response, 200, requested)
        return
      }

      // Owner path: immediate soft-delete to the bin (existing behavior).
      const removed = await appDataStore.deleteChecklist(checklistId)
      if (!removed) {
        // Raced with another deleter — same UX as 404 from the client's view.
        sendJson(response, 404, { error: 'Checklist not found' })
        return
      }

      // A pending note stamped onto this checklist is waiting again now (the
      // store clears a stale stamp lazily); re-run the attach pass for the client
      // so the client page shows it right away, or moves it to the next one.
      try {
        await appDataStore.attachPendingClientNotes({ clientId: target.clientId })
      } catch (error) {
        console.error('[checklist-delete] pending-notes attach pass failed:', error)
      }
      await appDataStore.recordActivity(session.user.id, 'checklist_deleted', target.title)
      sendJson(response, 200, { ok: true, removed: checklistId })
      return
    }

    // POST /api/checklists/:id/open-next-stage — Open next step now
    // (featreq-8b54d117): "when a task under a step gets a delayed [waiting] but
    // all other steps checked off, a button to open next step populates to push
    // the next step while waiting." Starts the case's next stage while this one's
    // remaining work is all waiting; this stage stays open until its waits clear.
    // It also revives a finished stage whose next step never opened
    // (featreq-ed73d181). Not Push (that moves a task to a new date). The store decides and refuses
    // (NextStageRefusedError); this route checks who may ask and words the answer.
    const checklistOpenNextStageMatch = normalizedPath.match(/^\/api\/checklists\/([^/]+)\/open-next-stage$/)
    if (checklistOpenNextStageMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      // The global guard already refuses writes in preview; said again here so
      // this route can never run as the real owner under someone else's view.
      if (request.headers['x-preview-mode'] === '1' || request.headers['x-preview-as']) {
        sendJson(response, 403, { error: 'Preview mode is read-only' })
        return
      }

      const checklistId = decodeURIComponent(checklistOpenNextStageMatch[1])
      const data = await appDataStore.read()
      const checklist = (data.checklists ?? []).find((entry) => entry.id === checklistId)
      if (!checklist || checklist.deletedAt || checklistOutOfScope(checklist, visibleClientIdSet(session, data))) {
        sendJson(response, 404, { error: 'Checklist not found' })
        return
      }
      if (!(session.user.role === 'owner' || checklist.assigneeId === session.user.id)) {
        sendJson(response, 403, {
          error: 'Only the owner or the person this step is assigned to can open the next step.',
        })
        return
      }

      const stageIndex = typeof checklist.stageIndex === 'number' ? checklist.stageIndex : 0
      const template = (data.checklistTemplates ?? []).find((entry) => entry.id === checklist.templateId)
      // featreq-ed73d181: the store also revives a FINISHED stage whose next step
      // never opened; the Activity row says which kind of open this was.
      const revived = stageFinished(checklist)
      let result
      try {
        result = await appDataStore.openNextStageEarly(checklistId, session.user.id)
      } catch (error) {
        if (error instanceof NextStageRefusedError) {
          sendJson(response, 409, {
            error: 'next_stage_refused',
            reason: error.reason,
            message: error.sentence || nextStageRefusalMessage(error.reason, {
              stageIndex,
              nextStageName: template?.stages?.[stageIndex + 1]?.name ?? '',
              anyWaiting: stageHasOpenWait(checklist),
            }),
          })
          return
        }
        throw error
      }

      const { checklist: from, spawned } = result
      const fromIdx = stageIndex + 1
      const caseId = from.caseId || from.id
      // Skip a step (featreq-7e1827e0): a skipped step whose next step had not
      // opened; the store opened it with the skip's notice.
      const afterSkip = result.afterSkip === true
      const skipClientName = (data.clients ?? []).find((entry) => entry.id === from.clientId)?.name ?? ''
      // ...or that next step turned out to be open already (this page was out of
      // date): it now carries the notice, so its person is told - nothing opened.
      if (afterSkip && !spawned && result.existing) {
        const existing = result.existing
        const notice = existing.skipNotice ?? {}
        if (
          // Only when this press actually stamped it: a second press tells nobody again.
          result.stamped === true &&
          existing.assigneeId &&
          existing.assigneeId !== session.user.id &&
          existing.assigneeId !== notice.skippedBy
        ) {
          await notify(appDataStore, existing.assigneeId, 'checklist_step_skipped', {
            checklistId: existing.id,
            caseId,
            stageIndex: existing.stageIndex,
            stageCount: existing.stageCount,
            message: stepSkippedMessage({
              skipperName: notice.skippedByName || 'A team member',
              stageIndex,
              stageCount: existing.stageCount ?? from.stageCount ?? stageIndex + 2,
              stageName: notice.stageName,
              clientName: skipClientName,
              recipeTitle: template?.title || from.title,
              reasonCategory: notice.reasonCategory,
              note: notice.note,
              alreadyOpen: true,
            }),
            link: `/checklists?focus=${existing.id}`,
            appPublicUrl: getPublicAppUrl(request),
          })
        }
        sendJson(response, 200, { checklist: from, spawned: existing, alreadyOpen: true })
        return
      }
      await appDataStore.recordActivity(
        session.user.id,
        'case_advanced_early',
        `${from.title} · case ${caseId} · stage ${fromIdx} -> stage ${fromIdx + 1} (${afterSkip ? 'opened after the step was skipped' : revived ? 'opened after the step was finished' : 'opened while waiting'})`,
      )
      const nextAssigneeId = spawned?.assigneeId
      if (afterSkip && spawned?.skipNotice) {
        // Told as a step skip tells them: who skipped and why, one notice - but
        // never to the person who did the skipping, or who pressed the button.
        const notice = spawned.skipNotice
        if (nextAssigneeId && nextAssigneeId !== session.user.id && nextAssigneeId !== notice.skippedBy) {
          await notify(appDataStore, nextAssigneeId, 'checklist_step_skipped', {
            checklistId: spawned.id,
            caseId,
            stageIndex: spawned.stageIndex,
            stageCount: spawned.stageCount,
            message: stepSkippedMessage({
              skipperName: notice.skippedByName || 'A team member',
              stageIndex,
              stageCount: spawned.stageCount ?? from.stageCount ?? stageIndex + 2,
              stageName: notice.stageName,
              clientName: skipClientName,
              recipeTitle: template?.title || from.title,
              reasonCategory: notice.reasonCategory,
              note: notice.note,
            }),
            link: `/checklists?focus=${spawned.id}`,
            appPublicUrl: getPublicAppUrl(request),
          })
        }
        sendJson(response, 200, { checklist: from, spawned })
        return
      }
      // The next stage's assignee is told exactly as a finished stage tells them.
      if (nextAssigneeId && nextAssigneeId !== session.user.id) {
        await notify(appDataStore, nextAssigneeId, 'task_assigned', {
          checklistId: spawned.id,
          caseId,
          stageIndex: spawned.stageIndex,
          stageCount: spawned.stageCount,
          message: `New task: ${spawned.title} (Stage ${(spawned.stageIndex ?? 0) + 1} of ${spawned.stageCount ?? 1})`,
          link: `/checklists?focus=${spawned.id}`,
          appPublicUrl: getPublicAppUrl(request),
        })
      }
      sendJson(response, 200, { checklist: from, spawned })
      return
    }

    const checklistToggleMatch = normalizedPath.match(/^\/api\/checklists\/([^/]+)\/items\/([^/]+)\/toggle$/)
    if (checklistToggleMatch) {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }

      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }

      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }

      const checklistId = checklistToggleMatch[1]
      const itemId = checklistToggleMatch[2]
      const data = await appDataStore.read()
      const checklist = data.checklists.find((entry) => entry.id === checklistId)

      if (!checklist) {
        sendJson(response, 404, { error: 'Checklist not found' })
        return
      }

      // L3 — a client outside your visible set is a checklist that does not
      // exist. Runs BEFORE the responsible-person check below so the refusal
      // says nothing about who the step belongs to.
      if (checklistOutOfScope(checklist, visibleClientIdSet(session, data))) {
        sendJson(response, 404, { error: 'Checklist not found' })
        return
      }

      const targetItem = checklist.items.find((item) => item.id === itemId)
      if (!targetItem) {
        sendJson(response, 404, { error: 'Checklist item not found' })
        return
      }

      // Completing work is PERSONAL: only the person a step is assigned to may
      // check it off — its own assignee when set, otherwise the checklist's
      // assignee — plus the owner as an override. Being assigned to the client
      // is enough to see and edit the checklist, but NOT to tick off someone
      // else's task (sub-steps inherit their parent item's responsible person).
      const responsibleId =
        (typeof targetItem.assigneeId === 'string' && targetItem.assigneeId) ||
        checklist.assigneeId ||
        ''
      const canEdit =
        session.user.role === 'owner' || (!!responsibleId && responsibleId === session.user.id)

      if (!canEdit) {
        sendJson(response, 403, {
          error: 'Only the person this step is assigned to can check it off.',
        })
        return
      }

      // Optional `subItemId` / `subSubItemId`: when present, toggle that
      // sub-item or sub-sub-item and let the store recompute the parent
      // roll-ups. Nested items inherit the parent item's permission context
      // (checked above), so no extra auth is needed.
      let toggleSubItemId
      let toggleSubSubItemId
      try {
        const body = await readJsonBody(request)
        if (body && typeof body.subItemId === 'string' && body.subItemId.trim()) {
          toggleSubItemId = body.subItemId.trim()
        }
        if (body && typeof body.subSubItemId === 'string' && body.subSubItemId.trim()) {
          toggleSubSubItemId = body.subSubItemId.trim()
        }
      } catch {
        // No body — plain item toggle.
      }
      let targetSub
      let targetSubSub
      if (toggleSubItemId) {
        targetSub = Array.isArray(targetItem.subItems)
          ? targetItem.subItems.find((sub) => sub.id === toggleSubItemId)
          : undefined
        if (!targetSub) {
          sendJson(response, 404, { error: 'Sub-item not found' })
          return
        }
      }
      if (toggleSubSubItemId) {
        // A sub-sub-item can only be toggled within a known sub-item.
        if (!toggleSubItemId) {
          sendJson(response, 400, { error: 'subItemId is required to toggle a sub-sub-item' })
          return
        }
        targetSubSub = Array.isArray(targetSub?.subItems)
          ? targetSub.subItems.find((subSub) => subSub.id === toggleSubSubItemId)
          : undefined
        if (!targetSubSub) {
          sendJson(response, 404, { error: 'Sub-sub-item not found' })
          return
        }
      }

      // A waiting step cannot be checked off (featreq-cdab1605). One rule, decided
      // by SIMULATION: the store runs its own toggle (`applyItemToggle`,
      // lib/checklist-step-ops.js) on this step and refuses - a
      // `StepIsWaitingError`, nothing written - when a waiting, not-yet-done node
      // (the target, anything its tick cascades onto, or a parent its tick rolls
      // up) would come out done. The decision is the STORE's, made against the row
      // it is about to write, so a wait someone added a moment ago cannot be ticked
      // through; the copy of the checklist read above can be that old. The UI
      // disables the same checkboxes with the same helper. Un-checking is never
      // blocked: nothing becomes done.
      //
      // The OWNER is the one exception (featreq-8a01fe08): she is usually the
      // person being waited on, so her tick goes through and the store closes the
      // wait it finishes, in the same write (`closeWaitsBy`). Staff are refused
      // exactly as before. Preview-as is read-only in the page and never reaches
      // here.
      let toggleResult
      try {
        toggleResult = await appDataStore.toggleChecklistItem(
          checklistId,
          itemId,
          toggleSubItemId,
          toggleSubSubItemId,
          session.user.role === 'owner' ? { closeWaitsBy: session.user.id } : undefined,
        )
      } catch (error) {
        if (error instanceof StepIsWaitingError) {
          sendJson(response, error.refusal.status, {
            error: error.refusal.error,
            message: error.refusal.message,
          })
          return
        }
        throw error
      }
      if (!toggleResult || !toggleResult.checklist) {
        sendJson(response, 404, { error: 'Checklist item not found' })
        return
      }

      const updatedChecklist = toggleResult.checklist
      const toggledItem = updatedChecklist.items.find((entry) => entry.id === itemId)
      const action = toggledItem?.done ? 'checklist_item_checked' : 'checklist_item_unchecked'
      await appDataStore.recordActivity(
        session.user.id,
        action,
        `${updatedChecklist.title}: ${toggledItem?.label ?? ''}`.trim(),
      )
      // One `waiting_on_verified` per wait this tick closed, worded like the
      // verify route's own entry.
      for (const closed of toggleResult.closedWaits ?? []) {
        await appDataStore.recordActivity(
          session.user.id,
          'waiting_on_verified',
          `${updatedChecklist.title}: ${closed.label}`,
        )
      }

      // Stage advance hardening (Bright Tower 2026-10-01, XAct 2026-10-05): the
      // tick above is saved and recorded even when the next stage could not be
      // created. A spawn that threw is `spawnError` (the page is told, and a
      // second tick retries); an all-done stage that should have advanced but
      // had nothing to advance to is `spawnReason`. Both leave an Activity row.
      const stageAdvanceFailed = toggleResult.spawnError || null
      // `later_stage_exists` / `date_taken` (featreq-ed73d181, Saylor Grace
      // 2026-10-16): the case already moved past this step, or another case of
      // the recipe holds it on that date - visible, named, never a failure.
      const SHOULD_HAVE_ADVANCED = ['no_template', 'template_not_found', 'no_stages', 'next_stage_empty', 'later_stage_exists', 'date_taken']
      if (stageAdvanceFailed || SHOULD_HAVE_ADVANCED.includes(toggleResult.spawnReason)) {
        const fromIdx = (updatedChecklist.stageIndex ?? 0) + 1
        const caseId = updatedChecklist.caseId || updatedChecklist.id
        const where = `${updatedChecklist.title} · case ${caseId} · stage ${fromIdx} -> stage ${fromIdx + 1}`
        if (stageAdvanceFailed) {
          await appDataStore.recordActivity(
            session.user.id,
            'case_advance_failed',
            `${where}: ${stageAdvanceFailed}`,
          )
        } else {
          await appDataStore.recordActivity(
            session.user.id,
            'case_advance_skipped',
            `${where}: ${toggleResult.spawnReason}${toggleResult.spawnHeldBy ? ` (held by ${toggleResult.spawnHeldBy})` : ''}`,
          )
        }
      }

      // "Waiting on a task" notifications: if this toggle just COMPLETED the
      // whole checklist, notify the assignee of any step elsewhere that was
      // flagged waiting on it (so they know they're unblocked).
      // A done-only original that a split push left behind (it points forward
      // at the row holding the open work) is a record, not the task the
      // waiters are waiting on - re-checking one of its steps announces nothing.
      const justCompleted =
        updatedChecklist.items.length > 0 &&
        updatedChecklist.items.every((entry) => entry.done) &&
        !updatedChecklist.pushedToChecklistId
      // This tick finished its stage without spawning one: the case_completed
      // check below reads every stage of the case.
      const finishedStageWithoutSpawn =
        !toggleResult.spawned &&
        toggledItem?.done &&
        updatedChecklist.items.every((item) => item.done) &&
        typeof updatedChecklist.stageIndex === 'number' &&
        typeof updatedChecklist.stageCount === 'number'
      // ONE workspace read serves the waiting-cleared notices and the case check.
      const allData = justCompleted || finishedStageWithoutSpawn ? await appDataStore.read() : null
      if (justCompleted) {
        const notified = new Set()
        for (const other of allData.checklists ?? []) {
          if (other.id === updatedChecklist.id || other.deletedAt) continue
          const fallbackAssignee = other.assigneeId
          const waiters = []
          for (const item of other.items ?? []) {
            if (item.waiting && !item.done && item.waitingForChecklistId === updatedChecklist.id) {
              waiters.push({ label: item.label, assigneeId: item.assigneeId || fallbackAssignee })
            }
            for (const sub of item.subItems ?? []) {
              if (
                sub.waiting &&
                !sub.done &&
                sub.waitingForChecklistId === updatedChecklist.id
              ) {
                waiters.push({
                  label: `${item.label} › ${sub.title}`,
                  assigneeId: item.assigneeId || fallbackAssignee,
                })
              }
            }
          }
          for (const waiter of waiters) {
            if (!waiter.assigneeId || waiter.assigneeId === session.user.id) continue
            const key = `${waiter.assigneeId}:${other.id}:${waiter.label}`
            if (notified.has(key)) continue
            notified.add(key)
            await notify(appDataStore, waiter.assigneeId, 'waiting_cleared', {
              checklistId: other.id,
              message: `Ready to continue: “${waiter.label}” was waiting on “${updatedChecklist.title}”, now done.`,
              link: `/checklists?focus=${other.id}`,
              appPublicUrl: getPublicAppUrl(request),
            })
          }
        }
      }

      // Phase 3 stage progression activity logging.
      if (toggleResult.spawned) {
        const fromIdx = (updatedChecklist.stageIndex ?? 0) + 1
        const toIdx = fromIdx + 1
        const caseId = updatedChecklist.caseId || updatedChecklist.id
        await appDataStore.recordActivity(
          session.user.id,
          'case_advanced',
          `${updatedChecklist.title} · case ${caseId} · stage ${fromIdx} -> stage ${toIdx}`,
        )

        // Phase 5: notify the next stage's primary assignee (skip self).
        // v1: primary assignee only — viewerIds intentionally not notified to
        // avoid noise; revisit if owners ask for stage-watcher notifications.
        const spawned = toggleResult.spawned
        const nextAssigneeId = spawned?.assigneeId
        if (nextAssigneeId && nextAssigneeId !== session.user.id) {
          await notify(appDataStore, nextAssigneeId, 'task_assigned', {
            checklistId: spawned.id,
            caseId,
            stageIndex: spawned.stageIndex,
            stageCount: spawned.stageCount,
            message: `New task: ${spawned.title} (Stage ${(spawned.stageIndex ?? 0) + 1} of ${spawned.stageCount ?? 1})`,
            link: `/checklists?focus=${spawned.id}`,
            appPublicUrl: getPublicAppUrl(request),
          })
        }
      } else if (
        finishedStageWithoutSpawn &&
        (updatedChecklist.stageIndex + 1 >= updatedChecklist.stageCount ||
          toggleResult.spawnReason === 'already_spawned') &&
        caseAllDone(allData, updatedChecklist.caseId || updatedChecklist.id) &&
        !(await appDataStore.hasCaseCompletedActivity(updatedChecklist.caseId || updatedChecklist.id))
      ) {
        // The case is complete only when EVERY stage of it is (caseAllDone): with
        // Open next step now (featreq-8b54d117) the last stage can finish while
        // an earlier one is still waiting - then nothing is said - and it is the
        // earlier stage's finishing tick (already_spawned, no spawn) that ends it.
        // Said once per case: an untick/retick of a finished case (any stage)
        // finds the earlier case_completed row and stays quiet (best effort - the
        // activity log keeps each person's last 200 rows).
        const caseId = updatedChecklist.caseId || updatedChecklist.id
        await appDataStore.recordActivity(
          session.user.id,
          'case_completed',
          `${updatedChecklist.title} · case ${caseId}`,
        )

        // Phase 5: notify the case opener (template's stage-1 assignee).
        // Skip if they're the one who just completed it.
        try {
          const data = allData
          const template = (data.checklistTemplates ?? []).find(
            (t) => t.id === updatedChecklist.templateId,
          )
          const openerId = template?.stages?.[0]?.assigneeId || template?.assigneeId
          if (openerId && openerId !== session.user.id) {
            await notify(appDataStore, openerId, 'case_completed', {
              checklistId: updatedChecklist.id,
              caseId,
              message: `Workflow completed: ${updatedChecklist.title}`,
              link: `/cases/${caseId}`,
              appPublicUrl: getPublicAppUrl(request),
            })
          }
        } catch (err) {
          console.error('[notify] case_completed dispatch failed:', err?.message || err)
        }
      }

      sendJson(response, 200, stageAdvanceFailed ? { ...updatedChecklist, stageAdvanceFailed } : updatedChecklist)
      return
    }

    // POST   /api/checklists/:id/items/:itemId/sub-items/:subItemId/sub-items                — add a sub-sub-item
    // DELETE /api/checklists/:id/items/:itemId/sub-items/:subItemId/sub-items/:subSubItemId  — remove a sub-sub-item
    // Sub-sub-items inherit the parent item's permission context (owner /
    // primary assignee / editor / per-item assignee), exactly like sub-items.
    // Matched BEFORE the sub-item route below since this is the deeper path.
    const checklistSubSubItemMatch = normalizedPath.match(
      /^\/api\/checklists\/([^/]+)\/items\/([^/]+)\/sub-items\/([^/]+)\/sub-items(?:\/([^/]+))?$/,
    )
    if (checklistSubSubItemMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }

      const checklistId = checklistSubSubItemMatch[1]
      const itemId = checklistSubSubItemMatch[2]
      const subItemId = checklistSubSubItemMatch[3]
      const subSubItemId = checklistSubSubItemMatch[4] // undefined for the collection route

      const data = await appDataStore.read()
      const checklist = data.checklists.find((entry) => entry.id === checklistId)
      if (!checklist) {
        sendJson(response, 404, { error: 'Checklist not found' })
        return
      }
      const targetItem = checklist.items.find((item) => item.id === itemId)
      if (!targetItem) {
        sendJson(response, 404, { error: 'Checklist item not found' })
        return
      }
      const targetSub = Array.isArray(targetItem.subItems)
        ? targetItem.subItems.find((sub) => sub.id === subItemId)
        : undefined
      if (!targetSub) {
        sendJson(response, 404, { error: 'Sub-item not found' })
        return
      }

      const visibleClientIds = visibleClientIdSet(session, data)
      // L3 — 404, not 403, for a client outside the visible set. The denial
      // below would refuse this anyway (visibility is an AND inside it); this
      // only stops the 403 from confirming the id is real.
      if (checklistOutOfScope(checklist, visibleClientIds)) {
        sendJson(response, 404, { error: 'Checklist not found' })
        return
      }

      // Owner / the task's assignee / an editor / the step's own assignee.
      // Sharing the client is NOT enough — that's read scope.
      const nestedDenial = checklistWriteDenial({
        user: session.user,
        checklist,
        item: targetItem,
        visibleClientIds,
        error: 'You can only update your assigned checklists',
      })
      if (nestedDenial) {
        sendJson(response, nestedDenial.status, { error: nestedDenial.error })
        return
      }

      // --- POST: add a sub-sub-item ---
      if (!subSubItemId && request.method === 'POST') {
        const payload = await readJsonBody(request)
        const title = typeof payload?.title === 'string' ? payload.title.trim() : ''
        if (!title) {
          sendJson(response, 400, { error: 'Sub-sub-item title is required' })
          return
        }
        const updated = await appDataStore.addChecklistSubSubItem(
          checklistId,
          itemId,
          subItemId,
          title,
        )
        if (!updated) {
          sendJson(response, 404, { error: 'Sub-item not found' })
          return
        }
        await appDataStore.recordActivity(
          session.user.id,
          'checklist_item_edited',
          `${checklist.title}: ${targetItem.label}`,
        )
        sendJson(response, 200, updated)
        return
      }

      // --- DELETE: remove a sub-sub-item ---
      // Owner deletes immediately; an authorized non-owner files a deletion
      // REQUEST (nothing removed until an owner approves).
      if (subSubItemId && request.method === 'DELETE') {
        const targetSubSub = Array.isArray(targetSub?.subItems)
          ? targetSub.subItems.find((s) => s.id === subSubItemId)
          : undefined
        if (!targetSubSub) {
          sendJson(response, 404, { error: 'Sub-sub-item not found' })
          return
        }

        // A sub-sub-step with an open wait on it cannot be deleted, by anyone,
        // and no request is filed for it (see the sub-step DELETE above).
        const openWaitRefusal = removalOpenWaitRefusal(targetItem, subItemId, subSubItemId)
        if (openWaitRefusal) {
          sendJson(response, openWaitRefusal.status, {
            error: openWaitRefusal.error,
            message: openWaitRefusal.message,
          })
          return
        }

        // Removing the last open sub-sub-step would roll a waiting sub-step (or
        // step) up to done; the simulation says so before anything is filed or
        // removed.
        if (removalWouldCompleteWaitingStep(targetItem, subItemId, subSubItemId)) {
          sendJson(response, 409, {
            error: 'STEP_IS_WAITING',
            message: REMOVAL_WOULD_COMPLETE_WAITING_STEP,
          })
          return
        }

        if (session.user.role !== 'owner') {
          const filed = await fileItemDeletionRequest(request, session, data, checklist, {
            itemId,
            subItemId,
            subSubItemId,
            label: targetSubSub.title ?? '',
          })
          if (answerRefusedFiling(response, filed)) return
          if (!filed) {
            sendJson(response, 404, { error: 'Sub-sub-item not found' })
            return
          }
          sendJson(response, 200, { request: filed, checklist })
          return
        }

        let updated
        try {
          updated = await appDataStore.removeChecklistSubSubItem(
            checklistId,
            itemId,
            subItemId,
            subSubItemId,
          )
        } catch (error) {
          const refusalBody = removalRefusalBody(error)
          if (!refusalBody) throw error
          sendJson(response, 409, refusalBody)
          return
        }
        if (!updated) {
          sendJson(response, 404, { error: 'Sub-sub-item not found' })
          return
        }
        await appDataStore.recordActivity(
          session.user.id,
          'checklist_item_edited',
          `${checklist.title}: ${targetItem.label}`,
        )
        sendJson(response, 200, updated)
        return
      }

      sendJson(response, 405, { error: 'Method not allowed' })
      return
    }

    // POST /api/checklists/:id/items/:itemId/sub-items/reorder  { order: [subItemId] }
    // — put a step's sub-steps in a new order (owner / assignee / editor / the
    // step's own assignee, like every sub-step write). Matched BEFORE the generic
    // sub-items route below, which would read "reorder" as a sub-item id.
    const checklistSubItemsReorderMatch = normalizedPath.match(
      /^\/api\/checklists\/([^/]+)\/items\/([^/]+)\/sub-items\/reorder$/,
    )
    if (checklistSubItemsReorderMatch) {
      const session = await requireSession(request, response)
      if (!session) return

      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      // A write: refuse a cross-site request before the body is even read.
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }

      const checklistId = checklistSubItemsReorderMatch[1]
      const itemId = checklistSubItemsReorderMatch[2]
      const data = await appDataStore.read()
      const checklist = data.checklists.find((entry) => entry.id === checklistId)
      if (!checklist) {
        sendJson(response, 404, { error: 'Checklist not found' })
        return
      }
      const targetItem = checklist.items.find((item) => item.id === itemId)
      if (!targetItem) {
        sendJson(response, 404, { error: 'Checklist item not found' })
        return
      }

      const visibleClientIds = visibleClientIdSet(session, data)
      if (checklistOutOfScope(checklist, visibleClientIds)) {
        sendJson(response, 404, { error: 'Checklist not found' })
        return
      }

      const reorderSubDenial = checklistWriteDenial({
        user: session.user,
        checklist,
        item: targetItem,
        visibleClientIds,
        error: 'You do not have permission to reorder sub-steps',
      })
      if (reorderSubDenial) {
        sendJson(response, reorderSubDenial.status, { error: reorderSubDenial.error })
        return
      }

      const payload = await readJsonBody(request)
      const order = Array.isArray(payload?.order)
        ? payload.order.filter((id) => typeof id === 'string')
        : []

      const updated = await appDataStore.reorderChecklistSubItems(checklistId, itemId, order)
      if (!updated) {
        sendJson(response, 404, { error: 'Checklist item not found' })
        return
      }

      await appDataStore.recordActivity(
        session.user.id,
        'checklist_items_reordered',
        `${checklist.title}: ${targetItem.label}`,
      )
      sendJson(response, 200, updated)
      return
    }

    // POST   /api/checklists/:id/items/:itemId/sub-items            — add a sub-item
    // DELETE /api/checklists/:id/items/:itemId/sub-items/:subItemId  — remove a sub-item
    // Sub-items inherit the parent item's permission context (owner / primary
    // assignee / editor / per-item assignee), exactly like toggling.
    const checklistSubItemMatch = normalizedPath.match(
      /^\/api\/checklists\/([^/]+)\/items\/([^/]+)\/sub-items(?:\/([^/]+))?$/,
    )
    if (checklistSubItemMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }

      const checklistId = checklistSubItemMatch[1]
      const itemId = checklistSubItemMatch[2]
      const subItemId = checklistSubItemMatch[3] // undefined for the collection route

      const data = await appDataStore.read()
      const checklist = data.checklists.find((entry) => entry.id === checklistId)
      if (!checklist) {
        sendJson(response, 404, { error: 'Checklist not found' })
        return
      }
      const targetItem = checklist.items.find((item) => item.id === itemId)
      if (!targetItem) {
        sendJson(response, 404, { error: 'Checklist item not found' })
        return
      }

      const visibleClientIds = visibleClientIdSet(session, data)
      // L3 — 404, not 403, for a client outside the visible set. The denial
      // below would refuse this anyway (visibility is an AND inside it); this
      // only stops the 403 from confirming the id is real.
      if (checklistOutOfScope(checklist, visibleClientIds)) {
        sendJson(response, 404, { error: 'Checklist not found' })
        return
      }

      // Owner / the task's assignee / an editor / the step's own assignee.
      // Sharing the client is NOT enough — that's read scope.
      const nestedDenial = checklistWriteDenial({
        user: session.user,
        checklist,
        item: targetItem,
        visibleClientIds,
        error: 'You can only update your assigned checklists',
      })
      if (nestedDenial) {
        sendJson(response, nestedDenial.status, { error: nestedDenial.error })
        return
      }

      // --- POST: add a sub-item ---
      if (!subItemId && request.method === 'POST') {
        const payload = await readJsonBody(request)
        const title = typeof payload?.title === 'string' ? payload.title.trim() : ''
        if (!title) {
          sendJson(response, 400, { error: 'Sub-item title is required' })
          return
        }
        const updated = await appDataStore.addChecklistSubItem(checklistId, itemId, title)
        if (!updated) {
          sendJson(response, 404, { error: 'Checklist item not found' })
          return
        }
        await appDataStore.recordActivity(
          session.user.id,
          'checklist_item_edited',
          `${checklist.title}: ${targetItem.label}`,
        )
        sendJson(response, 200, updated)
        return
      }

      // --- DELETE: remove a sub-item ---
      // Owner deletes immediately; an authorized non-owner files a deletion
      // REQUEST (nothing removed until an owner approves).
      if (subItemId && request.method === 'DELETE') {
        const targetSub = Array.isArray(targetItem.subItems)
          ? targetItem.subItems.find((sub) => sub.id === subItemId)
          : undefined
        if (!targetSub) {
          sendJson(response, 404, { error: 'Sub-item not found' })
          return
        }

        // A sub-step with an open wait on it (or on a sub-sub-step beneath it)
        // cannot be deleted, by anyone, and no request is filed for it: the wait
        // record would go with it. The store re-decides on the row as it is now.
        const openWaitRefusal = removalOpenWaitRefusal(targetItem, subItemId)
        if (openWaitRefusal) {
          sendJson(response, openWaitRefusal.status, {
            error: openWaitRefusal.error,
            message: openWaitRefusal.message,
          })
          return
        }

        // Removing the last open sub-step would roll a waiting step up to done;
        // the simulation says so before anything is filed or removed.
        if (removalWouldCompleteWaitingStep(targetItem, subItemId)) {
          sendJson(response, 409, {
            error: 'STEP_IS_WAITING',
            message: REMOVAL_WOULD_COMPLETE_WAITING_STEP,
          })
          return
        }

        if (session.user.role !== 'owner') {
          const filed = await fileItemDeletionRequest(request, session, data, checklist, {
            itemId,
            subItemId,
            subSubItemId: null,
            label: targetSub.title ?? '',
          })
          if (answerRefusedFiling(response, filed)) return
          if (!filed) {
            sendJson(response, 404, { error: 'Sub-item not found' })
            return
          }
          sendJson(response, 200, { request: filed, checklist })
          return
        }

        let updated
        try {
          updated = await appDataStore.removeChecklistSubItem(checklistId, itemId, subItemId)
        } catch (error) {
          const refusalBody = removalRefusalBody(error)
          if (!refusalBody) throw error
          sendJson(response, 409, refusalBody)
          return
        }
        if (!updated) {
          sendJson(response, 404, { error: 'Sub-item not found' })
          return
        }
        await appDataStore.recordActivity(
          session.user.id,
          'checklist_item_edited',
          `${checklist.title}: ${targetItem.label}`,
        )
        sendJson(response, 200, updated)
        return
      }

      // --- PATCH: update a sub-item's "waiting on" flag + note ---
      if (subItemId && request.method === 'PATCH') {
        const payload = await readJsonBody(request)
        const patch = {}
        if ('waiting' in (payload ?? {})) patch.waiting = Boolean(payload.waiting)
        if ('waitingOn' in (payload ?? {})) {
          patch.waitingOn = payload.waitingOn === null ? '' : String(payload.waitingOn ?? '')
        }
        if ('waitingForChecklistId' in (payload ?? {})) {
          patch.waitingForChecklistId =
            payload.waitingForChecklistId === null
              ? ''
              : String(payload.waitingForChecklistId ?? '')
        }
        // A live saved wait freezes this sub-step's note, its task link and its
        // amber flag. The editor stops offering those controls the moment a wait
        // is saved; this is the same rule stated where it can actually be
        // enforced. See lib/waiting-on-state.js.
        const targetSubItem = (targetItem.subItems ?? []).find((sub) => sub.id === subItemId)
        const subLockRefusal = waitingLockRefusal(targetSubItem, patch)
        if (subLockRefusal) {
          sendJson(response, subLockRefusal.status, { error: subLockRefusal.error })
          return
        }
        // Parity with the item route: a link this sub-step could not honestly
        // wait for is refused rather than stored.
        if (patch.waitingForChecklistId !== undefined) {
          const subLinkDenial = waitForTaskLinkDenial({
            checklist,
            pool: [...(data.checklists ?? []), ...(data.recycledChecklists ?? [])],
            taskId: patch.waitingForChecklistId,
            current: targetSubItem?.waitingForChecklistId ?? '',
          })
          if (subLinkDenial) {
            sendJson(response, subLinkDenial.status, { error: subLinkDenial.error })
            return
          }
        }
        const updated = await appDataStore.updateChecklistSubItem(
          checklistId,
          itemId,
          subItemId,
          patch,
        )
        if (!updated) {
          sendJson(response, 404, { error: 'Sub-item not found' })
          return
        }
        await appDataStore.recordActivity(
          session.user.id,
          'checklist_item_edited',
          `${checklist.title}: ${targetItem.label}`,
        )
        sendJson(response, 200, updated)
        return
      }

      sendJson(response, 405, { error: 'Method not allowed' })
      return
    }

    // --- Structured "waiting on a person" blockers ---
    // These routes MUST be matched BEFORE the generic
    // `/api/checklists/:id/items/...` matchers below so they aren't shadowed.

    // POST /api/checklists/:id/waiting-ons/:waitingOnId/(done|cancel|verify|send-back)
    //
    // The hand-off (see lib/waiting-on-state.js):
    //   done      — the blocker reports their part finished. Marks the record
    //               resolved; does NOT delete it, because the record is what
    //               keeps the name of whoever did the check.
    //   verify    — the requester approves and retires the wait. Also keeps it.
    //   send-back — the requester does NOT approve: the wait returns to the
    //               blocker carrying a new note, and the rejected resolution is
    //               kept on `sendBacks[]`. Body: { note }.
    //   question  — the blocker asks the requester something WITHOUT finishing.
    //               No stage moves: the message is appended to `questions[]`,
    //               the requester is notified, and the wait stays theirs.
    //               Body: { note }.
    //   cancel    — REFUSED (with `delete` / `remove`, its reserved synonyms).
    //               It used to delete the row. A saved wait is a shared record
    //               now, so the word stays in the pattern only so an old tab (or
    //               anything hand-rolling the URL) gets the reason back instead
    //               of a bare 404. See WAITING_ON_ACTION_ROUTE.
    const waitingOnActionMatch = normalizedPath.match(WAITING_ON_ACTION_ROUTE)
    if (waitingOnActionMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }

      const checklistId = waitingOnActionMatch[1]
      const waitingOnId = decodeURIComponent(waitingOnActionMatch[2])
      const action = waitingOnActionMatch[3]

      // Nobody removes a saved wait — not the person who asked, not the person
      // being waited on, not an owner. Answered before the record is even looked
      // up, because the answer does not depend on the record or the caller.
      const removalRefusal = waitingOnActionRefusal(action)
      if (removalRefusal) {
        sendJson(response, removalRefusal.status, { error: removalRefusal.error })
        return
      }

      const existing = await appDataStore.getWaitingOn(checklistId, waitingOnId)
      if (!existing) {
        sendJson(response, 404, { error: 'Waiting-on request not found' })
        return
      }
      const entry = existing.entry
      const isOwner = session.user.role === 'owner'

      const permissionArgs = {
        entry,
        userId: session.user.id,
        isOwner,
        assigneeId: existing.assigneeId ?? null,
      }
      // A client wait has no second party to hand back to, so its Done goes
      // straight through both stages in one click.
      const clientWait = isClientWait(entry)
      /** Set by the send-back branch below; the note that rides back to the blocker. */
      let sendBackNote = ''
      /** Set by the question branch below; the message that rides back to the requester. */
      let questionNote = ''

      if (action === 'question') {
        // Her new button on the Delayed page: B asks A something without
        // finishing. Same people and same stage as Done, because it is the same
        // move seen from the other side — see canAskWaitingOnQuestion.
        if (!canAskWaitingOnQuestion(permissionArgs)) {
          sendJson(response, waitingOnStage(entry) === 'waiting' ? 403 : 409, {
            error: clientWait
              ? // No login on the far end, and the person holding it would be
                // asking themselves.
                CLIENT_WAIT_NOBODY_TO_ASK
              : waitingOnStage(entry) === 'waiting'
                ? 'Only the person being waited on can send a question back'
                : WAIT_NOTHING_TO_ASK,
          })
          return
        }
        // A blank message is the whole point of the button, so it is required
        // exactly the way a send-back note is. Capped at the same length: these
        // are appended forever and ride inside the step's JSONB, so an
        // unbounded one bloats every read of the checklist it sits on.
        questionNote = String((await readJsonBody(request))?.note ?? '')
          .trim()
          .slice(0, WAIT_MESSAGE_MAX_CHARS)
        if (!questionNote) {
          sendJson(response, 400, { error: 'Say what you need to know before sending it' })
          return
        }
      } else if (action === 'done') {
        if (!canMarkWaitingOnDone(permissionArgs)) {
          sendJson(response, waitingOnStage(entry) === 'waiting' ? 403 : 409, {
            error:
              waitingOnStage(entry) === 'waiting'
                ? clientWait
                  ? 'Only the person who flagged this (or the step owner) can clear a client wait'
                  : 'Only the person being waited on can mark this done'
                : WAIT_ALREADY_MARKED_DONE,
          })
          return
        }
      } else if (action === 'verify') {
        if (!canVerifyWaitingOn(permissionArgs)) {
          sendJson(response, waitingOnStage(entry) === 'resolved' ? 403 : 409, {
            error:
              waitingOnStage(entry) === 'waiting'
                ? // You cannot confirm work the other person has not reported
                  // finished — and there is no longer a way out at this stage
                  // either, so the answer is to wait for their Done.
                  WAIT_NOT_DONE_YET_TO_APPROVE
                : waitingOnStage(entry) === 'verified'
                  ? WAIT_ALREADY_CLOSED
                  : 'You cannot confirm this waiting-on request',
          })
          return
        }
      } else {
        // Send back. Same people, same stage as verify — approving and
        // rejecting are the two doors out of one room, and after the refusal
        // above they are the only two.
        if (!canSendBackWaitingOn(permissionArgs)) {
          sendJson(response, waitingOnStage(entry) === 'resolved' ? 403 : 409, {
            error: clientWait
              ? // Nobody to send it back TO.
                CLIENT_WAIT_CANNOT_BE_SENT_BACK
              : waitingOnStage(entry) === 'waiting'
                ? WAIT_NOT_DONE_YET_TO_SEND_BACK
                : waitingOnStage(entry) === 'verified'
                  ? WAIT_ALREADY_CLOSED
                  : 'You cannot send this waiting-on request back',
          })
          return
        }
        // Her words: "send back with another note". A bare rejection tells the
        // blocker nothing, so the note is the payload, not a decoration.
        sendBackNote = String((await readJsonBody(request))?.note ?? '')
          .trim()
          .slice(0, WAIT_MESSAGE_MAX_CHARS)
        if (!sendBackNote) {
          sendJson(response, 400, { error: 'Say what still needs doing before sending it back' })
          return
        }
      }

      // The stage the checks above used was read BEFORE this call. The store asks
      // the same question again on the wait as it is NOW (the locked row / the
      // queue slot): when another action moved it in between - Approve in one
      // tab, Send back in another - it throws, writes nothing, and the answer is
      // the sentence the early check gives for that stage. Nothing below (the
      // notifications, the activity log) is reached.
      let resolved
      try {
        resolved =
          action === 'done'
            ? await appDataStore.markWaitingOnDone(checklistId, waitingOnId, {
                userId: session.user.id,
                alsoVerify: clientWait,
              })
            : action === 'verify'
              ? await appDataStore.markWaitingOnVerified(checklistId, waitingOnId, {
                  userId: session.user.id,
                })
              : action === 'question'
                ? // Appends a message and nothing else — the wait does not move.
                  await appDataStore.addWaitingOnQuestion(checklistId, waitingOnId, {
                    userId: session.user.id,
                    note: questionNote,
                  })
                : await appDataStore.markWaitingOnSentBack(checklistId, waitingOnId, {
                    userId: session.user.id,
                    note: sendBackNote,
                  })
      } catch (error) {
        if (error instanceof WaitRefusedError) {
          sendJson(response, error.refusal.status, { error: error.refusal.error })
          return
        }
        throw error
      }
      if (!resolved) {
        sendJson(response, 404, { error: 'Waiting-on request not found' })
        return
      }

      const data = await appDataStore.read()
      const checklist = data.checklists.find((c) => c.id === checklistId)
      const checklistTitle = checklist?.title ?? 'a task'
      const employees = data.employees ?? []
      const nameOf = (id) => employees.find((e) => e.id === id)?.name ?? 'A team member'

      try {
        if (action === 'done') {
          // A client wait names the CLIENT, not a teammate — blockerId points at
          // the checklist's client, so resolving it against employees would
          // print "A team member" for the very thing she wants named.
          const blockerName = isClientWait(resolved.entry)
            ? (data.clients ?? []).find((c) => c.id === resolved.entry.blockerId)?.name ??
              'The client'
            : nameOf(resolved.entry.blockerId)
          const message = `${blockerName} finished what you needed on "${resolved.label}" — you can continue`
          // Notify BOTH the step assignee AND the flagger; dedupe; skip the actor.
          // On a client wait the actor is usually the flagger, so this often
          // ends up notifying nobody — correct, there is no one to tell.
          const recipients = new Set()
          if (resolved.assigneeId) recipients.add(resolved.assigneeId)
          if (resolved.entry.requestedBy) recipients.add(resolved.entry.requestedBy)
          recipients.delete(session.user.id)
          for (const recipientId of recipients) {
            await notify(appDataStore, recipientId, 'waiting_on_done', {
              checklistId,
              message,
              link: `/checklists?focus=${encodeURIComponent(checklistId)}`,
              appPublicUrl: getPublicAppUrl(request),
            })
          }
          await appDataStore.recordActivity(
            session.user.id,
            'waiting_on_done',
            `${checklistTitle}: ${resolved.label}`,
          )
        } else if (action === 'question') {
          // The message goes to the side that is waiting — whoever asked, and
          // the step's assignee, who is the one actually held up. Same recipient
          // rule as `done` for the same reason, and the same dedupe.
          //
          // Plus the BLOCKER: an owner may ask on their behalf (the predicate
          // lets them), and the person actually being waited on has to see a
          // question that was sent in their name. When they asked it themselves
          // the delete below takes them straight back out.
          const askerName = nameOf(session.user.id)
          const recipients = new Set()
          if (resolved.assigneeId) recipients.add(resolved.assigneeId)
          if (resolved.entry.requestedBy) recipients.add(resolved.entry.requestedBy)
          if (resolved.entry.blockerId) recipients.add(resolved.entry.blockerId)
          recipients.delete(session.user.id)
          for (const recipientId of recipients) {
            await notify(appDataStore, recipientId, 'waiting_on_question', {
              checklistId,
              message: `${askerName} has a question about "${resolved.label}" in "${checklistTitle}" — ${questionNote}`,
              // The blocker may not be on the task: her Delayed page instead.
              link: waitNoticeLink(recipientId, resolved.entry, checklistId),
              appPublicUrl: getPublicAppUrl(request),
            })
          }
          await appDataStore.recordActivity(
            session.user.id,
            'waiting_on_question',
            `${checklistTitle}: ${resolved.label}`,
          )
        } else if (action === 'verify') {
          // No notification: the person confirming is the one who was waiting,
          // and her step 4 asks only that it check off and leave the list.
          await appDataStore.recordActivity(
            session.user.id,
            'waiting_on_verified',
            `${checklistTitle}: ${resolved.label}`,
          )
        } else {
          // It is the blocker's move again, so this is the same fact the wait
          // announced when it was first created — reusing that event keeps it
          // inside the "Waiting-on updates" notification preference rather than
          // inventing a channel nobody has opted into.
          const senderName = nameOf(session.user.id)
          await notify(appDataStore, resolved.entry.blockerId, 'waiting_on_requested', {
            checklistId,
            message: `${senderName} sent "${resolved.label}" in "${checklistTitle}" back to you — ${sendBackNote}`,
            // Her Delayed page, not the checklist: she may not be on the task.
            link: blockerWaitLink(resolved.entry.id),
            appPublicUrl: getPublicAppUrl(request),
          })
          await appDataStore.recordActivity(
            session.user.id,
            'waiting_on_sent_back',
            `${checklistTitle}: ${resolved.label}`,
          )
        }
      } catch (err) {
        console.error(`[notify] waiting_on_${action} dispatch failed:`, err?.message || err)
      }

      sendJson(response, 200, { checklist: resolved.checklist })
      return
    }

    // POST /api/checklists/:id/waiting-ons — flag a step as waiting on a person.
    const waitingOnCollectionMatch = normalizedPath.match(
      /^\/api\/checklists\/([^/]+)\/waiting-ons$/,
    )
    if (waitingOnCollectionMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }

      const checklistId = waitingOnCollectionMatch[1]
      const data = await appDataStore.read()
      const checklist = data.checklists.find((c) => c.id === checklistId)
      if (!checklist) {
        sendJson(response, 404, { error: 'Checklist not found' })
        return
      }

      // Auth mirrors the item PATCH: owner / assignee / editor.
      const waitDenial = checklistWriteDenial({
        user: session.user,
        checklist,
        visibleClientIds: visibleClientIdSet(session, data),
        error: 'You do not have permission to flag this step',
      })
      if (waitDenial) {
        sendJson(response, waitDenial.status, { error: waitDenial.error })
        return
      }

      const payload = await readJsonBody(request)
      const itemId = typeof payload?.itemId === 'string' ? payload.itemId : ''
      const subItemId = typeof payload?.subItemId === 'string' ? payload.subItemId : null
      const subSubItemId =
        typeof payload?.subSubItemId === 'string' ? payload.subSubItemId : null
      const blockerId = typeof payload?.blockerId === 'string' ? payload.blockerId : ''
      const note = typeof payload?.note === 'string' ? payload.note : undefined
      // The task this step waits for travels WITH the wait now. The editor
      // holds who / message / task as one unsaved draft and Save posts all
      // three, so the link cannot half-save — and once it is here it is locked
      // like everything else on the record. Absent means "leave it as it is".
      const waitingForChecklistId =
        'waitingForChecklistId' in (payload ?? {})
          ? payload.waitingForChecklistId === null
            ? ''
            : String(payload.waitingForChecklistId ?? '')
          : undefined
      if (!itemId) {
        sendJson(response, 400, { error: 'itemId is required' })
        return
      }
      // Waiting on THE CLIENT rather than a teammate. Which client is never
      // asked for — the checklist already belongs to one, so it is filled in
      // here. That keeps `blockerId` populated (the normalizer drops entries
      // without one) and leaves nothing for the caller to get wrong.
      const isClientRequest = payload?.blockerType === 'client'
      const employees = data.employees ?? []
      const effectiveBlockerId = isClientRequest ? checklist.clientId : blockerId
      if (isClientRequest) {
        if (!checklist.clientId) {
          sendJson(response, 400, {
            error: 'This task has no client, so it cannot be marked as waiting on one',
          })
          return
        }
      } else if (!blockerId || !employees.some((e) => e.id === blockerId)) {
        sendJson(response, 400, { error: 'blockerId must be a valid employee' })
        return
      }
      // Her answered clarification: a wait names another employee or the client,
      // never yourself. Enforced here as well as in the picker, because a saved
      // wait can no longer be removed — a self-wait would have nobody to notify,
      // nobody to hand it back to, and no way off the step.
      if (
        isSelfWait({
          blockerId: effectiveBlockerId,
          requestedBy: session.user.id,
          blockerType: isClientRequest ? 'client' : 'employee',
        })
      ) {
        sendJson(response, 400, { error: SELF_WAIT_REFUSAL })
        return
      }

      // The node this wait is being pinned to. Looked up here — before the
      // store writes anything — because the two rules below are about what is
      // ALREADY on that step. A sub-sub-item is addressed the same way the
      // store's `_findChecklistNode` walks it.
      const targetItemNode = (checklist.items ?? []).find((entry) => entry.id === itemId)
      const targetSubNode = subItemId
        ? (targetItemNode?.subItems ?? []).find((entry) => entry.id === subItemId)
        : null
      // NOTE: a sub-sub-item can carry a wait, and there is no PATCH route that
      // reaches one — so the lock below is currently the ONLY guard on that
      // depth. Any future sub-sub waiting UI (a note box, a task picker) must
      // bring its own refusal with it, or it reopens the hole this closes.
      const targetSubSubNode =
        subItemId && subSubItemId
          ? (targetSubNode?.subItems ?? []).find((entry) => entry.id === subSubItemId)
          : null
      const targetNode = subSubItemId
        ? targetSubSubNode
        : subItemId
          ? targetSubNode
          : targetItemNode
      if (!targetNode) {
        sendJson(response, 404, { error: 'Step not found' })
        return
      }

      // Creating a SECOND wait must not become the back door into the fields the
      // first one locked. Only a CHANGE is refused — an identical value, or no
      // value at all, passes straight through, so adding a second wait to a
      // locked step still works.
      const createLockRefusal = waitingLockRefusal(
        targetNode,
        waitingForChecklistId !== undefined &&
          waitingForChecklistId !== (targetNode.waitingForChecklistId ?? '')
          ? { waitingForChecklistId }
          : {},
      )
      if (createLockRefusal) {
        sendJson(response, createLockRefusal.status, { error: createLockRefusal.error })
        return
      }

      // …and the link itself has to be a task this step could honestly wait for.
      if (waitingForChecklistId !== undefined) {
        const linkDenial = waitForTaskLinkDenial({
          checklist,
          pool: [...(data.checklists ?? []), ...(data.recycledChecklists ?? [])],
          taskId: waitingForChecklistId,
          current: targetNode.waitingForChecklistId ?? '',
        })
        if (linkDenial) {
          sendJson(response, linkDenial.status, { error: linkDenial.error })
          return
        }
      }

      // The lock above was decided on the copy read at the top of this request.
      // The store asks the same question again on the step as it is NOW: when a
      // wait saved a moment ago already holds the link, it throws, writes
      // nothing, and the answer is the one the early check gives.
      let result
      try {
        result = await appDataStore.addWaitingOn(
          checklistId,
          { itemId, subItemId, subSubItemId },
          {
            blockerId: effectiveBlockerId,
            requestedBy: session.user.id,
            note,
            blockerType: isClientRequest ? 'client' : 'employee',
            waitingForChecklistId,
          },
        )
      } catch (error) {
        if (error instanceof WaitRefusedError) {
          sendJson(response, error.refusal.status, { error: error.refusal.error })
          return
        }
        throw error
      }
      if (!result) {
        sendJson(response, 404, { error: 'Step not found' })
        return
      }

      const flaggerName =
        employees.find((e) => e.id === session.user.id)?.name ?? session.user.name ?? 'A team member'
      // A client has no login, so there is nobody to notify — the wait simply
      // sits with whoever flagged it until they clear it.
      if (!isClientRequest) {
        try {
          await notify(appDataStore, blockerId, 'waiting_on_requested', {
            checklistId,
            message: `${flaggerName} is waiting on you: "${result.node.label}" in "${checklist.title}"`,
            // Her Delayed page, not the checklist: the person being waited on
            // is often not on the task, and Checklists would not list it.
            link: blockerWaitLink(result.entry.id),
            appPublicUrl: getPublicAppUrl(request),
          })
        } catch (err) {
          console.error('[notify] waiting_on_requested dispatch failed:', err?.message || err)
        }
      }
      await appDataStore.recordActivity(
        session.user.id,
        'waiting_on_requested',
        `${checklist.title}: ${result.node.label}`,
      )

      sendJson(response, 200, { checklist: result.checklist })
      return
    }

    // POST /api/checklists/:id/items/reorder  — reorder items (owner / assignee / editor)
    const checklistItemsReorderMatch = normalizedPath.match(/^\/api\/checklists\/([^/]+)\/items\/reorder$/)
    if (checklistItemsReorderMatch) {
      const session = await requireSession(request, response)
      if (!session) return

      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      // A write: refuse a cross-site request before the body is even read.
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      if (!isJsonContentType(request)) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }

      const checklistId = checklistItemsReorderMatch[1]
      const data = await appDataStore.read()
      const checklist = data.checklists.find((c) => c.id === checklistId)
      if (!checklist) {
        sendJson(response, 404, { error: 'Checklist not found' })
        return
      }

      const visibleClientIds = visibleClientIdSet(session, data)
      // L3 — 404, not 403, for a client outside the visible set. The denial
      // below would refuse this anyway (visibility is an AND inside it); this
      // only stops the 403 from confirming the id is real.
      if (checklistOutOfScope(checklist, visibleClientIds)) {
        sendJson(response, 404, { error: 'Checklist not found' })
        return
      }

      const reorderDenial = checklistWriteDenial({
        user: session.user,
        checklist,
        visibleClientIds,
        error: 'You do not have permission to reorder items',
      })
      if (reorderDenial) {
        sendJson(response, reorderDenial.status, { error: reorderDenial.error })
        return
      }

      const payload = await readJsonBody(request)
      const itemIds = Array.isArray(payload?.itemIds)
        ? payload.itemIds.filter((id) => typeof id === 'string')
        : []

      const updated = await appDataStore.reorderChecklistItems(checklistId, itemIds)
      if (!updated) {
        sendJson(response, 404, { error: 'Checklist not found' })
        return
      }

      await appDataStore.recordActivity(session.user.id, 'checklist_items_reordered', checklist.title)
      sendJson(response, 200, updated)
      return
    }

    // POST /api/checklists/:id/items  — append items (owner / assignee / editor)
    // PATCH /api/checklists/:id/items/:itemId  — edit item (owner / assignee / editor / per-item assignee)
    // DELETE /api/checklists/:id/items/:itemId  — delete item (owner / assignee / editor)
    const checklistItemMatch = normalizedPath.match(/^\/api\/checklists\/([^/]+)\/items(?:\/([^/]+))?$/)
    if (checklistItemMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }

      const checklistId = checklistItemMatch[1]
      const itemId = checklistItemMatch[2] // undefined for the collection route

      const data = await appDataStore.read()
      const checklist = data.checklists.find((c) => c.id === checklistId)
      if (!checklist) {
        sendJson(response, 404, { error: 'Checklist not found' })
        return
      }

      // Owner / the task's assignee / an editor. Sharing the client is read
      // scope, not write access — see lib/checklist-write-permission.js.
      const visibleClientIds = visibleClientIdSet(session, data)

      // L3 — 404, not 403, for a client outside the visible set. Each denial
      // below would refuse this anyway (visibility is an AND inside them); this
      // only stops the 403 from confirming the id is real.
      if (checklistOutOfScope(checklist, visibleClientIds)) {
        sendJson(response, 404, { error: 'Checklist not found' })
        return
      }

      // --- POST /api/checklists/:id/items (bulk append) ---
      if (!itemId && request.method === 'POST') {
        const appendDenial = checklistWriteDenial({
          user: session.user,
          checklist,
          visibleClientIds,
          error: 'You do not have permission to add items',
        })
        if (appendDenial) {
          sendJson(response, appendDenial.status, { error: appendDenial.error })
          return
        }

        const payload = await readJsonBody(request)
        const titles = Array.isArray(payload?.titles)
          ? payload.titles.filter((t) => typeof t === 'string' && t.trim())
          : []
        if (titles.length === 0) {
          sendJson(response, 400, { error: 'titles must be a non-empty array of strings' })
          return
        }

        // Adding a step never needs approval — anyone authorized to edit this
        // task appends directly. Only DELETES route to the owner.
        const updated = await appDataStore.appendChecklistItems(checklistId, titles)
        if (!updated) {
          sendJson(response, 404, { error: 'Checklist not found' })
          return
        }

        for (const title of titles) {
          await appDataStore.recordActivity(
            session.user.id,
            'checklist_item_added',
            `${checklist.title}: ${title}`,
          )
        }
        sendJson(response, 200, updated)
        return
      }

      // --- PATCH /api/checklists/:id/items/:itemId ---
      if (itemId && request.method === 'PATCH') {
        const targetItem = checklist.items.find((item) => item.id === itemId)
        if (!targetItem) {
          sendJson(response, 404, { error: 'Checklist item not found' })
          return
        }

        // The step's own assignee also gets edit access on that step.
        const itemDenial = checklistWriteDenial({
          user: session.user,
          checklist,
          item: targetItem,
          visibleClientIds,
          error: 'You do not have permission to edit this item',
        })
        if (itemDenial) {
          sendJson(response, itemDenial.status, { error: itemDenial.error })
          return
        }

        const payload = await readJsonBody(request)
        const patch = {}

        if ('title' in payload && typeof payload.title === 'string') {
          const trimmed = payload.title.trim()
          if (!trimmed) {
            sendJson(response, 400, { error: 'title cannot be blank' })
            return
          }
          patch.title = trimmed
        }

        if ('dueDate' in payload) {
          // null or empty string clears the field
          patch.dueDate = payload.dueDate === null ? '' : String(payload.dueDate ?? '')
        }

        if ('assigneeId' in payload) {
          const incoming = payload.assigneeId === null ? '' : String(payload.assigneeId ?? '')
          if (incoming) {
            // Validate it is a real employee
            const allData = await appDataStore.read()
            const validIds = new Set(allData.employees.map((e) => e.id))
            if (!validIds.has(incoming)) {
              sendJson(response, 400, { error: 'Invalid assigneeId' })
              return
            }
          }
          patch.assigneeId = incoming
        }

        if ('waitingOn' in payload) {
          // null or empty string clears the "waiting on" note.
          patch.waitingOn = payload.waitingOn === null ? '' : String(payload.waitingOn ?? '')
        }

        if ('waiting' in payload) {
          // The "waiting on" toggle — flags the item as blocked/delayed.
          patch.waiting = Boolean(payload.waiting)
        }

        if ('waitingForChecklistId' in payload) {
          // The checklist this step is waiting on (null/empty clears it).
          patch.waitingForChecklistId =
            payload.waitingForChecklistId === null
              ? ''
              : String(payload.waitingForChecklistId ?? '')
        }

        // A live saved wait freezes this step's note, its task link and its
        // amber flag — her latest word is that everything about a saved wait is
        // fixed. The editor hides those controls; this is where it is actually
        // enforced. Rename / due date / assignee are untouched by the lock:
        // they are the step's business, not the wait's.
        const itemLockRefusal = waitingLockRefusal(targetItem, patch)
        if (itemLockRefusal) {
          sendJson(response, itemLockRefusal.status, { error: itemLockRefusal.error })
          return
        }

        // The link has to name a task this step could honestly wait for: one
        // that exists (actives or the recycle bin), that is not this task, and
        // that belongs to the same client. The picker has offered exactly that
        // set since featreq-5dd514b8; the route used to take any string.
        if (patch.waitingForChecklistId !== undefined) {
          const linkDenial = waitForTaskLinkDenial({
            checklist,
            pool: [...(data.checklists ?? []), ...(data.recycledChecklists ?? [])],
            taskId: patch.waitingForChecklistId,
            current: targetItem.waitingForChecklistId ?? '',
          })
          if (linkDenial) {
            sendJson(response, linkDenial.status, { error: linkDenial.error })
            return
          }
        }

        // Step edits (rename / due date / assignee) apply directly for anyone
        // authorized to edit this task — approval is reserved for DELETES. The
        // "waiting" flag + note were always direct (they're work, like
        // completing a step) and stay that way.

        const updated = await appDataStore.updateChecklistItem(checklistId, itemId, patch)
        if (!updated) {
          sendJson(response, 404, { error: 'Checklist item not found' })
          return
        }

        await appDataStore.recordActivity(
          session.user.id,
          'checklist_item_edited',
          `${checklist.title}: ${targetItem.label}`,
        )
        sendJson(response, 200, updated)
        return
      }

      // --- DELETE /api/checklists/:id/items/:itemId ---
      // Owner deletes immediately; an authorized non-owner files a deletion
      // REQUEST (nothing removed until an owner approves). Anyone without
      // access to the client → 403.
      if (itemId && request.method === 'DELETE') {
        const targetItem = checklist.items.find((item) => item.id === itemId)
        if (!targetItem) {
          sendJson(response, 404, { error: 'Checklist item not found' })
          return
        }

        const deleteDenial = checklistWriteDenial({
          user: session.user,
          checklist,
          item: targetItem,
          visibleClientIds,
          error: 'You do not have permission to delete this item',
        })
        if (deleteDenial) {
          sendJson(response, deleteDenial.status, { error: deleteDenial.error })
          return
        }

        // A step with an open wait on it (or on a sub-step beneath it) cannot be
        // deleted, by anyone, on this checklist or across the series, and no
        // request is filed for it: the wait record would go with it. The store
        // re-decides on the row as it is now (see the sub-step DELETE).
        const stepOpenWaitRefusal = deletionOpenWaitRefusal(targetItem)
        if (stepOpenWaitRefusal) {
          sendJson(response, stepOpenWaitRefusal.status, {
            error: stepOpenWaitRefusal.error,
            message: stepOpenWaitRefusal.message,
          })
          return
        }

        // ?scope=series: delete the step from this checklist AND the recurring
        // template and the later open copies (featreq-01464e64). It edits the
        // template, which only an owner may do, so a team member's choice files
        // a deletion request with scope 'series' instead: nothing is deleted
        // until the owner approves it (the approve route runs the same delete).
        if (requestUrl.searchParams.get('scope') === 'series') {
          if (isCrossSiteOrigin(request)) {
            sendJson(response, 403, { error: 'Origin not allowed' })
            return
          }
          // The checks that need no write: a recurring checklist, and this
          // client's own (not a shared or another client's).
          const seriesDenial = seriesDeleteDenial(checklist, data.checklistTemplates)
          if (seriesDenial) {
            sendJson(response, seriesDenial.status, { error: seriesDenial.error })
            return
          }
          if (session.user.role !== 'owner') {
            const filed = await fileItemDeletionRequest(request, session, data, checklist, {
              itemId,
              subItemId: null,
              subSubItemId: null,
              label: targetItem.label ?? '',
              scope: 'series',
            })
            if (answerRefusedFiling(response, filed)) return
            if (!filed) {
              sendJson(response, 404, { error: 'Checklist item not found' })
              return
            }
            sendJson(response, 200, { request: filed, checklist })
            return
          }
          const removal = await runSeriesStepDelete({
            store: appDataStore,
            actorId: session.user.id,
            broadcast: broadcastDataChanged,
            checklist,
            itemId,
            label: targetItem.label,
          })
          sendJson(response, removal.status, removal.body)
          return
        }

        if (session.user.role !== 'owner') {
          const filed = await fileItemDeletionRequest(request, session, data, checklist, {
            itemId,
            subItemId: null,
            subSubItemId: null,
            label: targetItem.label ?? '',
          })
          if (answerRefusedFiling(response, filed)) return
          if (!filed) {
            sendJson(response, 404, { error: 'Checklist item not found' })
            return
          }
          sendJson(response, 200, { request: filed, checklist })
          return
        }

        let updated
        try {
          updated = await appDataStore.deleteChecklistItem(checklistId, itemId)
        } catch (error) {
          const refusalBody = removalRefusalBody(error)
          if (!refusalBody) throw error
          sendJson(response, 409, refusalBody)
          return
        }
        if (!updated) {
          sendJson(response, 404, { error: 'Checklist item not found' })
          return
        }

        await appDataStore.recordActivity(
          session.user.id,
          'checklist_item_removed',
          `${checklist.title}: ${targetItem.label}`,
        )
        sendJson(response, 200, updated)
        return
      }

      sendJson(response, 405, { error: 'Method not allowed' })
      return
    }

    const checklistViewersMatch = normalizedPath.match(/^\/api\/checklists\/([^/]+)\/viewers$/)
    if (checklistViewersMatch) {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }

      if (request.method !== 'PUT') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }

      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can update checklist viewers' })
        return
      }

      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }

      const checklistId = checklistViewersMatch[1]
      const payload = await readJsonBody(request)
      const viewerIds = Array.isArray(payload?.viewerIds)
        ? payload.viewerIds.filter((id) => typeof id === 'string')
        : []
      const editorIds = Array.isArray(payload?.editorIds)
        ? payload.editorIds.filter((id) => typeof id === 'string')
        : []

      const updated = await appDataStore.setChecklistViewers(checklistId, viewerIds, editorIds)
      if (!updated) {
        sendJson(response, 404, { error: 'Checklist not found' })
        return
      }

      sendJson(response, 200, updated)
      return
    }

    const checklistTemplateViewersMatch = normalizedPath.match(/^\/api\/checklist-templates\/([^/]+)\/viewers$/)
    if (checklistTemplateViewersMatch) {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }

      if (request.method !== 'PUT') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }

      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can update template viewers' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }

      const templateId = checklistTemplateViewersMatch[1]
      const payload = await readJsonBody(request)
      const viewerIds = Array.isArray(payload?.viewerIds)
        ? payload.viewerIds.filter((id) => typeof id === 'string')
        : []
      const editorIds = Array.isArray(payload?.editorIds)
        ? payload.editorIds.filter((id) => typeof id === 'string')
        : []

      const updated = await appDataStore.setChecklistTemplateViewers(templateId, viewerIds, editorIds)
      if (!updated) {
        sendJson(response, 404, { error: 'Checklist template not found' })
        return
      }

      await appDataStore.recordActivity(
        session.user.id,
        'template_viewers_updated',
        updated.title ?? templateId,
      )
      sendJson(response, 200, updated)
      return
    }

    // PUT /api/clients/:id/assigned-team — owner-only. Replaces the per-client
    // assigned-team list. Validates each id is a real employee; owners may be
    // on the list (it grants them nothing — they see every client already).
    const clientAssignedTeamMatch = normalizedPath.match(/^\/api\/clients\/([^/]+)\/assigned-team$/)
    if (clientAssignedTeamMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (request.method !== 'PUT') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can update client assigned team' })
        return
      }
      const clientId = clientAssignedTeamMatch[1]
      const payload = await readJsonBody(request)
      const bookkeeperIds = Array.isArray(payload?.bookkeeperIds)
        ? payload.bookkeeperIds.filter((id) => typeof id === 'string')
        : []
      const updated = await appDataStore.setClientAssignedTeam(clientId, bookkeeperIds)
      if (!updated) {
        sendJson(response, 404, { error: 'Client not found' })
        return
      }
      await appDataStore.recordActivity(
        session.user.id,
        'client_team_updated',
        updated.name ?? clientId,
      )
      sendJson(response, 200, updated)
      return
    }

    const previousHourly = normalizedPath.match(/^\/api\/clients\/([^/]+)\/previous-hourly$/)
    if (previousHourly) {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner' || request.headers['x-preview-mode'] === '1' ||
          request.headers['x-preview-as'] || requestUrl.searchParams.has('previewAs') || isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Owner access required outside preview' })
        return
      }
      if (request.method !== 'POST') { sendJson(response, 405, { error: 'Method not allowed' }); return }
      if (!String(request.headers['content-type'] || '').toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'JSON required' })
        return
      }
      const month = (await readJsonBody(request))?.month
      if (typeof month !== 'string' || !validBillingMonth.test(month)) {
        sendJson(response, 400, { error: 'Choose a valid billing month.' })
        return
      }
      const recorded = await appDataStore.confirmEarlierHourly(decodeURIComponent(previousHourly[1]), month)
      if (!recorded) {
        sendJson(response, 409, { message: 'Check the first monthly billing month and reload. A billing change is already on file or this client is no longer eligible.' })
        return
      }
      sendJson(response, 200, { recorded: true, month })
      return
    }

    const clientRateAgreementMatch = normalizedPath.match(/^\/api\/clients\/([^/]+)\/rate-agreements$/)
    if (clientRateAgreementMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') { sendJson(response, 403, { error: 'Only owners can manage rate agreements' }); return }
      if (request.method !== 'POST') { sendJson(response, 405, { error: 'Method not allowed' }); return }
      if (isCrossSiteOrigin(request)) { sendJson(response, 403, { error: 'Origin not allowed' }); return }
      if (!String(request.headers['content-type'] || '').toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' }); return
      }
      try {
        const agreements = await appDataStore.addClientRateAgreement(decodeURIComponent(clientRateAgreementMatch[1]), await readJsonBody(request), session.user.id)
        sendJson(response, 200, { agreements })
      } catch (error) {
        sendJson(response, 400, { error: 'rate_agreement_refused', message: error.message })
      }
      return
    }

    // PUT /api/clients/:id/hourly-rate-period - owner-only. "Move to current
    // rates from <month>". A TARGETED endpoint rather than part of the bulk
    // save, so a stale owner tab can never clobber a pin (cardinal rule 4).
    const clientRatePeriodMatch = normalizedPath.match(
      /^\/api\/clients\/([^/]+)\/hourly-rate-period$/,
    )
    if (clientRatePeriodMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (request.method !== 'PUT') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can move a client’s rates' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const clientId = clientRatePeriodMatch[1]
      const payload = await readJsonBody(request)
      const period = String(payload?.period ?? '')
      if (!/^\d{4}-\d{2}$/.test(period)) {
        sendJson(response, 400, { error: 'period must be YYYY-MM' })
        return
      }
      // A real month, and not before per-person billing began: an invoice for
      // a month before the cutover bills one aggregate line at the client's
      // own rate, so a pin there would name rates nothing ever billed at.
      const month = Number(period.slice(5, 7))
      if (month < 1 || month > 12 || period < PER_EMPLOYEE_BILLING_START) {
        sendJson(response, 400, {
          error: 'bad_period',
          message: `The rate month must be a real month, ${PER_EMPLOYEE_BILLING_START} or later.`,
        })
        return
      }
      const data = await appDataStore.read()
      const target = (data.clients ?? []).find((entry) => entry.id === clientId)
      if (!target) {
        sendJson(response, 404, { error: 'Client not found' })
        return
      }
      // Only Hourly clients bill off a person's rate, so only they have a pin.
      // Refused out loud rather than silently stored, because a pin on a
      // monthly client would be a setting that never does anything.
      if (target.billingMode !== 'hourly') {
        sendJson(response, 400, {
          error: 'not_hourly',
          message:
            'Only Hourly clients bill at a person’s rate, so only they have a rate month.',
        })
        return
      }
      const updated = await appDataStore.setClientHourlyRatePeriod({
        clientId,
        period,
        actingUserId: session.user.id,
      })
      if (!updated) {
        sendJson(response, 404, { error: 'Client not found' })
        return
      }
      await appDataStore.recordActivity(
        session.user.id,
        'client_rate_period_moved',
        updated.name ?? clientId,
      )
      sendJson(response, 200, updated)
      return
    }

    // PUT /api/clients/:id/invoice-note — owner-only. Keep (or clear) the "note
    // to the client" that starts every FUTURE invoice for this client. A
    // TARGETED endpoint rather than part of the bulk save, so a stale owner tab
    // can never clobber it (cardinal rule 4); the store snapshots and restores
    // the column across the bulk save exactly like the Stripe customer id.
    const clientInvoiceNoteMatch = normalizedPath.match(
      /^\/api\/clients\/([^/]+)\/invoice-note$/,
    )
    if (clientInvoiceNoteMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (request.method !== 'PUT') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can keep a note for future invoices' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const clientId = decodeURIComponent(clientInvoiceNoteMatch[1])
      const payload = await readJsonBody(request)
      if (typeof payload?.note !== 'string' && payload?.note !== null) {
        sendJson(response, 400, { error: 'note must be text, or null to clear it' })
        return
      }
      const updated = await appDataStore.setClientInvoiceNote(clientId, payload.note)
      if (!updated) {
        sendJson(response, 404, { error: 'Client not found' })
        return
      }
      await appDataStore.recordActivity(
        session.user.id,
        'client_invoice_note_updated',
        updated.name ?? clientId,
      )
      sendJson(response, 200, updated)
      return
    }

    const clientActivityMatch = normalizedPath.match(/^\/api\/clients\/([^/]+)\/activity$/)
    if (clientActivityMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can record client activity' })
        return
      }
      const clientId = clientActivityMatch[1]
      const data = await appDataStore.read()
      const clientRecord = data.clients.find((c) => c.id === clientId)
      if (!clientRecord) {
        sendJson(response, 404, { error: 'Client not found' })
        return
      }
      await appDataStore.recordActivity(
        session.user.id,
        'client_profile_updated',
        clientRecord.name,
      )
      sendEmpty(response, 204)
      return
    }

    if (normalizedPath === '/api/team' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can view the team' })
        return
      }
      const members = await appDataStore.getTeamMembers()
      sendJson(response, 200, {
        users: members.map((member) => decorateTeamMember(member)),
      })
      return
    }

    if (normalizedPath === '/api/team/reorder' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can reorder the team' })
        return
      }
      const payload = await readJsonBody(request)
      const userIds = Array.isArray(payload?.userIds)
        ? payload.userIds.filter((id) => typeof id === 'string')
        : []
      if (userIds.length === 0) {
        sendJson(response, 400, { error: 'userIds (a non-empty array) is required' })
        return
      }
      const members = await appDataStore.reorderTeamMembers(userIds)
      if (!members) {
        sendJson(response, 404, { error: 'No matching team members to reorder' })
        return
      }
      await appDataStore.recordActivity(session.user.id, 'team_reordered', '')
      sendJson(response, 200, {
        users: members.map((member) => decorateTeamMember(member)),
      })
      return
    }

    // Owner-only: set a team member's cost rate (assistant Phase 4 analytics),
    // written as TODAY's dated version. A blank or null rate is REFUSED: it
    // used to clear every version at once, bypassing the Rate history guards,
    // and a tab still running the pre-rate-history bundle would send exactly
    // that by saving an emptied box.
    if (normalizedPath === '/api/team/cost-rate' && request.method === 'PUT') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can set cost rates' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      const userId = String(payload?.userId ?? '')
      if (!userId) {
        sendJson(response, 400, { error: 'userId is required' })
        return
      }
      const raw = payload?.costRate
      if (raw === null || (typeof raw === 'string' && raw.trim() === '')) {
        sendJson(response, 409, {
          error: 'rate_history_kept',
          message:
            'Rates are now kept as dated versions. Remove the newest version from Rate history instead.',
        })
        return
      }
      if (!(Number.isFinite(Number(raw)) && Number(raw) >= 0)) {
        sendJson(response, 400, { error: 'costRate must be a non-negative number' })
        return
      }
      const costRate = await appDataStore.setEmployeeCostRate(userId, raw)
      sendJson(response, 200, { ok: true, userId, costRate })
      return
    }

    // Owner-only: set a team member's BILL rate ($/hour charged to clients for
    // this person's time), written as THIS MONTH's dated version. Unlike cost
    // rate this DOES feed invoices. A blank or null rate is REFUSED, for the
    // same reason as the cost-rate route above: it would delete every version.
    if (normalizedPath === '/api/team/bill-rate' && request.method === 'PUT') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can set bill rates' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      const userId = String(payload?.userId ?? '')
      if (!userId) {
        sendJson(response, 400, { error: 'userId is required' })
        return
      }
      const raw = payload?.billRate
      if (raw === null || (typeof raw === 'string' && raw.trim() === '')) {
        sendJson(response, 409, {
          error: 'rate_history_kept',
          message:
            'Rates are now kept as dated versions. Remove the newest version from Rate history instead.',
        })
        return
      }
      if (!(Number.isFinite(Number(raw)) && Number(raw) >= 0)) {
        sendJson(response, 400, { error: 'billRate must be a non-negative number' })
        return
      }
      const billRate = await appDataStore.setEmployeeBillRate(userId, raw)
      sendJson(response, 200, { ok: true, userId, billRate })
      return
    }

    // Owner-only: the whole rate history, both sides. The Team page's history
    // disclosures and the Client page's "Hourly rates" block read from here
    // rather than from the workspace blob — `read()` deliberately does not
    // select rate data, so it never reaches a staff session at all.
    if (normalizedPath === '/api/rate-versions' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see rate history' })
        return
      }
      sendJson(response, 200, await loadRateVersions(session))
      return
    }

    // Owner-only: save one person's BILL rate for one month. Saving a month
    // that already has a row replaces it (a correction); any other month is a
    // new version. `users.bill_rate` re-mirrors the newest afterwards.
    if (normalizedPath === '/api/team/bill-rate-version' && request.method === 'PUT') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can set rate versions' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      const userId = String(payload?.userId ?? '')
      const effectivePeriod = String(payload?.effectivePeriod ?? '')
      const rate = Number(payload?.rate)
      if (!userId) {
        sendJson(response, 400, { error: 'userId is required' })
        return
      }
      if (!/^\d{4}-\d{2}$/.test(effectivePeriod)) {
        sendJson(response, 400, { error: 'effectivePeriod must be YYYY-MM' })
        return
      }
      if (!Number.isFinite(rate) || rate < 0) {
        sendJson(response, 400, { error: 'rate must be a non-negative number' })
        return
      }
      const versions = await appDataStore.upsertBillRateVersion({
        userId,
        effectivePeriod,
        rate,
        actingUserId: session.user.id,
      })
      // The store REFUSES SILENTLY for an id that names nobody — it returns an
      // empty list rather than writing an orphan row. An empty list is also
      // what a real person with no history would get back, so the id is only
      // called missing once the roster says it is.
      if (versions.length === 0 && !(await isKnownTeamMemberId(userId))) {
        sendJson(response, 404, { error: 'User not found' })
        return
      }
      sendJson(response, 200, { ok: true, userId, versions })
      return
    }

    // Owner-only: remove one BILL rate version. The store refuses anything but
    // the newest, and refuses that while a client is still pinned at or after
    // it — both come back as a sentence, which is what 409 carries.
    if (normalizedPath === '/api/team/bill-rate-version' && request.method === 'DELETE') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can set rate versions' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      const userId = String(payload?.userId ?? '')
      const effectivePeriod = String(payload?.effectivePeriod ?? '')
      if (!userId || !/^\d{4}-\d{2}$/.test(effectivePeriod)) {
        sendJson(response, 400, { error: 'userId and effectivePeriod (YYYY-MM) are required' })
        return
      }
      try {
        const versions = await appDataStore.deleteBillRateVersion({ userId, effectivePeriod })
        sendJson(response, 200, { ok: true, userId, versions })
      } catch (error) {
        if (error instanceof RateVersionError) {
          sendJson(response, 409, { error: 'rate_version_locked', message: error.message })
          return
        }
        throw error
      }
      return
    }

    // Owner-only: save one person's COST rate from one day on. Same rules as
    // the bill side, keyed by date rather than month.
    if (normalizedPath === '/api/team/cost-rate-version' && request.method === 'PUT') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can set rate versions' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      const userId = String(payload?.userId ?? '')
      const effectiveDate = String(payload?.effectiveDate ?? '')
      const rate = Number(payload?.rate)
      if (!userId) {
        sendJson(response, 400, { error: 'userId is required' })
        return
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) {
        sendJson(response, 400, { error: 'effectiveDate must be YYYY-MM-DD' })
        return
      }
      if (!Number.isFinite(rate) || rate < 0) {
        sendJson(response, 400, { error: 'rate must be a non-negative number' })
        return
      }
      const versions = await appDataStore.upsertCostRateVersion({
        userId,
        effectiveDate,
        rate,
        actingUserId: session.user.id,
      })
      // Same silent refusal as the bill side — see the note there.
      if (versions.length === 0 && !(await isKnownTeamMemberId(userId))) {
        sendJson(response, 404, { error: 'User not found' })
        return
      }
      sendJson(response, 200, { ok: true, userId, versions })
      return
    }

    // Owner-only: remove one COST rate version — the newest only.
    if (normalizedPath === '/api/team/cost-rate-version' && request.method === 'DELETE') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can set rate versions' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      const userId = String(payload?.userId ?? '')
      const effectiveDate = String(payload?.effectiveDate ?? '')
      if (!userId || !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) {
        sendJson(response, 400, { error: 'userId and effectiveDate (YYYY-MM-DD) are required' })
        return
      }
      try {
        const versions = await appDataStore.deleteCostRateVersion({ userId, effectiveDate })
        sendJson(response, 200, { ok: true, userId, versions })
      } catch (error) {
        if (error instanceof RateVersionError) {
          sendJson(response, 409, { error: 'rate_version_locked', message: error.message })
          return
        }
        throw error
      }
      return
    }

    if (normalizedPath === '/api/team/invite' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can invite team members' })
        return
      }

      const payload = await readJsonBody(request)
      const name = typeof payload?.name === 'string' ? payload.name.trim() : ''
      const email = typeof payload?.email === 'string' ? payload.email.trim() : ''
      const role = typeof payload?.role === 'string' ? payload.role : 'Bookkeeper'

      if (!name || !email) {
        sendJson(response, 400, { error: 'Name and email are required' })
        return
      }

      try {
        const member = await appDataStore.createTeamMember({
          name,
          email,
          staffRole: role,
        })
        await appDataStore.recordActivity(session.user.id, 'team_invited', member.email ?? member.name)

        // Email-driven onboarding: generate a sign-in link for the new
        // member and email it directly. The owner never sees the token.
        try {
          const ip = getClientIp(request)
          const { token } = await appDataStore.createLoginToken(member.id, ip)
          const baseUrl = getPublicAppUrl(request)
          const signInUrl = `${baseUrl}/verify/${encodeURIComponent(token)}`
          const firmSettings = await appDataStore.getFirmSettings()
          await sendLoginLinkEmail({
            to: member.email,
            firmName: firmSettings?.name,
            signInUrl,
          })
        } catch (mailError) {
          console.error('[auth] invite email failed:', mailError?.message || mailError)
        }

        sendJson(response, 201, { user: decorateTeamMember(member) })
      } catch (error) {
        sendJson(response, 400, { error: error?.message || 'Failed to create team member' })
      }
      return
    }

    // Owner-only: resend a sign-in link to a team member by email.
    const teamResendMatch = normalizedPath.match(/^\/api\/team\/([^/]+)\/resend-link$/)
    if (teamResendMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can resend sign-in links' })
        return
      }
      const userId = teamResendMatch[1]
      const member = await appDataStore.getTeamMember(userId)
      if (!member || !member.email) {
        sendJson(response, 404, { error: 'Team member not found' })
        return
      }
      try {
        const ip = getClientIp(request)
        const { token } = await appDataStore.createLoginToken(member.id, ip)
        const baseUrl = getPublicAppUrl(request)
        const signInUrl = `${baseUrl}/verify/${encodeURIComponent(token)}`
        const firmSettings = await appDataStore.getFirmSettings()
        await sendLoginLinkEmail({
          to: member.email,
          firmName: firmSettings?.name,
          signInUrl,
        })
      } catch (mailError) {
        console.error('[auth] resend-link email failed:', mailError?.message || mailError)
      }
      await appDataStore.recordActivity(session.user.id, 'team_link_resent', member.email ?? member.name)
      sendJson(response, 200, { ok: true })
      return
    }

    // Owner-only: list a team member's active (non-revoked) sessions.
    const teamSessionsListMatch = normalizedPath.match(/^\/api\/team\/([^/]+)\/sessions$/)
    if (teamSessionsListMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can view team sessions' })
        return
      }
      const userId = teamSessionsListMatch[1]
      const sessions = await appDataStore.listActiveSessions(userId)
      sendJson(response, 200, { sessions })
      return
    }

    // Owner-only: revoke every active session for a team member.
    const teamSessionsAllRevokeMatch = normalizedPath.match(
      /^\/api\/team\/([^/]+)\/sessions\/revoke-all$/,
    )
    if (teamSessionsAllRevokeMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can sign out team members' })
        return
      }
      const userId = teamSessionsAllRevokeMatch[1]
      const member = await appDataStore.getTeamMember(userId)
      if (!member) {
        sendJson(response, 404, { error: 'Team member not found' })
        return
      }
      const count = await appDataStore.revokeAllUserSessions(userId)
      await appDataStore.recordActivity(
        session.user.id,
        'session_revoked',
        `${member.name} (all devices, ${count})`,
      )
      sendJson(response, 200, { revoked: count })
      return
    }

    // Owner-only: revoke a single session for a team member.
    const teamSessionRevokeMatch = normalizedPath.match(
      /^\/api\/team\/([^/]+)\/sessions\/([^/]+)\/revoke$/,
    )
    if (teamSessionRevokeMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can sign out team devices' })
        return
      }
      const userId = teamSessionRevokeMatch[1]
      const sessionId = teamSessionRevokeMatch[2]
      // Confirm the session belongs to this user before revoking.
      const all = await appDataStore.listActiveSessions(userId)
      const target = all.find((s) => s.id === sessionId)
      if (!target) {
        sendJson(response, 404, { error: 'Session not found' })
        return
      }
      await appDataStore.revokeUserSession(sessionId)
      const member = await appDataStore.getTeamMember(userId)
      const summary = `${member?.name ?? userId} (${target.userAgent || 'unknown device'})`
      await appDataStore.recordActivity(session.user.id, 'session_revoked', summary)
      sendJson(response, 200, { ok: true })
      return
    }

    const offboardMatch = normalizedPath.match(/^\/api\/team\/([^/]+)\/offboard$/)
    if (offboardMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner' || session.user.id === offboardMatch[1]) {
        sendJson(response, 403, { error: 'Only owners can review departing staff.' })
        return
      }
      const review = await appDataStore.previewOffboard(offboardMatch[1])
      response.setHeader('Cache-Control', 'no-store')
      sendJson(response, review ? 200 : 404, review ?? { error: 'Active staff member not found.' })
      return
    }

    const teamDeleteMatch = normalizedPath.match(/^\/api\/team\/([^/]+)$/)
    if (teamDeleteMatch && request.method === 'DELETE') {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can remove team members' })
        return
      }

      const userId = teamDeleteMatch[1]
      // Safety net: removing the owner's own record would orphan the firm
      // and break the auth flow. Block it server-side regardless of UI gates.
      if (userId === session.user.id) {
        sendJson(response, 400, { error: 'You cannot remove your own account' })
        return
      }

      // Deactivate access and transfer unfinished work. Time stays with its original employee.
      const plan = await readJsonBody(request)
      if (!plan?.revision || !Array.isArray(plan.transfers)) {
        sendJson(response, 400, { error: 'Review the current assignments before offboarding.' })
        return
      }
      const result = await appDataStore.deleteTeamMember(userId, session.user.id, plan)
      if (!result.ok && result.reason === 'changed') {
        sendJson(response, 409, { error: 'Work or staff changed. Close Offboard and reopen it to review the latest assignments.' })
        return
      }
      if (!result.ok) {
        sendJson(response, 404, { error: 'Team member not found' })
        return
      }
      await appDataStore.recordActivity(session.user.id, 'team_removed', userId)
      sendEmpty(response, 204)
      return
    }

    if (normalizedPath === '/api/activity' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can view global activity' })
        return
      }
      const limit = Math.min(Math.max(1, Number(requestUrl.searchParams.get('limit')) || 15), 500)
      const entries = await appDataStore.getGlobalActivity(limit)
      sendJson(response, 200, { entries })
      return
    }

    if (normalizedPath === '/api/activity/range' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can view activity' })
        return
      }
      const from = requestUrl.searchParams.get('from') || ''
      const to = requestUrl.searchParams.get('to') || ''
      const limit = Math.min(Math.max(1, Number(requestUrl.searchParams.get('limit')) || 2000), 5000)
      const entries = await appDataStore.getActivityRange(from, to, limit)
      sendJson(response, 200, { entries })
      return
    }

    const teamActivityMatch = normalizedPath.match(/^\/api\/team\/([^/]+)\/activity$/)
    if (teamActivityMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) {
        return
      }
      // Gated on the PREVIEWED role: an owner previewing a bookkeeper is asking
      // what she sees, and she sees a 403 here. Reading `session.user.role`
      // instead served the firm's activity log inside a staffer's preview.
      const scoped = await previewScopedSession(request, session, response)
      if (!scoped) return
      if (scoped.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can view activity' })
        return
      }

      const userId = teamActivityMatch[1]
      const limit = Math.min(Math.max(1, Number(requestUrl.searchParams.get('limit')) || 20), 500)
      const entries = await appDataStore.getRecentActivity(userId, limit)
      sendJson(response, 200, { entries })
      return
    }

    // POST /api/cases/:caseId/remove - Remove case (2026-10-27, Alex for
    // Brittany: "a way to manually just remove stuff from her Cases in flight").
    // Owner only. Every live step of the case goes to the recycle bin in one
    // store call (`removeCase`), with one stamp, so restoring any of them from
    // the bin (or the Dashboard's Undo) brings the whole case back. The bin rows
    // keep their cycle, so the recipe does not regenerate it; its next cycle
    // generates as usual. 404 when no live step has that case. The body names
    // the client ({ clientId }, 400 without): a case id is not unique across
    // clients (the 2026-08-14 import's recipe copy kept its case ids), and only
    // that client's steps go.
    const caseRemoveMatch = normalizedPath.match(/^\/api\/cases\/([^/]+)\/remove$/)
    if (caseRemoveMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'Method not allowed' })
        return
      }
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can remove a case' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      // The global guard already refuses writes in preview; said again here so
      // this route can never run as the real owner under someone else's view.
      if (request.headers['x-preview-mode'] === '1' || request.headers['x-preview-as']) {
        sendJson(response, 403, { error: 'Preview mode is read-only' })
        return
      }

      let caseId
      try {
        caseId = decodeURIComponent(caseRemoveMatch[1])
      } catch {
        sendJson(response, 404, { error: 'Case not found' })
        return
      }
      let payload
      try {
        payload = await readJsonBody(request)
      } catch {
        sendJson(response, 400, { error: 'The request body must be JSON' })
        return
      }
      const clientId = typeof payload?.clientId === 'string' ? payload.clientId.trim() : ''
      if (!clientId) {
        sendJson(response, 400, { error: 'Say which client the case belongs to (clientId)' })
        return
      }
      const removal = await appDataStore.removeCase(caseId, { clientId, userId: session.user.id })
      if (!removal) {
        sendJson(response, 404, { error: 'Case not found' })
        return
      }
      // The steps are in the bin: what follows is bookkeeping, and a failure in
      // it must not turn a done removal into an error.
      try {
        const data = await appDataStore.read()
        // The case's first step's title, the same one the confirm sentence named.
        const first = removal.rows[0]
        const caseTitle = first?.title || 'Case'
        const clientLabel = (data.clients ?? []).find((client) => client.id === clientId)?.name ?? 'Unknown client'
        // A pending note stamped onto one of these steps is waiting again now;
        // re-run the attach pass so it shows on the client page or moves on
        // (as the deletion-approve route does).
        try {
          await appDataStore.attachPendingClientNotes({ clientId })
        } catch (error) {
          console.error('[case-remove] pending-notes attach pass failed:', error)
        }
        const stepCount = removal.removedIds.length
        await appDataStore.recordActivity(
          session.user.id,
          'case_removed',
          `${caseTitle} · ${clientLabel} · case ${caseId} · ${stepCount} step${stepCount === 1 ? '' : 's'} to the recycle bin`,
        )
      } catch (error) {
        console.error(`[case-remove] case ${caseId} removed; activity/notes bookkeeping failed:`, error)
      }
      sendJson(response, 200, {
        ok: true,
        caseId,
        removed: removal.removedIds,
        deletedAt: removal.deletedAt,
      })
      return
    }

    // ---- Phase 3: case timeline ----
    const caseDetailMatch = normalizedPath.match(/^\/api\/cases\/([^/]+)$/)
    if (caseDetailMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      const caseRecord = await appDataStore.getCase(decodeURIComponent(caseDetailMatch[1]))
      if (!caseRecord) {
        sendJson(response, 404, { error: 'Case not found' })
        return
      }
      // Scoped, not `session`: a case is only reachable from a link inside the
      // previewed workspace, so it has to answer by what THAT person can see —
      // otherwise the one owner-shaped branch here handed back a case (and an
      // unscrubbed timeline) for a client the previewed staffer is not on.
      const scoped = await previewScopedSession(request, session, response)
      if (!scoped) return
      if (scoped.user.role !== 'owner') {
        const allData = await appDataStore.read()
        const allowed = visibleClientIdSet(scoped, allData)
        if (!caseRecord.client || !allowed.has(caseRecord.client.id)) {
          // Return 404 (not 403) so a non-owner can't distinguish "no such
          // case" from "exists but not yours" and enumerate firm-wide case ids.
          sendJson(response, 404, { error: 'Case not found' })
          return
        }
        // Scrub activity entries that mention clients the user can't see.
        caseRecord.activity = scopeActivityEntriesForSession(
          scoped,
          caseRecord.activity ?? [],
          allData,
        )
      }
      sendJson(response, 200, caseRecord)
      return
    }

    // ---- Phase 3: template stage CRUD (owner only) ----
    const templateStageReorderMatch = normalizedPath.match(
      /^\/api\/checklist-templates\/([^/]+)\/stages\/reorder$/,
    )
    if (templateStageReorderMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can reorder stages' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const templateId = templateStageReorderMatch[1]
      const payload = await readJsonBody(request)
      const stageIds = Array.isArray(payload?.stageIds)
        ? payload.stageIds.filter((id) => typeof id === 'string')
        : []
      const updated = await appDataStore.reorderTemplateStages(templateId, stageIds)
      if (!updated) {
        sendJson(response, 404, { error: 'Template not found' })
        return
      }
      await appDataStore.recordActivity(session.user.id, 'template_stages_reordered', updated.title)
      sendJson(response, 200, updated)
      return
    }

    // Append steps to a recurring template's stage — the "add to all future"
    // half of adding a task to a live recurring checklist. Deliberately NOT
    // owner-only: a team member assigned to the template's client may append
    // (never edit/remove) steps, so the person doing the work can keep the
    // recipe current. Standard (client-agnostic) blueprints stay owner-only.
    const templateStageAppendMatch = normalizedPath.match(
      /^\/api\/checklist-templates\/([^/]+)\/stages\/([^/]+)\/items$/,
    )
    if (templateStageAppendMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const templateId = templateStageAppendMatch[1]
      const stageId = templateStageAppendMatch[2]
      const data = await appDataStore.read()
      const template = (data.checklistTemplates ?? []).find((item) => item.id === templateId)
      if (!template) {
        sendJson(response, 404, { error: 'Template not found' })
        return
      }
      if (session.user.role !== 'owner') {
        if (template.isStandard || !template.clientId) {
          sendJson(response, 403, { error: 'Only owners can edit standard templates' })
          return
        }
        if (!visibleClientIdSet(session, data).has(template.clientId)) {
          sendJson(response, 403, { error: 'That client is not in your assigned list.' })
          return
        }
      }
      const payload = await readJsonBody(request)
      const titles = Array.isArray(payload?.titles)
        ? payload.titles.filter((t) => typeof t === 'string' && t.trim())
        : []
      if (titles.length === 0) {
        sendJson(response, 400, { error: 'titles must be a non-empty array of strings' })
        return
      }
      const created = await appDataStore.appendChecklistTemplateStageItems(
        templateId,
        stageId,
        titles,
      )
      if (created === null) {
        sendJson(response, 404, { error: 'Template stage not found' })
        return
      }
      for (const item of created) {
        await appDataStore.recordActivity(
          session.user.id,
          'template_item_added',
          `${template.title}: ${item.label}`,
        )
      }
      sendJson(response, 200, { items: created })
      return
    }

    const templateStageItemMatch = normalizedPath.match(
      /^\/api\/checklist-templates\/([^/]+)\/stages(?:\/([^/]+))?$/,
    )
    if (templateStageItemMatch) {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can update template stages' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const templateId = templateStageItemMatch[1]
      const stageId = templateStageItemMatch[2]

      if (!stageId && request.method === 'POST') {
        const payload = await readJsonBody(request)
        const result = await appDataStore.addTemplateStage(templateId, payload ?? {})
        if (!result) {
          sendJson(response, 404, { error: 'Template not found' })
          return
        }
        // Auto-grant: a freshly-added stage may have a non-owner assignee.
        if (result.stage?.assigneeId) {
          await appDataStore.grantClientVisibility(
            result.template.clientId,
            result.stage.assigneeId,
          )
        }
        await appDataStore.recordActivity(
          session.user.id,
          'template_stage_added',
          `${result.template.title}: ${result.stage.name}`,
        )
        sendJson(response, 201, result.template)
        return
      }

      if (stageId && request.method === 'PATCH') {
        const payload = await readJsonBody(request)
        const updated = await appDataStore.patchTemplateStage(templateId, stageId, payload ?? {})
        if (!updated) {
          sendJson(response, 404, { error: 'Stage not found' })
          return
        }
        const stage = (updated.stages ?? []).find((s) => s.id === stageId)
        // Auto-grant: if the stage's assigneeId was set to a non-owner, give
        // them visibility into the parent client.
        if (stage?.assigneeId) {
          await appDataStore.grantClientVisibility(updated.clientId, stage.assigneeId)
        }
        await appDataStore.recordActivity(
          session.user.id,
          'template_stage_edited',
          `${updated.title}: ${stage?.name ?? stageId}`,
        )
        sendJson(response, 200, updated)
        return
      }

      if (stageId && request.method === 'DELETE') {
        const updated = await appDataStore.removeTemplateStage(templateId, stageId)
        if (!updated) {
          sendJson(response, 404, { error: 'Stage not found' })
          return
        }
        await appDataStore.recordActivity(
          session.user.id,
          'template_stage_removed',
          `${updated.title}: ${stageId}`,
        )
        sendJson(response, 200, updated)
        return
      }

      sendJson(response, 405, { error: 'Method not allowed' })
      return
    }

    // ---- Wave 2: standard templates, apply/copy to client, on-demand generate ----

    // POST /api/checklist-templates/standard — create a standard (client-agnostic)
    // reusable blueprint template. Owner only. Declared before the parameterized
    // routes below so the literal `standard` segment isn't read as a template id.
    if (normalizedPath === '/api/checklist-templates/standard' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can create standard templates' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      const template = await appDataStore.createStandardTemplate(payload ?? {})
      await appDataStore.recordActivity(
        session.user.id,
        'standard_template_created',
        template.title,
      )
      sendJson(response, 201, template)
      return
    }

    // POST /api/checklist-templates/:id/match-plan-cadence — "Match plan" on the
    // client page (featreq-acdd0c84 B3): re-sync one client copy to its plan's
    // "How often". Owner only. Body: { planId }. A targeted store write, never the
    // bulk save; 409 with a sentence when the store refuses.
    const matchPlanCadenceMatch = normalizedPath.match(
      /^\/api\/checklist-templates\/([^/]+)\/match-plan-cadence$/,
    )
    if (matchPlanCadenceMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can change a checklist schedule' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      const planId = typeof payload?.planId === 'string' ? payload.planId : ''
      if (!planId) {
        sendJson(response, 400, { error: 'A plan is required' })
        return
      }
      let updated
      try {
        updated = payload.preview === true
          ? await appDataStore.matchTemplateToPlanCadence(matchPlanCadenceMatch[1],planId,{preview:true})
          : await appDataStore.matchTemplateToPlanCadence(matchPlanCadenceMatch[1], planId)
      } catch (error) {
        if (error instanceof PlanCadenceMatchError) {
          sendJson(response, 409, { error: error.reason, message: error.message })
          return
        }
        throw error
      }
      if (!updated) {
        sendJson(response, 404, { error: 'Template not found' })
        return
      }
      if (payload.preview !== true) broadcastDataChanged()
      sendJson(response, 200, updated)
      return
    }

    // POST /api/checklist-templates/:id/apply-to-client — copy a standard OR
    // regular template onto a client, producing a NEW regular client-bound
    // template. Body: { clientId, firstDueDate?, frequency? }.
    //
    // Owners may apply ANY template to ANY client. ACCOUNTANTS
    // (`senior_bookkeeper`) may apply a STANDARD blueprint to a client they are
    // assigned to — they could already see the blueprint library read-only and
    // were told to "ask an owner"; this lets them do it themselves. Bookkeepers
    // are unchanged and still ask.
    //
    // The two extra restrictions on non-owners are deliberate and enforced HERE,
    // not in the UI: a standard blueprint carries no other client's data, and the
    // target must be a client they are actually assigned to — otherwise this
    // endpoint would be a way to write into a client they cannot even see.
    const applyToClientMatch = normalizedPath.match(
      /^\/api\/checklist-templates\/([^/]+)\/apply-to-client$/,
    )
    if (applyToClientMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      const roleDenial = templateApplyRoleDenial(session.user)
      if (roleDenial) {
        sendJson(response, roleDenial.status, { error: roleDenial.error })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const sourceId = applyToClientMatch[1]
      const payload = await readJsonBody(request)
      const clientId = typeof payload?.clientId === 'string' ? payload.clientId : ''
      const firstDueDate =
        typeof payload?.firstDueDate === 'string' ? payload.firstDueDate : undefined
      const frequency = typeof payload?.frequency === 'string' ? payload.frequency : undefined
      if (!clientId) {
        sendJson(response, 400, { error: 'A target client is required' })
        return
      }
      const data = await appDataStore.read()
      const source = (data.checklistTemplates ?? []).find((t) => t.id === sourceId)
      if (!source) {
        sendJson(response, 404, { error: 'Template not found' })
        return
      }
      if (!data.clients.some((client) => client.id === clientId)) {
        sendJson(response, 400, { error: 'Invalid target client' })
        return
      }
      // Standard blueprints only, and only onto a client they are assigned to.
      // Scoped with the same visibility rule the rest of the app uses, so this
      // endpoint cannot become a side door into a client they cannot see.
      const scopeDenial = templateApplyScopeDenial({
        user: session.user,
        template: source,
        clientId,
        visibleClientIds: visibleClientIdSet(session, data),
      })
      if (scopeDenial) {
        sendJson(response, scopeDenial.status, { error: scopeDenial.error })
        return
      }
      const copy = await appDataStore.copyTemplateToClient(sourceId, {
        clientId,
        firstDueDate,
        frequency,
      })
      if (!copy) {
        sendJson(response, 404, { error: 'Template not found' })
        return
      }
      // Auto-grant: the copied template's assignee(s) gain client visibility.
      if (copy.assigneeId) {
        await appDataStore.grantClientVisibility(copy.clientId, copy.assigneeId)
      }
      for (const stage of copy.stages ?? []) {
        if (stage.assigneeId) {
          await appDataStore.grantClientVisibility(copy.clientId, stage.assigneeId)
        }
      }
      // A standard source is "applied"; a client-bound source is "copied".
      await appDataStore.recordActivity(
        session.user.id,
        source.isStandard ? 'template_applied_to_client' : 'template_copied_to_client',
        copy.title,
      )
      sendJson(response, 201, copy)
      return
    }

    // POST /api/checklist-templates/:id/generate — materialize a Stage-1
    // checklist instance from a template on demand ("Generate a task now" /
    // "Start the first one now" / "Start now" on the client page). Owner, or a
    // team member for a client they can see. Body: { dueDate?, next? } -
    // `next: true` starts the next occurrence on the recipe's own schedule.
    const templateGenerateMatch = normalizedPath.match(
      /^\/api\/checklist-templates\/([^/]+)\/generate$/,
    )
    if (templateGenerateMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const templateId = templateGenerateMatch[1]
      const payload = await readJsonBody(request)
      const dueDate = typeof payload?.dueDate === 'string' ? payload.dueDate : undefined
      const next = payload?.next === true
      const data = await appDataStore.read()
      const template = (data.checklistTemplates ?? []).find((t) => t.id === templateId)
      if (!template) {
        sendJson(response, 404, { error: 'Template not found' })
        return
      }
      if (template.isStandard) {
        sendJson(response, 400, {
          error: 'Standard templates cannot generate tasks — apply to a client first',
        })
        return
      }
      // Owners can generate any template; a non-owner can generate a recurring
      // task for a client they're assigned to — so staff can "get ahead" and
      // log time against an upcoming task before its instance exists.
      if (session.user.role !== 'owner') {
        const allowedClients = visibleClientIdSet(session, data)
        if (!template.clientId || !allowedClients.has(template.clientId)) {
          sendJson(response, 403, {
            error: 'You can only generate tasks for your assigned clients',
          })
          return
        }
        // A team member starts what the schedule WOULD make, early - never a
        // task the schedule itself would not: a repeating task that is switched
        // off, or one for a client who is no longer active. (The owner keeps
        // the wider button on the Repeating list, as before.)
        const held = retainedOpening(template)
        if (!template.active && (!held || openingExists(held,[data.checklists,data.recycledChecklists]) || (dueDate && dueDate !== held.dueDate && dueDate !== held.cycleDate))) {
          sendJson(response, 409, {
            error: 'This repeating task is switched off, so it cannot be started. Ask an owner to turn it on.',
          })
          return
        }
        if (inactiveClientIds(data.clients).has(template.clientId)) {
          sendJson(response, 409, {
            error: 'This client is not active, so its repeating tasks are not started.',
          })
          return
        }
      }
      let generated
      try {
        generated = await appDataStore.generateChecklistFromTemplateResult(templateId, { dueDate, next })
      } catch (error) {
        if (error instanceof NothingScheduledError) {
          sendJson(response, 409, { error: error.message })
          return
        }
        throw error
      }
      const checklist = generated ? generated.checklist : null
      if (!checklist) {
        sendJson(response, 400, {
          error: 'This template has no stages to generate from',
        })
        return
      }
      // START NOW that found one already started (two people, a retry) hands
      // it back as it is: no "created" activity row and no second "New task"
      // notice for something that is not new, and 200 rather than 201. Only
      // for `next`: the plain call ("Start the first one now" on a new recipe)
      // usually finds a row the browser has just made and saved, and its notice
      // here is the only one the person it is assigned to ever gets.
      if (next && !generated.created) {
        sendJson(response, 200, checklist)
        return
      }
      await appDataStore.recordActivity(
        session.user.id,
        'checklist_created',
        checklist.title,
      )
      if (checklist.assigneeId && checklist.assigneeId !== session.user.id) {
        await notify(appDataStore, checklist.assigneeId, 'task_assigned', {
          checklistId: checklist.id,
          message: `New task: ${checklist.title}`,
          link: `/checklists?focus=${checklist.id}`,
          appPublicUrl: getPublicAppUrl(request),
        })
      }
      sendJson(response, 201, checklist)
      return
    }

    // GET /api/clients/:id/billed-on-invoices — owner-only: the invoices this
    // client's work was billed ON, which for a SUB of a billing master is its
    // master's consolidated invoice rather than one of its own.
    //
    // Without this, Chemtrex's page shows no invoice for the month, which reads
    // as "we forgot to bill them" (plan §1). The figure is DERIVED — the sub's
    // subtotal of that invoice's lines — never a second money record, so it can
    // never disagree with the invoice it is quoted from. Owner-only because it
    // is money, on the same terms as every other invoice read.
    const billedOnMatch = normalizedPath.match(
      /^\/api\/clients\/([^/]+)\/billed-on-invoices$/,
    )
    if (billedOnMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see invoices' })
        return
      }
      const billedOnClientId = decodeURIComponent(billedOnMatch[1])
      // The period is a FILTER, and an absent one means "all of them" — the
      // client page asks for one month, History asks for the lot.
      const billedOnPeriod = requestUrl.searchParams.get('period') || ''
      if (billedOnPeriod && !/^\d{4}-\d{2}$/.test(billedOnPeriod)) {
        sendJson(response, 400, { error: 'period must look like 2026-08' })
        return
      }
      const billedOnInvoices = await appDataStore.listBilledOnInvoices(billedOnClientId, {
        period: billedOnPeriod || null,
      })
      sendJson(response, 200, { invoices: billedOnInvoices })
      return
    }

    // GET /api/clients/:id/invoice-count — owner-only: how many invoices (any
    // status, void included) this client has. The client page asks it to decide
    // whether to offer Delete (a client with invoices can only be made
    // inactive); invoices are not in the workspace payload, so the page cannot
    // count them itself. The bulk save enforces the same rule on its own.
    const invoiceCountMatch = normalizedPath.match(/^\/api\/clients\/([^/]+)\/invoice-count$/)
    if (invoiceCountMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see invoices' })
        return
      }
      const invoiceCount = await appDataStore.countClientInvoices(
        decodeURIComponent(invoiceCountMatch[1]),
      )
      sendJson(response, 200, { invoiceCount })
      return
    }

    // GET /api/clients/:id/retainers — owner-only: this client's retainer
    // position (featreq-9d3721d4): every retainer that is not void, with what
    // each was credited for. The client page's Retainer section reads it so a
    // recorded or sent retainer shows its amount instead of a blank form.
    // Read-only, and money, so owner-only like every other invoice read.
    const clientRetainersMatch = normalizedPath.match(/^\/api\/clients\/([^/]+)\/retainers$/)
    if (clientRetainersMatch && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can see invoices' })
        return
      }
      sendJson(response, 200, {
        retainers: await appDataStore.listClientRetainers(
          decodeURIComponent(clientRetainersMatch[1]),
        ),
      })
      return
    }

    // POST /api/clients/:id/start-onboarding — owner-only: open a client's
    // 3-stage onboarding case (Proposal → Onboarding → Client) and move the
    // client to 'proposal'. Mirrors the checklist-create endpoints' guards
    // (owner gate + CSRF + content-type). Idempotent: a 409 if the client
    // already has an onboarding case.
    const startOnboardingMatch = normalizedPath.match(
      /^\/api\/clients\/([^/]+)\/start-onboarding$/,
    )
    if (startOnboardingMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can start onboarding' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      // Body is unused (the action is parameterless), but read+discard it so
      // the request stream is drained consistently with other POSTs.
      await readJsonBody(request)
      const clientId = decodeURIComponent(startOnboardingMatch[1])
      // A client with no team yet: the case is the clicking owner's (Postgres
      // refuses a template or checklist with no assignee; featreq-13450031).
      const result = await appDataStore.startOnboarding(clientId, { fallbackAssigneeId: session.user.id })
      if (!result) {
        sendJson(response, 409, {
          error: 'Client not found, or onboarding already started',
        })
        return
      }
      await appDataStore.recordActivity(
        session.user.id,
        'onboarding_started',
        result.client?.name ?? clientId,
      )
      if (result.checklist?.assigneeId && result.checklist.assigneeId !== session.user.id) {
        await notify(appDataStore, result.checklist.assigneeId, 'task_assigned', {
          checklistId: result.checklist.id,
          message: `New task: ${result.checklist.title}`,
          link: `/checklists?focus=${result.checklist.id}`,
          appPublicUrl: getPublicAppUrl(request),
        })
      }
      sendJson(response, 201, result)
      return
    }

    // POST /api/clients/:id/lifecycle-stage — owner-only: retire a client
    // ("Mark inactive") or bring them back ("Reactivate"). Body: { stage }.
    //
    // A dedicated endpoint rather than the bulk app-data save because this is
    // an ACTION, not an edit: it has to land in the activity log so "who
    // retired this client, and when?" is answerable, and the bulk autosave is
    // a whole-workspace overwrite with no notion of individual intent.
    // Deliberately narrow — it sets the one flag and touches nothing else, so
    // Reactivate restores the client exactly as they were.
    const lifecycleStageMatch = normalizedPath.match(
      /^\/api\/clients\/([^/]+)\/lifecycle-stage$/,
    )
    if (lifecycleStageMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can change a client’s stage' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      const body = (await readJsonBody(request)) ?? {}
      const stage = String(body.stage ?? '')
      // Only the two retirement transitions go through here. Proposal /
      // onboarding stages belong to the onboarding case and its dropdown, and
      // letting this endpoint set them would give the sync two masters.
      if (stage !== 'inactive' && stage !== 'active') {
        sendJson(response, 400, { error: 'stage must be "inactive" or "active"' })
        return
      }
      const clientId = decodeURIComponent(lifecycleStageMatch[1])
      const updated = await appDataStore.setClientLifecycleStage(clientId, stage)
      if (!updated) {
        sendJson(response, 404, { error: 'Client not found' })
        return
      }
      await appDataStore.recordActivity(
        session.user.id,
        stage === 'inactive' ? 'client_marked_inactive' : 'client_reactivated',
        updated.name ?? clientId,
      )
      sendJson(response, 200, { client: updated })
      return
    }

    // ---- Phase 5: notifications API ----
    if (normalizedPath === '/api/notifications' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      const unreadOnly = requestUrl.searchParams.get('unreadOnly') === 'true'
      const limit = Math.min(Math.max(1, Number(requestUrl.searchParams.get('limit')) || 50), 500)
      // The bell stays in the topbar during a preview, so it must carry the
      // previewed person's mail rather than the owner's.
      const scoped = await previewScopedSession(request, session, response)
      if (!scoped) return
      const entries = await appDataStore.listNotifications(scoped.user.id, {
        limit,
        unreadOnly,
      })
      sendJson(response, 200, { entries })
      return
    }

    if (normalizedPath === '/api/notifications/unread-count' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      // Same reason as the list above: the badge counts the previewed
      // person's unread mail.
      const scoped = await previewScopedSession(request, session, response)
      if (!scoped) return
      const count = await appDataStore.unreadNotificationCount(scoped.user.id)
      sendJson(response, 200, { count })
      return
    }

    if (normalizedPath === '/api/notifications/read-all' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      const updated = await appDataStore.markAllNotificationsRead(session.user.id)
      sendJson(response, 200, { updated })
      return
    }

    // Per-user EMAIL notification preferences. Any signed-in user manages
    // their own; the catalog of toggle types is served alongside so the UI
    // and the notify() gate share one source of truth (lib/notification-prefs.js).
    if (normalizedPath === '/api/me/notification-prefs' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      const member = await appDataStore.getTeamMember(session.user.id)
      sendJson(response, 200, {
        types: EMAIL_PREF_TYPES.map(({ key, label, description }) => ({ key, label, description })),
        prefs: sanitizeEmailPrefs(member?.emailNotificationPrefs),
      })
      return
    }

    if (normalizedPath === '/api/me/notification-prefs' && request.method === 'PUT') {
      const session = await requireSession(request, response)
      if (!session) return
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      const clean = sanitizeEmailPrefs(payload?.prefs)
      const stored = await appDataStore.setEmailNotificationPrefs(session.user.id, clean)
      if (stored === null) {
        sendJson(response, 404, { error: 'User not found' })
        return
      }
      sendJson(response, 200, { prefs: stored })
      return
    }

    // Per-user Dashboard layout (panel order, shown/hidden, starts open or
    // collapsed). Any signed-in user reads and saves their own; the cleaner in
    // lib/dashboard-layout.js runs on both sides, keyed by the view their role
    // gets (owner or staff). In preview the GET answers the previewed person's.
    if (normalizedPath === '/api/me/dashboard-layout' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      const scoped = await previewScopedSession(request, session, response)
      if (!scoped) return
      const member = await appDataStore.getTeamMember(scoped.user.id)
      sendJson(response, 200, {
        layout: sanitizeDashboardLayout(member?.dashboardLayout, dashboardViewForRole(scoped.user.role)),
      })
      return
    }

    if (normalizedPath === '/api/me/dashboard-layout' && request.method === 'PUT') {
      const session = await requireSession(request, response)
      if (!session) return
      const contentType = String(request.headers['content-type'] || '')
      if (!contentType.toLowerCase().includes('application/json')) {
        sendJson(response, 415, { error: 'application/json required' })
        return
      }
      if (isCrossSiteOrigin(request)) {
        sendJson(response, 403, { error: 'Origin not allowed' })
        return
      }
      const payload = await readJsonBody(request)
      if (!isDashboardLayoutPayload(payload?.layout)) {
        sendJson(response, 400, { error: 'layout must be { version: 1, panels: [...] }' })
        return
      }
      const view = dashboardViewForRole(session.user.role)
      const clean = sanitizeDashboardLayout(payload?.layout, view)
      // The default is kept as NULL, so a panel added later lands in its
      // default place for anyone who never rearranged.
      const stored = await appDataStore.setDashboardLayout(
        session.user.id,
        isDefaultDashboardLayout(clean, view) ? null : clean,
      )
      if (stored === undefined) {
        sendJson(response, 404, { error: 'User not found' })
        return
      }
      sendJson(response, 200, { layout: clean })
      return
    }

    const notificationReadMatch = normalizedPath.match(/^\/api\/notifications\/([^/]+)\/read$/)
    if (notificationReadMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      const notificationId = notificationReadMatch[1]
      const updated = await appDataStore.markNotificationRead(notificationId, session.user.id)
      if (!updated) {
        sendJson(response, 404, { error: 'Notification not found' })
        return
      }
      sendJson(response, 200, updated)
      return
    }

    // ---- TOTP two-factor authentication ----

    const issuerForTotp = async () => {
      const firm = await appDataStore.getFirmSettings()
      return firm?.name || 'PB&J Strategic Accounting'
    }

    // Step 1: generate a candidate secret + QR. Caller must already hold
    // either an authenticated session (Settings -> "Enable two-factor") OR
    // the pending-2fa cookie (forced-setup flow on first login).
    if (normalizedPath === '/api/auth/totp/setup-init' && request.method === 'POST') {
      const cookies = parseCookies(request.headers.cookie)
      let userId = null
      const sessionId = cookies[sessionCookieName]
      if (sessionId) {
        const session = await appDataStore.getUserSession(sessionId)
        if (session) {
          userId = session.user.id
          appendSetCookie(response, buildSessionCookie(session.sessionId))
        }
      }
      if (!userId) {
        const pendingToken = cookies[pendingTwoFactorCookieName]
        if (pendingToken) {
          const pending = await appDataStore.getPendingTwoFactor(pendingToken)
          if (pending) userId = pending.userId
        }
      }
      if (!userId) {
        sendJson(response, 401, { error: 'Authentication required' })
        return
      }
      const totpState = await appDataStore.getUserTotpState(userId)
      if (!totpState) {
        sendJson(response, 404, { error: 'User not found' })
        return
      }
      const secret = generateSecret()
      await appDataStore.savePendingTotpSecret(userId, secret.base32)
      const issuer = await issuerForTotp()
      const otpauthUri = secret.otpauthUri(totpState.email || totpState.name, issuer)
      let qrSvg = ''
      let qrDataUrl = ''
      try {
        qrSvg = await QRCode.toString(otpauthUri, { type: 'svg', margin: 1, width: 220 })
        qrDataUrl = await QRCode.toDataURL(otpauthUri, { margin: 1, width: 220 })
      } catch (error) {
        console.error('[totp] QR render failed:', error?.message || error)
      }
      sendJson(response, 200, {
        secret: secret.base32,
        otpauthUri,
        qrSvg,
        qrDataUrl,
      })
      return
    }

    // Step 2: verify the user's first 6-digit code against the candidate
    // secret. On success: commit the secret, generate backup codes, return
    // them once. The pending-2fa cookie (if any) stays in place; the
    // /setup-complete endpoint clears it and issues the full session.
    if (normalizedPath === '/api/auth/totp/setup-verify' && request.method === 'POST') {
      const cookies = parseCookies(request.headers.cookie)
      let userId = null
      let viaSession = false
      const sessionId = cookies[sessionCookieName]
      if (sessionId) {
        const session = await appDataStore.getUserSession(sessionId)
        if (session) {
          userId = session.user.id
          viaSession = true
          appendSetCookie(response, buildSessionCookie(session.sessionId))
        }
      }
      if (!userId) {
        const pendingToken = cookies[pendingTwoFactorCookieName]
        if (pendingToken) {
          const pending = await appDataStore.getPendingTwoFactor(pendingToken)
          if (pending) userId = pending.userId
        }
      }
      if (!userId) {
        sendJson(response, 401, { error: 'Authentication required' })
        return
      }
      const payload = await readJsonBody(request)
      const code = typeof payload?.code === 'string' ? payload.code : ''
      const totpState = await appDataStore.getUserTotpState(userId)
      if (!totpState?.pendingTotpSecret) {
        sendJson(response, 400, { error: 'No setup in progress — start over.' })
        return
      }
      if (!verifyCode(totpState.pendingTotpSecret, code)) {
        sendJson(response, 400, { error: 'That code is not valid. Try the next one.' })
        return
      }
      const backup = generateBackupCodes(8)
      await appDataStore.commitTotp(userId, totpState.pendingTotpSecret, backup.hashed)
      await appDataStore.recordActivity(userId, 'totp_enabled', 'two-factor authentication')
      sendJson(response, 200, {
        ok: true,
        backupCodes: backup.plain,
        // Tell the client whether they still need /setup-complete (forced
        // flow) or can just close the modal (already-signed-in user).
        needsSessionFinalize: !viaSession,
      })
      return
    }

    // Step 3 (forced-setup flow only): clear the pending-2fa cookie and
    // issue the full session. Required so the client can't accidentally
    // skip the backup-codes screen.
    if (normalizedPath === '/api/auth/totp/setup-complete' && request.method === 'POST') {
      const pending = await requirePendingTwoFactor(request, response)
      if (!pending) return
      const consumed = await appDataStore.consumePendingTwoFactor(pending.token)
      if (!consumed) {
        sendJson(response, 401, { error: 'Two-factor session expired' })
        return
      }
      const ip = getClientIp(request)
      const ua = getUserAgent(request)
      const session = await appDataStore.createUserSession(consumed.userId, ua, ip)
      if (!session) {
        sendJson(response, 500, { error: 'Failed to create session' })
        return
      }
      appendSetCookie(response, clearPendingTwoFactorCookie())
      appendSetCookie(response, buildSessionCookie(session.sessionId))
      sendJson(response, 200, { ok: true, redirectTo: '/dashboard' })
      return
    }

    // Login challenge: the user enters the 6-digit code from their app.
    // Identifies the user via the pending-2fa cookie. Five failed attempts
    // lock the token (force them to request a fresh email link).
    if (normalizedPath === '/api/auth/totp/verify' && request.method === 'POST') {
      const pending = await requirePendingTwoFactor(request, response)
      if (!pending) return
      const payload = await readJsonBody(request)
      const code = typeof payload?.code === 'string' ? payload.code : ''
      const totpState = await appDataStore.getUserTotpState(pending.userId)
      if (!totpState?.totpEnabled || !totpState.totpSecret) {
        sendJson(response, 400, { error: 'Two-factor not enabled for this account' })
        return
      }
      if (!verifyCode(totpState.totpSecret, code)) {
        const attempts = await appDataStore.recordPendingTwoFactorAttempt(pending.token)
        const remaining = Math.max(0, 5 - attempts)
        if (attempts >= 5) {
          appendSetCookie(response, clearPendingTwoFactorCookie())
          sendJson(response, 423, {
            error: 'Too many attempts. Request a new sign-in link.',
          })
          return
        }
        sendJson(response, 400, {
          error: `That code is not valid. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
        })
        return
      }
      const consumed = await appDataStore.consumePendingTwoFactor(pending.token)
      if (!consumed) {
        sendJson(response, 401, { error: 'Two-factor session expired' })
        return
      }
      const ip = getClientIp(request)
      const ua = getUserAgent(request)
      const session = await appDataStore.createUserSession(consumed.userId, ua, ip)
      if (!session) {
        sendJson(response, 500, { error: 'Failed to create session' })
        return
      }
      appendSetCookie(response, clearPendingTwoFactorCookie())
      appendSetCookie(response, buildSessionCookie(session.sessionId))
      sendJson(response, 200, { ok: true, redirectTo: '/' })
      return
    }

    // Login challenge fallback: the user uses one of their backup codes.
    if (normalizedPath === '/api/auth/totp/verify-backup' && request.method === 'POST') {
      const pending = await requirePendingTwoFactor(request, response)
      if (!pending) return
      const payload = await readJsonBody(request)
      const code = typeof payload?.code === 'string' ? payload.code : ''
      const totpState = await appDataStore.getUserTotpState(pending.userId)
      if (!totpState?.totpEnabled) {
        sendJson(response, 400, { error: 'Two-factor not enabled for this account' })
        return
      }
      const result = verifyBackupCode(code, totpState.totpBackupCodes ?? [])
      if (!result.ok) {
        const attempts = await appDataStore.recordPendingTwoFactorAttempt(pending.token)
        const remaining = Math.max(0, 5 - attempts)
        if (attempts >= 5) {
          appendSetCookie(response, clearPendingTwoFactorCookie())
          sendJson(response, 423, {
            error: 'Too many attempts. Request a new sign-in link.',
          })
          return
        }
        sendJson(response, 400, {
          error: `Backup code not recognized. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
        })
        return
      }
      // Persist the shortened code list before issuing the session.
      await appDataStore.setTotpBackupCodes(pending.userId, result.updatedHashedList)
      await appDataStore.recordActivity(
        pending.userId,
        'totp_used_backup_code',
        `${result.updatedHashedList.length} codes left`,
      )
      const consumed = await appDataStore.consumePendingTwoFactor(pending.token)
      if (!consumed) {
        sendJson(response, 401, { error: 'Two-factor session expired' })
        return
      }
      const ip = getClientIp(request)
      const ua = getUserAgent(request)
      const session = await appDataStore.createUserSession(consumed.userId, ua, ip)
      if (!session) {
        sendJson(response, 500, { error: 'Failed to create session' })
        return
      }
      appendSetCookie(response, clearPendingTwoFactorCookie())
      appendSetCookie(response, buildSessionCookie(session.sessionId))
      sendJson(response, 200, {
        ok: true,
        redirectTo: '/',
        remainingBackupCodes: result.updatedHashedList.length,
      })
      return
    }

    // Status read for the Settings + Team pages.
    if (normalizedPath === '/api/auth/totp/status' && request.method === 'GET') {
      const session = await requireSession(request, response)
      if (!session) return
      const state = await appDataStore.getUserTotpState(session.user.id)
      sendJson(response, 200, {
        enabled: Boolean(state?.totpEnabled),
        remainingBackupCodes: Array.isArray(state?.totpBackupCodes)
          ? state.totpBackupCodes.length
          : 0,
        requiredForRole: session.user.role === 'owner',
      })
      return
    }

    // Disable: bookkeepers only. Owners are required to keep 2FA on.
    if (normalizedPath === '/api/auth/totp/disable' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role === 'owner') {
        sendJson(response, 403, { error: 'Owners are required to keep two-factor enabled.' })
        return
      }
      const payload = await readJsonBody(request)
      const code = typeof payload?.code === 'string' ? payload.code : ''
      const state = await appDataStore.getUserTotpState(session.user.id)
      if (!state?.totpEnabled || !state.totpSecret) {
        sendJson(response, 400, { error: 'Two-factor is not enabled.' })
        return
      }
      if (!verifyCode(state.totpSecret, code)) {
        sendJson(response, 400, { error: 'That code is not valid.' })
        return
      }
      await appDataStore.clearTotp(session.user.id)
      await appDataStore.recordActivity(session.user.id, 'totp_disabled', 'two-factor authentication')
      sendJson(response, 200, { ok: true })
      return
    }

    // Regenerate backup codes — current code required.
    if (normalizedPath === '/api/auth/totp/regenerate-backups' && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      const payload = await readJsonBody(request)
      const code = typeof payload?.code === 'string' ? payload.code : ''
      const state = await appDataStore.getUserTotpState(session.user.id)
      if (!state?.totpEnabled || !state.totpSecret) {
        sendJson(response, 400, { error: 'Two-factor is not enabled.' })
        return
      }
      if (!verifyCode(state.totpSecret, code)) {
        sendJson(response, 400, { error: 'That code is not valid.' })
        return
      }
      const backup = generateBackupCodes(8)
      await appDataStore.replaceTotpBackupCodes(session.user.id, backup.hashed)
      await appDataStore.recordActivity(
        session.user.id,
        'totp_backup_codes_regenerated',
        'two-factor authentication',
      )
      sendJson(response, 200, { ok: true, backupCodes: backup.plain })
      return
    }

    // Owner-only admin override: wipe a user's 2FA so they can re-enroll.
    const teamTotpResetMatch = normalizedPath.match(/^\/api\/team\/([^/]+)\/totp\/reset$/)
    if (teamTotpResetMatch && request.method === 'POST') {
      const session = await requireSession(request, response)
      if (!session) return
      if (session.user.role !== 'owner') {
        sendJson(response, 403, { error: 'Only owners can reset two-factor for team members' })
        return
      }
      const userId = teamTotpResetMatch[1]
      const target = await appDataStore.getTeamMember(userId)
      if (!target) {
        sendJson(response, 404, { error: 'Team member not found' })
        return
      }
      await appDataStore.clearTotp(userId)
      await appDataStore.recordActivity(
        session.user.id,
        'totp_reset_by_admin',
        target.name ?? userId,
      )
      sendJson(response, 200, { ok: true })
      return
    }

    // TODO Phase 6: monthly invoice cron
    // Each month on the 1st (or per-client schedule), iterate clients,
    // generate invoice draft, mark "ready_to_send", and call:
    //   notify(appDataStore, ownerUserId, 'invoice_ready', {
    //     clientId,
    //     message: 'Invoice ready to send for <client>',
    //     link: '/invoices?focus=<draftId>',
    //     appPublicUrl: getPublicAppUrl(request),
    //   })
    // The notify() abstraction + Resend wiring handle email delivery once
    // RESEND_API_KEY and EMAIL_FROM are set in Railway. No cron implementation
    // yet — leave this hook visible for the next milestone.

    // Nothing above matched. `/api/*` must fail loudly — falling through to the
    // SPA shell below would answer a typo'd or renamed endpoint with 200 + HTML,
    // which `response.ok` callers read as success and only notice when the JSON
    // parse blows up somewhere else. Everything else falls through to the SPA.
    if (normalizedPath.startsWith('/api/')) {
      sendJson(response, 404, { error: 'Not found' })
      return
    }

    const requestedFile = path.join(distDir, normalizedPath)
    const safePath = path.normalize(requestedFile)

    if (!safePath.startsWith(distDir)) {
      response.writeHead(403)
      response.end('Forbidden')
      return
    }

    if (existsSync(safePath)) {
      const fileStats = await stat(safePath)
      if (fileStats.isFile()) {
        sendFile(response, safePath)
        return
      }
    }

    sendFile(response, indexFile)
  } catch (error) {
    // A store write (template stage edits, standard templates, onboarding) that
    // could not get the workspace tables in time. Nothing was written; say so
    // plainly instead of a bare 500.
    if (error instanceof WorkspaceBusyError) {
      sendJson(response, 503, { error: 'workspace_busy', message: error.message })
      return
    }
    // A read-modify-write (template stage edit, standard template, copy onto a
    // client, onboarding) that found the workspace changed on every attempt.
    // Nothing was written. 503, not 409: the onboarding button reads a 409 as
    // "already started" and goes quiet, and this one is plainly worth retrying.
    if (error instanceof WorkspaceChangedError) {
      sendJson(response, 503, { error: 'workspace_changed', message: error.message })
      return
    }
    // A BILLING MASTER refusing a write is a fact about the data, not a server
    // fault. Four store guards throw it — time entries, checklists, template
    // applies and recurring reimbursements — and none of those handlers has a
    // catch of its own, so the mapping lives HERE rather than being copied into
    // four places that would each have to be remembered when a fifth is added.
    // The store's sentence is the whole answer: it names the client and the
    // thing it does not hold.
    if (error instanceof BillingMasterError) {
      sendJson(response, 409, { error: 'billing_master_refused', message: error.message })
      return
    }
    // THE WEEK LOCK (payroll approvals ship 3): every writer of time refuses a
    // week that is approved or paid by throwing this, from inside its own
    // transaction. Mapped HERE, once, like the billing master's refusal, so no
    // time route (create, edit, delete, split, the timer's save) can turn it
    // into a 500 or into its own "not saved" alarm.
    // The sentence depends on who is reading: an employee is told who approved the week and whom to tell.
    if (error instanceof PayrollWeekLockedError) {
      let role = 'staff'
      try {
        const reader = await appDataStore.getUserSession(parseCookies(request.headers.cookie)[sessionCookieName])
        if (reader?.user?.role === 'owner') role = 'owner'
      } catch {
        // An unreadable session is read as staff: the gentler words never offer a reopen.
      }
      sendPayrollWeekRefusal(response, error, role)
      return
    }
    if (sendPayrollWeekRefusal(response, error)) return
    console.error(error)
    sendJson(response, 500, { error: 'Server error' })
  }
})

await appDataStore.initialize()
// E-signatures left half-finished (the server stopped between SignWell's "completed" and marking the letter
// signed): say so in the log, so someone opens the letter in the app. Nothing is finishing in a fresh
// process, so the boot check has no cutoff; the hourly re-check leaves a 10 minute grace for work under way.
async function warnSignwellLeftFinishing(olderThanMs) {
  try {
    const ids = await appDataStore.listStuckSignatureRequestIds(olderThanMs)
    if (ids.length > 0) {
      console.warn(`[signwell] ${ids.length} e-signature request(s) were left finishing (${ids.join(', ')}) - open the letter in the app`)
    }
  } catch (error) {
    console.error('[signwell] could not check for e-signatures left finishing:', error?.message || error)
  }
}
await warnSignwellLeftFinishing(0)
const signwellFinishingJob = registerPeriodicJob('signwell-left-finishing', () =>
  warnSignwellLeftFinishing(10 * 60 * 1000),
)
const signwellFinishingTimer = setInterval(() => void runPeriodicJob(signwellFinishingJob), 60 * 60 * 1000)
// eSignatures.io upkeep, hourly (and a minute after boot; lib/esignatures-webhook.js, both never throw):
// it sends no expiry event, so a request still sent or viewed 30 days after it went out is marked expired;
// and a signed PDF that could not be kept is fetched again (a fresh link each time) for up to 3 days, after
// which the owners are told once.
const esignaturesExpiryJob = registerPeriodicJob('esignatures-upkeep', async () => {
  const expired = await expireEsignaturesRequests({ store: appDataStore })
  // No HTTP request here: the owner notice's link base comes from APP_PUBLIC_URL (or a blank host).
  const pdfs = await retryPendingEsignaturesPdfs(esignaturesFinishDeps({ headers: {} }))
  if (expired.length > 0 || pdfs.kept.length > 0 || pdfs.gaveUp.length > 0) broadcastDataChanged()
})
const esignaturesExpiryBootTimer = setTimeout(() => void runPeriodicJob(esignaturesExpiryJob), 60 * 1000)
const esignaturesExpiryTimer = setInterval(() => void runPeriodicJob(esignaturesExpiryJob), 60 * 60 * 1000)
// Bulletproof owner recovery: if `OWNER_BOOTSTRAP_PASSWORD` is set on the
// environment, ensure the first owner's password hash matches it. Lets an
// owner ALWAYS sign in via /owner → "Password" tab, even when email/Resend
// is broken. Idempotent — same value across reboots is a no-op.
await appDataStore.applyOwnerBootstrapPassword()

const localQboReview = process.env.QBO_ENVIRONMENT === 'sandbox' && process.env.NODE_ENV !== 'production'
server.listen(port, localQboReview ? '127.0.0.1' : '0.0.0.0', () => {
  console.log(`PBJ Strategic Accounting app listening on ${port}`)
})

// ---- Weekly digest scheduler (assistant Phase 3) ----
// Deterministic (no model call): on the configured weekday, email the owner
// the top automation opportunities from detectUsagePatterns, once per ISO
// week. A per-user marker (assistant_digest_state) prevents a second send if
// the process restarts. No-op unless Resend is configured; opt out with
// ASSISTANT_DIGEST=off. The weekday is ASSISTANT_DIGEST_DOW (0=Sun..6=Sat,
// default 1=Mon).
const DIGEST_WEEKDAY = Number.isFinite(Number(process.env.ASSISTANT_DIGEST_DOW))
  ? Math.max(0, Math.min(6, Number(process.env.ASSISTANT_DIGEST_DOW)))
  : 1
async function maybeSendWeeklyDigest() {
  try {
    if (String(process.env.ASSISTANT_DIGEST || '').toLowerCase() === 'off') return
    if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) return
    // The firm's day: at 9 pm Eastern on a Sunday the server's clock already
    // says Monday, which would send Monday's digest a night early.
    const firmDay = todayIso()
    if (new Date(`${firmDay}T12:00:00Z`).getUTCDay() !== DIGEST_WEEKDAY) return
    const weekKey = weekStartOf(firmDay)
    const members = await appDataStore.getTeamMembers()
    const owner = members.find((member) => member.role === 'owner')
    if (!owner?.email) return
    if ((await appDataStore.getLastDigestWeek(owner.id)) === weekKey) return
    const suggestions = detectUsagePatterns(await appDataStore.read()).slice(0, 3)
    if (suggestions.length === 0) return // retry next tick; only mark once actually sent
    const firm = await appDataStore.getFirmSettings().catch(() => null)
    const sent = await sendDigestEmail({
      to: owner.email,
      firmName: firm?.firmName,
      suggestions,
      appBaseUrl: process.env.APP_PUBLIC_URL,
    })
    if (sent) {
      await appDataStore.markDigestSent(owner.id, weekKey)
      console.log(`[assistant] weekly digest sent to owner (${suggestions.length} items)`)
    }
  } catch (error) {
    console.error('[assistant] weekly digest error:', error?.message || error)
  }
}
// Check hourly; the per-week marker keeps it to one send. First check shortly
// after boot so a restart on digest day still delivers.
const digestJob = registerPeriodicJob('weekly-digest', maybeSendWeeklyDigest)
const digestTimer = setInterval(() => void runPeriodicJob(digestJob), 60 * 60 * 1000)
digestTimer.unref?.()
// unref() returns the timer itself, so shutdown can still clear it.
const digestBootTimer = setTimeout(() => void runPeriodicJob(digestJob), 30 * 1000).unref?.()

// ---- Past-due invoice notices ----
// Deterministic, like the digest above: any invoice that has passed the firm's
// thirty-day line and that nobody has been told about yet earns ONE notice to
// every owner — bell always, email when they have not switched invoice alerts
// off. The line itself is 30 days from the day the invoice was first SENT
// (db/store.js recordInvoiceSent), and `pastDueInvoice` is the SAME rule the
// month run's Past due tab and the dashboard section use, so the three cannot
// tell her different things.
//
// It writes no status. `overdue` remains a status nothing writes; being late is
// derived from today's date every time it is asked, and this scheduler's only
// persistent trace is a `kind: 'past-due'` marker on the invoice's email log.
//
// Switch it off with INVOICE_PAST_DUE_NOTICES=off, the same shape as the
// digest's ASSISTANT_DIGEST=off above. This is the lever to reach for if the
// notices ever start arriving wrong — the marker is written only as a notice
// goes out, so switching this off buys time without spending the once-per-
// invoice marker on invoices nobody was ever told about.
//
// Server-side "today" is `todayIso()`, the firm's day (US Eastern). The browser's
// is its own local day, which the firm's staff keep in the same zone, so the two
// agree; passing a clock into the rule is what keeps both callers honest about
// which day they mean.
async function maybeNotifyPastDueInvoices() {
  try {
    if (String(process.env.INVOICE_PAST_DUE_NOTICES || '').toLowerCase() === 'off') return
    if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) return
    const today = todayIso()
    const invoices = await appDataStore.listInvoices()
    const late = invoices.filter(
      (invoice) =>
        pastDueInvoice(invoice, today) &&
        !(invoice.emailLog ?? []).some((entry) => entry?.kind === 'past-due'),
    )
    if (late.length === 0) return
    const owners = (await appDataStore.getTeamMembers()).filter(
      (member) => member.role === 'owner',
    )
    if (owners.length === 0) return

    for (const invoice of late) {
      const signal = pastDueInvoice(invoice, today)
      if (!signal) continue
      // The marker is written BEFORE anybody is notified, deliberately. If the
      // mail provider is having a bad afternoon and this throws, the worst case
      // is one owner missing one bell notice; marking afterwards would make the
      // worst case an alert about the same invoice every hour until it is paid.
      const marked = await appDataStore.recordInvoicePastDueNoticed(invoice.id, signal.dueDate)
      if (!marked) continue
      const pastDueClientName =
        (await appDataStore.getClientNameById(invoice.clientId).catch(() => '')) || 'a client'
      const amount = (Number(invoice.total) || 0).toFixed(2)
      for (const owner of owners) {
        // Per owner, per invoice. The marker above is already written, so a
        // throw out of here would cost every remaining notice in the batch AND
        // never be retried — one owner's bad address would silence the whole
        // morning's past-due list.
        try {
          await notify(appDataStore, owner.id, 'invoice_past_due', {
            message: `${invoice.number ?? invoice.id} · ${pastDueClientName} · $${amount} · due ${signal.dueDate}`,
            link: '/invoices',
            clientId: invoice.clientId,
            appPublicUrl: process.env.APP_PUBLIC_URL,
          })
        } catch (error) {
          console.error(
            `[invoices] past-due notice to ${owner.id} failed:`,
            error?.message || error,
          )
        }
      }
    }
  } catch (error) {
    console.error('[invoices] past-due notice failed:', error?.message || error)
  }
}
// Hourly; the per-invoice marker keeps it to one notice each. First check
// shortly after boot so a restart does not push a day's worth of them back an
// hour, and unref'd so it can never hold the process open.
const pastDueJob = registerPeriodicJob('past-due-notices', maybeNotifyPastDueInvoices)
const pastDueTimer = setInterval(() => void runPeriodicJob(pastDueJob), 60 * 60 * 1000)
pastDueTimer.unref?.()
// unref() returns the timer itself, so shutdown can still clear it.
const pastDueBootTimer = setTimeout(() => void runPeriodicJob(pastDueJob), 30 * 1000).unref?.()

// ---- Automatic invoice reminders (featreq-3f1d63b6) ----
// On the 15th, 20th, 25th and the last day of the month (the firm's day), at or
// after 9 am firm time, every client with an unpaid invoice gets the same short
// reminder the "Send reminder" button sends - same email, same pay link, same
// log entry, and a Payment failed invoice is cleared by it - until the invoice
// is paid. All of it lives in lib/invoice-auto-reminders.js; this is the timer
// and the owner summary. ONE send per invoice per firm day comes from the
// reminder rule itself (`reminded_today`), so the hourly ticks and a restart
// are safe with no marker of their own.
//
// Default ON (Brittany said yes). INVOICE_AUTO_REMINDERS=off (or false, 0, no,
// disabled; any case) switches it off; =preview plans the day and files ONLY the
// owner summary "Would remind: ...", emailing no client. A no-op without
// RESEND_API_KEY and a sending address (INVOICE_EMAIL_FROM or EMAIL_FROM).
// INVOICE_AUTO_REMINDER_MIN_DAYS (default 5) is how many firm days after an
// invoice's last real send the scheduler leaves it alone.
let autoReminderRunning = false
async function maybeSendAutoInvoiceReminders() {
  if (autoReminderRunning) return
  autoReminderRunning = true
  try {
    const appUrl = (process.env.APP_PUBLIC_URL || '').replace(/\/$/, '')
    const ownerList = async () =>
      (await appDataStore.getTeamMembers()).filter((member) => member.role === 'owner')
    await runAutoInvoiceReminders({
      store: appDataStore,
      sendEmail: sendInvoiceEmail,
      env: process.env,
      appUrl,
      stripeConfigured: isStripeConfigured(),
      // ONE ordinary notification per owner: names and amounts, no documents.
      notifyOwners: async (message) => {
        for (const owner of await ownerList()) {
          try {
            await notify(appDataStore, owner.id, AUTO_REMINDER_EVENT, {
              message,
              link: '/invoices',
              appPublicUrl: appUrl,
            })
          } catch (error) {
            console.error(`[auto-remind] summary to ${owner.id} failed:`, error?.message || error)
          }
        }
      },
      // A run that only had skips worth seeing (or is a preview) says so once a
      // day: a summary already filed for ANY owner today is the record.
      summaryAlreadySent: async (day) => {
        for (const owner of await ownerList()) {
          const recent = await appDataStore.listNotifications(owner.id, { limit: 100 })
          if (
            recent.some(
              (entry) =>
                entry.event === AUTO_REMINDER_EVENT &&
                String(entry.message).startsWith(`Automatic invoice reminders - ${day}`),
            )
          ) {
            return true
          }
        }
        return false
      },
    })
  } catch (error) {
    console.error('[auto-remind] run failed:', error?.message || error)
  } finally {
    autoReminderRunning = false
  }
}
// Hourly; the first check shortly after boot so a restart on a reminder day
// still delivers. Unref'd so it can never hold the process open.
const autoReminderJob = registerPeriodicJob('auto-invoice-reminders', maybeSendAutoInvoiceReminders)
const autoReminderTimer = setInterval(() => void runPeriodicJob(autoReminderJob), 60 * 60 * 1000)
autoReminderTimer.unref?.()
// unref() returns the timer itself, so shutdown can still clear it.
const autoReminderBootTimer = setTimeout(() => void runPeriodicJob(autoReminderJob), 30 * 1000).unref?.()

// ---- Graceful shutdown ----
// The Cloudflare container's restart route sends SIGTERM, waits up to 20 s for
// the process to leave, then destroys it (2026-10-22: "graceful=false,
// destroyed"). On SIGTERM or SIGINT: stop taking new connections, stop the
// hourly jobs, their first-run timers and every event-stream heartbeat, end the
// open event streams, let in-flight requests finish, end the Postgres pool
// (a no-op on the file backend), then exit 0. A 10 s backstop forces the exit if
// anything hangs, well inside the container's 20 s window. A signal that lands
// during boot, before this line runs, keeps Node's default (immediate) exit.
const SHUTDOWN_BACKSTOP_MS = 10_000
let shutdownStartedAt = 0
async function shutDown(signal) {
  if (shutdownStartedAt) return
  shutdownStartedAt = Date.now()
  const elapsed = () => Date.now() - shutdownStartedAt
  // Deliberately NOT unref'd: it is the one thing guaranteed to end the process.
  setTimeout(() => {
    console.log(`[shutdown] ${signal}: still busy after ${SHUTDOWN_BACKSTOP_MS} ms, forced exit - closed in ${elapsed()} ms`)
    process.exit(0)
  }, SHUTDOWN_BACKSTOP_MS)

  const closed = new Promise((resolve) => server.close(() => resolve()))
  for (const timer of [rateLimitSweepTimer, signwellFinishingTimer, esignaturesExpiryTimer, digestTimer, pastDueTimer, autoReminderTimer]) {
    clearInterval(timer)
  }
  for (const timer of [digestBootTimer, pastDueBootTimer, autoReminderBootTimer, esignaturesExpiryBootTimer]) clearTimeout(timer)
  for (const heartbeat of sseHeartbeats.values()) clearInterval(heartbeat)
  sseHeartbeats.clear()
  // An event stream never ends on its own, so server.close() would wait on it
  // forever. Destroy rather than end: an ended stream's keep-alive socket would
  // linger. The tab's EventSource reconnects (retry: 5000) to the next process.
  for (const client of sseClients) {
    try {
      client.destroy()
    } catch {
      // Already gone.
    }
  }
  sseClients.clear()
  // Idle keep-alive sockets would also hold server.close() open until they time out.
  server.closeIdleConnections?.()
  await closed
  try {
    await appDataStore.close()
  } catch (error) {
    console.error('[shutdown] could not end the database pool:', error?.message || error)
  }
  console.log(`[shutdown] ${signal}: stopped jobs, server and store closed in ${elapsed()} ms`)
  process.exit(0)
}
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => void shutDown(signal))
}

