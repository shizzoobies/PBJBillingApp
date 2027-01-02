import { reviewedInvoiceSnapshot } from '../../lib/reviewed-invoice.js'
import type { ComparisonInput, SavedComparison } from './scopeComparisons'
import {
  ApiError,
  type ActivityEntry,
  type AppData,
  type AutopayAttemptSummary,
  type AccountCredit,
  type AutopaySummary,
  type BillRateVersion,
  type CostRateVersion,
  type Checklist,
  type ChecklistSkip,
  type ChecklistTemplate,
  type ChecklistTemplateItem,
  type Client,
  type NewClientInput,
  type InvoiceAiReview,
  type PastDueInvoiceRow,
  type PersistedInvoice,
  type PersistedInvoiceLine,
  type ClientNote,
  type ClientPendingNote,
  type ClientScopeReview,
  type ClientScopeReviewAction,
  type ClientStatementAccount,
  type FeatureRequest,
  type FeatureRequestAttachment,
  type FeatureRequestType,
  type ItemDeletionRequest,
  type PendingTaskEdit,
  type FirmSettings,
  type NotificationEntry,
  type Package,
  type Proposal,
  type LetterListState,
  type LetterPreview,
  type LetterSendRecord,
  type LetterSendResponse,
  type LetterTemplateState,
  type Engagement,
  type EngagementKind,
  type EngagementPatch,
  type EngagementPreview,
  type EngagementSection,
  type EngagementSendResult,
  type SignatureRequest,
  type ClientSignedDocument,
  type EsignStatus,
  type EsignLetterPreview,
  type EngagementSignResult,
  type EngagementStatus,
  type EngagementView,
  type ProposalChatPatch,
  type ProposalPatch,
  type ProposalProspect,
  type ProposalQuestionnaire,
  type ProposalSnapshot,
  type QuestionnaireAnswers,
  type QuestionnaireEmailResult,
  type PublicFirmSettings,
  type ServiceCategory,
  type SessionUser,
  type TeamMember,
  type TeamSession,
  type RecurringReimbursement,
  type RecurringReimbursementFrequency,
  type Reimbursement,
  type TimeEntry,
  type TimesheetLock,
  type TotpSetupInit,
  type TotpStatus,
  type WaitingOnMeItem,
  type WeeklySubmission,
} from './types'
import type { GroupAllocationMode } from '../../lib/group-allocation.js'
import type { ScopeTag } from '../../lib/invoice-scope-retag.js'
import type { InvoiceEstimate } from '../../lib/invoice-estimate.js'
import type { WeekPlanEntry, WeekPlanMark } from '../../lib/week-plan.js'
import type { DenialPart, EntryMark, InvoicedFact, MarkPartners } from '../../lib/payroll-week-approvals.js'
import type { SkipReasonCategory } from '../../lib/checklist-skip.js'
import type { DashboardLayout } from '../../lib/dashboard-layout.js'
import type { QboCustomers, QboCustomerMapping, QboEmployees, QboMapping, QboPreview, QboSendResult, QboStatus } from './types'

async function qboRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await apiFetch(`/api/qbo/${path}`, { credentials: 'same-origin', ...init })
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    throw new ApiError(response.status, typeof body?.message === 'string' ? body.message : 'QuickBooks could not complete this request. Try again.', typeof body?.error === 'string' ? body.error : undefined)
  }
  if (!body) throw new Error('QuickBooks returned an unreadable response.')
  return body as T
}

const qboJson = (method: string, body: unknown, signal?: AbortSignal): RequestInit => ({
  method, signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})
export const fetchQboStatus = (signal?: AbortSignal) => qboRequest<QboStatus>('status', { signal })
export const connectQbo = (signal?: AbortSignal) => qboRequest<{ url: string }>('connect', qboJson('POST', {}, signal))
export const disconnectQbo = (signal?: AbortSignal) => qboRequest<unknown>('disconnect', qboJson('POST', {}, signal))
export const fetchQboEmployees = (signal?: AbortSignal) => qboRequest<QboEmployees>('employees', { signal })
export const saveQboMappings = (mappings: QboMapping[], expectedMappings: QboMapping[], expectedRealmId: string, signal?: AbortSignal) => qboRequest<{ mappings: QboMapping[] }>('mappings', qboJson('PUT', { mappings, expectedMappings, expectedRealmId }, signal))
export const fetchQboCustomers = (signal?: AbortSignal) => qboRequest<QboCustomers>('customers', { signal })
export const saveQboCustomerMappings = (mappings: QboCustomerMapping[], expectedMappings: QboCustomerMapping[], expectedRealmId: string, signal?: AbortSignal) => qboRequest<{ mappings: QboCustomerMapping[] }>('customer-mappings', qboJson('PUT', { mappings, expectedMappings, expectedRealmId }, signal))
export const previewQboHours = (periodStart: string, signal?: AbortSignal) => qboRequest<QboPreview>(`preview?periodStart=${encodeURIComponent(periodStart)}`, { signal })
export const sendQboHours = (periodStart: string, previewToken: string, signal?: AbortSignal) => qboRequest<QboSendResult>('send', qboJson('POST', { periodStart, previewToken }, signal))

/**
 * Module-level preview state: WHO the owner is previewing, not merely THAT
 * they are. `App` calls `setPreviewUser` whenever the previewed user changes,
 * and the central fetch wrapper tags every outgoing request with both
 * `X-Preview-Mode: 1` and `X-Preview-As: <id>`.
 *
 * The boolean header is the read-only guarantee — the server rejects any write
 * verb carrying it, so preview stays read-only even if a client-side guard is
 * missed. The identity header is the SCOPE: without it only
 * `GET /api/app-data?previewAs=` knew who was being previewed, so every page
 * that fetches its own endpoint (the Invoice Recap, the bell, the approval
 * queues) answered with the OWNER's data while the banner named a staffer.
 */
let previewUserId: string | null = null
const feedbackControllers = new Set<AbortController>()

export function createFeedbackAbortController() {
  const controller = new AbortController()
  feedbackControllers.add(controller)
  controller.signal.addEventListener('abort', () => feedbackControllers.delete(controller), { once: true })
  return controller
}

function cancelFeedbackOperations() {
  for (const controller of feedbackControllers) controller.abort()
}

export function setPreviewUser(id: string | null) {
  if (id !== previewUserId) cancelFeedbackOperations()
  previewUserId = id
}

/**
 * Central fetch wrapper. Identical to `fetch` except it injects the preview
 * headers while an owner is previewing another user.
 */
function apiFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  if (previewUserId === null) {
    return fetch(input, init)
  }
  const headers = new Headers(init.headers)
  headers.set('X-Preview-Mode', '1')
  headers.set('X-Preview-As', previewUserId)
  return fetch(input, { ...init, headers })
}

export async function fetchPracticeDesk(view: import('./desk').DeskView, month: string, signal: AbortSignal): Promise<import('./desk').Desk> {
  const res = await apiFetch('/api/assistant/practice-desk?' + new URLSearchParams({ view, month }), { signal, cache: 'no-store' })
  if (!res.ok) throw Error('Could not load owner records. Check your access and try again.')
  return res.json()
}

export async function savePracticeDecision(input: import('./desk').Decision) {
  const res = await apiFetch('/api/assistant/practice-desk', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  })
  if (!res.ok) throw Error((await res.json().catch(() => null))?.error || 'Check your connection and refresh to confirm the save.')
}

export async function fetchPracticeManager(signal: AbortSignal): Promise<import('./practice').Practice> {
  const response = await apiFetch('/api/assistant/practice-manager', { signal, cache: 'no-store' })
  if (!response.ok) throw new Error('Could not load Practice Manager.')
  return response.json()
}

type ScopeReviewClient = { clientId: string; name: string }

export type ClientScopeReviewRoster = {
  decemberYear: number | null
  reviews: (ScopeReviewClient & { year: number })[]
  missingStarts: ScopeReviewClient[]
  notYetDue: (ScopeReviewClient & { serviceStart: string; recordedStart: string | null; ownerSet: boolean })[]
}

export async function fetchClientScopeReviewRoster(signal?: AbortSignal): Promise<ClientScopeReviewRoster> {
  const response = await apiFetch('/api/client-scope-reviews/due', { credentials: 'same-origin', signal })
  if (!response.ok) throw new Error('Could not load annual scope reviews.')
  const result = await response.json() as Partial<ClientScopeReviewRoster> & Pick<ClientScopeReviewRoster, 'reviews'>
  const { decemberYear = null, reviews, missingStarts = [], notYetDue = [] } = result
  return { decemberYear, reviews, missingStarts, notYetDue }
}

export async function fetchFirmSettings(signal?: AbortSignal) {
  const response = await apiFetch('/api/firm-settings', { credentials: 'same-origin', signal })
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load firm settings (${response.status})`)
  }
  return (await response.json()) as FirmSettings
}

export async function updateFirmSettingsRequest(patch: Partial<FirmSettings>) {
  const response = await apiFetch('/api/firm-settings', {
    credentials: 'same-origin',
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  if (!response.ok) {
    // A refused follow-up question list (featreq-fccf901f) names every reason.
    const body = (await response.json().catch(() => null)) as
      | { error?: unknown; message?: unknown; problems?: unknown }
      | null
    const message =
      typeof body?.message === 'string' && body.message.trim()
        ? body.message
        : typeof body?.error === 'string'
          ? body.error
          : ''
    const error = new ApiError(
      response.status,
      message || `Failed to save firm settings (${response.status})`,
      typeof body?.error === 'string' ? body.error : undefined,
    )
    if (Array.isArray(body?.problems)) {
      error.problems = body.problems.filter((line): line is string => typeof line === 'string')
    }
    throw error
  }
  return (await response.json()) as FirmSettings
}

type FeeWording = import('../../lib/engagement-fee-wording.js').FeeWording

export async function saveFeeWordingRequest(wording: FeeWording, expected: FeeWording | null) {
  const response = await apiFetch('/api/engagement-fee-wording', {
    credentials: 'same-origin', method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ wording, expected }),
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new ApiError(response.status, body?.error || 'Could not save the fee wording.')
  }
  return (await response.json()) as FirmSettings
}

export async function fetchPublicFirmSettings(signal?: AbortSignal) {
  const response = await apiFetch('/api/firm-settings/public', {
    credentials: 'same-origin',
    signal,
  })
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load public firm settings (${response.status})`)
  }
  return (await response.json()) as PublicFirmSettings
}

/**
 * Header carrying the workspace staleness fingerprint (see
 * `lib/workspace-version.js` on the server).
 */
const WORKSPACE_VERSION_HEADER = 'X-Workspace-Version'

/**
 * The fingerprint of the workspace this tab last saw. Captured from every
 * `GET /api/app-data` and refreshed from every successful `PUT`, then echoed
 * back on the next save so the server can refuse a stale snapshot.
 *
 * Module-level (like `previewModeActive`) rather than React state: it is a
 * property of the last network exchange, not of the render tree, and every
 * read/write of it already funnels through the two functions below.
 */
let workspaceVersion: string | null = null

/**
 * Thrown when the server refuses a bulk save because this tab's snapshot is out
 * of date. Distinguished from the other 409 the endpoint can return (the
 * empty-payload guard) by the body's `error` code, because the two need very
 * different handling: this one is unrecoverable without a reload.
 */
export class StaleWorkspaceApiError extends ApiError {
  constructor(message: string) {
    super(409, message)
    this.name = 'StaleWorkspaceApiError'
  }
}

export class BillingMonthConflictApiError extends ApiError {}

/**
 * Thrown when the server refuses a bulk save because it would delete a client
 * that has time logged or invoices (409 `client_has_history`). Its own class,
 * NOT a `StaleWorkspaceApiError`: the tab's snapshot is not out of date, a
 * delete in it is simply not allowed. The caller stops retrying (the same save
 * would be refused again) and tells the owner to reload.
 */
export class ClientHasHistoryApiError extends ApiError {
  constructor(message: string) {
    super(409, message)
    this.name = 'ClientHasHistoryApiError'
  }
}

/**
 * Thrown when the server refuses a bulk save because a time entry in it carries a date that is not a
 * real day (400 `invalid_save_date`; payroll week lock). Nothing was saved. Like `ClientHasHistoryApiError`
 * it is NOT retryable: the same payload would be refused again, so the caller latches and says reload.
 */
export class InvalidSaveDateApiError extends ApiError {
  constructor(message: string) {
    super(400, message)
    this.name = 'InvalidSaveDateApiError'
  }
}

export async function fetchAppData(signal: AbortSignal, previewAs?: string | null) {
  const url = previewAs
    ? `/api/app-data?previewAs=${encodeURIComponent(previewAs)}`
    : '/api/app-data'
  const response = await apiFetch(url, { credentials: 'same-origin', signal })
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load app data (${response.status})`)
  }
  // Keep the previous token if the header is absent (e.g. the test fetch mock)
  // rather than clearing it — a null token is refused by the server.
  workspaceVersion = response.headers.get(WORKSPACE_VERSION_HEADER) ?? workspaceVersion

  return (await response.json()) as AppData
}

/**
 * Saves the workspace. Resolves `{ refetch: true }` when the server changed
 * the workspace beyond what this tab sent (a pending note attached to a
 * checklist), so the caller can ask for its normal live-sync refetch.
 */
export async function saveAppData(data: AppData): Promise<{ refetch: boolean }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (workspaceVersion) {
    headers[WORKSPACE_VERSION_HEADER] = workspaceVersion
  }
  const response = await apiFetch('/api/app-data', {
    credentials: 'same-origin',
    method: 'PUT',
    headers,
    body: JSON.stringify(data),
  })

  if (!response.ok) {
    if (response.status === 409) {
      const body = await response.json().catch(() => null)
      const code = (body as { error?: string } | null)?.error
      if (code === 'stale_workspace') {
        // Adopt the server's current fingerprint so a subsequent reload-free
        // recovery path (if one is ever added) starts from the truth.
        workspaceVersion = response.headers.get(WORKSPACE_VERSION_HEADER) ?? workspaceVersion
        throw new StaleWorkspaceApiError(
          (body as { message?: string } | null)?.message ??
            'This tab is out of date — please reload.',
        )
      }
      if (code === 'billing_month_conflict') {
        throw new BillingMonthConflictApiError(409, body.message)
      }
      if (code === 'client_has_history') {
        throw new ClientHasHistoryApiError(
          (body as { message?: string } | null)?.message ??
            'A client with time logged or invoices cannot be deleted. Reload and mark it inactive instead.',
        )
      }
      // The OTHER 409 (the empty-payload guard) already consumed the body
      // above, so safeErrorMessage below would read nothing — use `body`.
      const parsed = body as { message?: string; error?: string } | null
      throw new ApiError(
        response.status,
        parsed?.message || parsed?.error || `Failed to save app data (${response.status})`,
      )
    }
    if (response.status === 400) {
      const body = (await response.clone().json().catch(() => null)) as { error?: string; message?: string } | null
      if (body?.error === 'invalid_save_date') {
        throw new InvalidSaveDateApiError(body.message ?? 'A time entry in this save has a date that is not a real day, so nothing was saved. Reload and try again.')
      }
    }
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to save app data (${response.status})`)
  }
  // The write moved the fingerprint; adopt the new one or this tab's very next
  // save would be refused as stale against its own change.
  workspaceVersion = response.headers.get(WORKSPACE_VERSION_HEADER) ?? workspaceVersion
  let refetch = false
  try {
    refetch = ((await response.json()) as { refetch?: boolean } | null)?.refetch === true
  } catch {
    // An empty or non-JSON body just means "nothing to refetch".
  }
  return { refetch }
}

export async function fetchSession(signal: AbortSignal) {
  const response = await apiFetch('/api/session', { credentials: 'same-origin', signal })
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load session (${response.status})`)
  }

  return (await response.json()) as { user: SessionUser | null }
}

/**
 * Email-gated sign-in: request a sign-in link. The server always returns the
 * same generic ok response so callers cannot infer whether the email is
 * registered or whether the role hint matched.
 */
/**
 * Send a magic sign-in link to the given email. The server no longer
 * cares about role — it looks the user up in the DB and sends to anyone
 * with a real account. Response is always a generic "ok" (no enumeration
 * of which addresses are registered).
 */
export async function requestSignInLink(email: string) {
  const response = await apiFetch('/api/auth/request-link', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  })

  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to request sign-in link (${response.status})`)
  }

  return (await response.json()) as { ok: boolean; message: string }
}

/**
 * Password sign-in. Returns the server's `next` directive so the caller
 * can route to home / two-factor / two-factor-setup. The session cookie
 * (or pending-2FA cookie) is set as a side effect — same-origin, no
 * additional handling needed by the caller. Errors carry a real message
 * (invalid creds, rate-limited, etc.) so the form can render it.
 */
export type PasswordSignInResult = {
  next: 'home' | 'two-factor' | 'two-factor-setup'
}

export async function signInWithPasswordRequest(email: string, password: string) {
  const response = await apiFetch('/api/auth/sign-in-with-password', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })

  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Sign-in failed (${response.status})`,
    )
  }

  return (await response.json()) as PasswordSignInResult
}

/**
 * Mint a one-time desktop-app sign-in handoff. The server returns a
 * pbjsa:// URL carrying a fresh single-use login token for THIS session's
 * user; navigating to it launches the installed Windows app signed in.
 * (The shell keeps its own cookie jar, so the browser session can't just
 * be shared — the token rides the normal /verify flow, TOTP included.)
 */
export async function desktopHandoffRequest() {
  const response = await apiFetch('/api/auth/desktop-handoff', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })

  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Could not prepare the desktop sign-in (${response.status})`,
    )
  }

  return (await response.json()) as { url: string }
}

/**
 * Set or change the caller's own password. Session cookie is the
 * authorization. SECURITY (M4): once the user has set their own password the
 * server requires `currentPassword` and verifies it before allowing the
 * change (so a hijacked session can't silently lock the real user out). On a
 * first-time set — a magic-link user still on the random default — the server
 * ignores `currentPassword` and a valid session is enough. The caller always
 * passes the field (empty string when the user hasn't filled it in); the
 * server enforces a minimum length on the new password.
 */
export async function changePasswordRequest(newPassword: string, currentPassword = '') {
  const response = await apiFetch('/api/auth/change-password', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ newPassword, currentPassword }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to change password (${response.status})`,
    )
  }
  return (await response.json()) as { ok: true }
}

export async function logoutSession() {
  cancelFeedbackOperations()
  const response = await apiFetch('/api/logout', {
    credentials: 'same-origin',
    method: 'POST',
  })

  if (!response.ok && response.status !== 204) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to log out (${response.status})`)
  }
}

export async function createTimeEntry(entry: Omit<TimeEntry, 'id' | 'approvalStatus'>) {
  const response = await apiFetch('/api/time-entries', {
    credentials: 'same-origin',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(entry),
  })

  if (!response.ok) {
    // Surface the server's own sentence — the weekly-submission gate and the
    // month lock both refuse with a message that tells the person exactly how
    // to unblock themselves ("submit the week of August 9…"). Swallowing it
    // into a generic string turned a self-service nudge into a support email.
    const failure = await timeEntryFailure(response)
    const error = new ApiError(
      response.status,
      failure.message || `Failed to create time entry (${response.status})`,
      failure.code,
    )
    // A refused repeat of a timer names the entry the first save made.
    if (failure.entry) error.timeEntry = failure.entry
    throw error
  }

  return (await response.json()) as TimeEntry
}

/**
 * A time-entry refusal, read once: the sentence for a person, the machine code
 * when the server sent BOTH (with `error` alone, `error` IS the sentence and
 * there is no code), and the entry a refused repeat of a timer names.
 */
async function timeEntryFailure(
  response: Response,
): Promise<{ message: string; code?: string; entry?: TimeEntry }> {
  try {
    const body = await response.json()
    const sentence = body && typeof body.message === 'string' && body.message.trim() ? body.message : ''
    const errorText = body && typeof body.error === 'string' ? body.error : ''
    const entry =
      body && body.entry && typeof body.entry === 'object' && typeof body.entry.id === 'string'
        ? (body.entry as TimeEntry)
        : undefined
    return {
      message: sentence || errorText,
      ...(sentence && errorText ? { code: errorText } : {}),
      ...(entry ? { entry } : {}),
    }
  } catch {
    return { message: '' }
  }
}

export async function updateTimeEntryRequest(
  entryId: string,
  patch: {
    minutes?: number
    description?: string
    billable?: boolean
    clientId?: string
    isAdministrative?: boolean
    /** Out-of-scope one-off work. Owner-settable on anyone's entry at review. */
    isAdhoc?: boolean
    taskId?: string | null
    date?: string
    startAt?: string
    endAt?: string
    sessions?: { startAt: string; endAt: string }[]
    employeeId?: string
  },
) {
  const response = await apiFetch(`/api/time-entries/${encodeURIComponent(entryId)}`, {
    credentials: 'same-origin',
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  if (!response.ok) {
    const failure = await timeEntryFailure(response)
    throw new ApiError(
      response.status,
      failure.message || `Failed to update time entry (${response.status})`,
      failure.code,
    )
  }
  return (await response.json()) as TimeEntry
}

/**
 * Split a time entry across clients in ONE atomic server call: the slices are
 * created and the source entry removed together, or nothing changes at all.
 * Replaces the old create-loop-then-delete that could leave both halves behind.
 *
 * `clientIds` names the targets for a REGULAR client entry. An unsplit group
 * holding block ignores it — its member clients were fixed when the timer
 * started, and the server refuses any other target for one.
 */
export async function splitTimeEntryRequest(
  entryId: string,
  body: {
    mode: GroupAllocationMode
    customMinutes?: Record<string, number>
    clientIds?: string[]
  },
) {
  const response = await apiFetch(`/api/time-entries/${encodeURIComponent(entryId)}/split`, {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to split time entry (${response.status})`)
  }
  return (await response.json()) as { created: TimeEntry[]; deletedId: string }
}

/**
 * Adjust an EXISTING split: hand the server the whole new distribution and it
 * replaces the group's slices with it, in one transaction, under the same group
 * id. The total is allowed to change — an adjustment is a correction — and
 * dropping to a single client is allowed too (that's "unsplit this back to one
 * client"), unlike creating a split.
 */
export async function adjustSplitGroupRequest(
  groupId: string,
  body: {
    mode: GroupAllocationMode
    allocations: { clientId: string; minutes: number }[]
  },
) {
  const response = await apiFetch(
    `/api/time-entries/split-groups/${encodeURIComponent(groupId)}/adjust`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to adjust split (${response.status})`)
  }
  return (await response.json()) as {
    created: TimeEntry[]
    deletedIds: string[]
    groupId: string
  }
}

export async function deleteTimeEntryRequest(entryId: string) {
  const response = await apiFetch(`/api/time-entries/${encodeURIComponent(entryId)}`, {
    credentials: 'same-origin',
    method: 'DELETE',
  })
  if (!response.ok && response.status !== 204) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to delete time entry (${response.status})`)
  }
}

// ---- Payroll review, ship 2 (featreq-0b4e42a1) ----

/** One denied entry (or block) as the page lists it: never the full stored copy. */
export type PayrollDenial = {
  id: string
  deniedBy: string
  deniedByName: string
  deniedAt: string
  note: string
  hours: number
  parts: DenialPart[]
}

/** One person's week row: her marks on entries and what she removed. */
export type PayrollWeekRow = {
  id: string
  userId: string
  weekStart: string
  status: 'open' | 'approved' | 'paid'
  approvedBy?: string | null
  approvedAt?: string | null
  /** At approval: the server's own hours, and cost and billable cents AS THE SCREEN SHOWED THEM. */
  totals?: { hours: number; costCents: number | null; billableCents: number | null; entries: number } | null
  /** At approval: `{ <entry id>: <signature> }`. */
  entrySignatures?: Record<string, string>
  history?: PayrollWeekHistory[]
  entryMarks: Record<string, EntryMark>
  deniedEntries: PayrollDenial[]
  updatedAt: string | null
}

/** One line of a week's history: approved, reopened (with a reason) or paid. */
export type PayrollWeekHistory = {
  action: 'approved' | 'reopened' | 'paid'
  by?: string
  byName?: string
  at?: string
  reason?: string
  totals?: { hours: number; costCents: number | null; billableCents: number | null; entries: number }
}

export type PayrollWeekState = {
  weekStart: string
  weeks: PayrollWeekRow[]
  /** Which months' invoices already bill whose time (read only; for the deny confirm's warning). */
  invoiced?: InvoicedFact[]
  /** The capability marker: a server that does not send `approve`, `reopen` and `paid` does not know those routes (a deploy hand-over). */
  actions: { ok: boolean; sendBack: boolean; deny: boolean; undo: boolean; approve?: boolean; reopen?: boolean; paid?: boolean }
}

async function payrollWeekPost<T>(path: string, body: unknown): Promise<T> {
  const response = await apiFetch(path, {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `That did not save (${response.status}). Reload and try again.`)
  }
  return (await response.json()) as T
}

/**
 * Owner-only: every person's row for one week. NULL when the server does not
 * know these routes (404: an older server during a deploy hand-over) or will
 * not answer them: the page then stays the read-only screen, with no button
 * that would not save.
 */
export async function fetchPayrollWeekRequest(weekStart: string, signal?: AbortSignal): Promise<PayrollWeekState | null> {
  const response = await apiFetch(`/api/payroll-weeks?week=${encodeURIComponent(weekStart)}`, {
    credentials: 'same-origin',
    signal,
  })
  if (!response.ok) return null
  const body = (await response.json()) as Partial<PayrollWeekState>
  if (!body || !Array.isArray(body.weeks) || !body.actions) return null
  return body as PayrollWeekState
}

export function markPayrollEntryRequest(body: {
  entryId: string
  signature?: string
  flags?: string[]
  partners?: MarkPartners
  remove?: boolean
}) {
  return payrollWeekPost<{ week: PayrollWeekRow }>('/api/payroll-weeks/marks', body)
}

export function sendBackPayrollEntryRequest(body: { entryId: string; signature: string; note: string }) {
  return payrollWeekPost<{ entry: TimeEntry; week: PayrollWeekRow | null }>('/api/payroll-weeks/send-back', body)
}

export function denyPayrollEntryRequest(body: { entryId: string; signatures: Record<string, string>; note: string }) {
  return payrollWeekPost<{ removedIds: string[]; denial: PayrollDenial; week: PayrollWeekRow }>('/api/payroll-weeks/deny', body)
}

export function undoPayrollDenialRequest(body: { userId: string; weekStart: string; denialId: string }) {
  return payrollWeekPost<{ restored: TimeEntry[]; week: PayrollWeekRow }>('/api/payroll-weeks/undo', body)
}

// ---- Payroll approvals, ship 3 (featreq-2f5e9874) ----

/** Approve week for one person: the signature of every entry the page looked at and the totals it showed. */
export function approvePayrollWeekRequest(body: {
  userId: string
  weekStart: string
  signatures: Record<string, string>
  totals: { hours: number; costCents: number | null; billableCents: number | null; entries: number }
}) {
  return payrollWeekPost<{ week: PayrollWeekRow; stampedIds: string[]; approvedBy: string; approvedAt: string | null }>(
    '/api/payroll-weeks/approve',
    body,
  )
}

/** Reopen an approved week; a reason is required. */
export function reopenPayrollWeekRequest(body: { userId: string; weekStart: string; reason: string }) {
  return payrollWeekPost<{ week: PayrollWeekRow }>('/api/payroll-weeks/reopen', body)
}

/** What marking a pay period paid said about one person. */
export type PayrollPaidResult = {
  userId: string
  ok: boolean
  state: 'paid' | 'not_ready' | 'no_time'
  weeks?: PayrollWeekRow[]
  hours?: number
  missing?: number[]
}

/** Mark the pay period that starts on `periodStart` paid for these people (no undo). */
export function markPayrollPaidRequest(body: { userIds: string[]; periodStart: string }) {
  return payrollWeekPost<{ periodStart: string; periodEnd: string; results: PayrollPaidResult[]; paidUserIds: string[] }>(
    '/api/payroll-weeks/paid',
    body,
  )
}

/** Owner-only: lock a month for an employee (auto-approves pending entries). */
export async function lockTimesheetRequest(userId: string, period: string) {
  const response = await apiFetch('/api/timesheets/lock', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, period }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to lock timesheet (${response.status})`)
  }
  return (await response.json()) as { ok: boolean; lock: TimesheetLock | null }
}

/** Owner-only: unlock a previously locked month for an employee. */
export async function unlockTimesheetRequest(userId: string, period: string) {
  const response = await apiFetch('/api/timesheets/unlock', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, period }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to unlock timesheet (${response.status})`)
  }
  return (await response.json()) as { ok: boolean; removed: boolean }
}

/**
 * Submit the caller's own Sun-Sat week for owner review. The server takes
 * the userId from the session, so the body only carries `weekStart` (the
 * Sunday that anchors the week, YYYY-MM-DD). Re-submitting an already
 * pending or rejected week upgrades the same row back to pending.
 */
export async function submitWeeklyTimesheetRequest(weekStart: string) {
  const response = await apiFetch('/api/timesheets/weekly-submissions', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ weekStart }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to submit weekly timesheet (${response.status})`,
    )
  }
  return (await response.json()) as WeeklySubmission
}

// ---- "To 100%" setup-issue ignore list (owner-only) ----

/** The setup-issue ids the owner has ignored. */
export async function fetchDismissedSetupIssues(): Promise<string[]> {
  const response = await apiFetch('/api/setup/dismissed', { credentials: 'same-origin' })
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load ignored items (${response.status})`)
  }
  return ((await response.json()) as { ids: string[] }).ids ?? []
}

/** Ignore (dismiss) one setup issue by its stable id. */
export async function dismissSetupIssueRequest(issueId: string): Promise<void> {
  const response = await apiFetch('/api/setup/dismissed', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ issueId }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to ignore item (${response.status})`)
  }
}

/** Restore (un-ignore) one setup issue. */
export async function restoreSetupIssueRequest(issueId: string): Promise<void> {
  const response = await apiFetch(`/api/setup/dismissed/${encodeURIComponent(issueId)}`, {
    credentials: 'same-origin',
    method: 'DELETE',
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to restore item (${response.status})`)
  }
}

/** Owner-only: create a new reimbursement line on a client. */
export async function addReimbursementRequest(input: {
  clientId: string
  date: string
  description: string
  amount: number
}) {
  const response = await apiFetch('/api/reimbursements', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to add reimbursement (${response.status})`,
    )
  }
  return (await response.json()) as Reimbursement
}

/** Owner-only: update an existing reimbursement. Patch fields are optional. */
export async function updateReimbursementRequest(
  id: string,
  patch: { date?: string; description?: string; amount?: number },
) {
  const response = await apiFetch(`/api/reimbursements/${encodeURIComponent(id)}`, {
    credentials: 'same-origin',
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to update reimbursement (${response.status})`,
    )
  }
  return (await response.json()) as Reimbursement
}

/** Owner-only: delete a reimbursement. */
export async function deleteReimbursementRequest(id: string) {
  const response = await apiFetch(`/api/reimbursements/${encodeURIComponent(id)}`, {
    credentials: 'same-origin',
    method: 'DELETE',
  })
  if (!response.ok && response.status !== 204) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to delete reimbursement (${response.status})`,
    )
  }
}

/**
 * Owner-only subscription plan delete. Returns the affected client ids so
 * the caller can flip their `planId` to null locally — the FK already does
 * that server-side via `on delete set null`.
 */
export async function deletePlanRequest(id: string) {
  const response = await apiFetch(`/api/plans/${encodeURIComponent(id)}`, {
    credentials: 'same-origin',
    method: 'DELETE',
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to delete plan (${response.status})`,
    )
  }
  return (await response.json()) as { removedPlanId: string; unlinkedClientIds: string[] }
}

/* -------------------------------------------------------------------------- */
/* Packages (featreq-f890f05b)                                                */
/* -------------------------------------------------------------------------- */
/*
 * Packages are ENDPOINT-MANAGED — they are not in the bulk workspace payload,
 * so every page that shows them fetches them. Owner-only on the server; these
 * helpers do not re-check the role, they just report what it said.
 */

/** Owner-only: the firm's packages. */
export async function listPackagesRequest(): Promise<Package[]> {
  const response = await apiFetch('/api/packages', { credentials: 'same-origin' })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to load packages (${response.status})`)
  }
  const body = (await response.json()) as { packages?: Package[] }
  return Array.isArray(body.packages) ? body.packages : []
}

/** Owner-only: create a package. Needs a name and at least two plans. */
export async function createPackageRequest(input: {
  name: string
  description?: string
  planIds: string[]
  templateIds?: string[]
}): Promise<Package> {
  const response = await apiFetch('/api/packages', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to create package (${response.status})`)
  }
  return (await response.json()) as Package
}

/** Owner-only: patch a package. A field left out is not a statement about it. */
export async function updatePackageRequest(
  id: string,
  patch: Partial<Pick<Package, 'name' | 'description' | 'planIds' | 'templateIds'>>,
): Promise<Package> {
  const response = await apiFetch(`/api/packages/${encodeURIComponent(id)}`, {
    credentials: 'same-origin',
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to save package (${response.status})`)
  }
  return (await response.json()) as Package
}

/** Owner-only: delete a package. Nothing it ever applied is undone. */
export async function deletePackageRequest(id: string): Promise<void> {
  const response = await apiFetch(`/api/packages/${encodeURIComponent(id)}`, {
    credentials: 'same-origin',
    method: 'DELETE',
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to delete package (${response.status})`)
  }
}

/**
 * One AI-proposed checklist for a package. Nothing here exists yet — a
 * proposal is a suggestion until the owner ticks it and confirms.
 */
export type PackageChecklistProposal = {
  title: string
  frequency: string
  dueDayOfMonth?: number
  steps: Array<{ title: string }>
  /** One sentence to the owner: why this package needs it. She reads it to decide. */
  why: string
}

/**
 * Owner-only: ask the AI what checklists this package is missing. Creates
 * NOTHING — the answer is proposals, and `createSuggestedChecklistsRequest` is
 * the only thing that turns one into a blueprint.
 */
export async function suggestPackageChecklistsRequest(
  packageId: string,
): Promise<PackageChecklistProposal[]> {
  const response = await apiFetch(
    `/api/packages/${encodeURIComponent(packageId)}/suggest-checklists`,
    { credentials: 'same-origin', method: 'POST' },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Could not suggest checklists (${response.status})`,
    )
  }
  const body = (await response.json()) as { proposals?: PackageChecklistProposal[] }
  return Array.isArray(body.proposals) ? body.proposals : []
}

/**
 * Owner-only: create the proposals she confirmed as standard blueprints and
 * attach them to the package. This is the only write in the suggest flow.
 */
export async function createSuggestedChecklistsRequest(
  packageId: string,
  proposals: PackageChecklistProposal[],
): Promise<{ package: Package; templates: Array<{ id: string; title: string }> }> {
  const response = await apiFetch(
    `/api/packages/${encodeURIComponent(packageId)}/create-suggested`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ proposals }),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Could not create those checklists (${response.status})`,
    )
  }
  return (await response.json()) as {
    package: Package
    templates: Array<{ id: string; title: string }>
  }
}

/** What applying a package actually did — the inline result the client page shows. */
export type ApplyPackageResult = {
  client: Client
  addedPlanIds: string[]
  clonedTemplateIds: string[]
  skippedTemplateIds: string[]
  /** Checklists the client already had that the apply tied to the package's blueprints. */
  linkedTemplateIds?: string[]
  /** Blueprints left alone (more than one existing match, or one on a differing schedule). */
  ambiguousTemplateIds?: string[]
  /** The part of `ambiguousTemplateIds` whose one match runs on a differing schedule. */
  scheduleDiffersTemplateIds?: string[]
}

/**
 * Owner-only: apply a package to a client. Adds its plans and copies its
 * blueprint checklists. Refused (409) for a billing master and for a retired
 * client; the message is a sentence meant to be shown as-is.
 */
export async function applyPackageRequest(
  clientId: string,
  packageId: string,
): Promise<ApplyPackageResult> {
  const response = await apiFetch(
    `/api/clients/${encodeURIComponent(clientId)}/apply-package`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ packageId }),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to apply package (${response.status})`)
  }
  return (await response.json()) as ApplyPackageResult
}

/* -------------------------------------------------------------------------- */
/* Proposals (featreq-311473e2 / featreq-ef18a38e)                            */
/* -------------------------------------------------------------------------- */
/*
 * Endpoint-managed like packages: never in the bulk workspace payload. Owner-
 * only on the server. Every proposal the server hands back carries a fresh
 * `pricingSnapshot` — the page never prices anything itself.
 */

/**
 * One proposal call: same-origin, JSON in and out, the server's sentence on
 * failure — plus its machine-readable `error` code (`safeError`, not
 * `safeErrorMessage`), so a caller can tell a `stale_letter_figures` 409 from
 * an ordinary refusal (Important 1, final fix wave) without matching on the
 * sentence itself.
 */
async function proposalRequest<T>(path: string, init: RequestInit, failure: string): Promise<T> {
  const response = await apiFetch(path, { credentials: 'same-origin', ...init })
  if (!response.ok) {
    const { message, code, recipients } = await safeError(response)
    const error = new ApiError(response.status, message || `${failure} (${response.status})`, code)
    if (recipients) error.recipients = recipients
    throw error
  }
  return (await response.json()) as T
}

const proposalJson = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

const proposalPath = (id: string, action = '') =>
  `/api/proposals/${encodeURIComponent(id)}${action ? `/${action}` : ''}`

/** Owner-only: proposals most recently touched first, optionally for one client. */
export async function listProposalsRequest(clientId?: string): Promise<Proposal[]> {
  const query = clientId ? `?clientId=${encodeURIComponent(clientId)}` : ''
  const body = await proposalRequest<{ proposals?: Proposal[] }>(
    `/api/proposals${query}`,
    {},
    'Failed to load proposals',
  )
  return Array.isArray(body.proposals) ? body.proposals : []
}

export async function clientComparisons(id: string, input?: ComparisonInput) {
  const path = `/api/clients/${encodeURIComponent(id)}/scope-comparisons`
  const result = await proposalRequest<{ comparisons: SavedComparison[] }>(
    path, input ? proposalJson('POST', input) : {}, input ? 'Could not save this comparison.' : 'Could not load comparisons.',
  )
  if (!Array.isArray(result.comparisons) || result.comparisons.some(row => row.clientId !== id)) {
    throw new Error('Could not verify the saved comparisons for this client.')
  }
  return result.comparisons
}

export type ClientScopeBaseline = {
  id: string
  lines: import('../../lib/proposal-scope.js').OriginalScopeLine[]
  proposalDate: string | null
  recordedAt: string
}

const clientScopePath = (id: string) => `/api/clients/${encodeURIComponent(id)}/scope-baseline`

export function getClientScopeBaselineRequest(id: string) {
  return proposalRequest<ClientScopeBaseline | null>(clientScopePath(id), {}, 'Failed to load the original proposal')
}

export function saveClientScopeBaselineRequest(id: string, input: {
  proposalDate: string | null
  lines: Array<Pick<import('../../lib/proposal-scope.js').ScopeLine, 'name' | 'group' | 'cadence' | 'amount'>>
}) {
  return proposalRequest<ClientScopeBaseline>(clientScopePath(id), proposalJson('POST', input), 'Failed to save the original proposal')
}

export function startClientRequoteRequest(id: string, sourceId: string, requestId: string) {
  return proposalRequest<Proposal>(`${clientScopePath(id)}/requote`, proposalJson('POST', { sourceId, requestId }), 'Failed to start the requote')
}

/** Owner-only: one proposal. */
export function getProposalRequest(id: string): Promise<Proposal> {
  return proposalRequest<Proposal>(proposalPath(id), {}, 'Failed to load the proposal')
}

/** Owner-only: start a draft. Everything is optional. */
export function createProposalRequest(
  input: { prospect?: Partial<ProposalProspect>; clientId?: string | null } = {},
): Promise<Proposal> {
  return proposalRequest<Proposal>(
    '/api/proposals',
    proposalJson('POST', input),
    'Failed to create the proposal',
  )
}

/** Owner-only: edit a proposal; the answer is re-priced at the current catalog. */
export function updateProposalRequest(id: string, patch: ProposalPatch): Promise<Proposal> {
  return proposalRequest<Proposal>(
    proposalPath(id),
    proposalJson('PATCH', patch),
    'Failed to save the proposal',
  )
}

/** Owner-only: delete a DRAFT (409 with a sentence for anything else). */
export async function deleteProposalRequest(id: string): Promise<void> {
  await proposalRequest<{ removedProposalId: string }>(
    proposalPath(id),
    { method: 'DELETE' },
    'Failed to delete the proposal',
  )
}

/** Owner-only: "Copy to new proposal" — a new draft priced at today's catalog. */
export function copyProposalRequest(id: string): Promise<Proposal> {
  return proposalRequest<Proposal>(
    proposalPath(id, 'copy'),
    { method: 'POST' },
    'Failed to copy the proposal',
  )
}

/**
 * Owner-only: "Split" (featreq-23b26bb1). The named lines move to a new draft
 * for the same prospect; the answer is the proposal as it now stands and the new part.
 */
export function splitProposalRequest(
  id: string,
  serviceIds: string[],
): Promise<{ proposal: Proposal; part: Proposal }> {
  return proposalRequest<{ proposal: Proposal; part: Proposal }>(
    proposalPath(id, 'split'),
    proposalJson('POST', { serviceIds }),
    'The proposal could not be split',
  )
}

/** Owner-only: "Reprice at today's catalog". */
export function repriceProposalRequest(id: string): Promise<Proposal> {
  return proposalRequest<Proposal>(
    proposalPath(id, 'reprice'),
    { method: 'POST' },
    'Failed to reprice the proposal',
  )
}

/** Owner-only: the AI drafts (or redrafts) the letter from the priced estimate. */
export function draftProposalLetterRequest(id: string): Promise<Proposal> {
  return proposalRequest<Proposal>(
    proposalPath(id, 'letter'),
    { method: 'POST' },
    'The letter could not be drafted',
  )
}

/**
 * Owner-only: email the proposal PDF to the address she confirmed.
 *
 * `confirmStaleFigures` resends after she has seen the 409 the server sends
 * when the letter quotes a figure the (possibly-edited-since) estimate no
 * longer has (Important 1, final fix wave) — an `ApiError` with
 * `code === 'stale_letter_figures'` carries that sentence. `confirmUnpriced`
 * resends after the 409 `unpriced_lines` (a line not yet priced would be
 * left out of the quote).
 */
export function sendProposalRequest(
  id: string,
  // The recipient picker's choice (featreq-34627da1): the addresses on file she left
  // ticked, and the ones added for this send only.
  recipients: { to: string[]; extra?: string[] },
  opts: { confirmStaleFigures?: boolean; confirmUnpriced?: boolean } = {},
): Promise<Proposal> {
  return proposalRequest<Proposal>(
    proposalPath(id, 'send'),
    proposalJson('POST', {
      to: recipients.to,
      ...(recipients.extra && recipients.extra.length > 0 ? { extra: recipients.extra } : {}),
      ...(opts.confirmStaleFigures ? { confirmStaleFigures: true } : {}),
      ...(opts.confirmUnpriced ? { confirmUnpriced: true } : {}),
    }),
    'The proposal could not be sent',
  )
}

/**
 * What Accept did: the Won proposal, the existing client of an upsell (null for a
 * prospect - it becomes a client when the letter is marked signed), and the
 * engagement letter it drafted (null when none could be drafted). `packageApplied`
 * is always false: the package rides on the engagement and is applied at signing.
 */
export type AcceptProposalResult = {
  proposal: Proposal
  clientId: string | null
  packageApplied: boolean
  engagementId?: string | null
  /** The kind of letter drafted (stage 4): original for a prospect, amendment or superseding for an upsell. */
  engagementKind?: EngagementKind | null
  /** Why no letter was drafted (a plain sentence), when Accept drafted none. */
  engagementError?: string | null
}

/**
 * Owner-only: accept. The proposal is marked Won and its engagement letter drafted,
 * carrying the package and plans; nothing changes on any client until the letter
 * is marked signed.
 */
export function acceptProposalRequest(
  id: string,
  input: {
    packageId?: string | null
    planIds?: string[]
    /** An upsell: amend the current engagement (default) or supersede it (stage 4). */
    mode?: 'amend' | 'supersede'
  } = {},
): Promise<AcceptProposalResult> {
  return proposalRequest<AcceptProposalResult>(
    proposalPath(id, 'accept'),
    proposalJson('POST', input),
    'The proposal could not be accepted',
  )
}

/* -------------------------------------------------------------------------- */
/* Proposal questionnaires (featreq-8f139178)                                 */
/* -------------------------------------------------------------------------- */

const questionnairePath = (id: string, action = '') =>
  `/api/proposal-questionnaires/${encodeURIComponent(id)}${action ? `/${action}` : ''}`

/** Owner-only: every questionnaire, newest first - or just the ones behind one proposal. */
export async function listQuestionnairesRequest(proposalId?: string): Promise<ProposalQuestionnaire[]> {
  const query = proposalId ? `?proposalId=${encodeURIComponent(proposalId)}` : ''
  const body = await proposalRequest<{ questionnaires?: ProposalQuestionnaire[] }>(
    `/api/proposal-questionnaires${query}`,
    {},
    'Failed to load questionnaires',
  )
  return Array.isArray(body.questionnaires) ? body.questionnaires : []
}

/** Owner-only: start a call sheet - a questionnaire Brittany works through with the prospect on the phone. */
export async function createQuestionnaireRequest(
  input: { mode: 'call' },
): Promise<ProposalQuestionnaire> {
  const body = await proposalRequest<{ questionnaire: ProposalQuestionnaire }>(
    '/api/proposal-questionnaires',
    proposalJson('POST', input),
    'Could not start the questionnaire',
  )
  return body.questionnaire
}

/** What making or renewing a link did: the questionnaire (with its `link`), and the email's outcome when one was asked for. */
export type QuestionnaireLinkResult = {
  questionnaire: ProposalQuestionnaire
  emailed: QuestionnaireEmailResult | null
}

/**
 * Owner-only: make a link questionnaire and, when recipients are given (the recipient
 * picker's choice, featreq-34627da1 - for a new link, the addresses added for this send),
 * email it. A failed email still leaves the link made - `emailed.ok` says so.
 */
export function sendQuestionnaireRequest(
  recipients?: { to?: string[]; extra?: string[] },
): Promise<QuestionnaireLinkResult> {
  return proposalRequest<QuestionnaireLinkResult>(
    '/api/proposal-questionnaires',
    proposalJson('POST', { mode: 'link', ...(recipients ?? {}) }),
    'Could not make the questionnaire link',
  )
}

/**
 * Owner-only: a fresh link for one that was never answered; the old link stops working.
 * Emailed to the recipient picker's choice when one is given (featreq-34627da1).
 */
export function renewQuestionnaireLinkRequest(
  id: string,
  recipients?: { to?: string[]; extra?: string[] },
): Promise<QuestionnaireLinkResult> {
  return proposalRequest<QuestionnaireLinkResult>(
    questionnairePath(id, 'new-link'),
    proposalJson('POST', recipients ?? {}),
    'Could not make a new link',
  )
}

/** Owner-only: save a call sheet's answers so far. */
export async function saveQuestionnaireAnswersRequest(
  id: string,
  answers: QuestionnaireAnswers,
): Promise<ProposalQuestionnaire> {
  const body = await proposalRequest<{ questionnaire: ProposalQuestionnaire }>(
    questionnairePath(id),
    proposalJson('PUT', { answers }),
    'Could not save the answers',
  )
  return body.questionnaire
}

/** What submitting (or retrying) a questionnaire did: the record, and the draft proposal if one got made. */
export type QuestionnaireDraftResult = {
  questionnaire: ProposalQuestionnaire
  proposal: Proposal | null
}

/** Owner-only: take the answers, once, and start the draft proposal from them. */
export function submitQuestionnaireRequest(
  id: string,
  answers: QuestionnaireAnswers,
): Promise<QuestionnaireDraftResult> {
  return proposalRequest<QuestionnaireDraftResult>(
    questionnairePath(id, 'submit'),
    proposalJson('POST', { answers }),
    'Could not submit the questionnaire',
  )
}

/** Owner-only: start the draft proposal for an answered questionnaire that has none yet. */
export function startQuestionnaireDraftRequest(id: string): Promise<QuestionnaireDraftResult> {
  return proposalRequest<QuestionnaireDraftResult>(
    questionnairePath(id, 'start-draft'),
    proposalJson('POST', {}),
    'Could not start the draft proposal',
  )
}

/** Owner-only: take a waiting questionnaire back. */
export async function withdrawQuestionnaireRequest(id: string): Promise<ProposalQuestionnaire> {
  const body = await proposalRequest<{ questionnaire: ProposalQuestionnaire }>(
    questionnairePath(id, 'withdraw'),
    proposalJson('POST', {}),
    'Could not withdraw the questionnaire',
  )
  return body.questionnaire
}

/** One intake-chat turn: the reply, the validated patch the server applied, and the result. */
export type ProposalChatResult = {
  reply: string
  applied: ProposalChatPatch | null
  snapshot: ProposalSnapshot | null
  proposal: Proposal
}

/** Owner-only: one turn of the intake chat. The server applies and prices the patch. */
export function proposalChatRequest(id: string, text: string): Promise<ProposalChatResult> {
  return proposalRequest<ProposalChatResult>(
    proposalPath(id, 'chat'),
    proposalJson('POST', { text }),
    'The AI could not answer right now',
  )
}

/** Owner-only: Close as lost (stored as `declined`), with an optional note -
 *  a blank one goes as `{ note: '' }`. The proposal stays on the list. */
export function declineProposalRequest(id: string, note?: string | null): Promise<Proposal> {
  return proposalRequest<Proposal>(
    proposalPath(id, 'decline'),
    proposalJson('POST', { note: note?.trim() ? note : '' }),
    'The proposal could not be closed as lost',
  )
}

/**
 * The covered-date half of a recurring reimbursement, as the setup form sends
 * it. Every field optional: an expense that does not name its covered period
 * simply omits them, and a PATCH that says nothing about coverage is not a
 * statement about it. `coverageHistory` is absent on purpose — the ledger is
 * the server's to write.
 */
export type RecurringReimbursementCoverageInput = {
  coverageEnabled?: boolean
  coverageTemplate?: string
  coverageStart?: string | null
  coverageEnd?: string | null
  coveragePaused?: boolean
  /**
   * Which invoice section the line prints under: 'software' (its own Software
   * heading) or 'expense' (Client Reimbursed Expenses, the default). Absent on
   * a PATCH leaves it as it is.
   */
  category?: 'expense' | 'software'
}

/** Owner-only: create a recurring reimbursement on a client. */
export async function addRecurringReimbursementRequest(input: {
  clientId: string
  description: string
  amount: number
  frequency: RecurringReimbursementFrequency
  startDate: string
} & RecurringReimbursementCoverageInput) {
  const response = await apiFetch('/api/recurring-reimbursements', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to add recurring reimbursement (${response.status})`,
    )
  }
  return (await response.json()) as RecurringReimbursement
}

/** Owner-only: update an existing recurring reimbursement. */
export async function updateRecurringReimbursementRequest(
  id: string,
  patch: {
    description?: string
    amount?: number
    frequency?: RecurringReimbursementFrequency
    startDate?: string
  } & RecurringReimbursementCoverageInput,
) {
  const response = await apiFetch(
    `/api/recurring-reimbursements/${encodeURIComponent(id)}`,
    {
      credentials: 'same-origin',
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to update recurring reimbursement (${response.status})`,
    )
  }
  return (await response.json()) as RecurringReimbursement
}

/** Owner-only: delete a recurring reimbursement. */
export async function deleteRecurringReimbursementRequest(id: string) {
  const response = await apiFetch(
    `/api/recurring-reimbursements/${encodeURIComponent(id)}`,
    {
      credentials: 'same-origin',
      method: 'DELETE',
    },
  )
  if (!response.ok && response.status !== 204) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to delete recurring reimbursement (${response.status})`,
    )
  }
}

export async function toggleChecklistItemRequest(
  checklistId: string,
  itemId: string,
  subItemId?: string,
  subSubItemId?: string,
) {
  // A sub-sub-item toggle must carry its parent `subItemId` too so the server
  // can locate it; a sub-item toggle carries just `subItemId`.
  const body =
    subItemId && subSubItemId
      ? { subItemId, subSubItemId }
      : subItemId
        ? { subItemId }
        : null
  const response = await apiFetch(`/api/checklists/${checklistId}/items/${itemId}/toggle`, {
    credentials: 'same-origin',
    method: 'POST',
    ...(body
      ? {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {}),
  })

  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to update checklist item (${response.status})`)
  }

  // The tick saved. `stageAdvanceFailed` is set when the next stage of its case
  // could not be created; it is split off so it never lands on the stored
  // checklist (and from there into a bulk save).
  const { stageAdvanceFailed, ...checklist } = (await response.json()) as Checklist & {
    stageAdvanceFailed?: string
  }
  return {
    checklist: checklist as Checklist,
    stageAdvanceFailed: typeof stageAdvanceFailed === 'string' && stageAdvanceFailed ? stageAdvanceFailed : null,
  }
}

/** Add a sub-item (one nested level) under a live-checklist item. */
export async function addChecklistSubItemRequest(
  checklistId: string,
  itemId: string,
  title: string,
) {
  const response = await apiFetch(
    `/api/checklists/${checklistId}/items/${itemId}/sub-items`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to add sub-item (${response.status})`)
  }
  return (await response.json()) as Checklist
}

/**
 * Result of an item / sub-item / sub-sub-item DELETE call. For an OWNER the
 * item is removed immediately and the server returns the updated `Checklist`.
 * For a NON-owner the server instead files a deletion REQUEST (nothing removed)
 * and returns `{ request, checklist }` — the checklist is unchanged. Callers
 * branch on the `request` key.
 */
export type ItemDeleteResult =
  | Checklist
  | { request: ItemDeletionRequest; checklist: Checklist }

/** What a non-owner's delete answers: a request was filed, nothing was removed. */
export type ItemDeletionFiled = { request: ItemDeletionRequest; checklist: Checklist }

/** Type guard: the DELETE only FILED a deletion request (non-owner path). */
export function isItemDeletionFiled(
  result: ItemDeleteResult | SeriesItemDeleteResponse,
): result is ItemDeletionFiled {
  return typeof result === 'object' && result !== null && 'request' in result
}

/** Remove a sub-item from a live-checklist item. */
export async function removeChecklistSubItemRequest(
  checklistId: string,
  itemId: string,
  subItemId: string,
) {
  const response = await apiFetch(
    `/api/checklists/${checklistId}/items/${itemId}/sub-items/${subItemId}`,
    {
      credentials: 'same-origin',
      method: 'DELETE',
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to remove sub-item (${response.status})`)
  }
  return (await response.json()) as ItemDeleteResult
}

/** Update a sub-item's "waiting on" flag + note on a live-checklist item. */
export async function updateChecklistSubItemRequest(
  checklistId: string,
  itemId: string,
  subItemId: string,
  patch: { waiting?: boolean; waitingOn?: string | null; waitingForChecklistId?: string | null },
) {
  const response = await apiFetch(
    `/api/checklists/${checklistId}/items/${itemId}/sub-items/${subItemId}`,
    {
      credentials: 'same-origin',
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to update sub-item (${response.status})`)
  }
  return (await response.json()) as Checklist
}

/** Add a sub-sub-item (the deepest level) under a sub-item of a live checklist. */
export async function addChecklistSubSubItemRequest(
  checklistId: string,
  itemId: string,
  subItemId: string,
  title: string,
) {
  const response = await apiFetch(
    `/api/checklists/${checklistId}/items/${itemId}/sub-items/${subItemId}/sub-items`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to add sub-sub-item (${response.status})`,
    )
  }
  return (await response.json()) as Checklist
}

/** Remove a sub-sub-item from a sub-item of a live checklist. */
export async function removeChecklistSubSubItemRequest(
  checklistId: string,
  itemId: string,
  subItemId: string,
  subSubItemId: string,
) {
  const response = await apiFetch(
    `/api/checklists/${checklistId}/items/${itemId}/sub-items/${subItemId}/sub-items/${subSubItemId}`,
    {
      credentials: 'same-origin',
      method: 'DELETE',
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to remove sub-sub-item (${response.status})`,
    )
  }
  return (await response.json()) as ItemDeleteResult
}

export async function setChecklistViewersRequest(
  checklistId: string,
  viewerIds: string[],
  editorIds: string[],
) {
  const response = await apiFetch(`/api/checklists/${checklistId}/viewers`, {
    credentials: 'same-origin',
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ viewerIds, editorIds }),
  })

  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to update checklist viewers (${response.status})`)
  }

  return (await response.json()) as Checklist
}

export async function fetchTeam(signal?: AbortSignal) {
  const response = await apiFetch('/api/team', { credentials: 'same-origin', signal })
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load team (${response.status})`)
  }
  return (await response.json()) as { users: TeamMember[] }
}

/** Owner-only: persist a new top-to-bottom order for the team roster. */
export async function reorderTeamMembersRequest(userIds: string[]) {
  const response = await apiFetch('/api/team/reorder', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userIds }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to reorder team (${response.status})`)
  }
  return (await response.json()) as { users: TeamMember[] }
}

/**
 * Owner-only: set or clear a team member's cost rate ($/hour). Pass null to
 * clear. Informational only — powers assistant margin analytics, never
 * touches invoices.
 */
export async function setTeamMemberCostRate(userId: string, costRate: number | null) {
  const response = await apiFetch('/api/team/cost-rate', {
    credentials: 'same-origin',
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, costRate }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to set cost rate (${response.status})`)
  }
  return (await response.json()) as { ok: boolean; userId: string; costRate: number | null }
}

/**
 * Owner-only: set/clear a team member's BILL rate ($/hour charged to clients
 * for this person's time). Unlike the cost rate, this DOES feed invoices.
 */
export async function setTeamMemberBillRate(userId: string, billRate: number | null) {
  const response = await apiFetch('/api/team/bill-rate', {
    credentials: 'same-origin',
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, billRate }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to set bill rate (${response.status})`)
  }
  return (await response.json()) as { ok: boolean; userId: string; billRate: number | null }
}

/**
 * Owner-only: the whole rate history, both sides.
 *
 * A 403 answers two EMPTY LISTS rather than throwing. Rates are owner-only and
 * every caller of this is an owner-gated surface, so a 403 here means a staff
 * session reached a page it should not have — and the resolver's answer for an
 * empty list is exactly the fallback that session already gets. A thrown error
 * would turn that into a broken page instead of a redacted one.
 */
export async function fetchRateVersions(signal?: AbortSignal) {
  const response = await apiFetch('/api/rate-versions', { credentials: 'same-origin', signal })
  if (response.status === 403) return { billRateVersions: [], costRateVersions: [] }
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to load rate history (${response.status})`,
    )
  }
  return (await response.json()) as {
    billRateVersions: BillRateVersion[]
    costRateVersions: CostRateVersion[]
  }
}

/** Owner-only: save one person's bill rate for one month ('YYYY-MM'). */
export async function upsertBillRateVersion(
  userId: string,
  effectivePeriod: string,
  rate: number,
) {
  const response = await apiFetch('/api/team/bill-rate-version', {
    credentials: 'same-origin',
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, effectivePeriod, rate }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to save the rate (${response.status})`)
  }
  return (await response.json()) as { ok: boolean; userId: string; versions: BillRateVersion[] }
}

/**
 * Owner-only: remove one bill-rate version. 409 means the store refused —
 * either it is not the newest, or a client is still pinned at or after it. The
 * SENTENCE is what the page prints; `safeErrorMessage` already prefers
 * `message` over `error`.
 */
export async function deleteBillRateVersion(userId: string, effectivePeriod: string) {
  const response = await apiFetch('/api/team/bill-rate-version', {
    credentials: 'same-origin',
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, effectivePeriod }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to remove the rate (${response.status})`)
  }
  return (await response.json()) as { ok: boolean; userId: string; versions: BillRateVersion[] }
}

/** Owner-only: save one person's cost rate from one day on ('YYYY-MM-DD'). */
export async function upsertCostRateVersion(
  userId: string,
  effectiveDate: string,
  rate: number,
) {
  const response = await apiFetch('/api/team/cost-rate-version', {
    credentials: 'same-origin',
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, effectiveDate, rate }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to save the rate (${response.status})`)
  }
  return (await response.json()) as { ok: boolean; userId: string; versions: CostRateVersion[] }
}

/** Owner-only: remove one cost-rate version — the newest only. */
export async function deleteCostRateVersion(userId: string, effectiveDate: string) {
  const response = await apiFetch('/api/team/cost-rate-version', {
    credentials: 'same-origin',
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, effectiveDate }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to remove the rate (${response.status})`)
  }
  return (await response.json()) as { ok: boolean; userId: string; versions: CostRateVersion[] }
}

/**
 * Owner-only: "Move to current rates from <month>".
 *
 * A TARGETED endpoint, not part of the bulk save — which is the point. The
 * owner tab autosaves the whole workspace; if the pin rode that payload, a tab
 * left open since yesterday would put a client back on the rates she moved it
 * off this morning.
 */
export async function setClientHourlyRatePeriod(clientId: string, period: string) {
  const response = await apiFetch(
    `/api/clients/${encodeURIComponent(clientId)}/hourly-rate-period`,
    {
      credentials: 'same-origin',
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ period }),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to move the rates (${response.status})`)
  }
  return (await response.json()) as Client
}

export async function confirmPreviousHourly(clientId: string, month: string) {
  const response = await apiFetch(`/api/clients/${encodeURIComponent(clientId)}/previous-hourly`, {
    credentials: 'same-origin', method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ month }),
  })
  if (!response.ok) throw new ApiError(response.status, await safeErrorMessage(response) || 'Could not save billing history.')
  const result = await response.json()
  if (!result.recorded || result.month !== month) throw new Error('Reload to check the saved billing month.')
}

export async function addClientRateAgreementRequest(clientId: string, agreement: import('../../lib/client-rate-agreement.js').ClientRateAgreement) {
  const response = await apiFetch(`/api/clients/${encodeURIComponent(clientId)}/rate-agreements`, {
    credentials: 'same-origin', method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(agreement),
  })
  if (!response.ok) throw new ApiError(response.status, await safeErrorMessage(response) || 'Could not save the rate agreement.')
  return (await response.json()) as { agreements: import('../../lib/client-rate-agreement.js').ClientRateAgreement[] }
}

export async function advancePaymentRequest<T>(path: string, body?: object): Promise<T> {
  const response = await apiFetch(`/api/advance-payments${path}`, {
    credentials: 'same-origin', ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  })
  if (!response.ok) throw new ApiError(response.status, await safeErrorMessage(response) || 'Could not confirm the advance payment action.')
  return await response.json() as T
}

/**
 * Keep (or clear, with null or blank) the note that starts every FUTURE invoice
 * for this client. Owner-only and TARGETED: the bulk workspace save never
 * writes it. Answers the client in the shape the page speaks.
 */
export async function setClientInvoiceNote(clientId: string, note: string | null) {
  const response = await apiFetch(`/api/clients/${encodeURIComponent(clientId)}/invoice-note`, {
    credentials: 'same-origin',
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ note }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to keep the note for future invoices (${response.status})`,
    )
  }
  return (await response.json()) as Client
}

export async function inviteTeamMember(payload: { name: string; email: string; role: string }) {
  const response = await apiFetch('/api/team/invite', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to invite member (${response.status})`)
  }
  return (await response.json()) as { user: TeamMember }
}

/** Owner-only: resend a one-time email sign-in link to a team member. */
export async function resendTeamSignInLink(userId: string) {
  const response = await apiFetch(`/api/team/${encodeURIComponent(userId)}/resend-link`, {
    credentials: 'same-origin',
    method: 'POST',
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to resend sign-in link (${response.status})`,
    )
  }
  return (await response.json()) as { ok: boolean }
}

/** Owner-only: list a team member's active (non-revoked) sessions. */
export async function fetchTeamSessions(userId: string, signal?: AbortSignal) {
  const response = await apiFetch(`/api/team/${encodeURIComponent(userId)}/sessions`, {
    credentials: 'same-origin',
    signal,
  })
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load sessions (${response.status})`)
  }
  return (await response.json()) as { sessions: TeamSession[] }
}

/** Owner-only: revoke one specific session for a team member. */
export async function revokeTeamSession(userId: string, sessionId: string) {
  const response = await apiFetch(
    `/api/team/${encodeURIComponent(userId)}/sessions/${encodeURIComponent(sessionId)}/revoke`,
    { credentials: 'same-origin', method: 'POST' },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to revoke session (${response.status})`)
  }
  return (await response.json()) as { ok: boolean }
}

/** Owner-only: revoke every active session for a team member at once. */
export async function revokeAllTeamSessions(userId: string) {
  const response = await apiFetch(
    `/api/team/${encodeURIComponent(userId)}/sessions/revoke-all`,
    { credentials: 'same-origin', method: 'POST' },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to revoke sessions (${response.status})`)
  }
  return (await response.json()) as { revoked: number }
}

export async function previewOffboard(userId: string): Promise<import('../../lib/team-handoff.js').HandoffPreview> {
  const response = await apiFetch(`/api/team/${encodeURIComponent(userId)}/offboard`, { cache: 'no-store' })
  if (!response.ok) throw new ApiError(response.status, await safeErrorMessage(response) || 'Could not load assignments.')
  return response.json()
}

export async function deleteTeamMember(userId: string, plan: import('../../lib/team-handoff.js').HandoffPlan) {
  const response = await apiFetch(`/api/team/${encodeURIComponent(userId)}`, {
    credentials: 'same-origin',
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(plan),
  })
  if (!response.ok && response.status !== 204) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Could not deactivate member (${response.status})`)
  }
}

export type AuthStatus = {
  ownerEmailConfigured: boolean
  adminEmailConfigured: boolean
  sendingDomain: string | null
  appUrl: string
}

export async function fetchAuthStatus(signal?: AbortSignal) {
  const response = await apiFetch('/api/auth/status', { credentials: 'same-origin', signal })
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load auth status (${response.status})`)
  }
  return (await response.json()) as AuthStatus
}

export async function fetchGlobalActivity(limit = 15, signal?: AbortSignal) {
  const response = await apiFetch(`/api/activity?limit=${limit}`, {
    credentials: 'same-origin',
    signal,
  })
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load activity (${response.status})`)
  }
  return (await response.json()) as { entries: ActivityEntry[] }
}

export async function fetchActivityRange(
  fromIso: string,
  toIso: string,
  limit = 2000,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ from: fromIso, to: toIso, limit: String(limit) })
  const response = await apiFetch(`/api/activity/range?${params.toString()}`, {
    credentials: 'same-origin',
    signal,
  })
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load activity range (${response.status})`)
  }
  return (await response.json()) as { entries: ActivityEntry[] }
}

export async function fetchTeamActivity(userId: string, limit = 20) {
  const response = await apiFetch(
    `/api/team/${encodeURIComponent(userId)}/activity?limit=${limit}`,
    { credentials: 'same-origin' },
  )
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load activity (${response.status})`)
  }
  return (await response.json()) as { entries: ActivityEntry[] }
}

export async function reorderChecklistItemsRequest(checklistId: string, itemIds: string[]) {
  const response = await apiFetch(`/api/checklists/${checklistId}/items/reorder`, {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ itemIds }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to reorder checklist items (${response.status})`)
  }
  return (await response.json()) as Checklist
}

/** Put one step's sub-steps in a new order; returns the updated checklist. */
export async function reorderChecklistSubItemsRequest(
  checklistId: string,
  itemId: string,
  order: string[],
) {
  const response = await apiFetch(
    `/api/checklists/${checklistId}/items/${itemId}/sub-items/reorder`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order }),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to reorder sub-steps (${response.status})`)
  }
  return (await response.json()) as Checklist
}

export async function createChecklistRequest(payload: {
  title: string
  clientId: string
  assigneeId: string
  dueDate: string
  /** Active Checklists board column; omit/null for Uncategorized. */
  categoryId?: string | null
  /**
   * Checklist items. May carry a nested `subItems` tree (sub-steps and
   * sub-sub-steps) built in the outliner-style create form — the server
   * normalizes the tree (fresh ids, roll-up done) on persist.
   */
  items: Array<Pick<ChecklistTemplateItem, 'label' | 'subItems'>>
}) {
  const response = await apiFetch('/api/checklists', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to create checklist (${response.status})`,
    )
  }
  return (await response.json()) as Checklist
}

/**
 * The item add / edit endpoints now return `{ pending }` when a non-creator's
 * change was ROUTED for approval instead of applied. Callers branch on this
 * shape via {@link isTaskEditPending}.
 */
export type TaskEditResult<T> = T | { pending: PendingTaskEdit | PendingTaskEdit[] }

/** Type guard: the write only FILED a pending edit (non-creator routed path). */
export function isTaskEditPending<T>(
  result: TaskEditResult<T>,
): result is { pending: PendingTaskEdit | PendingTaskEdit[] } {
  return typeof result === 'object' && result !== null && 'pending' in result
}

export async function appendChecklistItemsRequest(
  checklistId: string,
  titles: string[],
): Promise<TaskEditResult<Checklist>> {
  const response = await apiFetch(`/api/checklists/${checklistId}/items`, {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ titles }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to add checklist items (${response.status})`)
  }
  return (await response.json()) as TaskEditResult<Checklist>
}

export async function updateChecklistItemRequest(
  checklistId: string,
  itemId: string,
  patch: {
    title?: string
    dueDate?: string | null
    assigneeId?: string | null
    waitingOn?: string | null
    waiting?: boolean
    waitingForChecklistId?: string | null
  },
) {
  const response = await apiFetch(`/api/checklists/${checklistId}/items/${itemId}`, {
    credentials: 'same-origin',
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to update checklist item (${response.status})`)
  }
  return (await response.json()) as TaskEditResult<Checklist>
}

export async function deleteChecklistItemRequest(checklistId: string, itemId: string) {
  const response = await apiFetch(`/api/checklists/${checklistId}/items/${itemId}`, {
    credentials: 'same-origin',
    method: 'DELETE',
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to delete checklist item (${response.status})`)
  }
  return (await response.json()) as ItemDeleteResult
}

/**
 * Delete a step from this checklist AND from its recurring series (the template
 * step and the later open copies). The owner's answer carries what changed so
 * the caller can merge it into local state; a team member's only FILES a
 * deletion request (scope 'series') and answers `{ request, checklist }`.
 */
export type SeriesItemDeleteResult = {
  removedFromTemplate: boolean
  removedFromChecklists: string[]
  /** Later checklists where a same-label copy stayed because work had started on it. */
  keptOnChecklists: string[]
  /** Why each kept copy stayed: `open_wait` (a saved wait is open) or `work_started`. */
  keptReasons?: {
    checklistId: string
    reason: 'open_wait' | 'work_started'
    /** The kept checklist's month (or period label), from the server's fresh row. */
    label?: string | null
    /** The date it belongs to (YYYY-MM-DD), for ordering. */
    occurrence?: string | null
  }[]
  checklists: Checklist[]
  template: ChecklistTemplate | null
}

export type SeriesItemDeleteResponse = SeriesItemDeleteResult | ItemDeletionFiled

export async function deleteChecklistItemFromSeriesRequest(checklistId: string, itemId: string) {
  const response = await apiFetch(`/api/checklists/${checklistId}/items/${itemId}?scope=series`, {
    credentials: 'same-origin',
    method: 'DELETE',
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to delete checklist step (${response.status})`)
  }
  return (await response.json()) as SeriesItemDeleteResponse
}

// ---- Item-level deletion requests (staff request → owner approves) ----

/** Every pending item-deletion request the caller can see. */
export async function listItemDeletionRequests() {
  const response = await apiFetch('/api/checklists/item-deletions', {
    credentials: 'same-origin',
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(
      response.status,
      body?.error ?? `Failed to load deletion requests (${response.status})`,
    )
  }
  return ((await response.json()) as { requests: ItemDeletionRequest[] }).requests
}

/**
 * Owner-only: approve a pending item-deletion request. Returns the updated
 * checklist, or - for a "This + all future" request - what the series delete
 * changed (the same body the owner's own series delete answers). `scope` is the
 * scope the row SHOWED: the server refuses (409 request_changed, request kept) when
 * the request no longer asks for it, so she never approves more than she saw.
 */
export async function approveItemDeletion(requestId: string, scope: 'checklist' | 'series' = 'checklist') {
  const response = await apiFetch(
    `/api/checklists/item-deletions/${encodeURIComponent(requestId)}/approve`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope }),
    },
  )
  if (!response.ok) {
    // A refused approval answers { error: 'STEP_IS_WAITING', message: <sentence> }:
    // the sentence is what the owner needs to read, not the code.
    const body = (await response.json().catch(() => null)) as {
      error?: string
      message?: string
    } | null
    throw new ApiError(
      response.status,
      body?.message ?? body?.error ?? `Failed to approve deletion (${response.status})`,
    )
  }
  return (await response.json()) as Checklist | SeriesItemDeleteResult
}

/** Type guard: an approval answered with a series delete's result, not one checklist. */
export function isSeriesDeleteResult(
  result: Checklist | SeriesItemDeleteResult,
): result is SeriesItemDeleteResult {
  return 'removedFromChecklists' in result
}

/** Owner-only: reject a pending item-deletion request (clears it, deletes nothing). */
export async function rejectItemDeletion(requestId: string) {
  const response = await apiFetch(
    `/api/checklists/item-deletions/${encodeURIComponent(requestId)}/reject`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    },
  )
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(
      response.status,
      body?.error ?? `Failed to reject deletion (${response.status})`,
    )
  }
  return (await response.json()) as { ok: true; removed: string }
}

// ---- Structured "waiting on a person" blockers ----

/**
 * Flag a checklist step as waiting on a teammate — or on the task's own CLIENT
 * (`blockerType: 'client'`, in which case `blockerId` is omitted and the server
 * reads the client off the checklist). Returns the updated checklist.
 *
 * THE ONE WRITE that creates a wait. Who, the message and the task it waits for
 * are composed as a local draft and posted together, because after this call
 * every one of them is locked (featreq-8b7d06d7).
 */
export async function addWaitingOnRequest(
  checklistId: string,
  body: {
    itemId: string
    subItemId?: string | null
    subSubItemId?: string | null
    blockerId?: string
    blockerType?: 'employee' | 'client'
    note?: string
    /** The task this step waits for. Omit to leave the step's existing link alone. */
    waitingForChecklistId?: string | null
  },
) {
  const response = await apiFetch(
    `/api/checklists/${encodeURIComponent(checklistId)}/waiting-ons`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to flag waiting on (${response.status})`,
    )
  }
  return ((await response.json()) as { checklist: Checklist }).checklist
}

/**
 * Stage 2 — the person who asked confirms the work and closes the wait out. The
 * record is kept (struck through) so the name of whoever did the check stays on
 * the step. Refused with 409 until the blocker has marked it done.
 */
export async function waitingOnVerifyRequest(checklistId: string, waitingOnId: string) {
  const response = await apiFetch(
    `/api/checklists/${encodeURIComponent(checklistId)}/waiting-ons/${encodeURIComponent(
      waitingOnId,
    )}/verify`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to confirm (${response.status})`)
  }
  return ((await response.json()) as { checklist: Checklist }).checklist
}

/** Stage 1 — the person being waited on reports their part done. */
export async function waitingOnDoneRequest(checklistId: string, waitingOnId: string) {
  const response = await apiFetch(
    `/api/checklists/${encodeURIComponent(checklistId)}/waiting-ons/${encodeURIComponent(
      waitingOnId,
    )}/done`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to mark done (${response.status})`)
  }
  return ((await response.json()) as { checklist: Checklist }).checklist
}

/**
 * Send back — the requester does NOT approve the reported work, so the wait
 * returns to the blocker carrying `note`. Refused with 400 when the note is
 * empty (a bare rejection tells the blocker nothing) and with 409 until the
 * blocker has marked it done.
 */
export async function waitingOnSendBackRequest(
  checklistId: string,
  waitingOnId: string,
  note: string,
) {
  const response = await apiFetch(
    `/api/checklists/${encodeURIComponent(checklistId)}/waiting-ons/${encodeURIComponent(
      waitingOnId,
    )}/send-back`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note }),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to send back (${response.status})`)
  }
  return ((await response.json()) as { checklist: Checklist }).checklist
}

/**
 * Question — the person being waited on asks the requester something WITHOUT
 * finishing. The wait does not move: the message is appended to the record and
 * the requester is notified, and it is still sitting on the blocker's Delayed
 * page afterwards. Refused with 400 when the message is empty.
 */
export async function waitingOnQuestionRequest(
  checklistId: string,
  waitingOnId: string,
  note: string,
) {
  const response = await apiFetch(
    `/api/checklists/${encodeURIComponent(checklistId)}/waiting-ons/${encodeURIComponent(
      waitingOnId,
    )}/question`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note }),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to send question (${response.status})`)
  }
  return ((await response.json()) as { checklist: Checklist }).checklist
}

// There is no cancel request. A saved wait is the shared record of who asked,
// who did it and who confirmed, so nothing in the app removes one — the server
// refuses the old `/cancel` route outright (see lib/waiting-on-state.js).

/** Every pending blocker where the caller is the person being waited on. */
export async function fetchWaitingOnMe() {
  const response = await apiFetch('/api/waiting-on-me', { credentials: 'same-origin' })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to load waiting-on-me (${response.status})`,
    )
  }
  return ((await response.json()) as { items: WaitingOnMeItem[] }).items
}

// ---- Task-edit approval routing (details edit + pending-edit queue) ----

/**
 * Edit a task's DETAILS (title / due date / assignee). For the OWNER or the
 * task's own creator the server applies it and returns `{ checklist }`. For any
 * other authorized editor the change is ROUTED and the server returns
 * `{ pending }`. Callers branch on the shape.
 */
export async function updateChecklistMetaRequest(
  checklistId: string,
  patch: {
    title?: string
    dueDate?: string | null
    assigneeId?: string | null
    /** Board column (service category); null/'' = Uncategorized. */
    categoryId?: string | null
    /**
     * Covered dates set by hand on this checklist's case (featreq-6678d532);
     * null hands them back to the recipe. Leave the key out to change nothing.
     */
    coveredDates?: { start: string; end: string } | null
  },
): Promise<{ checklist: Checklist; caseLabels?: ChecklistCaseLabel[] } | { pending: PendingTaskEdit }> {
  const response = await apiFetch(`/api/checklists/${encodeURIComponent(checklistId)}`, {
    credentials: 'same-origin',
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to update task (${response.status})`)
  }
  return (await response.json()) as
    | { checklist: Checklist; caseLabels?: ChecklistCaseLabel[] }
    | { pending: PendingTaskEdit }
}

/** One step of a case whose covered dates changed with the checklist that was edited. */
export type ChecklistCaseLabel = {
  id: string
  periodLabel: string | null
  periodLabelManual: boolean
}

/** Every pending task edit the caller can approve (owner: all; staff: routed to them). */
export async function listPendingTaskEdits() {
  const response = await apiFetch('/api/checklists/pending-edits', {
    credentials: 'same-origin',
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(
      response.status,
      body?.error ?? `Failed to load pending edits (${response.status})`,
    )
  }
  return ((await response.json()) as { edits: PendingTaskEdit[] }).edits
}

/** Approve a pending task edit (applies it). Returns the updated checklist. */
export async function approvePendingTaskEdit(editId: string) {
  const response = await apiFetch(
    `/api/checklists/pending-edits/${encodeURIComponent(editId)}/approve`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    },
  )
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(response.status, body?.error ?? `Failed to approve edit (${response.status})`)
  }
  return (await response.json()) as Checklist
}

/** Reject a pending task edit (discards it, applies nothing). */
export async function rejectPendingTaskEdit(editId: string) {
  const response = await apiFetch(
    `/api/checklists/pending-edits/${encodeURIComponent(editId)}/reject`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    },
  )
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(response.status, body?.error ?? `Failed to reject edit (${response.status})`)
  }
  return (await response.json()) as { ok: true; removed: string }
}

// ---- Quiet skip for recurring checklist tasks ----

/**
 * Skip this occurrence of a recurring task. Both fields are required and the
 * SERVER enforces that — the dialog's own validation is a courtesy, not the
 * boundary. Returns the stamped checklist and the audit record.
 */
export async function skipChecklistOccurrence(
  checklistId: string,
  input: { category: SkipReasonCategory; explanation: string },
) {
  const response = await apiFetch(`/api/checklists/${encodeURIComponent(checklistId)}/skip`, {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to skip task (${response.status})`)
  }
  return (await response.json()) as {
    checklist: Checklist
    skip: ChecklistSkip
    /** Skip a step (featreq-7e1827e0) only: what happened to the next step. */
    nextStep?: StepSkipNextStep
  }
}

/**
 * Skip a step (featreq-7e1827e0): the next step opened (with the new checklist and
 * the name of the person it is for), or it could not be opened and why, in words.
 */
export type StepSkipNextStep = (
  | { opened: true; checklist: Checklist; assigneeName: string }
  /** The next step was already open: it now carries the notice, and its person was told. */
  | {
      opened: false
      alreadyOpen: true
      checklist: Checklist
      assigneeName: string
      /** Push a step: the next step's work was already finished, so nobody was told. */
      finished?: boolean
    }
  | { opened: false; alreadyOpen?: false; reason: string; message: string }
) & {
  /** Push a step (featreq-78f09571): set when a PUSH did this, absent for a skip. */
  after?: 'push'
}

/**
 * Push this occurrence of a recurring task to a new due date — the task stays
 * alive rather than being closed out for the cycle. Same required reason as a
 * skip, plus the date; the SERVER enforces that the date is real and later than
 * the one the task is due on now.
 *
 * `checklist` always carries the OPEN work (the same row that moved, for a
 * plain push); `completed` is the done-only original left behind by a SPLIT
 * (featreq-fbab3370), or null when nothing was split off.
 */
export async function pushChecklistOccurrence(
  checklistId: string,
  input: { category: SkipReasonCategory; explanation: string; newDueDate: string },
) {
  const response = await apiFetch(`/api/checklists/${encodeURIComponent(checklistId)}/push`, {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to push task (${response.status})`)
  }
  return (await response.json()) as {
    checklist: Checklist
    completed: Checklist | null
    /** Push a step (featreq-78f09571) only: what happened to the next step. */
    nextStep?: StepSkipNextStep
  }
}

/**
 * Open next step now (featreq-8b54d117): start the case's next stage while every
 * open step of this one is waiting. This checklist stays open; `spawned` is the
 * new next-stage checklist. A refusal is a 409 whose `message` says why ("Step 3
 * is already open.") and becomes the ApiError's message; its `error` code
 * (next_stage_refused) and `reason` (already_spawned, ...) ride along.
 */
export async function openNextStageEarly(checklistId: string) {
  const response = await apiFetch(
    `/api/checklists/${encodeURIComponent(checklistId)}/open-next-stage`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    },
  )
  if (!response.ok) {
    type RefusalBody = { message?: unknown; error?: unknown; reason?: unknown }
    const body = (await response.json().catch(() => null)) as RefusalBody | null
    const code = typeof body?.error === 'string' ? body.error : undefined
    const message =
      typeof body?.message === 'string' && body.message.trim() ? body.message : (code ?? '')
    throw new ApiError(
      response.status,
      message || `Failed to open the next step (${response.status})`,
      code,
      typeof body?.reason === 'string' ? body.reason : undefined,
    )
  }
  return (await response.json()) as { checklist: Checklist; spawned: Checklist }
}

/** Owner-only: every skip record ever filed, newest first (reviewed included). */
export async function listChecklistSkips() {
  const response = await apiFetch('/api/checklists/skips', { credentials: 'same-origin' })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to load skips (${response.status})`)
  }
  return ((await response.json()) as { skips: ChecklistSkip[] }).skips
}

/**
 * Owner-only: mark a skip reviewed. This clears it off the dashboard and
 * deletes nothing — the record is the audit trail.
 */
export async function reviewChecklistSkip(skipId: string) {
  const response = await apiFetch(
    `/api/checklists/skips/${encodeURIComponent(skipId)}/review`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to review skip (${response.status})`)
  }
  return ((await response.json()) as { skip: ChecklistSkip }).skip
}

/**
 * Delete an entire checklist. For an OWNER this soft-deletes it to the recycle
 * bin and the server returns `{ ok, removed }`. For an authorized NON-owner
 * (staff) the server instead records a deletion REQUEST and returns the
 * updated Checklist (now carrying `deletionRequestedBy/At`) — it is NOT
 * deleted. Callers branch on role to interpret the result.
 */
export async function deleteChecklistRequest(checklistId: string) {
  const response = await apiFetch(`/api/checklists/${encodeURIComponent(checklistId)}`, {
    credentials: 'same-origin',
    method: 'DELETE',
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to delete checklist (${response.status})`)
  }
  return (await response.json()) as { ok: true; removed: string } | Checklist
}

/**
 * Owner: approve a staff deletion request — soft-deletes the checklist to the
 * recycle bin. Returns `{ ok, removed }` like the owner delete path.
 */
export async function approveChecklistDeletionRequest(checklistId: string) {
  const response = await apiFetch(
    `/api/checklists/${encodeURIComponent(checklistId)}/deletion/approve`,
    {
      credentials: 'same-origin',
      method: 'POST',
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to approve deletion (${response.status})`)
  }
  return (await response.json()) as { ok: true; removed: string }
}

/**
 * Owner: reject a staff deletion request — clears the request fields and keeps
 * the checklist active. Returns the freshly-updated Checklist.
 */
export async function rejectChecklistDeletionRequest(checklistId: string) {
  const response = await apiFetch(
    `/api/checklists/${encodeURIComponent(checklistId)}/deletion/reject`,
    {
      credentials: 'same-origin',
      method: 'POST',
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to reject deletion (${response.status})`)
  }
  return (await response.json()) as Checklist
}

/**
 * Restore a soft-deleted checklist from the recycle bin. Owner-only. The
 * server returns the freshly-active Checklist so the client can drop it
 * straight back into `data.checklists` without a full refetch.
 */
export async function restoreChecklistRequest(checklistId: string) {
  const response = await apiFetch(
    `/api/checklists/${encodeURIComponent(checklistId)}/restore`,
    {
      credentials: 'same-origin',
      method: 'POST',
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to restore checklist (${response.status})`)
  }
  return (await response.json()) as Checklist
}

/**
 * Remove case (owner only): every live step of the case goes to the recycle bin
 * with one stamp (`deletedAt`), so restoring any one of them brings the whole
 * case back. `removed` is the ids that moved. A 404 means no live step has that
 * case (already removed, or this tab is out of date).
 */
export async function removeCaseRequest(caseId: string, clientId: string) {
  const response = await apiFetch(`/api/cases/${encodeURIComponent(caseId)}/remove`, {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // A case id can span two clients (an imported recipe copy kept its ids):
    // only this client's steps go.
    body: JSON.stringify({ clientId }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to remove the case (${response.status})`)
  }
  return (await response.json()) as { ok: true; caseId: string; removed: string[]; deletedAt: string }
}

/**
 * Permanently delete every checklist in the owner's recycle bin. Owner-only.
 * Returns the count of removed rows so the UI can confirm what happened.
 */
export async function emptyChecklistRecycleBinRequest() {
  const response = await apiFetch('/api/checklists/recycle-bin', {
    credentials: 'same-origin',
    method: 'DELETE',
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to empty recycle bin (${response.status})`)
  }
  return (await response.json()) as { ok: true; removed: number }
}

export async function setClientAssignedTeamRequest(clientId: string, bookkeeperIds: string[]) {
  const response = await apiFetch(
    `/api/clients/${encodeURIComponent(clientId)}/assigned-team`,
    {
      credentials: 'same-origin',
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookkeeperIds }),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to update assigned team (${response.status})`,
    )
  }
  return (await response.json()) as Client
}

export async function recordClientProfileActivity(clientId: string) {
  const response = await apiFetch(`/api/clients/${encodeURIComponent(clientId)}/activity`, {
    credentials: 'same-origin',
    method: 'POST',
  })
  if (!response.ok && response.status !== 204) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to record client activity (${response.status})`)
  }
}

/**
 * The error body as BOTH halves — the sentence for the person and the code for
 * the caller. Separate from `safeErrorMessage` because a Response body can only
 * be read once: a helper that returned the sentence and left the code behind
 * would have to be called twice to get both.
 */
/** A 409 `recipients_changed` body's fresh list of addresses on file (featreq-34627da1). */
function recipientsOf(body: unknown): ApiError['recipients'] {
  const list = (body as { recipients?: unknown } | null)?.recipients
  if (!Array.isArray(list)) return undefined
  return list.filter(
    (entry): entry is { email: string; source: string } =>
      Boolean(entry) && typeof entry.email === 'string' && typeof entry.source === 'string',
  )
}

async function safeError(
  response: Response,
): Promise<{ message: string; code?: string; recipients?: ApiError['recipients'] }> {
  try {
    const body = await response.json()
    const code = body && typeof body.error === 'string' ? body.error : undefined
    const recipients = recipientsOf(body)
    if (body && typeof body.message === 'string' && body.message.trim()) {
      return { message: body.message, code, ...(recipients ? { recipients } : {}) }
    }
    if (code) return { message: code, code, ...(recipients ? { recipients } : {}) }
  } catch {
    // ignore
  }
  return { message: '' }
}

async function safeErrorMessage(response: Response): Promise<string> {
  try {
    const body = await response.json()
    // Several endpoints answer with BOTH a machine-readable code and a sentence
    // meant for a person: { error: 'stripe_not_configured', message: 'Stripe is
    // not connected yet…' }. Prefer the sentence — showing the raw code put
    // "stripe_not_configured" in front of Brittany, and the same was true of
    // client_create_failed and invoice_generate_failed.
    if (body && typeof body.message === 'string' && body.message.trim()) {
      return body.message
    }
    if (body && typeof body.error === 'string') {
      return body.error
    }
  } catch {
    // ignore
  }
  return ''
}

// ---- Phase 3: stages + cases ----

export type CaseDetail = {
  caseId: string
  template: ChecklistTemplate
  client: { id: string; name: string } | null
  stages: Array<{ stage: NonNullable<ChecklistTemplate['stages']>[number]; checklist: Checklist | null }>
  activity: ActivityEntry[]
}

export async function fetchCase(caseId: string, signal?: AbortSignal) {
  const response = await apiFetch(`/api/cases/${encodeURIComponent(caseId)}`, {
    credentials: 'same-origin',
    signal,
  })
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load case (${response.status})`)
  }
  return (await response.json()) as CaseDetail
}

export async function addTemplateStageRequest(
  templateId: string,
  payload: {
    name?: string
    assigneeId?: string
    offsetDays?: number
    viewerIds?: string[]
    editorIds?: string[]
  },
) {
  const response = await apiFetch(`/api/checklist-templates/${templateId}/stages`, {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to add stage (${response.status})`)
  }
  return (await response.json()) as ChecklistTemplate
}

export async function patchTemplateStageRequest(
  templateId: string,
  stageId: string,
  patch: {
    name?: string
    assigneeId?: string
    offsetDays?: number
    /** The step's own Board column; null (or '') = back to the recipe's. */
    categoryId?: string | null
    viewerIds?: string[]
    editorIds?: string[]
  },
) {
  const response = await apiFetch(
    `/api/checklist-templates/${templateId}/stages/${encodeURIComponent(stageId)}`,
    {
      credentials: 'same-origin',
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to update stage (${response.status})`)
  }
  return (await response.json()) as ChecklistTemplate
}

/**
 * Append steps to one stage of a recurring template ("add to all future").
 * Append-only, so it's allowed for a team member assigned to the template's
 * client — not just the owner. Returns the created items with their ids.
 */
export async function appendTemplateStageItemsRequest(
  templateId: string,
  stageId: string,
  titles: string[],
) {
  const response = await apiFetch(
    `/api/checklist-templates/${encodeURIComponent(templateId)}/stages/${encodeURIComponent(stageId)}/items`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ titles }),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to add steps (${response.status})`)
  }
  return (await response.json()) as { items: { id: string; label: string }[] }
}

export async function deleteTemplateStageRequest(templateId: string, stageId: string) {
  const response = await apiFetch(
    `/api/checklist-templates/${templateId}/stages/${encodeURIComponent(stageId)}`,
    {
      credentials: 'same-origin',
      method: 'DELETE',
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to remove stage (${response.status})`)
  }
  return (await response.json()) as ChecklistTemplate
}

export async function reorderTemplateStagesRequest(templateId: string, stageIds: string[]) {
  const response = await apiFetch(`/api/checklist-templates/${templateId}/stages/reorder`, {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ stageIds }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to reorder stages (${response.status})`)
  }
  return (await response.json()) as ChecklistTemplate
}

export async function setTemplateViewersRequest(
  templateId: string,
  viewerIds: string[],
  editorIds: string[],
) {
  const response = await apiFetch(`/api/checklist-templates/${templateId}/viewers`, {
    credentials: 'same-origin',
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ viewerIds, editorIds }),
  })

  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to update template viewers (${response.status})`)
  }

  return (await response.json()) as ChecklistTemplate
}

/**
 * Owner-only "Match plan" (featreq-acdd0c84 B3): re-sync one client copy to its
 * plan's "How often". Answers the updated template; a refusal (409) carries a
 * sentence the page shows as-is.
 */
export async function matchPlanCadenceRequest(templateId: string, planId: string, preview = false) {
  const response = await apiFetch(
    `/api/checklist-templates/${encodeURIComponent(templateId)}/match-plan-cadence`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ planId, preview }),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to match the plan (${response.status})`)
  }
  return (await response.json()) as ChecklistTemplate
}

// ---- Wave 2: standard templates, apply/copy to client, on-demand generate ----

/** Owner-only: create a standard (client-agnostic) reusable blueprint template. */
export async function createStandardTemplateRequest(
  payload: Omit<ChecklistTemplate, 'id' | 'clientId' | 'isStandard'> &
    Partial<Pick<ChecklistTemplate, 'clientId' | 'isStandard'>>,
) {
  const response = await apiFetch('/api/checklist-templates/standard', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to create standard template (${response.status})`,
    )
  }
  return (await response.json()) as ChecklistTemplate
}

/**
 * Owner-only: copy a standard OR regular template onto a client, producing a
 * new regular client-bound template.
 */
export async function applyTemplateToClientRequest(
  templateId: string,
  payload: { clientId: string; firstDueDate?: string; frequency?: string },
) {
  const response = await apiFetch(
    `/api/checklist-templates/${encodeURIComponent(templateId)}/apply-to-client`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to apply template to client (${response.status})`,
    )
  }
  return (await response.json()) as ChecklistTemplate
}

/**
 * Owner-only: materialize a Stage-1 checklist instance from a template on
 * demand ("Generate a task now" / "Start the first one now").
 */
export async function generateChecklistFromTemplateRequest(
  templateId: string,
  payload: { dueDate?: string; next?: boolean } = {},
) {
  const response = await apiFetch(
    `/api/checklist-templates/${encodeURIComponent(templateId)}/generate`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to generate task (${response.status})`,
    )
  }
  return (await response.json()) as Checklist
}

/**
 * Owner-only: open a client's 3-stage onboarding case (Proposal → Onboarding →
 * Client) and move the client to 'proposal'. Returns the new template, the
 * materialized Stage-1 checklist, and the updated client so the caller can
 * merge them into local state.
 */
export async function startOnboardingRequest(clientId: string) {
  const response = await apiFetch(
    `/api/clients/${encodeURIComponent(clientId)}/start-onboarding`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to start onboarding (${response.status})`,
    )
  }
  return (await response.json()) as {
    template: ChecklistTemplate
    checklist: Checklist | null
    client: Client | null
  }
}

/**
 * Owner-only: retire a client ('inactive') or bring them back ('active').
 * Nothing is deleted either way — the stage alone decides whether they are
 * offered for new work. Returns the updated client so the caller can merge it
 * into local state without a refetch.
 */
export async function setClientLifecycleStageRequest(
  clientId: string,
  stage: 'inactive' | 'active',
) {
  const response = await apiFetch(
    `/api/clients/${encodeURIComponent(clientId)}/lifecycle-stage`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stage }),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to update the client’s stage (${response.status})`,
    )
  }
  return (await response.json()) as { client: Client }
}

// ---- Phase 5: notifications ----

export async function fetchNotifications(
  { unreadOnly = false, limit = 50 }: { unreadOnly?: boolean; limit?: number } = {},
  signal?: AbortSignal,
) {
  const params = new URLSearchParams()
  if (unreadOnly) params.set('unreadOnly', 'true')
  if (limit) params.set('limit', String(limit))
  const response = await apiFetch(`/api/notifications?${params.toString()}`, {
    credentials: 'same-origin',
    signal,
  })
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load notifications (${response.status})`)
  }
  return (await response.json()) as { entries: NotificationEntry[] }
}

export async function fetchUnreadNotificationCount(signal?: AbortSignal) {
  const response = await apiFetch('/api/notifications/unread-count', {
    credentials: 'same-origin',
    signal,
  })
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load unread count (${response.status})`)
  }
  return (await response.json()) as { count: number }
}

export async function markNotificationReadRequest(notificationId: string) {
  const response = await apiFetch(
    `/api/notifications/${encodeURIComponent(notificationId)}/read`,
    { credentials: 'same-origin', method: 'POST' },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to mark notification read (${response.status})`)
  }
  return (await response.json()) as NotificationEntry
}

export type EmailNotificationPrefType = {
  key: string
  label: string
  description: string
}

export type EmailNotificationPrefs = Record<string, boolean>

export async function fetchNotificationPrefs(signal?: AbortSignal) {
  const response = await apiFetch('/api/me/notification-prefs', {
    credentials: 'same-origin',
    signal,
  })
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load notification preferences (${response.status})`)
  }
  return (await response.json()) as {
    types: EmailNotificationPrefType[]
    prefs: EmailNotificationPrefs
  }
}

export async function updateNotificationPrefsRequest(prefs: EmailNotificationPrefs) {
  const response = await apiFetch('/api/me/notification-prefs', {
    credentials: 'same-origin',
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefs }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to save notification preferences (${response.status})`)
  }
  return (await response.json()) as { prefs: EmailNotificationPrefs }
}

/**
 * The signed-in person's Dashboard layout (lib/dashboard-layout.js), already
 * cleaned by the server. In preview it is the PREVIEWED person's, read-only.
 */
export async function fetchDashboardLayout(signal?: AbortSignal) {
  const response = await apiFetch('/api/me/dashboard-layout', {
    credentials: 'same-origin',
    signal,
  })
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load the dashboard layout (${response.status})`)
  }
  return (await response.json()) as { layout: DashboardLayout }
}

/** Save the Dashboard layout; answers the layout as the server cleaned and kept it. */
export async function saveDashboardLayoutRequest(layout: DashboardLayout) {
  const response = await apiFetch('/api/me/dashboard-layout', {
    credentials: 'same-origin',
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ layout }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to save the dashboard layout (${response.status})`)
  }
  return (await response.json()) as { layout: DashboardLayout }
}

export async function markAllNotificationsReadRequest() {
  const response = await apiFetch('/api/notifications/read-all', {
    credentials: 'same-origin',
    method: 'POST',
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to mark all read (${response.status})`)
  }
  return (await response.json()) as { updated: number }
}

// ---- TOTP two-factor authentication ----

export async function fetchTotpStatus(signal?: AbortSignal) {
  const response = await apiFetch('/api/auth/totp/status', { credentials: 'same-origin', signal })
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load 2FA status (${response.status})`)
  }
  return (await response.json()) as TotpStatus
}

export async function totpSetupInit() {
  const response = await apiFetch('/api/auth/totp/setup-init', {
    credentials: 'same-origin',
    method: 'POST',
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to start setup (${response.status})`)
  }
  return (await response.json()) as TotpSetupInit
}

export async function totpSetupVerify(code: string) {
  const response = await apiFetch('/api/auth/totp/setup-verify', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Could not verify code (${response.status})`)
  }
  return (await response.json()) as {
    ok: boolean
    backupCodes: string[]
    needsSessionFinalize: boolean
  }
}

export async function totpSetupComplete() {
  const response = await apiFetch('/api/auth/totp/setup-complete', {
    credentials: 'same-origin',
    method: 'POST',
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to finalize sign-in (${response.status})`)
  }
  return (await response.json()) as { ok: boolean; redirectTo: string }
}

export async function totpVerifyChallenge(code: string) {
  const response = await apiFetch('/api/auth/totp/verify', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Could not verify code (${response.status})`)
  }
  return (await response.json()) as { ok: boolean; redirectTo: string }
}

export async function totpVerifyBackupChallenge(code: string) {
  const response = await apiFetch('/api/auth/totp/verify-backup', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Could not verify backup code (${response.status})`,
    )
  }
  return (await response.json()) as {
    ok: boolean
    redirectTo: string
    remainingBackupCodes: number
  }
}

export async function totpDisable(code: string) {
  const response = await apiFetch('/api/auth/totp/disable', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to disable 2FA (${response.status})`)
  }
  return (await response.json()) as { ok: boolean }
}

export async function totpRegenerateBackups(code: string) {
  const response = await apiFetch('/api/auth/totp/regenerate-backups', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to regenerate backup codes (${response.status})`,
    )
  }
  return (await response.json()) as { ok: boolean; backupCodes: string[] }
}

export async function teamTotpReset(userId: string) {
  const response = await apiFetch(`/api/team/${encodeURIComponent(userId)}/totp/reset`, {
    credentials: 'same-origin',
    method: 'POST',
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to reset 2FA (${response.status})`)
  }
  return (await response.json()) as { ok: boolean }
}

// ---- AI assistant (owner only) ----

export type AssistantChatMessage = { role: 'user' | 'assistant'; text: string }
export type AssistantFeatureRequestDraft = { title: string; description: string }
export type AssistantEmailReportDraft = { subject: string; body: string }
export type AssistantActionProposal = {
  id: string
  tool: string
  label: string
  summary: string
  params: Record<string, unknown>
}
export type AssistantReportSection = {
  heading: string
  paragraphs?: string[]
  stats?: Array<{ label: string; value: string }>
  table?: { columns: string[]; rows: string[][] }
}
export type AssistantReport = {
  title: string
  subtitle?: string
  sections: AssistantReportSection[]
}
export type AssistantChatResult = {
  reply: string
  featureRequestDraft: AssistantFeatureRequestDraft | null
  emailReportDraft: AssistantEmailReportDraft | null
  report: AssistantReport | null
  actionProposals: AssistantActionProposal[]
}

/**
 * Send a chat turn and stream the reply. The server responds with
 * Server-Sent Events over the POST body: `delta` events carry incremental
 * text (forwarded to onDelta as it arrives), and a final `done` event
 * carries the structured result. Pre-stream failures come back as JSON.
 */
export async function assistantChatRequest(
  messages: AssistantChatMessage[],
  onDelta?: (text: string) => void,
): Promise<AssistantChatResult> {
  const response = await apiFetch('/api/assistant/chat', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages }),
  })
  if (!response.ok || !response.body) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(
      response.status,
      body?.error ?? `Assistant request failed (${response.status})`,
    )
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let result: AssistantChatResult = {
    reply: '',
    featureRequestDraft: null,
    emailReportDraft: null,
    report: null,
    actionProposals: [],
  }

  const handleEvent = (raw: string) => {
    const line = raw.split('\n').find((l) => l.startsWith('data:'))
    if (!line) return
    let event: { type?: string; text?: string; error?: string } & Partial<AssistantChatResult>
    try {
      event = JSON.parse(line.slice(5).trim())
    } catch {
      return
    }
    if (event.type === 'delta' && typeof event.text === 'string') {
      onDelta?.(event.text)
    } else if (event.type === 'done') {
      result = {
        reply: event.reply ?? '',
        featureRequestDraft: event.featureRequestDraft ?? null,
        emailReportDraft: event.emailReportDraft ?? null,
        report: event.report ?? null,
        actionProposals: event.actionProposals ?? [],
      }
    } else if (event.type === 'error') {
      throw new ApiError(502, event.error ?? 'The assistant had trouble answering.')
    }
  }

  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let boundary = buffer.indexOf('\n\n')
    while (boundary !== -1) {
      handleEvent(buffer.slice(0, boundary))
      buffer = buffer.slice(boundary + 2)
      boundary = buffer.indexOf('\n\n')
    }
  }
  if (buffer.trim()) handleEvent(buffer)
  return result
}

export type AssistantHistoryMessage = { id: string; role: 'user' | 'assistant'; text: string }

export async function assistantHistoryRequest() {
  const response = await apiFetch('/api/assistant/history', { credentials: 'same-origin' })
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load conversation (${response.status})`)
  }
  return (await response.json()) as { messages: AssistantHistoryMessage[] }
}

export async function assistantClearHistory() {
  const response = await apiFetch('/api/assistant/history', {
    method: 'DELETE',
    credentials: 'same-origin',
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to clear conversation (${response.status})`)
  }
  return (await response.json()) as { ok: boolean }
}

export async function assistantRunAction(proposal: AssistantActionProposal) {
  const response = await apiFetch('/api/assistant/action', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tool: proposal.tool, params: proposal.params }),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null
    throw new ApiError(response.status, body?.message ?? `Action failed (${response.status})`)
  }
  return (await response.json()) as { ok: boolean; message: string }
}

/**
 * Owner-only: action proposals filed by the VOICE agent, awaiting her tap.
 * The panel polls this during a live call; each renders as a confirm card.
 */
export async function fetchPendingVoiceActions() {
  const response = await apiFetch('/api/assistant/pending-actions', { credentials: 'same-origin' })
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load pending actions (${response.status})`)
  }
  return (await response.json()) as { proposals: AssistantActionProposal[] }
}

/** Remove a pending voice proposal once its card was run or dismissed. */
export async function resolvePendingVoiceAction(id: string) {
  const response = await apiFetch('/api/assistant/pending-actions/resolve', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to resolve pending action (${response.status})`)
  }
  return (await response.json()) as { ok: boolean; removed: boolean }
}

/** Owner-only: reports the VOICE agent generated, awaiting display in the modal. */
export async function fetchPendingReports() {
  const response = await apiFetch('/api/assistant/pending-reports', { credentials: 'same-origin' })
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load pending reports (${response.status})`)
  }
  return (await response.json()) as { reports: Array<{ id: string; report: AssistantReport }> }
}

/** Remove a pending voice report once it has been shown. */
export async function resolvePendingReport(id: string) {
  const response = await apiFetch('/api/assistant/pending-reports/resolve', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to resolve pending report (${response.status})`)
  }
  return (await response.json()) as { ok: boolean; removed: boolean }
}

/** Owner-only: feature-request drafts the VOICE agent created, awaiting a tap. */
export async function fetchPendingFeatureRequests() {
  const response = await apiFetch('/api/assistant/pending-feature-requests', {
    credentials: 'same-origin',
  })
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load pending requests (${response.status})`)
  }
  return (await response.json()) as {
    drafts: Array<{ id: string; draft: AssistantFeatureRequestDraft }>
  }
}

/** Remove a pending voice feature-request draft once it has been shown. */
export async function resolvePendingFeatureRequest(id: string) {
  const response = await apiFetch('/api/assistant/pending-feature-requests/resolve', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to resolve pending request (${response.status})`)
  }
  return (await response.json()) as { ok: boolean; removed: boolean }
}

// ---- Client Recap (per-client monthly/quarterly/yearly review) ----

export type ClientRecapPeriodType = 'month' | 'quarter' | 'year'
/**
 * `tier` is the fixed display grouping — 'CFO' | 'Accountant' | 'Bookkeeper' |
 * 'Other' — assigned server-side by `recapStaffTier` in lib/client-recap.js,
 * which is the single place the staff role -> tier mapping lives. Rows arrive
 * already sorted by tier then name; the page must not re-sort them.
 */
export type ClientRecapStaffRow = {
  name: string
  tier: string
  hours: number
  billableHours: number
}
export type ClientRecapTask = {
  title: string
  dueDate: string
  assignee: string | null
  done: boolean
  overdue: boolean
}
export type SalesTaxFigures = {
  taxableSales: number | null
  taxCollected: number | null
  taxOwed: number | null
  notes: string
  updatedAt: string | null
}
export type ClientRecap = {
  employeeReview?: { minutes: number; knownCost: number; unratedMinutes: number; count: number }
  /** `billingMode` is null on a billing master — it has no billing machinery
   *  of its own, and a copy of some sub's would be an invented fact. */
  client: { id: string; name: string; billingMode: string | null }
  /**
   * This payload is the ROLL-UP of a billing master's subs, not a fifth
   * company's own recap. Absent/false on every ordinary client.
   *
   * The figures below are the subs' figures ADDED — `buildMasterRecap` never
   * re-derives them from rows (the one-money-calculator rule at this level).
   * The fields that cannot honestly be added are null, each for a stated
   * reason; render an em dash and the reason, never a zero.
   */
  isBillingMaster?: boolean
  /** Masters only: the companies behind every figure, in reading order. */
  subs?: Array<{
    id: string | null
    name: string
    /** That company's own active-month count (featreq-8dffdff7). */
    monthsInPeriod?: number | null
    activeMonths?: string[]
    clientSince?: string | null
  }>
  periodType: ClientRecapPeriodType
  period: string
  periodLabel: string
  range: { start: string; end: string }
  /**
   * What a per-month estimate is multiplied by for this period: the months the
   * client was ACTIVE in it (featreq-8dffdff7), at most 1 / 3 / 12. On a
   * billing master, the widest of its companies' counts.
   */
  monthsInPeriod: number
  /** 1 / 3 / 12 — the period's calendar months. Absent on an older payload. */
  calendarMonthsInPeriod?: number
  /** The YYYY-MM months counted (from the client's first activity through the current month). */
  activeMonths?: string[]
  /** False when no month of the period counts for this client. */
  activeInPeriod?: boolean
  /** The client's first month on record (YYYY-MM), or null with no evidence. */
  clientSince?: string | null
  /** Masters only: false when the companies counted different months. */
  activeMonthsUniform?: boolean
  /** The whole period lies after the current month: "hasn't started yet", not inactive. */
  periodNotStarted?: boolean
  /** The range's left-out months, by reason. Absent on a master and on an older payload. */
  uncountedMonths?: {
    beforeStart: string[]
    notYetBegun: string[]
    afterLastActivity: string[]
  }
  includeFinancials: boolean
  time: {
    totalHours: number
    billableHours: number
    adminHours: number
    priorHours: number
    deltaHours: number
    byStaff: ClientRecapStaffRow[]
    /**
     * The ESTIMATE | ACTUAL | OVER/UNDER table, one row per role, in the recap's
     * fixed order. Hours only — no rates, no money — so staff see it too.
     */
    byRole: ClientRecapRoleRow[]
    roleTotals: {
      estimatedHours: number | null
      actualHours: number
      deltaHours: number | null
      direction: ClientRecapDirection
    }
    /**
     * False = this payload has no estimate columns at all (a staff payload:
     * estimates are owner-side planning data and arrive em-dashed). Distinct
     * from `hasEstimate` — do not offer "go set them" when this is false.
     */
    estimatesVisible: boolean
    /** False = no estimates on file for this client; show the banner. */
    hasEstimate: boolean
    /**
     * Roles with real hours and no estimate. Their actual hours ARE in the
     * Total, so the Total's over/under runs ahead of the sum of the row
     * variances — say so on screen when this is non-empty.
     */
    unestimatedRoles: string[]
    whereToSetEstimates: string
  }
  tasks: {
    dueThisPeriod: ClientRecapTask[]
    dueCount: number
    completedCount: number
    overdueCount: number
    openCount: number
  }
  /**
   * Null on a billing master: sales tax is a filing per company, with its own
   * status and its own due date. Four of them do not add into one and there is
   * no honest single status to print, so the roll-up declines to.
   */
  salesTax: {
    status: 'not_started' | 'open' | 'overdue' | 'done'
    taskTitle: string | null
    dueDate: string | null
    figures: SalesTaxFigures | null
  } | null
  billing: {
    /** Null on a billing master — see {@link ClientRecap.client}. */
    billingMode: string | null
    hasBillingHistory?: boolean
    hourlyRate: number | null
    monthlyRate: number | null
    monthsInPeriod: number
    planNames: string[]
    /** Service fees from issued invoices, with calculated fees for unsent months. */
    revenue: number
    /**
     * The Billing tile's Invoice: the live figure until a month's invoice has been sent,
     * then that invoice's accounting total (featreq-50a059cd). Absent on a billing master,
     * whose tile stays `revenue`.
     */
    invoice?: {
      amount: number
      /** Months in the period with a sent monthly invoice, out of `months`. */
      sentMonths: number
      months: number
      /** "From invoice #N, sent <date>" / "Not invoiced yet" / "N of M months from sent invoices". */
      caption: string
    }
    reimbursements: Array<{ date: string; description: string; amount: number }>
    reimbursementTotal: number
  } | null
  /**
   * `laborCost` counts only team members who have a cost rate on file for the
   * day each entry was worked — someone
   * without one contributes zero rather than making cost unknowable. Role plays
   * no part: an owner who has set her own cost rate is counted like anyone else
   * (featreq-6fdd9e98). Show LABOR_COST_BASIS_NOTE wherever these appear.
   */
  profitability: {
    realizedRate: number | null
    laborCost: number
    margin: number
  } | null
  /**
   * Estimated vs. actual, owner-only (null for staff, and absent from their
   * payload entirely). `estimatedHours === null` on a tier means NO estimate is
   * set — render "No estimate set", never a variance against zero.
   */
  estimates: ClientRecapEstimates | null
  /**
   * Projected end-of-month invoice, owner-only. `null` for a quarterly recap —
   * the projection is a month-shaped question. Always render `method` beside
   * the figure; `isEstimate` false means the month is closed and the number is
   * the real one.
   */
  projection: ClientRecapProjection | null
}

/** How a tier's rate was resolved: its assigned team, or whoever logged time. */
export type ClientRecapRateBasis = 'assigned' | 'logged' | null
/** `null` when there is nothing to compare against — never a default 'over'. */
export type ClientRecapDirection = 'over' | 'under' | 'on' | null

/**
 * One role's plan against its reality, hours only.
 *
 * `actualHours` is the SUM OF THE DISPLAYED per-person rows in the role and
 * `deltaHours` is `actualHours − estimatedHours` at two decimals, so every row
 * subtracts by hand and the roles add to `roleTotals`.
 */
export type ClientRecapRoleRow = {
  tier: string
  /** The people who logged time in this role, in the recap's fixed order. */
  people: string[]
  /** Null = no estimate set for this role. Already scaled by monthsInPeriod. */
  estimatedHours: number | null
  actualHours: number
  deltaHours: number | null
  direction: ClientRecapDirection
}

/** A {@link ClientRecapRoleRow} with the money added — owner-only. */
export type ClientRecapEstimateTier = ClientRecapRoleRow & {
  /** The hourly invoice this role's billable hours would have produced (featreq-6c27b7c5). */
  serviceValue: number
  /** Null = nobody in this role has a cost rate, so the role costs nothing. */
  costRate: number | null
  costRateBasis: ClientRecapRateBasis
  costRatePeopleCount: number
  /** Null = no estimate, or no cost rate for the role — either way, zero cost. */
  estimatedCost: number | null
  actualCost: number
  /** actualCost − estimatedCost; null when no estimated cost exists. */
  costDelta: number | null
  costDirection: ClientRecapDirection
}

export type ClientRecapEstimates = {
  hasEstimate: boolean
  monthsInPeriod: number
  whereToSet: string
  byTier: ClientRecapEstimateTier[]
  /** The roles table's cost Total row — what the tiers' cost columns add to. */
  cost: {
    estimated: number | null
    actual: number
    delta: number | null
    direction: ClientRecapDirection
  }
  hours: {
    estimated: number | null
    actual: number
    delta: number | null
    direction: ClientRecapDirection
  }
  /**
   * The only reason an estimated figure here is null is that no estimate is
   * set. A role with no cost rate contributes zero cost, it does not make the
   * comparison unavailable.
   */
  profit: {
    estimatedRevenue: number | null
    estimatedCost: number | null
    estimatedProfit: number | null
    actualRevenue: number
    actualCost: number
    actualProfit: number
    delta: number | null
    direction: ClientRecapDirection
    /** Invoiced − estimated service revenue; feeds the estimated-profit caption, no tile. */
    revenueDelta: number | null
    revenueDirection: ClientRecapDirection
    /**
     * The Billing tiles (featreq-6c27b7c5). Service value = the hourly invoice
     * the period's BILLABLE hours would have produced (each person at their own
     * bill rate, month by month); the invoice it is compared with is
     * `actualRevenue`. Delta = service value − invoice: positive means the work
     * was worth more than what was billed.
     */
    serviceValue: number
    serviceValueDelta: number
    serviceValueDirection: ClientRecapDirection
  }
}

export type ClientRecapProjection = {
  /**
   * 'actual' means issued, or calculated for a closed month with no direct invoice.
   * 'plan' — fixed plan fee + reimbursements recorded so far.
   * 'hourly' — the larger of the estimated hours × rates and the service value so far
   *   (never scaled by business days); `method` says which one it is.
   * 'too_early' — an hourly month with no estimated hours and nothing billable booked yet.
   */
  basis: 'actual' | 'plan' | 'hourly' | 'too_early'
  isEstimate: boolean
  amount: number | null
  serviceAmount: number | null
  /**
   * The billable hours logged so far priced as the invoice will price them
   * (featreq-abd4b683). The owner's Invoice Recap estimate quotes this for an
   * hourly client's current month; this page's card quotes serviceAmount.
   */
  serviceToDate?: number
  /** True when billable time was logged by someone with no usable bill rate (priced at $0). */
  hasUnratedHours?: boolean
  /** Closed month with no issued invoice of its own. */
  calculated?: boolean
  prepaymentTotal?: number
  creditTotal?: number
  cardFeeTotal?: number
  reimbursementsToDate: number
  hoursToDate: number
  businessDaysElapsed: number
  businessDaysInMonth: number
  /** The one-line basis caption. Always shown next to the figure. */
  method: string
}

export async function fetchClientRecap(
  clientId: string,
  periodType: ClientRecapPeriodType,
  period: string,
) {
  const params = new URLSearchParams({ clientId, periodType, period })
  const response = await apiFetch(`/api/client-recap?${params.toString()}`, {
    credentials: 'same-origin',
  })
  if (!response.ok) {
    // Through the shared helper rather than reading `error` directly: this route
    // now answers 409 { error: 'master_without_subs', message: '…' } for a
    // billing master with nothing pointed at it, and the old code showed the
    // machine-readable half. The page needs BOTH — the sentence to print, and
    // the code to tell a misconfiguration apart from a failure.
    const { message, code } = await safeError(response)
    throw new ApiError(
      response.status,
      message || `Failed to load recap (${response.status})`,
      code,
    )
  }
  return (await response.json()) as ClientRecap
}

/** Owner-only: record sales-tax figures for a client + period. */
export async function saveSalesTaxRecord(input: {
  clientId: string
  periodType: ClientRecapPeriodType
  period: string
  taxableSales: number | null
  taxCollected: number | null
  taxOwed: number | null
  notes: string
}) {
  const response = await apiFetch('/api/client-recap/sales-tax', {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(response.status, body?.error ?? `Failed to save sales tax (${response.status})`)
  }
  return (await response.json()) as { ok: boolean; record: unknown }
}

// ---- Active Checklists board: service categories (the columns) ----

/** Every service category (board column), sorted for display. Any signed-in user. */
export async function fetchServiceCategories() {
  const response = await apiFetch('/api/service-categories', { credentials: 'same-origin' })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(
      response.status,
      body?.error ?? `Failed to load board columns (${response.status})`,
    )
  }
  return ((await response.json()) as { categories: ServiceCategory[] }).categories
}

/** Owner-only: create a new board column, optionally in a group. */
export async function createServiceCategory(name: string, groupName?: string | null) {
  const response = await apiFetch('/api/service-categories', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(groupName === undefined ? { name } : { name, groupName }),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(response.status, body?.error ?? `Failed to add column (${response.status})`)
  }
  return ((await response.json()) as { category: ServiceCategory }).category
}

/** Owner-only: rename, reorder and/or regroup a board column (groupName null or '' clears it). */
export async function updateServiceCategory(
  id: string,
  patch: { name?: string; sortOrder?: number; groupName?: string | null },
) {
  const response = await apiFetch(`/api/service-categories/${encodeURIComponent(id)}`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(response.status, body?.error ?? `Failed to update column (${response.status})`)
  }
  return ((await response.json()) as { category: ServiceCategory }).category
}

/** Owner-only: delete a board column (its checklists become Uncategorized). */
export async function deleteServiceCategory(id: string) {
  const response = await apiFetch(`/api/service-categories/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(response.status, body?.error ?? `Failed to delete column (${response.status})`)
  }
  return (await response.json()) as { ok: boolean }
}

// ---- Updates tracker: feature requests / bug reports (owner-only) ----

/** Every update, ordered by priority level then by rank. Owner-only. */
export async function fetchFeatureRequests() {
  const response = await apiFetch('/api/feature-requests', { credentials: 'same-origin' })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(response.status, body?.error ?? `Failed to load updates (${response.status})`)
  }
  return ((await response.json()) as { requests: FeatureRequest[] }).requests
}

/** Owner-only: create an update. Returns the created item. */
export async function createFeatureRequest(input: {
  title: string
  description: string
  type: FeatureRequestType
  /** Optional priority chosen at creation; the server defaults to 'medium'. */
  priority?: FeatureRequest['priority']
  /** True files the item into Britt's Brain (status 'brainstorm') instead of New. */
  brainstorm?: boolean
}) {
  const response = await apiFetch('/api/feature-requests', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(response.status, body?.error ?? `Failed to add update (${response.status})`)
  }
  return ((await response.json()) as { request: FeatureRequest }).request
}

/** Owner-only: patch any field of an update. Returns the updated item. */
export async function updateFeatureRequest(
  id: string,
  patch: Partial<{
    title: string
    description: string
    type: FeatureRequestType
    status: FeatureRequest['status']
    priority: FeatureRequest['priority']
    priorityRank: number
    devNotes: string
    reviewNote: string
    clarificationQuestion: string
    clarificationAnswer: string
  }>,
) {
  const response = await apiFetch(`/api/feature-requests/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(response.status, body?.error ?? `Failed to update item (${response.status})`)
  }
  return ((await response.json()) as { request: FeatureRequest }).request
}

/** Owner-only: re-rank updates by the given id order. Returns the new list. */
export async function reorderFeatureRequests(orderedIds: string[]) {
  const response = await apiFetch('/api/feature-requests/reorder', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderedIds }),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(response.status, body?.error ?? `Failed to reorder (${response.status})`)
  }
  return ((await response.json()) as { requests: FeatureRequest[] }).requests
}

/** Owner-only: delete an update. */
export async function deleteFeatureRequest(id: string) {
  const response = await apiFetch(`/api/feature-requests/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(response.status, body?.error ?? `Failed to delete item (${response.status})`)
  }
  return (await response.json()) as { ok: boolean }
}

/**
 * Owner-only: ask the AI to refine an update into a clean dev-ready spec.
 * Returns the suggested `{ title, description }` WITHOUT saving — the UI shows
 * it and the owner accepts (which then PATCH-saves it).
 */
export async function refineFeatureRequest(id: string) {
  const response = await apiFetch(`/api/feature-requests/${encodeURIComponent(id)}/refine`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(response.status, body?.error ?? `Failed to refine (${response.status})`)
  }
  return ((await response.json()) as { suggestion: { title: string; description: string } })
    .suggestion
}

/**
 * Owner-only: the plain-language walkthrough of a SHIPPED update — what
 * changed, where to find it, how to try it, and what did NOT change — so the
 * owner can approve or send back understanding the change.
 *
 * Cheap and consistent by default: the stored walkthrough comes straight back.
 * `regenerate` is the "write me a new one" path behind the Regenerate link.
 */
export async function walkthroughFeatureRequestRequest(
  id: string,
  opts: { regenerate?: boolean } = {},
) {
  const response = await apiFetch(`/api/feature-requests/${encodeURIComponent(id)}/walkthrough`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(opts.regenerate ? { regenerate: true } : {}),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(
      response.status,
      body?.error ?? `Could not put a walkthrough together (${response.status})`,
    )
  }
  return (await response.json()) as { walkthrough: string; walkthroughAt: string | null }
}

export type SpitballSession = {
  id: string
  messages: Array<{ role: 'user' | 'assistant'; text: string }>
}

export type SpitballSessionState = {
  session: SpitballSession | null
  pastSummaries: Array<{ id: string; at: string | null }>
}

/**
 * Owner-only: the brainstorm session as the SERVER holds it. The conversation
 * lives in `spitball_sessions`, so this is what makes it survive closing the
 * modal (and follow her to another device). `session` is null until she has
 * actually said something; `pastSummaries` is non-empty once she has archived
 * an earlier brainstorm the AI can now recall.
 */
export async function spitballSessionRequest(): Promise<SpitballSessionState> {
  const response = await apiFetch('/api/feature-requests/spitball/session', {
    credentials: 'same-origin',
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(
      response.status,
      body?.error ?? `Could not load your brainstorm (${response.status})`,
    )
  }
  return (await response.json()) as SpitballSessionState
}

/**
 * Owner-only: one turn of the "Just spitballing" thought-partner chat. Sends
 * just HER message — the server owns the conversation — and returns the AI's
 * reply plus an organized draft once the idea has enough shape (null until
 * then). The turn is persisted; the draft is not saved until she files it.
 */
export async function spitballRequest(text: string) {
  const response = await apiFetch('/api/feature-requests/spitball', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(
      response.status,
      body?.error ?? `The spitballing chat hit a snag (${response.status})`,
    )
  }
  return (await response.json()) as {
    reply: string
    draft: { title: string; description: string } | null
    sessionId: string
  }
}

/**
 * Owner-only "Start fresh": archives the current brainstorm (summarized, so
 * later sessions can recall it) and returns an empty one.
 */
export async function spitballNewSessionRequest(): Promise<SpitballSessionState> {
  const response = await apiFetch('/api/feature-requests/spitball/new', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(
      response.status,
      body?.error ?? `Could not start a fresh brainstorm (${response.status})`,
    )
  }
  return (await response.json()) as SpitballSessionState
}

/**
 * Owner-only: before a "Not approved" reason is filed, the AI restates it —
 * `confirmation` for the owner to confirm in her own terms, `forDeveloper` as
 * the dev-ready version filed with the review note once she confirms. Nothing
 * is saved by this call.
 */
export async function confirmRejectFeedbackRequest(id: string, note: string) {
  const response = await apiFetch(
    `/api/feature-requests/${encodeURIComponent(id)}/confirm-feedback`,
    {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note }),
    },
  )
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(
      response.status,
      body?.error ?? `Failed to review the feedback (${response.status})`,
    )
  }
  return (await response.json()) as { confirmation: string; forDeveloper: string }
}

// ---- Client notes: a timestamped, attributed, append-only log per client ----

/** Notes for a client, newest first. Owner or the client's assigned staff. */
export async function listClientNotes(clientId: string) {
  const response = await apiFetch(
    `/api/clients/${encodeURIComponent(clientId)}/notes`,
    { credentials: 'same-origin' },
  )
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(response.status, body?.error ?? `Failed to load notes (${response.status})`)
  }
  return ((await response.json()) as { notes: ClientNote[] }).notes
}

/** Append a note to a client's log. Returns the created note. */
/**
 * Create a client durably, server-side, instead of waiting for the debounced
 * bulk save. Returns the server's record — the caller should merge THAT into
 * local state rather than its own optimistic copy, so the id in the UI is the
 * id in the database.
 */
export async function createClientRequest(payload: NewClientInput) {
  const response = await apiFetch('/api/clients', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null
    throw new ApiError(response.status, body?.message ?? `Failed to add client (${response.status})`)
  }
  return ((await response.json()) as { client: Client }).client
}

export async function addClientNote(clientId: string, body: string) {
  const response = await apiFetch(`/api/clients/${encodeURIComponent(clientId)}/notes`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body }),
  })
  if (!response.ok) {
    const errorBody = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(response.status, errorBody?.error ?? `Failed to add note (${response.status})`)
  }
  return ((await response.json()) as { note: ClientNote }).note
}

/** Delete a note. Owner can delete any note; staff only their own. */
export async function deleteClientNote(clientId: string, noteId: string) {
  const response = await apiFetch(
    `/api/clients/${encodeURIComponent(clientId)}/notes/${encodeURIComponent(noteId)}`,
    { method: 'DELETE', credentials: 'same-origin' },
  )
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(response.status, body?.error ?? `Failed to delete note (${response.status})`)
  }
  return (await response.json()) as { ok: boolean }
}

/**
 * Change the words of a note YOU wrote (featreq-da3801ab). Only the writer, the
 * owner included; anyone else is refused with a 403. Returns the saved note,
 * stamped `editedAt`. A refusal carries the server's sentence.
 */
export async function updateClientNoteRequest(clientId: string, noteId: string, body: string) {
  const response = await apiFetch(
    `/api/clients/${encodeURIComponent(clientId)}/notes/${encodeURIComponent(noteId)}`,
    {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body }),
    },
  )
  if (!response.ok) {
    const { message, code } = await safeError(response)
    throw new ApiError(response.status, message || `Failed to save the note (${response.status})`, code)
  }
  return ((await response.json()) as { note: ClientNote }).note
}

async function clientScopeReviewRequest(clientId: string, init: RequestInit) {
  const response = await apiFetch(`/api/clients/${encodeURIComponent(clientId)}/scope-review`, {
    credentials: 'same-origin',
    ...init,
  })
  if (!response.ok) {
    const { message, code } = await safeError(response)
    throw new ApiError(response.status, message || 'Could not load or save the scope review.', code)
  }
  return ((await response.json()) as { review: ClientScopeReview }).review
}

export function getClientScopeReview(clientId: string, signal?: AbortSignal) {
  return clientScopeReviewRequest(clientId, { signal })
}

export function saveClientScopeReview(clientId: string, action: ClientScopeReviewAction & { id: string }) {
  return clientScopeReviewRequest(clientId, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(action),
  })
}

// ---- Statement dates box: reference-only accounts + day-of-month per client ----

/**
 * A client's statement accounts, in saved order, plus the `version` fingerprint
 * of that list — the panel keeps it and sends it back on save so a stale tab is
 * told to reload instead of silently overwriting someone else's edit (see
 * `saveClientStatementAccountsRequest`).
 */
export async function listClientStatementAccountsRequest(clientId: string) {
  const response = await apiFetch(
    `/api/clients/${encodeURIComponent(clientId)}/statement-accounts`,
    { credentials: 'same-origin' },
  )
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(
      response.status,
      body?.error ?? `Failed to load statement accounts (${response.status})`,
    )
  }
  return (await response.json()) as { accounts: ClientStatementAccount[]; version: string }
}

/**
 * Replace a client's whole statement-dates list. `version` is the fingerprint
 * the panel last loaded (or saved); omit it to skip the staleness check. On a
 * 409 the thrown `ApiError`'s `code` is `'stale_statement_accounts'` — the
 * panel matches on that, not the sentence, to show its Reload prompt.
 */
export async function saveClientStatementAccountsRequest(
  clientId: string,
  accounts: Array<{ id?: string; name: string; dayOfMonth: number }>,
  version?: string | null,
) {
  const response = await apiFetch(
    `/api/clients/${encodeURIComponent(clientId)}/statement-accounts`,
    {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(version ? { accounts, version } : { accounts }),
    },
  )
  if (!response.ok) {
    const { message, code } = await safeError(response)
    throw new ApiError(
      response.status,
      message || `Failed to save statement accounts (${response.status})`,
      code,
    )
  }
  return (await response.json()) as { accounts: ClientStatementAccount[]; version: string }
}

// ---- Pending notes for future recurring checklists (featreq-b688e73c) ----

/** A client's pending notes: pending + attached in the last 90 days, newest first. */
export async function listClientPendingNotesRequest(clientId: string) {
  const response = await apiFetch(
    `/api/clients/${encodeURIComponent(clientId)}/pending-notes`,
    { credentials: 'same-origin' },
  )
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(
      response.status,
      body?.error ?? `Failed to load pending notes (${response.status})`,
    )
  }
  return ((await response.json()) as { notes: ClientPendingNote[] }).notes
}

/** Flag a pending note against a recurring template. Returns the created note. */
export async function addClientPendingNoteRequest(
  clientId: string,
  note: { templateId: string; kind: 'task' | 'note'; body: string; repeats?: boolean },
) {
  const response = await apiFetch(`/api/clients/${encodeURIComponent(clientId)}/pending-notes`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(note),
  })
  if (!response.ok) {
    // `too_many_pending_notes` (409) comes with a sentence for a person; the
    // code rides along so the box can show it instead of a generic failure.
    const { message, code } = await safeError(response)
    throw new ApiError(
      response.status,
      message || `Failed to add pending note (${response.status})`,
      code,
    )
  }
  return ((await response.json()) as { note: ClientPendingNote }).note
}

/** Delete a pending note. Owner can delete any; staff only their own, while unattached. */
export async function deleteClientPendingNoteRequest(clientId: string, noteId: string) {
  const response = await apiFetch(
    `/api/clients/${encodeURIComponent(clientId)}/pending-notes/${encodeURIComponent(noteId)}`,
    { method: 'DELETE', credentials: 'same-origin' },
  )
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(
      response.status,
      body?.error ?? `Failed to delete pending note (${response.status})`,
    )
  }
  return (await response.json()) as { ok: boolean }
}

/**
 * Change the words of a pending note YOU wrote, while it still waits for a
 * checklist (featreq-da3801ab). Anyone else gets a 403; once it is on a checklist
 * a 409 `pending_note_attached` whose sentence says to edit it there. Returns the
 * saved note, stamped `editedAt`.
 */
export async function updateClientPendingNoteRequest(clientId: string, noteId: string, body: string) {
  const response = await apiFetch(
    `/api/clients/${encodeURIComponent(clientId)}/pending-notes/${encodeURIComponent(noteId)}`,
    {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body }),
    },
  )
  if (!response.ok) {
    const { message, code } = await safeError(response)
    throw new ApiError(response.status, message || `Failed to save the note (${response.status})`, code)
  }
  return ((await response.json()) as { note: ClientPendingNote }).note
}

/**
 * Take ONE month's copy of a repeating note off its checklist. The server keeps
 * the row as a hidden tombstone, so the note is not added to that checklist again
 * but still goes on every later month's until the repeating note is stopped. A
 * refusal (the note is not a copy, or it is a task whose step is removed on the
 * checklist) carries the server's own sentence.
 */
export async function dismissClientPendingNoteRequest(clientId: string, noteId: string) {
  const response = await apiFetch(
    `/api/clients/${encodeURIComponent(clientId)}/pending-notes/${encodeURIComponent(noteId)}/dismiss`,
    { method: 'POST', credentials: 'same-origin' },
  )
  if (!response.ok) {
    const { message, code } = await safeError(response)
    throw new ApiError(
      response.status,
      message || `Failed to dismiss the note (${response.status})`,
      code,
    )
  }
  return (await response.json()) as { ok: boolean; dismissed: boolean }
}

/**
 * Ids per request - under the server's 500 cap, and short enough
 * that the id list never threatens a URL length limit.
 */
const ATTACHED_NOTES_CHUNK = 300

/**
 * Notes attached to ANY of the given checklists (kind 'note' to show, kind
 * 'task' for the link back) - one request for a whole page of cards rather
 * than one per card. Ids the caller cannot see are simply absent. A page with
 * more than ATTACHED_NOTES_CHUNK checklists takes one request per chunk.
 */
export async function listAttachedPendingNotesRequest(checklistIds: string[]) {
  const unique = [...new Set(checklistIds.filter(Boolean))]
  const notes: ClientPendingNote[] = []
  for (let start = 0; start < unique.length; start += ATTACHED_NOTES_CHUNK) {
    const chunk = unique.slice(start, start + ATTACHED_NOTES_CHUNK)
    const response = await apiFetch(
      `/api/pending-notes/attached?checklistIds=${chunk.map(encodeURIComponent).join(',')}`,
      { credentials: 'same-origin' },
    )
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: string } | null
      throw new ApiError(
        response.status,
        body?.error ?? `Failed to load checklist notes (${response.status})`,
      )
    }
    notes.push(...((await response.json()) as { notes: ClientPendingNote[] }).notes)
  }
  return notes
}

export async function assistantFeatureRequestSend(draft: AssistantFeatureRequestDraft) {
  const response = await apiFetch('/api/assistant/feature-request', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(draft),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(
      response.status,
      body?.error ?? `Could not send the request (${response.status})`,
    )
  }
  return (await response.json()) as { ok: boolean; id: string; emailSent: boolean }
}

/**
 * Owner-only: get a short-lived signed URL to open a voice session with the
 * agent, plus the per-session dynamic variables (owner name, date, and the
 * cross-call memory digest) the agent's prompt expects.
 */
export async function fetchVoiceSignedUrl() {
  const response = await apiFetch('/api/assistant/voice/signed-url', { credentials: 'same-origin' })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(response.status, body?.error ?? `Voice unavailable (${response.status})`)
  }
  return (await response.json()) as {
    signedUrl: string
    dynamicVariables: Record<string, string>
  }
}

/** Owner confirms: email an assistant-generated report to herself (OWNER_EMAIL). */
export async function assistantEmailReportSend(draft: AssistantEmailReportDraft) {
  const response = await apiFetch('/api/assistant/email-report', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(draft),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(
      response.status,
      body?.error ?? `Could not email the report (${response.status})`,
    )
  }
  return (await response.json()) as { ok: boolean; emailSent: boolean; message: string }
}

export type AssistantSuggestion = {
  key: string
  kind: string
  title: string
  body: string
  link: string
}

export async function assistantInsightsRequest() {
  const response = await apiFetch('/api/assistant/insights', { credentials: 'same-origin' })
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load insights (${response.status})`)
  }
  return (await response.json()) as { suggestions: AssistantSuggestion[] }
}

export async function assistantDismissSuggestion(key: string) {
  const response = await apiFetch('/api/assistant/insights/dismiss', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to dismiss suggestion (${response.status})`)
  }
  return (await response.json()) as { ok: boolean }
}

/**
 * Persisted invoices (I1/I2). These deliberately do NOT ride on /api/app-data:
 * invoices are money, and keeping them off the bulk-save payload is what stops
 * a stale owner tab from ever rewriting one. So the page fetches them itself.
 */
/**
 * `pastDue: true` asks the server to apply the past-due rule and answer with
 * the trimmed rows only — the dashboard's question is "who owes us money",
 * across every month, and the full documents are jsonb the page never reads.
 *
 * This overload is FIRST and the plain one LAST on purpose: `vi.mocked()` and
 * every other single-signature consumer resolve an overloaded function to its
 * last signature, and the plain list is what a hundred call sites mean.
 */
export async function listInvoicesRequest(
  period: string | undefined,
  options: { pastDue: true },
): Promise<PastDueInvoiceRow[]>
export async function listInvoicesRequest(period?: string): Promise<PersistedInvoice[]>
export async function listInvoicesRequest(
  period?: string,
  options: { pastDue?: boolean } = {},
) {
  const params = new URLSearchParams()
  if (period) params.set('period', period)
  if (options.pastDue) params.set('pastDue', '1')
  const search = params.toString()
  const query = search ? `?${search}` : ''
  const response = await apiFetch(`/api/invoices${query}`, { credentials: 'same-origin' })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to load invoices (${response.status})`)
  }
  return ((await response.json()) as { invoices: PersistedInvoice[] }).invoices
}

/**
 * How many invoices (any status, void included) a client has. The client page
 * needs it to decide whether Delete is offered, and invoices are not in the
 * workspace payload.
 */
export async function fetchClientInvoiceCount(clientId: string) {
  const response = await apiFetch(
    `/api/clients/${encodeURIComponent(clientId)}/invoice-count`,
    { credentials: 'same-origin' },
  )
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load invoice count (${response.status})`)
  }
  return ((await response.json()) as { invoiceCount: number }).invoiceCount
}

/**
 * One row of "this company's work was billed on somebody else's invoice".
 *
 * Deliberately NOT a `PersistedInvoice`: the sub is not the client on that
 * document and has no business editing, sending or printing it. What it needs
 * is the pointer — which invoice, whose, for how much, and whether it is paid.
 * `subtotal` is THIS company's share of the master's invoice, not the master's
 * total; one payment settles the whole document, so a company is paid when the
 * invoice is (`paidAt`), and there is no pro-rata apportionment to make.
 */
export type BilledOnInvoice = {
  invoiceId: string
  number: string | null
  /** 'YYYY-MM'. */
  period: string
  status: PersistedInvoice['status']
  masterClientId: string
  masterClientName: string
  /** This company's share of that invoice — its lines added up. */
  subtotal: number
  paidAt: string | null
}

/**
 * The invoices a billed-to company appears on, newest first.
 *
 * Answers the question a sub's client page would otherwise leave hanging: a
 * company pointed at a billing master generates no invoice of its own, and a
 * page showing nothing for the month reads as "we forgot to bill them".
 *
 * `period` narrows to one 'YYYY-MM'; omit it for the whole history.
 */
export async function listBilledOnInvoicesRequest(clientId: string, period?: string) {
  const query = period ? `?period=${encodeURIComponent(period)}` : ''
  const response = await apiFetch(
    `/api/clients/${encodeURIComponent(clientId)}/billed-on-invoices${query}`,
    { credentials: 'same-origin' },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to load billed-on invoices (${response.status})`,
    )
  }
  return ((await response.json()) as { invoices: BilledOnInvoice[] }).invoices
}

/**
 * One retainer of a client's, as the Retainer section shows it: the money
 * facts only (featreq-9d3721d4). Void ones are never listed. `credit` is what
 * the retainer was given back as, read off the invoice that carries the credit
 * line; null while it has not been applied.
 */
export type ClientRetainer = {
  id: string
  number: string | null
  status: PersistedInvoice['status']
  /** 'YYYY-MM' it was issued or recorded in. */
  period: string
  total: number
  sentAt: string | null
  paidAt: string | null
  paymentMethod: string | null
  /** Recorded as paid outside the app: nothing was sent from here. */
  recordedOutsideApp: boolean
  appliedToInvoiceId: string | null
  credit: {
    invoiceId: string
    number: string | null
    period: string
    /** The invoice it was applied to: draft or reviewed means the credit is not final yet. */
    status: PersistedInvoice['status']
    amount: number
  } | null
}

/**
 * A client's retainer position: every retainer that is not void, oldest first.
 * Owner-only, like every invoice read.
 */
export async function listClientRetainersRequest(clientId: string) {
  const response = await apiFetch(`/api/clients/${encodeURIComponent(clientId)}/retainers`, {
    credentials: 'same-origin',
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to load retainers (${response.status})`)
  }
  return ((await response.json()) as { retainers: ClientRetainer[] }).retainers
}

/**
 * Build the month's drafts. Idempotent — an existing invoice is never rewritten.
 *
 * `clientId` narrows it to one client (the per-client "Email invoice" button
 * offering to create the missing invoice). The answer keeps the same shape
 * either way; `created` and `skipped` just end up at most one entry long.
 */
export async function generateInvoicesRequest(period: string, clientId?: string) {
  const response = await apiFetch('/api/invoices/generate', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(clientId ? { period, clientId } : { period }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to generate (${response.status})`)
  }
  return (await response.json()) as {
    period: string
    created: PersistedInvoice[]
    /**
     * `billedToClientId` rides along with the `billed-to-other` reason: the
     * client was skipped because its work goes on that billing master's
     * invoice. Absent on every other reason.
     */
    skipped: Array<{ clientId: string; reason: string; billedToClientId?: string | null }>
    /** Push to next month (featreq-40697310): drafts that took a pushed invoice's lines. */
    carried?: InvoiceCarriedReport[]
    /** And the advance requests that rode along, or could not. */
    advances?: InvoiceAdvanceCarriedReport[]
  }
}

/** One draft that took a pushed invoice's lines (featreq-40697310). */
export type InvoiceCarriedReport = {
  clientId: string
  invoiceId: string
  fromInvoiceId: string
  fromPeriod: string
  lines: number
}

/** One pushed invoice's advance request: moved onto the new invoice, or why not. */
export type InvoiceAdvanceCarriedReport = {
  clientId?: string
  invoiceId: string | null
  requestId: string
  number: string | null
  attached: boolean
  message: string | null
}

/** What Push to next month answers (featreq-40697310). */
export type InvoiceRollForwardResult = {
  /** The pushed invoice, now void and "Rolled into <next month>". */
  rolled: PersistedInvoice | null
  /** Next month's invoice that now holds the lines; null until next month is generated. */
  carrier: PersistedInvoice | null
  advance: InvoiceAdvanceCarriedReport | null
}

/** What Undo push answers (featreq-40697310). */
export type InvoiceUndoRollForwardResult = {
  rolled: PersistedInvoice | null
  carrier: PersistedInvoice | null
  /** Next month's invoice held nothing but the pushed lines, so it was voided. */
  carrierVoided: boolean
  /** The pushed month's invoice built again; null when nothing was built (see `skipped`). */
  regenerated: PersistedInvoice | null
  skipped: Array<{ clientId: string; reason: string }>
  advance: InvoiceAdvanceCarriedReport | null
  /** The undo landed but rebuilding failed: Generate builds the month. */
  generateError: string | null
}

async function rollRequest<T>(invoiceId: string, action: 'roll-forward' | 'undo-roll-forward'): Promise<T> {
  const response = await apiFetch(`/api/invoices/${encodeURIComponent(invoiceId)}/${action}`, {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  if (!response.ok) {
    const { message, code } = await safeError(response)
    throw new ApiError(
      response.status,
      message || (action === 'roll-forward' ? 'Could not push this invoice.' : 'Could not undo the push.'),
      code,
    )
  }
  return (await response.json()) as T
}

/**
 * Push to next month (featreq-40697310): close this unsent monthly invoice as
 * "rolled into <next month>" and move its lines onto that month's invoice. A
 * refusal is a 409 with her sentence (`ApiError.message`).
 */
export function rollInvoiceForwardRequest(invoiceId: string) {
  return rollRequest<InvoiceRollForwardResult>(invoiceId, 'roll-forward')
}

/** Undo a push while the next month's invoice has not gone out (featreq-40697310). */
export function undoInvoiceRollForwardRequest(invoiceId: string) {
  return rollRequest<InvoiceUndoRollForwardResult>(invoiceId, 'undo-roll-forward')
}

/**
 * Void the month's unsent invoices and build them again from current data.
 *
 * Not the same button as Generate: Generate leaves an existing invoice alone,
 * which is right for a late time entry and wrong for a month whose drafts were
 * snapshotted weeks ago. Sent and paid invoices are never touched — but edits
 * on the drafts this voids are discarded, so the caller confirms first.
 */
export async function regenerateInvoicesRequest(period: string) {
  const response = await apiFetch('/api/invoices/regenerate', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ period }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to regenerate (${response.status})`)
  }
  return (await response.json()) as {
    period: string
    voided: number
    /** Invoices left alone because a bank payment is still clearing on them. */
    clearing?: number
    created: PersistedInvoice[]
    /**
     * `billedToClientId` rides along with the `billed-to-other` reason: the
     * client was skipped because its work goes on that billing master's
     * invoice. Absent on every other reason.
     */
    skipped: Array<{ clientId: string; reason: string; billedToClientId?: string | null }>
    carried?: InvoiceCarriedReport[]
    advances?: InvoiceAdvanceCarriedReport[]
  }
}

/**
 * Issue a retainer invoice for one client — the front end of an engagement.
 *
 * Manual on purpose: nothing in the app knows the engagement letter came back
 * signed, so pressing this IS that event. What comes back is an ordinary draft
 * that lives on the normal editor / send / pay rails from here on.
 *
 * `recordOnly` saves a retainer that was already invoiced and paid outside the
 * app straight as a PAID retainer; nothing is emailed. The key is sent only
 * when set, so every existing caller's request is unchanged. `paidOn`
 * (YYYY-MM-DD) is the day it was really paid, for a retainer from an earlier
 * month; it is only read together with `recordOnly`.
 */
export async function issueRetainerInvoiceRequest(
  clientId: string,
  amount: number,
  note?: string,
  options?: { recordOnly?: boolean; paidOn?: string },
) {
  const response = await apiFetch('/api/invoices/retainer', {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clientId,
      amount,
      ...(note ? { note } : {}),
      ...(options?.recordOnly ? { recordOnly: true } : {}),
      ...(options?.recordOnly && options.paidOn ? { paidOn: options.paidOn } : {}),
    }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message ||
        (options?.recordOnly
          ? `Could not record the retainer (${response.status})`
          : `Could not issue the retainer invoice (${response.status})`),
    )
  }
  return ((await response.json()) as { invoice: PersistedInvoice }).invoice
}

/**
 * The retainers this firm is holding — paid, and not yet given back.
 *
 * Fetched apart from the month list because a retainer is not part of any one
 * month: January's retainer is what August's final invoice credits, and August's
 * list would never contain it. The answer only decides whether to OFFER the
 * credit; the save re-checks it server-side, because this can go stale between
 * the page loading and the owner pressing Save.
 */
export async function listUnappliedRetainersRequest() {
  const response = await apiFetch('/api/invoices/unapplied-retainers', {
    credentials: 'same-origin',
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to load retainers (${response.status})`)
  }
  return ((await response.json()) as { retainers: PersistedInvoice[] }).retainers
}

/**
 * The billing-period send guard's `reason` ('unpaid' | 'processing' | 'not_applied') off a
 * refused response, so the page knows whether it may offer the override. Read from a clone:
 * the caller still reads the body for the sentence and the code.
 */
async function prepaymentReasonOf(response: Response): Promise<string | undefined> {
  return response
    .clone()
    .json()
    .then((body: { reason?: unknown }) => (typeof body?.reason === 'string' ? body.reason : undefined))
    .catch(() => undefined)
}

/**
 * Edit one invoice. Totals are NOT sent — the server recomputes them from the
 * lines, so what is stored can never disagree with what is printed.
 */
export async function updateInvoiceRequest(
  invoiceId: string,
  patch: {
    // The real line type, not a structural stand-in: an ad hoc line carries the
    // owner's billed/courtesy/omitted choice, and a declaration that stops at
    // label/amount would let a future refactor rebuild the array and drop it.
    lineItems?: PersistedInvoiceLine[]
    accountCreditCents?: number
    expectedUpdatedAt?: string | null
    blurb?: string
    dueDate?: string
    status?: 'draft' | 'reviewed' | 'void'
    /**
     * The owner's "Mark reviewed anyway" after the server refused a never-email client's
     * review with `prepayment_unpaid` (the review stamps the invoice sent). Never an
     * invoice field: the route reads it and drops it.
     */
    allowUnpaidPrepayment?: boolean
    /**
     * Scope decisions staged in the hours panel beside the invoice
     * (featreq-8cec48db), sent WITH the lines they moved. The server writes
     * both inside one transaction — the point of the pairing is that an invoice
     * can never bill work its own time entries disagree about.
     */
    entryTags?: Array<{ entryId: string; tag: ScopeTag }>
  },
) {
  const response = await apiFetch(`/api/invoices/${encodeURIComponent(invoiceId)}`, {
    credentials: 'same-origin',
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  if (!response.ok) {
    const reason = await prepaymentReasonOf(response)
    const { message, code } = await safeError(response)
    throw new ApiError(response.status, message || `Failed to save (${response.status})`, code, reason)
  }
  return ((await response.json()) as { invoice: PersistedInvoice }).invoice
}

/**
 * Owner-only: answer "confirm the covered dates" on one reimbursed-expense
 * line. Omit the dates to accept the window the invoice already proposes.
 *
 * Separate from `updateInvoiceRequest` because it writes somewhere the line
 * edit does not — the expense's own ledger, which is what the NEXT cycle
 * advances from. Returns the invoice with the line settled.
 */
export async function confirmInvoiceCoverageRequest(
  invoiceId: string,
  recurringId: string,
  range?: { coverageStart: string; coverageEnd: string },
) {
  const response = await apiFetch(
    `/api/invoices/${encodeURIComponent(invoiceId)}/confirm-coverage`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recurringId, ...(range ?? {}) }),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to confirm the covered dates (${response.status})`,
    )
  }
  return ((await response.json()) as { invoice: PersistedInvoice }).invoice
}

/**
 * Create the ACH payment link for an invoice and return its URL.
 *
 * The server does the Stripe work; this only hands back the hosted Checkout URL
 * to open. Refuses with a readable message when Stripe is not configured (503)
 * or when Stripe itself declines (502), so the page can say what happened.
 */
export async function createInvoicePaymentLinkRequest(invoiceId: string) {
  const response = await apiFetch(
    `/api/invoices/${encodeURIComponent(invoiceId)}/payment-link`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    },
  )
  if (!response.ok) {
    // The code rides along: the month run reloads on the ones that mean the
    // invoice moved (paid, or a bank payment going through) since it was drawn.
    const { message, code } = await safeError(response)
    throw new ApiError(
      response.status,
      message || `Could not create a payment link (${response.status})`,
      code,
    )
  }
  return (await response.json()) as { url: string; invoice: PersistedInvoice }
}

/**
 * Email an invoice to the client (I4). The server owns the whole act — it picks
 * the recipients, mints a fresh pay link and writes the send log — so there is
 * nothing to pass but the id, and the returned invoice is the one to trust.
 */
/**
 * Email an invoice. `to` is what the owner left ticked in the send dialog — a
 * FILTER, not an address book: the server intersects it with the addresses the
 * invoice's own client resolves to and drops anything else. Omit it to send to
 * every address on file, which is what a single-recipient send does.
 */
/** Record a payment that happened outside the app (featreq-602d2c6e). */
export async function markInvoicePaidRequest(invoiceId: string) {
  const response = await apiFetch(`/api/invoices/${encodeURIComponent(invoiceId)}/mark-paid`, {
    credentials: 'same-origin',
    method: 'POST',
  })
  if (!response.ok) {
    const { message, code } = await safeError(response)
    throw new ApiError(response.status, message || `Failed to mark paid (${response.status})`, code)
  }
  return ((await response.json()) as { invoice: PersistedInvoice }).invoice
}

/**
 * Ask Stripe whether a 'processing' payment actually settled, and record its
 * answer. 409 with a sentence when Stripe still shows it settling.
 */
export async function verifyInvoicePaymentRequest(invoiceId: string) {
  const response = await apiFetch(
    `/api/invoices/${encodeURIComponent(invoiceId)}/verify-payment`,
    { credentials: 'same-origin', method: 'POST' },
  )
  if (!response.ok) {
    const { message, code } = await safeError(response)
    throw new ApiError(response.status, message || `Failed to verify (${response.status})`, code)
  }
  return ((await response.json()) as { invoice: PersistedInvoice }).invoice
}

/**
 * The staff-facing monthly invoice recap (featreq-0c2d4ce5): one row per sent
 * bill the viewer may see — the company's total, the accounting remainder,
 * and every reimbursed expense as its own labeled line. Scoped server-side:
 * staff receive exactly their assigned clients' invoices.
 */
export type InvoiceRecapLine = {
  label: string
  detail: string
  amount: number
  /** The company the expense belongs to, on a billing master's merged bill. */
  company: string | null
}

/** A prepayment line (a later month billed ahead), shown apart from the fees. */
export type InvoiceRecapPrepaymentLine = {
  label: string
  detail: string
  amount: number
  /** The later month it covers (YYYY-MM). */
  period: string | null
}

export type InvoiceRecapRow = {
  invoiceId: string
  clientId: string
  clientName: string
  number: string | null
  status: PersistedInvoice['status']
  total: number
  sentAt: string | null
  paidAt: string | null
  reimbursedTotal: number
  /** Billed ahead for later months: deferred revenue, not part of `accountingTotal`. */
  prepaymentTotal: number
  /** Credit on account drawn on this invoice (zero or negative); shown apart from the fees. */
  creditTotal: number
  cardFeeTotal?: number
  accountingTotal: number
  reimbursedLines: InvoiceRecapLine[]
  prepaymentLines: InvoiceRecapPrepaymentLine[]
}

export async function invoiceRecapRequest(period: string) {
  const response = await apiFetch(
    `/api/invoice-recap?period=${encodeURIComponent(period)}`,
    { credentials: 'same-origin' },
  )
  if (!response.ok) {
    const { message } = await safeError(response)
    throw new ApiError(
      response.status,
      message || `Failed to load the recap (${response.status})`,
    )
  }
  return (await response.json()) as { period: string; rows: InvoiceRecapRow[] }
}

export type { InvoiceEstimate, InvoiceEstimateRow } from '../../lib/invoice-estimate.js'

/**
 * The OWNER's estimate of a month's invoices (featreq-a5e14899): sent invoices
 * as they stand, hourly clients in the current month at their hours so far x
 * rates (featreq-abd4b683), everyone else as the Client Recap projects them. A 403 for
 * anyone but the owner (and in preview) - callers must not request it then.
 */
export async function invoiceEstimateRequest(period: string, signal?: AbortSignal) {
  const response = await apiFetch(
    `/api/invoice-recap/estimate?period=${encodeURIComponent(period)}`,
    { credentials: 'same-origin', signal },
  )
  if (!response.ok) {
    const { message } = await safeError(response)
    throw new ApiError(
      response.status,
      message || `Failed to load the invoice estimate (${response.status})`,
    )
  }
  return (await response.json()) as InvoiceEstimate
}

/**
 * My Week (featreq-f0e8046b): one person's stored plan for one week. Your own
 * unless `userId` names someone else, which only an owner may ask for (a team
 * member gets a 403). `weekStart` is the Monday, yyyy-mm-dd.
 */
export async function fetchWeekPlanRequest(
  weekStart: string,
  userId?: string | null,
  signal?: AbortSignal,
): Promise<{ weekStart: string; userId: string; entries: WeekPlanEntry[]; weekMoves?: boolean }> {
  const query = new URLSearchParams({ week: weekStart })
  if (userId) query.set('user', userId)
  const response = await apiFetch(`/api/week-plan?${query.toString()}`, {
    credentials: 'same-origin',
    signal,
  })
  if (!response.ok) {
    const { message } = await safeError(response)
    throw new ApiError(response.status, message || `Could not load the week (${response.status})`)
  }
  const body = (await response.json()) as {
    weekStart: string
    userId: string
    entries: WeekPlanEntry[]
    daysPerTask?: boolean
    weekMoves?: boolean
  }
  // Only a server that keeps days on each task says `daysPerTask`. For a few
  // seconds during an update the previous server can still answer, and it
  // reads a per-task row as "the client is on these days": shown and then
  // changed, that would be saved as her plan. So that answer is not used.
  if (body.daysPerTask !== true) {
    throw new ApiError(503, 'My Week is being updated. Reload the page in a moment.')
  }
  // `weekMoves`: the server keeps "brought into this week" and "pushed to next
  // week" (its `/week` address). Without it the page hides those controls and
  // saves to `/row`, which that server has and understands.
  return {
    weekStart: body.weekStart,
    userId: body.userId,
    entries: body.entries,
    weekMoves: body.weekMoves === true,
  }
}

/**
 * My Week: save MY row for one client and one week. The whole row is sent each
 * time (days, note, task marks); the answer is the row as stored, or the empty
 * row when nothing was left on it.
 */
export async function saveWeekPlanEntryRequest(
  clientId: string,
  body: {
    weekStart: string
    plannedDays: string[]
    note: string
    taskMarks: Record<string, WeekPlanMark | null>
  },
  { weekMoves = false }: { weekMoves?: boolean } = {},
) {
  // `/week` (when the week was read from a server that said `weekMoves`): the
  // row with the week flags on the tasks' marks. No server before it has this
  // address, so during a hand-over (or after a rollback) a save finds no route
  // and fails out loud; that server's `/row` would answer 200 and drop the
  // flags after writing.
  //
  // `/row` otherwise: an address the server from before "work with no task"
  // (featreq-f8ebbfc4) does not have. That server has `/tasks`, where this page
  // used to save, and would accept this row and drop its other work (the '*'
  // key) without a word; for a few seconds around every update it can be the
  // one that answers. Here it has no route, so nothing is written and the save
  // fails out loud. (The very first page saved to the address with nothing
  // after the client id, which now only answers "reload".)
  const address = weekMoves ? 'week' : 'row'
  const response = await apiFetch(`/api/week-plan/${encodeURIComponent(clientId)}/${address}`, {
    credentials: 'same-origin',
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    const { message } = await safeError(response)
    // No route at all ("Not found", not "Client not found"): the server from
    // before this address answered, which happens for a few seconds while an
    // update is handed over. Nothing was written; say what to do.
    if (response.status === 404 && (!message || message === 'Not found')) {
      throw new ApiError(404, 'My Week is being updated. Try again in a moment.')
    }
    throw new ApiError(response.status, message || `Could not save the week (${response.status})`)
  }
  return (await response.json()) as { weekStart: string; entry: WeekPlanEntry }
}

/**
 * The sweep form of verify: every invoice still 'processing', any month,
 * checked against Stripe in one press. The server records only Stripe's
 * answers; the summary says what each stuck invoice turned out to be.
 */
export type VerifyAllPaymentsResult = {
  checked: number
  verified: Array<{ id: string; number: string }>
  stillSettling: Array<{ id: string; number: string; stripeStatus: string }>
  unverifiable: Array<{ id: string; number: string; reason: string }>
  invoices: PersistedInvoice[]
}

export async function verifyAllInvoicePaymentsRequest() {
  const response = await apiFetch('/api/invoices/verify-all-payments', {
    credentials: 'same-origin',
    method: 'POST',
  })
  if (!response.ok) {
    const { message, code } = await safeError(response)
    throw new ApiError(response.status, message || `Failed to verify (${response.status})`, code)
  }
  return (await response.json()) as VerifyAllPaymentsResult
}

/** Take back a MANUAL payment mark — refused for webhook-settled invoices. */
export async function unmarkInvoicePaidRequest(invoiceId: string) {
  const response = await apiFetch(`/api/invoices/${encodeURIComponent(invoiceId)}/unmark-paid`, {
    credentials: 'same-origin',
    method: 'POST',
  })
  if (!response.ok) {
    const { message, code } = await safeError(response)
    throw new ApiError(response.status, message || `Failed to undo (${response.status})`, code)
  }
  return ((await response.json()) as { invoice: PersistedInvoice }).invoice
}

/**
 * An owner marks a payment that arrived for a different amount than the invoice
 * total as handled. Answers the invoice, whose derived flag is then gone.
 */
export async function acknowledgeInvoiceAmountMismatchRequest(invoiceId: string) {
  const response = await apiFetch(
    `/api/invoices/${encodeURIComponent(invoiceId)}/amount-mismatch/handled`,
    { credentials: 'same-origin', method: 'POST' },
  )
  if (!response.ok) {
    const { message, code } = await safeError(response)
    throw new ApiError(response.status, message || `Failed to mark handled (${response.status})`, code)
  }
  return ((await response.json()) as { invoice: PersistedInvoice }).invoice
}

/**
 * "Apply as credit" on a double payment: the server asks Stripe what the payment
 * was, adds it to the paying client's credit on account and marks THAT payment
 * handled, in one step. No `amount` means everything the client was charged; a
 * lower one is allowed. Answers the credit row and the updated invoice.
 */
export async function applyDuplicatePaymentAsCreditRequest(
  invoiceId: string,
  input: { paymentIntentId: string; amount?: number },
) {
  const response = await apiFetch(
    `/api/invoices/${encodeURIComponent(invoiceId)}/amount-mismatch/apply-credit`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  )
  if (!response.ok) {
    const { message, code } = await safeError(response)
    throw new ApiError(response.status, message || `Failed to apply as credit (${response.status})`, code)
  }
  return (await response.json()) as {
    credit: AccountCredit
    invoice: PersistedInvoice
    replayed: boolean
  }
}

/** What the preview route answers: the email as the client will read it, and the facts around it. */
export type InvoicePreview = {
  subject: string
  html: string
  text: string
  /** The addresses Send would use, resolved by the same code. Empty with `recipientNote` when it would refuse. */
  to: string[]
  recipientNote: string | null
  pdfAvailable: boolean
  pdfFilename: string
  /** 'durable' = the invoice's real pay address; 'placeholder' = it is minted at send; 'none' = no Pay button. */
  payLink: 'durable' | 'placeholder' | 'none'
  /** Not sent yet, so the invoice and due dates are shown as of today. */
  datesAsIfSentToday: boolean
  /** Send would refuse until the covered dates are confirmed (the same check). */
  coverageUnconfirmed: boolean
  /** Billing period: Send would stop and ask (the same check and sentence as Send). Null when it would not. */
  prepaymentHold: { reason: 'unpaid' | 'processing' | 'not_applied'; message: string } | null
  delivery: 'email' | 'never-emailed' | 'opted-out'
}

/**
 * Exactly what the client receives for one invoice (featreq-459bdfc2 item 3),
 * built by the server with the same code as Send. Read-only: nothing is
 * minted, sent or saved.
 */
export async function previewInvoiceRequest(invoiceId: string): Promise<InvoicePreview> {
  const response = await apiFetch(`/api/invoices/${encodeURIComponent(invoiceId)}/preview`, {
    credentials: 'same-origin',
  })
  if (!response.ok) {
    const { message } = await safeError(response)
    throw new ApiError(response.status, message || `Could not build the preview (${response.status})`)
  }
  return (await response.json()) as InvoicePreview
}

/** The PDF half of the preview, streamed by the server for an embedded frame. */
export function invoicePreviewPdfUrl(invoiceId: string) {
  return `/api/invoices/${encodeURIComponent(invoiceId)}/preview.pdf`
}

export async function sendInvoiceRequest(
  invoiceId: string,
  to?: string[],
  extra?: string[],
  // `allowUnpaidPrepayment` is the owner's "Send anyway" after the server refused with
  // `prepayment_unpaid` (a later month of a billing period whose prepayment is not paid).
  options?: { allowUnpaidPrepayment?: boolean; reviewed?: PersistedInvoice },
) {
  const response = await apiFetch(`/api/invoices/${encodeURIComponent(invoiceId)}/send`, {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // `extra` is the addresses typed for this one send; omitted when there are none.
    body: JSON.stringify({
      ...(to ? { to } : {}),
      ...(extra && extra.length > 0 ? { extra } : {}),
      ...(options?.allowUnpaidPrepayment ? { allowUnpaidPrepayment: true } : {}),
      ...(options?.reviewed ? { reviewed: reviewedInvoiceSnapshot(options.reviewed) } : {}),
    }),
  })
  if (!response.ok) {
    // The code rides along: `invoice_voided` (a void landed mid-send) makes the
    // month run reload itself so the row shows Void.
    // The prepayment hold's `reason` decides whether the page may offer "Send anyway".
    const reason = await prepaymentReasonOf(response)
    const { message, code } = await safeError(response)
    throw new ApiError(
      response.status,
      message || `Could not send the invoice (${response.status})`,
      code,
      reason,
    )
  }
  const result = (await response.json()) as { invoice: PersistedInvoice; warning?: string }
  if (result.warning) throw new ApiError(502, result.warning, 'invoice_delivery_unrecorded')
  return result
}

/**
 * "Send reminder" (featreq-3f1d63b6): email the client a short reminder with
 * the invoice's SAME pay link. The server picks the recipients (everyone Send
 * would email), refuses with a plain sentence and a code (`reminded_today`,
 * `autopay_in_flight`, `changed_since_sent`, ...), and answers the invoice with
 * the new `kind: 'reminder'` log entry on it - same shape as the send request.
 */
export async function remindInvoiceRequest(invoiceId: string, to?: string[], extra?: string[]) {
  const response = await apiFetch(`/api/invoices/${encodeURIComponent(invoiceId)}/remind`, {
    credentials: 'same-origin',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // `to`: the on-file addresses left ticked in the recipient picker. The server
    // sends to exactly those and refuses (`recipients_changed`) if any is no
    // longer on file. `extra`: the ones added for this send only (featreq-34627da1).
    body: JSON.stringify({ ...(to ? { to } : {}), ...(extra && extra.length > 0 ? { extra } : {}) }),
  })
  if (!response.ok) {
    const { message, code } = await safeError(response)
    throw new ApiError(
      response.status,
      message || `Could not send the reminder (${response.status})`,
      code,
    )
  }
  // `logged: false`: the email left, but its log entry could not be written.
  return (await response.json()) as { invoice: PersistedInvoice; logged?: false }
}

/**
 * Every current AI confidence rating for one month — the latest per invoice,
 * superseded ones left behind.
 *
 * Asked for the whole period in one go rather than per row: ratings land in the
 * background after Generate, and forty rows each asking for their own would be
 * forty requests to say "not rated yet" the first time she opens the month.
 *
 * A month with no ratings answers with an empty list, which is also what a
 * pre-feature month answers — the caller cannot tell them apart and does not
 * need to: both mean no badges.
 */
export async function listInvoiceAiReviewsRequest(period: string) {
  const response = await apiFetch(
    `/api/invoices/ai-reviews?period=${encodeURIComponent(period)}`,
    { credentials: 'same-origin' },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Failed to load AI reviews (${response.status})`,
    )
  }
  return ((await response.json()) as { reviews: InvoiceAiReview[] }).reviews
}

/**
 * Rate (or re-rate) one invoice now. SYNCHRONOUS and slow — the model reads the
 * whole draft, so this can sit for half a minute; the caller is expected to show
 * that rather than look broken.
 *
 * Answers 503 when there is no API key configured, which is a real state in
 * local development and would otherwise arrive as an opaque failure.
 */
export async function rateInvoiceRequest(invoiceId: string) {
  const response = await apiFetch(
    `/api/invoices/${encodeURIComponent(invoiceId)}/ai-review`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Could not rate this invoice (${response.status})`,
    )
  }
  return ((await response.json()) as { review: InvoiceAiReview }).review
}

/**
 * Answer — or deliberately skip — one of the rating's questions.
 *
 * Skipping is stored rather than ignored: "she looked at this and decided it
 * did not need answering" is the fact the learning corpus needs, and it is not
 * the same fact as silence. Returns the whole review back, so the card and the
 * badge move together.
 */
export async function answerInvoiceAiReviewQuestionRequest(
  invoiceId: string,
  body: { questionId: string; answer?: string; skipped?: boolean },
) {
  const response = await apiFetch(
    `/api/invoices/${encodeURIComponent(invoiceId)}/ai-review/answer`,
    {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(
      response.status,
      message || `Could not save that answer (${response.status})`,
    )
  }
  return ((await response.json()) as { review: InvoiceAiReview }).review
}

/**
 * A client's credit on account (owner only): the balance and the whole ledger,
 * void rows included. Reference only in this stage; nothing applies a credit yet.
 */
export async function listAccountCreditsRequest(clientId: string) {
  const response = await apiFetch(`/api/clients/${encodeURIComponent(clientId)}/credits`, {
    credentials: 'same-origin',
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Failed to load credit on account (${response.status})`)
  }
  return (await response.json()) as { balance: number; credits: AccountCredit[] }
}

/** Record a credit by hand (owner only). `forPeriod` is the optional YYYY-MM it is meant for. */
export async function addAccountCreditRequest(
  clientId: string,
  input: { amount: number; note: string; forPeriod: string | null },
) {
  const response = await apiFetch(`/api/clients/${encodeURIComponent(clientId)}/credits`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      amount: input.amount,
      note: input.note,
      ...(input.forPeriod ? { forPeriod: input.forPeriod } : {}),
    }),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Could not add the credit (${response.status})`)
  }
  return (await response.json()) as AccountCredit
}

/**
 * Draw the client's credit on account onto one draft or reviewed monthly invoice
 * (owner only). The server picks the credits and the amount; the answer is the
 * saved invoice.
 */
export async function applyAccountCreditRequest(invoiceId: string) {
  const response = await apiFetch(
    `/api/invoices/${encodeURIComponent(invoiceId)}/apply-account-credit`,
    {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    },
  )
  if (!response.ok) {
    const { message, code } = await safeError(response)
    throw new ApiError(response.status, message || `Could not apply the credit (${response.status})`, code)
  }
  return ((await response.json()) as { invoice: PersistedInvoice }).invoice
}

/** Take the credit on account line off an invoice (owner only); its draws go back to the credits. */
export async function removeAccountCreditRequest(invoiceId: string) {
  const response = await apiFetch(
    `/api/invoices/${encodeURIComponent(invoiceId)}/remove-account-credit`,
    {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    },
  )
  if (!response.ok) {
    const { message, code } = await safeError(response)
    throw new ApiError(response.status, message || `Could not remove the credit (${response.status})`, code)
  }
  return ((await response.json()) as { invoice: PersistedInvoice }).invoice
}

/** Void a credit (owner only): it stays in the ledger, struck through, and stops counting. */
export async function voidAccountCreditRequest(creditId: string) {
  const response = await apiFetch(`/api/account-credits/${encodeURIComponent(creditId)}/void`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Could not void the credit (${response.status})`)
  }
  return (await response.json()) as AccountCredit
}

/**
 * Every client's autopay enrollment (owner only). A client with no row is simply
 * absent from the list, which the panel reads as "not enrolled".
 */
export async function listAutopayRequest() {
  const response = await apiFetch('/api/autopay', { credentials: 'same-origin' })
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load autopay (${response.status})`)
  }
  return ((await response.json()) as { enrollments: AutopaySummary[] }).enrollments
}

async function autopayAction(
  clientId: string,
  action: 'invite' | 'turn-off',
  failure: string,
  body: Record<string, unknown> = {},
) {
  const response = await apiFetch(`/api/clients/${encodeURIComponent(clientId)}/autopay/${action}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    // The code too, and a 409 recipients_changed's fresh list (featreq-34627da1).
    const { message, code, recipients } = await safeError(response)
    const error = new ApiError(response.status, message || `${failure} (${response.status})`, code)
    if (recipients) error.recipients = recipients
    throw error
  }
  return ((await response.json()) as { enrollment: AutopaySummary }).enrollment
}

/**
 * Email the client a link to set up automatic payments. Nothing is charged.
 * `recipients`: the recipient picker's choice (featreq-34627da1) - the addresses on
 * file she left ticked, and the ones added for this send only; none = everyone on file.
 */
export function inviteToAutopayRequest(clientId: string, recipients?: { to: string[]; extra?: string[] }) {
  return autopayAction(clientId, 'invite', 'Could not send the invitation', {
    ...(recipients ? { to: recipients.to } : {}),
    ...(recipients?.extra && recipients.extra.length > 0 ? { extra: recipients.extra } : {}),
  })
}

/** The owner turns a client's autopay off; the saved method is removed. */
export function turnOffAutopayRequest(clientId: string) {
  return autopayAction(clientId, 'turn-off', 'Could not turn autopay off')
}

/**
 * The latest autopay attempt on each invoice, and whether charging is switched
 * on at all (owner only). Never carries a Stripe id.
 */
export async function listAutopayAttemptsRequest() {
  const response = await apiFetch('/api/autopay/attempts', { credentials: 'same-origin' })
  if (!response.ok) {
    throw new ApiError(response.status, `Failed to load autopay attempts (${response.status})`)
  }
  return (await response.json()) as { chargingEnabled: boolean; attempts: AutopayAttemptSummary[] }
}

/**
 * "Charge again" after an automatic payment failed (owner only). Claims the NEXT
 * attempt, so pressing it twice charges once; the server answers a sentence when
 * it refuses.
 */
export async function chargeAutopayAgainRequest(invoiceId: string) {
  const response = await apiFetch(
    `/api/invoices/${encodeURIComponent(invoiceId)}/autopay/charge-again`,
    {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Could not charge again (${response.status})`)
  }
  return ((await response.json()) as { invoice: PersistedInvoice }).invoice
}

/**
 * "Check with Stripe" on an automatic payment that is stuck unconfirmed (owner
 * only). Stripe is asked what it holds for the invoice: an existing payment is
 * adopted, none means nothing was charged. The server answers a sentence either
 * way (and a 409/502 sentence when there is nothing to check or Stripe is down).
 */
export async function checkAutopayAttemptRequest(invoiceId: string) {
  const response = await apiFetch(
    `/api/invoices/${encodeURIComponent(invoiceId)}/autopay/check`,
    {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    },
  )
  if (!response.ok) {
    const message = await safeErrorMessage(response)
    throw new ApiError(response.status, message || `Could not check with Stripe (${response.status})`)
  }
  return (await response.json()) as {
    outcome: 'adopted' | 'failed' | 'no_payment_found' | 'too_soon'
    message: string | null
    invoice: PersistedInvoice | null
  }
}

/* -------------------------------------------------------------------------- */
/* Letters (featreq-5e195707)                                                 */
/* -------------------------------------------------------------------------- */
/*
 * The engagement letters: a list of saved letters, each with a per-client preview
 * and a send. Endpoint-managed and owner-only on the server, like proposals.
 */

const letterPath = (letterId: string, action = '') =>
  `/api/letters/${encodeURIComponent(letterId)}${action ? `/${action}` : ''}`

/** The saved letters, the placeholders and the sender. */
export function listLettersRequest(): Promise<LetterListState> {
  return proposalRequest<LetterListState>('/api/letters', {}, 'Failed to load the letters')
}

/** A new, blank letter with this name; the answer is the new letter, ready to edit. */
export function createLetterRequest(name: string): Promise<LetterTemplateState> {
  return proposalRequest<LetterTemplateState>(
    '/api/letters',
    proposalJson('POST', { name }),
    'Failed to add the letter',
  )
}

/** One saved letter, its hash, the placeholders and the sender. */
export function fetchLetterTemplate(letterId: string): Promise<LetterTemplateState> {
  return proposalRequest<LetterTemplateState>(letterPath(letterId), {}, 'Failed to load the letter')
}

/** Save one letter's three boxes; the answer is the stored letter, with its new hash. */
export function saveLetterTemplate(
  letterId: string,
  input: {
    subject: string
    emailBody: string
    letterBody: string
  },
): Promise<LetterTemplateState> {
  return proposalRequest<LetterTemplateState>(
    letterPath(letterId),
    proposalJson('PUT', input),
    'Failed to save the letter',
  )
}

/** Rename a letter. Its text and send history are untouched. */
export function renameLetterRequest(letterId: string, name: string): Promise<LetterTemplateState> {
  return proposalRequest<LetterTemplateState>(
    letterPath(letterId),
    proposalJson('PATCH', { name }),
    'Failed to rename the letter',
  )
}

/** Delete a letter that was never sent (409 `letter_has_sends` says why one cannot be). */
export async function deleteLetterRequest(letterId: string): Promise<void> {
  await proposalRequest<{ ok: boolean }>(letterPath(letterId), { method: 'DELETE' }, 'Failed to delete the letter')
}

/** What one client would receive, from the STORED letter. Nothing is sent or saved. */
export function previewLetterRequest(letterId: string, clientId: string, batchIds: string[] = []): Promise<LetterPreview> {
  const batch = batchIds.length > 0 ? `&batch=${encodeURIComponent(batchIds.join(','))}` : ''
  return proposalRequest<LetterPreview>(
    `${letterPath(letterId, 'preview')}?clientId=${encodeURIComponent(clientId)}${batch}`,
    {},
    'Could not build the preview',
  )
}

/** The PDF half of the preview, streamed by the server for an embedded frame. */
export function letterPreviewPdfUrl(letterId: string, clientId: string) {
  return `${letterPath(letterId, 'preview.pdf')}?clientId=${encodeURIComponent(clientId)}`
}

/** One letter's send log, newest first. */
export async function listLetterSendsRequest(letterId: string): Promise<LetterSendRecord[]> {
  const body = await proposalRequest<{ sends?: LetterSendRecord[] }>(
    letterPath(letterId, 'sends'),
    {},
    'Failed to load the send log',
  )
  return Array.isArray(body.sends) ? body.sends : []
}

/**
 * Send one saved letter to up to 50 clients. `templateHash` is the hash the page
 * loaded: the server refuses (409 `letter_changed`) when the letter has changed since.
 * `resendToday` is "Send again": it claims a new attempt for a client already sent
 * this letter today.
 */
export function sendLettersRequest(
  letterId: string,
  input: {
    clientIds: string[]
    templateHash: string
    resendToday?: boolean
    /** Every client in the whole send, when it is split into several requests. */
    batch?: string[]
    /**
     * The clients whose recipient picker she changed (featreq-34627da1): the on-file
     * addresses left ticked (`to`) and the ones added for this send only (`extra`).
     * A client left out goes to everyone on file.
     */
    recipients?: Record<string, { to: string[]; extra?: string[] }>
  },
): Promise<LetterSendResponse> {
  return proposalRequest<LetterSendResponse>(
    letterPath(letterId, 'send'),
    proposalJson('POST', input),
    'Failed to send the letter',
  )
}

/* -------------------------------------------------------------------------- */
/* Engagements (docs/plans/engagements-2026-10.md, stage 2)                    */
/* -------------------------------------------------------------------------- */
/*
 * One letter to one party with a signed state, drafted when a proposal is
 * accepted. Endpoint-managed and owner-only on the server, like letters.
 */

/**
 * One engagement call: like `proposalRequest`, but a refusal also carries the
 * store's `reason` (a 409 `engagement_refused` says why: 'just_sent', a status...) and
 * the `engagementId` a refusal names.
 */
async function engagementRequest<T>(path: string, init: RequestInit, failure: string): Promise<T> {
  const response = await apiFetch(path, { credentials: 'same-origin', ...init })
  if (!response.ok) {
    let message = ''
    let code: string | undefined
    let reason: string | undefined
    let engagementId: string | undefined
    let recipients: ApiError['recipients']
    try {
      const body = await response.json()
      recipients = recipientsOf(body)
      if (body && typeof body.error === 'string') code = body.error
      if (body && typeof body.reason === 'string') reason = body.reason
      if (body && typeof body.engagementId === 'string') engagementId = body.engagementId
      if (body && typeof body.message === 'string' && body.message.trim()) message = body.message
      else if (code) message = code
    } catch {
      // not JSON: the generic sentence below
    }
    const error = new ApiError(response.status, message || `${failure} (${response.status})`, code, reason)
    // A refusal that names an engagement (Draft the engagement when one exists) carries its id.
    if (engagementId) Object.assign(error, { engagementId })
    if (recipients) error.recipients = recipients
    throw error
  }
  return (await response.json()) as T
}

const engagementPath = (id: string, action = '') =>
  `/api/engagements/${encodeURIComponent(id)}${action ? `/${action}` : ''}`

/** The section library (seeded by the server on the first read). */
export async function listEngagementSectionsRequest(): Promise<EngagementSection[]> {
  const body = await engagementRequest<{ sections?: EngagementSection[] }>(
    '/api/engagement-sections',
    {},
    'Failed to load the engagement sections',
  )
  return Array.isArray(body.sections) ? body.sections : []
}

/**
 * Save the whole library; a section left out is deactivated, never deleted.
 * `expectedUpdatedAt` is the newest `updatedAt` the page loaded: a library saved since
 * then is refused (409, code `stale`) and nothing is written.
 */
export async function saveEngagementSectionsRequest(
  sections: Array<Pick<EngagementSection, 'key' | 'title' | 'body' | 'trigger' | 'sortOrder' | 'active'>>,
  expectedUpdatedAt?: string | null,
): Promise<EngagementSection[]> {
  const body = await engagementRequest<{ sections?: EngagementSection[] }>(
    '/api/engagement-sections',
    proposalJson('PUT', { sections, ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}) }),
    'Failed to save the engagement sections',
  )
  return Array.isArray(body.sections) ? body.sections : []
}

/**
 * The engagements, newest first (no bodies), optionally for one client, proposal, status or
 * kind. The server filters and then keeps the newest 500.
 */
export async function listEngagementsRequest(
  filter: { clientId?: string; proposalId?: string; status?: EngagementStatus; kind?: EngagementKind } = {},
): Promise<Engagement[]> {
  const params = new URLSearchParams()
  if (filter.clientId) params.set('clientId', filter.clientId)
  if (filter.proposalId) params.set('proposalId', filter.proposalId)
  if (filter.status) params.set('status', filter.status)
  if (filter.kind) params.set('kind', filter.kind)
  const query = params.toString()
  const body = await engagementRequest<{ engagements?: Engagement[] }>(
    `/api/engagements${query ? `?${query}` : ''}`,
    {},
    'Failed to load the engagements',
  )
  return Array.isArray(body.engagements) ? body.engagements : []
}

/** One engagement whole, with its placeholders, warnings, hash and sender. */
export function getEngagementRequest(id: string): Promise<EngagementView> {
  return engagementRequest<EngagementView>(engagementPath(id), {}, 'Failed to load the engagement')
}

/** Edit a draft or sent engagement; the answer is the stored engagement with its new hash. */
export function updateEngagementRequest(id: string, patch: EngagementPatch): Promise<EngagementView> {
  return engagementRequest<EngagementView>(
    engagementPath(id),
    proposalJson('PATCH', patch),
    'Failed to save the engagement',
  )
}

/** Rebuild a draft's text from its proposal figures and the current library (edits are replaced). */
export function reassembleEngagementRequest(id: string): Promise<EngagementView> {
  return engagementRequest<EngagementView>(
    engagementPath(id, 'reassemble'),
    proposalJson('POST', {}),
    'Failed to re-assemble the engagement',
  )
}

/**
 * What the party would receive, from the STORED engagement. Nothing is sent or saved.
 * Its `details` / `defaultTo` are what the recipient picker lists and ticks
 * (featreq-34627da1); a chosen list rides in the body, never in the URL.
 */
export function previewEngagementRequest(
  id: string,
  choice?: { to?: string[]; extra?: string[] },
): Promise<EngagementPreview> {
  return engagementRequest<EngagementPreview>(
    engagementPath(id, 'preview'),
    proposalJson('POST', choice ?? {}),
    'Could not build the preview',
  )
}

/**
 * What the engagement letter's Send picker lists and ticks (featreq-34627da1): the
 * addresses on file and the party's own. Builds no document.
 */
export function engagementRecipientsRequest(
  id: string,
): Promise<{ details: Array<{ email: string; source: string }>; defaultTo: string[] }> {
  return engagementRequest(engagementPath(id, 'recipients'), { method: 'GET' }, 'Could not read who this letter can go to')
}

/** The PDF half of the preview, streamed by the server for an embedded frame (the same for any recipient). */
export function engagementPreviewPdfUrl(id: string) {
  return engagementPath(id, 'preview.pdf')
}

/**
 * Send the engagement to the recipient picker's choice (featreq-34627da1): `to`, the
 * addresses on file she left ticked, and `extra`, the ones added for this send only.
 * `templateHash` is the hash the page loaded: the server refuses (409
 * `engagement_changed`) when the engagement changed since.
 */
export function sendEngagementRequest(
  id: string,
  input: { templateHash: string; to: string[]; extra?: string[] },
): Promise<EngagementSendResult> {
  return engagementRequest<EngagementSendResult>(
    engagementPath(id, 'send'),
    proposalJson('POST', input),
    'Failed to send the engagement letter',
  )
}

/**
 * Whether e-signature is set up, through which provider a send would go (eSignatures.io or SignWell),
 * and whether it is in test mode. Owner-only.
 */
export function esignStatusRequest(): Promise<EsignStatus> {
  return engagementRequest<EsignStatus>('/api/esign/status', { method: 'GET' }, 'Could not read the e-signature settings')
}

/**
 * The letter as eSignatures.io will present it to the signer (the same Markdown the send posts, as HTML).
 * `templateHash` is the page's: a stale page is refused (409 `engagement_changed`). Owner-only.
 */
export function esignLetterPreviewRequest(
  id: string,
  templateHash: string,
  options: { signal?: AbortSignal } = {},
): Promise<EsignLetterPreview> {
  return engagementRequest<EsignLetterPreview>(
    `${engagementPath(id, 'esign/preview')}?hash=${encodeURIComponent(templateHash)}`,
    { method: 'GET', ...(options.signal ? { signal: options.signal } : {}) },
    'Could not build the signing preview',
  )
}

/** This engagement's e-signature requests, newest first (never the signed bytes). */
export async function listEngagementEsignRequests(id: string): Promise<SignatureRequest[]> {
  const body = await engagementRequest<{ requests?: SignatureRequest[] }>(
    engagementPath(id, 'esign'),
    { method: 'GET' },
    'Could not read the signature requests',
  )
  return Array.isArray(body.requests) ? body.requests : []
}

/**
 * The NEWEST e-signature request of each of a client's letters, in one call (the client card's badges;
 * never the signed bytes). Owner-only.
 */
export async function listClientEsignRequests(clientId: string): Promise<SignatureRequest[]> {
  const body = await engagementRequest<{ requests?: SignatureRequest[] }>(
    `/api/clients/${encodeURIComponent(clientId)}/esign`,
    { method: 'GET' },
    'Could not read the signature requests',
  )
  return Array.isArray(body.requests) ? body.requests : []
}

/**
 * A client's signed documents (featreq-d4548b2c): each letter signed through Send for signature whose
 * signed PDF is kept, and how many letters are marked signed with no PDF (signed by hand, or the PDF
 * could not be kept). Never the bytes: a PDF is downloaded from `engagementEsignPdfUrl`. Owner-only.
 */
export async function listClientSignedDocuments(
  clientId: string,
): Promise<{ documents: ClientSignedDocument[]; signedWithoutPdf: number }> {
  const body = await engagementRequest<{ documents?: ClientSignedDocument[]; signedWithoutPdf?: number }>(
    `/api/clients/${encodeURIComponent(clientId)}/signed-documents`,
    { method: 'GET' },
    'Could not read the signed documents',
  )
  return {
    documents: Array.isArray(body.documents) ? body.documents : [],
    signedWithoutPdf: Number(body.signedWithoutPdf) > 0 ? Number(body.signedWithoutPdf) : 0,
  }
}

/**
 * Send the engagement letter for e-signature. `templateHash` is the hash the page loaded; `signer` is the ONE
 * signer she confirmed (an address on file for the letter, or one marked `oneTime` for this send only - the
 * party record is not changed). No signer: the party's own address, as before.
 */
export function sendEngagementEsignRequest(
  id: string,
  input: { templateHash: string; signer?: { email: string; name?: string; oneTime?: boolean }; markdownHash?: string },
): Promise<{ request: SignatureRequest; engagement: Engagement; note?: string }> {
  return engagementRequest(engagementPath(id, 'esign'), proposalJson('POST', input), 'Failed to send the letter for signature')
}

/** Remind the signer of the active request (once per firm day). */
export function remindEngagementEsignRequest(id: string): Promise<{ request: SignatureRequest }> {
  return engagementRequest(engagementPath(id, 'esign/remind'), proposalJson('POST', {}), 'Failed to send the reminder')
}

/**
 * "Finish e-signature": re-run, idempotently, the work after SignWell completed a document (keep
 * the signed PDF, mark the letter signed). `signed` says whether the letter is now marked signed;
 * `issues` is what still needs a person.
 */
export function finishEngagementEsignRequest(
  id: string,
  requestId: string,
): Promise<{ request: SignatureRequest; signed: boolean; issues: string[]; engagement: Engagement }> {
  return engagementRequest(
    engagementPath(id, `esign/${encodeURIComponent(requestId)}/finish`),
    proposalJson('POST', {}),
    'Failed to finish the e-signature',
  )
}

/** The signed PDF of a completed request, downloaded in the app (never emailed). */
export function engagementEsignPdfUrl(id: string, requestId: string) {
  return engagementPath(id, `esign/${encodeURIComponent(requestId)}/pdf`)
}

/**
 * Mark as signed on a firm day; `allowUnsent` = she handed it over in person;
 * `confirmChanged` = "Mark signed anyway" (a sent letter changed since it went out).
 * The answer says what signing did: the client created or used, the checklists,
 * the retainer drafted, and what was skipped. `replaceAmendmentIds` (a superseding
 * letter only): the client's open amendments the letter replaces along with its
 * predecessor - the ones the form showed, minus the ones she kept in force.
 */
export async function signEngagementRequest(
  id: string,
  input: {
    signedOn: string
    note?: string
    allowUnsent?: boolean
    confirmChanged?: boolean
    replaceAmendmentIds?: string[]
  },
): Promise<EngagementSignResult> {
  return engagementRequest<EngagementSignResult>(
    engagementPath(id, 'sign'),
    proposalJson('POST', input),
    'Failed to mark the engagement as signed',
  )
}

/**
 * Restore an amendment a superseding letter replaced (owner only): it goes back to
 * signed, sent or draft by its own dates. Does not bring back a fee or plans.
 */
export async function restoreEngagementRequest(id: string): Promise<Engagement> {
  const body = await engagementRequest<{ engagement: Engagement }>(
    engagementPath(id, 'restore'),
    proposalJson('POST', {}),
    'Failed to restore the amendment',
  )
  return body.engagement
}

/** Void a draft or sent engagement (it stays in the list). */
export async function voidEngagementRequest(id: string): Promise<Engagement> {
  const body = await engagementRequest<{ engagement: Engagement }>(
    engagementPath(id, 'void'),
    proposalJson('POST', {}),
    'Failed to void the engagement',
  )
  return body.engagement
}

/**
 * "New amendment" on a client's page (engagements stage 4): a draft amendment for this
 * client from one of the saved Letters, its placeholders left for the editor to fill.
 */
export async function createAmendmentRequest(clientId: string, letterId: string): Promise<Engagement> {
  const body = await engagementRequest<{ engagement: Engagement }>(
    '/api/engagements',
    proposalJson('POST', { kind: 'amendment', clientId, letterId }),
    'Failed to start the amendment',
  )
  return body.engagement
}

/** Draft the engagement for a Won proposal that has none (409 `engagement_refused` otherwise). */
export async function draftProposalEngagementRequest(proposalId: string): Promise<Engagement> {
  const body = await engagementRequest<{ engagement: Engagement }>(
    proposalPath(proposalId, 'engagement'),
    proposalJson('POST', {}),
    'Failed to draft the engagement',
  )
  return body.engagement
}


async function attachmentResponse(response: Response) {
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null
    throw new ApiError(response.status, body?.error || 'Attachments are unavailable. Please retry.')
  }
  return response
}
const attachmentPath = (requestId: string, id?: string) =>
  '/api/feature-requests/' + encodeURIComponent(requestId) + '/attachments' + (id ? '/' + encodeURIComponent(id) : '')

export async function listFeedbackAttachments(requestId: string, signal: AbortSignal) {
  const response = await attachmentResponse(await apiFetch(attachmentPath(requestId), { credentials: 'same-origin', signal }))
  return (await response.json() as { attachments: FeatureRequestAttachment[] }).attachments
}
export async function uploadFeedbackAttachment(requestId: string, file: File, uploadId: string, signal: AbortSignal) {
  const body = new FormData()
  body.append('upload_id', uploadId)
  body.append('file', file)
  const response = await attachmentResponse(await apiFetch(attachmentPath(requestId), { method: 'POST', body, credentials: 'same-origin', signal }))
  return (await response.json() as { attachment: FeatureRequestAttachment }).attachment
}
export async function downloadFeedbackAttachment(requestId: string, id: string, preview: boolean, signal: AbortSignal) {
  const response = await attachmentResponse(await apiFetch(attachmentPath(requestId, id) + (preview ? '?preview=1' : ''), { credentials: 'same-origin', signal }))
  return response.blob()
}
export async function removeFeedbackAttachment(requestId: string, id: string, signal: AbortSignal) {
  await attachmentResponse(await apiFetch(attachmentPath(requestId, id), { method: 'DELETE', credentials: 'same-origin', signal }))
}
