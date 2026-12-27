import { EMPLOYEE_REVIEW, canLogEmployeeReview } from '../lib/employee-review-time.js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom'
import './App.css'
import { RecurringSetupReview } from './components/RecurringSetupReview'
import { nextSetupOpening, openSetupTasks, revisedOpening, reviewSignature, saveSetupEdit, setupSignature, type SetupEdit } from './lib/recurringSetupEdit'
import { firmToday as setupReviewToday } from '../lib/firm-time.js'
import { AppContext, useAppContext, type AppContextValue } from './AppContext'
import { settleWorkspaceSaveWaiters, type WorkspaceSaveWaiter } from './lib/workspaceSaveWaiters'
import { upsertChecklistById } from './lib/recipeFirstStep'
import { AppLayout } from './components/AppLayout'
import { NewVersionToast } from './components/NewVersionToast'
import { StepSkipToast } from './components/StepSkipToast'
import { stepSkipOutcomeChecklist } from './lib/stepSkipOutcome'
import { StaleWorkspaceNotice } from './components/StaleWorkspaceNotice'
import { SignInScreen } from './components/SignInScreen'
import {
  addChecklistSubItemRequest,
  addChecklistSubSubItemRequest,
  adjustSplitGroupRequest,
  appendChecklistItemsRequest,
  applyTemplateToClientRequest,
  createChecklistRequest,
  createClientRequest,
  createStandardTemplateRequest,
  createTimeEntry,
  deleteChecklistItemRequest,
  deleteChecklistItemFromSeriesRequest,
  deleteChecklistRequest,
  approveChecklistDeletionRequest,
  rejectChecklistDeletionRequest,
  emptyChecklistRecycleBinRequest,
  restoreChecklistRequest,
  removeCaseRequest,
  deleteTeamMember as deleteTeamMemberRequest,
  deleteTimeEntryRequest,
  splitTimeEntryRequest,
  fetchAppData,
  fetchFirmSettings,
  fetchPublicFirmSettings,
  fetchSession,
  fetchServiceCategories,
  createServiceCategory as createServiceCategoryRequest,
  updateServiceCategory as updateServiceCategoryRequest,
  deleteServiceCategory as deleteServiceCategoryRequest,
  fetchFeatureRequests,
  createFeatureRequest as createFeatureRequestRequest,
  updateFeatureRequest as updateFeatureRequestRequest,
  reorderFeatureRequests as reorderFeatureRequestsRequest,
  deleteFeatureRequest as deleteFeatureRequestRequest,
  refineFeatureRequest as refineFeatureRequestRequest,
  listItemDeletionRequests,
  approveItemDeletion as approveItemDeletionRequest,
  rejectItemDeletion as rejectItemDeletionRequest,
  isItemDeletionFiled,
  isSeriesDeleteResult,
  addWaitingOnRequest,
  waitingOnDoneRequest,
  waitingOnVerifyRequest,
  waitingOnSendBackRequest,
  waitingOnQuestionRequest,
  fetchWaitingOnMe,
  updateChecklistMetaRequest,
  listPendingTaskEdits,
  listChecklistSkips,
  reviewChecklistSkip as reviewChecklistSkipRequest,
  skipChecklistOccurrence as skipChecklistOccurrenceRequest,
  pushChecklistOccurrence as pushChecklistOccurrenceRequest,
  openNextStageEarly as openNextStageEarlyRequest,
  approvePendingTaskEdit as approvePendingTaskEditRequest,
  rejectPendingTaskEdit as rejectPendingTaskEditRequest,
  isTaskEditPending,
  generateChecklistFromTemplateRequest,
  startOnboardingRequest,
  setClientLifecycleStageRequest,
  addRecurringReimbursementRequest,
  type RecurringReimbursementCoverageInput,
  type StepSkipNextStep,
  addReimbursementRequest,
  deletePlanRequest,
  deleteRecurringReimbursementRequest,
  deleteReimbursementRequest,
  lockTimesheetRequest,
  submitWeeklyTimesheetRequest,
  updateRecurringReimbursementRequest,
  updateReimbursementRequest,
  logoutSession,
  removeChecklistSubItemRequest,
  removeChecklistSubSubItemRequest,
  reorderChecklistItemsRequest,
  reorderChecklistSubItemsRequest,
  saveAppData,
  StaleWorkspaceApiError,
  BillingMonthConflictApiError,
  ClientHasHistoryApiError,
  InvalidSaveDateApiError,
  setChecklistViewersRequest,
  setPreviewUser,
  setTemplateViewersRequest,
  matchPlanCadenceRequest,
  toggleChecklistItemRequest,
  unlockTimesheetRequest,
  updateChecklistItemRequest,
  updateChecklistSubItemRequest,
  appendTemplateStageItemsRequest,
  updateTimeEntryRequest,
  type SeriesItemDeleteResponse,
  type SeriesItemDeleteResult,
} from './lib/api'
import { createEmptyAppData } from './lib/seed'
import {
  isEditableElementTag,
  shouldDeferRefetch,
  workspaceSnapshot,
} from './lib/sync'
import {
  ApiError,
  DEFAULT_FIRM_SETTINGS,
  type AppData,
  type AuthState,
  type BillingMode,
  type Checklist,
  type ChecklistTemplate,
  type ChecklistTemplateItem,
  type Client,
  type NewClientInput,
  type Contact,
  type DataSyncState,
  type FeatureRequest,
  type FeatureRequestType,
  type FirmSettings,
  type ChecklistSkip,
  type ItemDeletionRequest,
  type PayrollWeekLock,
  type PendingTaskEdit,
  type PublicFirmSettings,
  type ServiceCategory,
  type SessionUser,
  type SubscriptionPlan,
  type WaitingOnMeItem,
  type TimeEntry,
  type TimerState,
  type TimerStopResult,
} from './lib/types'
import { readStoredTimer, sameStoredTimer, subscribeStoredTimer, writeStoredTimer } from './lib/timerStorage'
import {
  isDuplicateSessionRefusal,
  isPayrollLockRefusal,
  isTimerAlreadyLogged,
  stretchAlreadyIn,
  withSavedTimeEntry,
  withoutStoppedTimer,
} from './lib/timerStop'
import { duplicateTemplateDraft } from './lib/cloneChecklistTemplate'
import {
  currentBillingPeriod,
  ensureRecurringChecklists,
  formatTimeFromMs,
  type GroupAllocationMode,
  itemDeletionKey,
  legibleSidebarText,
  localDateOnly,
  makeId,
  sortChecklists,
  stageAdvanceFailedNotice,
} from './lib/utils'
import { workableClients } from './lib/clientLifecycle'
import { checklistsVisibleTo } from './lib/checklistVisibility'
import { isChecklistSkipped } from '../lib/checklist-skip.js'
import { removedCaseSet } from '../lib/case-removal.js'
import type { RestoreOutcome } from './AppContext'
import type { SkipReasonCategory } from '../lib/checklist-skip.js'
import { visibleClientIdsForUser } from '../lib/data-scope.js'
import { entryFlagsForScopeTag, type ScopeTag } from '../lib/invoice-scope-retag.js'
import {
  defaultReportPeriod,
  normalizeReportPeriod,
  type ReportPeriod,
} from './lib/reportPeriod'
import { ActiveChecklistsBoardPage } from './pages/ActiveChecklistsBoardPage'
import { CaseDetailPage } from './pages/CaseDetailPage'
import { ChecklistsPage } from './pages/ChecklistsPage'
import { DelayedPage } from './pages/DelayedPage'
import { PracticeManagerPage } from './pages/PracticeManagerPage'
import { DashboardPage } from './pages/DashboardPage'
import { ClientDetailPage } from './pages/ClientDetailPage'
import { ClientRecapPage } from './pages/ClientRecapPage'
import { ClientsPage } from './pages/ClientsPage'
import { SetupChecklistPage } from './pages/SetupChecklistPage'
import { UpdatesPage } from './pages/UpdatesPage'
import { ContactsPage } from './pages/ContactsPage'
import { GanttPage } from './pages/GanttPage'
import { MyWeekPage } from './pages/MyWeekPage'
import { ProposalEditorPage } from './pages/ProposalEditorPage'
import { LettersPage } from './pages/LettersPage'
import { EngagementsPage } from './pages/EngagementsPage'
import { EngagementEditorPage } from './pages/EngagementEditorPage'
import { ProposalsPage } from './pages/ProposalsPage'
import { InvoiceRecapPage } from './pages/InvoiceRecapPage'
import { InvoicesPage } from './pages/InvoicesPage'
import { NotificationsPage } from './pages/NotificationsPage'
import { PlansPage } from './pages/PlansPage'
import { ProductivityPage } from './pages/ProductivityPage'
import { ReportsPage } from './pages/ReportsPage'
import { SettingsPage } from './pages/SettingsPage'
import { TeamPage } from './pages/TeamPage'
import { TimePage } from './pages/TimePage'
import { TimesheetPage } from './pages/TimesheetPage'
import { TimeApprovalsPage } from './pages/TimeApprovalsPage'
import { SecurityPage } from './pages/SecurityPage'
import { TwoFactorPage } from './pages/TwoFactorPage'
import { TwoFactorSetupPage } from './pages/TwoFactorSetupPage'
import { forgetDashboardCollapseMemory } from './lib/useDashboardArrangement'

function OwnerOnly({
  ownerMode,
  children,
}: {
  ownerMode: boolean
  children: React.ReactElement
}) {
  const { previewMode } = useAppContext()
  if (!ownerMode) {
    // `ownerMode` is the EFFECTIVE role authority, so a non-owner — or an
    // owner previewing a non-owner — bounces off owner-only routes. While
    // previewing, send them to /dashboard (the faithful landing page).
    return <Navigate to={previewMode ? '/dashboard' : '/time'} replace />
  }
  return children
}

// The shared "Report period" range is a per-user UI preference, so it lives in
// localStorage keyed by user id (NOT the server / workspace data). v1 schema.
const REPORT_PERIOD_KEY_PREFIX = 'pbj.reportPeriod.v1.'

function reportPeriodKeyFor(userId: string) {
  return `${REPORT_PERIOD_KEY_PREFIX}${userId}`
}

/** Read + validate a user's persisted report period; null when absent/unusable. */
function readStoredReportPeriod(userId: string, todayDateOnly: string): ReportPeriod | null {
  try {
    const raw = localStorage.getItem(reportPeriodKeyFor(userId))
    if (!raw) return null
    return normalizeReportPeriod(JSON.parse(raw) as unknown, todayDateOnly)
  } catch {
    // malformed JSON or unavailable storage — fall back to the default.
    return null
  }
}

function writeStoredReportPeriod(userId: string, period: ReportPeriod) {
  try {
    localStorage.setItem(reportPeriodKeyFor(userId), JSON.stringify(period))
  } catch {
    // ignore storage failures (private mode / quota)
  }
}

// True when the user currently has a text input / textarea / select /
// contenteditable focused — i.e. is mid-edit. A cross-session refetch defers
// while this holds so it can never re-paint stale server data over a field the
// user is actively typing in.
function isEditableElementFocused(): boolean {
  if (typeof document === 'undefined') return false
  const el = document.activeElement as HTMLElement | null
  return isEditableElementTag(el?.tagName, el?.isContentEditable ?? false)
}

// A 4xx policy/validation response (weekly-submission gate, month-lock,
// client-visibility, bad payload) is the server cleanly REFUSING one action —
// the workspace itself is still fully in sync. Surfacing it must NOT trip the
// big red "your work is NOT being saved — contact Alex" alarm, which means a
// genuine connectivity/save failure. Only network errors and 5xx warrant that.
function isCleanRejection(error: unknown): boolean {
  return (error instanceof ApiError && [400, 403, 409, 422, 423].includes(error.status)) || isPayrollLockRefusal(error)
}

// Merge a series delete's answer into local state: the checklists it changed and
// the recurring checklist. Applied through the server-update path (not the
// dirty-marking one). The server's copy of the template REPLACES the one in this
// tab: any unsaved local edit to that same template is overwritten, which is what
// keeps the next autosave from writing the removed step back.
function withSeriesDeleteResult(result: SeriesItemDeleteResult) {
  return (current: AppData): AppData => ({
    ...current,
    checklists: current.checklists.map(
      (checklist) => result.checklists.find((updated) => updated.id === checklist.id) ?? checklist,
    ),
    checklistTemplates: current.checklistTemplates.map((template) =>
      result.template && template.id === result.template.id ? result.template : template,
    ),
  })
}

function App() {
  // Empty workspace until the server fetch resolves — avoids the flash
  // of stale demo clients / checklists on reload that made just-deleted
  // items briefly reappear before the real data arrived.
  const [data, setData] = useState<AppData>(createEmptyAppData)
  const [authState, setAuthState] = useState<AuthState>('loading')
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null)
  const [dataSyncState, setDataSyncState] = useState<DataSyncState>('loading')
  // True from a local workspace edit until the bulk save that carries it has
  // landed - including the autosave's quiet period, when `dataSyncState` still
  // reads 'synced'. A server-side write started in that window (Apply a
  // package) would read without the edit and move the fingerprint under it.
  const [unsavedWorkspaceEdits, setUnsavedWorkspaceEdits] = useState(false)
  // Skip a step (featreq-7e1827e0): what the last step skip did to the next step,
  // said in a small notice because the skipped card has already left the list.
  const [stepSkipOutcome, setStepSkipOutcome] = useState<StepSkipNextStep | null>(null)
  const dismissStepSkipOutcome = useCallback(() => setStepSkipOutcome(null), [])
  // Bumped each time the live-sync ping makes this tab refetch the workspace,
  // so endpoint-managed data (pending notes) that lives OUTSIDE `data` can
  // refetch on exactly the same signal rather than on every `data` change.
  const [dataRefreshCount, setDataRefreshCount] = useState(0)
  const [serverPersistenceEnabled, setServerPersistenceEnabled] = useState(false)
  // Active Checklists board columns. Endpoint-managed (separate from the bulk
  // workspace data) so they survive autosaves; fetched once the user is signed
  // in and refreshed after any owner edit.
  const [serviceCategories, setServiceCategories] = useState<ServiceCategory[]>([])
  // Owner-only "Updates" tracker (feature/bug/improvement items). Endpoint-
  // managed like service categories; loaded only on OWNER sign-in and refreshed
  // after each mutation. Empty for staff (they never fetch it).
  const [featureRequests, setFeatureRequests] = useState<FeatureRequest[]>([])
  // Pending item-level deletion requests (staff request → owner approves).
  // Endpoint-managed like service categories: fetched on sign-in and refreshed
  // after any item-delete / approve / reject so badges stay accurate.
  const [itemDeletionRequests, setItemDeletionRequests] = useState<ItemDeletionRequest[]>([])
  // Pending task edits (a non-creator edited someone else's task → routed to the
  // approver). Endpoint-managed like itemDeletionRequests: loaded on sign-in and
  // refreshed after any edit / approve / reject so the queue + badges stay fresh.
  const [pendingTaskEdits, setPendingTaskEdits] = useState<PendingTaskEdit[]>([])
  // Structured "waiting on you" blockers targeting the signed-in user. Endpoint-
  // managed like itemDeletionRequests: loaded on sign-in and refreshed after any
  // waiting-on action so the Dashboard card + step chips stay accurate.
  const [waitingOnMe, setWaitingOnMe] = useState<WaitingOnMeItem[]>([])
  // Quiet-skip audit records. Owner-only (the endpoint 403s otherwise), so this
  // stays empty for staff and their dashboard shows no review section.
  const [checklistSkips, setChecklistSkips] = useState<ChecklistSkip[]>([])
  const [activeEmployeeId, setActiveEmployeeId] = useState('emp-avery')
  const [previewUserId, setPreviewUserId] = useState<string | null>(null)
  const [selectedClientId, setSelectedClientId] = useState('client-northstar')
  const [billingPeriod, setBillingPeriod] = useState(currentBillingPeriod())
  // Shared "Report period" range, consumed by Time / Timesheet / Board /
  // Checklists. Seeded to the current month; the per-user persisted value is
  // loaded once `sessionUser` is known (see the effect below).
  const [reportPeriod, setReportPeriodState] = useState<ReportPeriod>(() =>
    defaultReportPeriod(localDateOnly()),
  )
  const [timer, setTimer] = useState<TimerState | null>(() => readStoredTimer())
  // Lazily seed "now" to the current time so a restored timer shows the right
  // elapsed on first paint (the interval keeps it ticking while a timer runs).
  const [now, setNow] = useState(() => new Date().getTime())
  const [firmSettings, setFirmSettings] = useState<FirmSettings>(DEFAULT_FIRM_SETTINGS)
  const [publicFirmSettings, setPublicFirmSettings] = useState<PublicFirmSettings>({
    name: DEFAULT_FIRM_SETTINGS.name,
    tagline: DEFAULT_FIRM_SETTINGS.tagline ?? '',
    logoUrl: DEFAULT_FIRM_SETTINGS.logoUrl ?? '',
    brandColor: DEFAULT_FIRM_SETTINGS.brandColor ?? '#3c2044',
    sidebarTextColor: DEFAULT_FIRM_SETTINGS.sidebarTextColor ?? '#ffffff',
    sidebarActiveTextColor: DEFAULT_FIRM_SETTINGS.sidebarActiveTextColor ?? '#ffffff',
  })
  // Autosave dirtiness. `dirtyRef` is the single source of truth for "there are
  // local-only workspace edits not yet confirmed by a successful bulk PUT." It
  // is set ONLY by `updateWorkspaceData` (the local-only mutators whose only
  // persistence path is the bulk autosave) and cleared ONLY after a PUT that
  // covered the current data. This replaced a fragile skip-counter that assumed
  // exactly one autosave-effect firing per server-confirmed setData — React
  // batching could make it both (a) report "All changes saved" while silently
  // dropping a real edit and (b) swallow a local edit that interleaved with an
  // API-backed mutation. A boolean that only a successful PUT can clear is
  // immune to both. `saveInFlightRef` serializes the bulk PUT so two saves never
  // race; `dataRef` mirrors the latest `data` for the debounced/retry savers.
  const dirtyRef = useRef(false)
  const saveInFlightRef = useRef(false)
  const dataRef = useRef(data)
  const [setupDrafts, setSetupDrafts] = useState<SetupEdit[]>([])
  const setupDraftsRef = useRef<SetupEdit[]>([])
  const [reviewSetupId, setReviewSetupId] = useState<string | null>(null)
  const replaceSetupDrafts = (drafts: SetupEdit[]) => {
    setupDraftsRef.current = drafts
    setSetupDrafts(drafts)
  }
  const dropSetupDraft = (id: string) => {
    replaceSetupDrafts(setupDraftsRef.current.filter(d => d.original.id !== id))
    setReviewSetupId(null)
  }
  useEffect(() => {
    if (!setupDrafts.length) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload',warn)
  }, [setupDrafts.length])
  // Callers waiting for a particular local edit to be saved (see
  // src/lib/workspaceSaveWaiters.ts); `saveNow` settles them.
  const saveWaitersRef = useRef<WorkspaceSaveWaiter[]>([])
  // Latched once the server refuses a bulk save as stale (409 stale_workspace).
  // A ref because `saveNow` and the retry effect read it outside render; the
  // companion state drives the blocking notice. Never un-latches — the only
  // recovery is a reload.
  const staleWorkspaceRef = useRef(false)
  // The live-sync refetch scheduler (the SSE effect below sets it), so a save
  // the server answered with `refetch: true` can ask for the same deferred
  // refetch a `data-changed` ping gets, instead of waiting for the ping.
  const requestLiveRefetchRef = useRef<(() => void) | null>(null)
  const [staleWorkspaceMessage, setStaleWorkspaceMessage] = useState<string | null>(null)
  // Set instead of the default title when the refusal was a blocked client
  // delete (409 client_has_history) rather than an out-of-date snapshot.
  const [staleWorkspaceTitle, setStaleWorkspaceTitle] = useState<string | null>(null)
  const [staleWorkspaceDetail, setStaleWorkspaceDetail] = useState<string | null>(null)
  // Real-time sync support: timestamp of the last local workspace edit (so an
  // incoming refetch never clobbers an in-flight edit), plus a live mirror of
  // the sync state readable inside the SSE refetch timer.
  const lastWorkspaceEditRef = useRef(0)
  const dataSyncStateRef = useRef(dataSyncState)
  const role = sessionUser?.role ?? 'employee'

  // Preview mode: an owner is viewing the app AS another user. It is strictly
  // read-only. `previewActiveRef` mirrors it into a ref so the mutation
  // helpers below (which run in event handlers / async callbacks, never
  // during render) can early-out without being re-created each render.
  const previewActive =
    previewUserId !== null && role === 'owner' && Boolean(sessionUser)
  const previewActiveRef = useRef(previewActive)

  // Mirror preview state into api.ts's central fetch wrapper so every request
  // carries the preview headers while previewing: the `X-Preview-Mode`
  // read-only guard, and `X-Preview-As` naming WHO is being previewed so each
  // endpoint can scope its own answer to them.
  //
  // DURING RENDER, not in an effect. React runs a CHILD's effects before its
  // parent's, so the NotificationBell's `previewUserId` effects fired — and
  // refetched — while this module value still held the previous preview, and
  // the bell answered with the owner's mail under the staffer's name until its
  // next 60-second poll. Writing it here is safe because it is idempotent and
  // touches nothing React owns: no state is set, so no re-render is scheduled.
  setPreviewUser(previewActive ? previewUserId : null)

  // The ref stays in an effect — it exists for handlers that run after commit,
  // and a render-phase write to it would be wrong under StrictMode's double
  // render / an abandoned concurrent render.
  useEffect(() => {
    previewActiveRef.current = previewActive
  }, [previewActive])

  useEffect(() => {
    dataSyncStateRef.current = dataSyncState
  }, [dataSyncState])

  // Mirror the latest workspace into a ref so the debounced + retry savers (and
  // the refetch guard) always read current data, not a stale closure capture.
  useEffect(() => {
    dataRef.current = data
  }, [data])

  // Real-time sync: subscribe to the server's change stream and refetch the
  // shared workspace whenever ANOTHER session edits it, so two owners see each
  // other's changes within a moment. The refetch defers while THIS session has
  // an unsaved / in-flight edit, so it never clobbers local work.
  // Active Checklists board columns. Endpoint-managed, so they're loaded and
  // mutated independently of the bulk workspace data/autosave.
  const refreshServiceCategories = useCallback(async () => {
    try {
      setServiceCategories(await fetchServiceCategories())
    } catch {
      /* non-fatal — the board falls back to a single Uncategorized column */
    }
  }, [])

  useEffect(() => {
    if (!sessionUser) return
    let cancelled = false
    // setState happens after the await (not synchronously in the effect body).
    void (async () => {
      try {
        const categories = await fetchServiceCategories()
        if (!cancelled) setServiceCategories(categories)
      } catch {
        /* non-fatal — board falls back to a single Uncategorized column */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [sessionUser])

  // Owner-only "Updates" tracker. Endpoint-managed; loaded on OWNER sign-in
  // and refreshed after each mutation. The endpoint is owner-only (403 for
  // staff), so we only fetch when the signed-in user is an owner.
  const refreshFeatureRequests = useCallback(async () => {
    if (sessionUser?.role !== 'owner') return
    try {
      setFeatureRequests(await fetchFeatureRequests())
    } catch {
      /* non-fatal — the Updates page shows an empty list */
    }
  }, [sessionUser])

  useEffect(() => {
    let cancelled = false
    // Defer the setState off the synchronous effect body (the codebase's
    // async-deferred pattern — see the service-category effect) so it never
    // trips the cascading-render lint rule. Staff get an empty list; owners
    // fetch their tracker.
    if (sessionUser?.role !== 'owner') {
      void Promise.resolve().then(() => {
        if (!cancelled) setFeatureRequests([])
      })
      return () => {
        cancelled = true
      }
    }
    void (async () => {
      try {
        const requests = await fetchFeatureRequests()
        if (!cancelled) setFeatureRequests(requests)
      } catch {
        /* non-fatal — the Updates page shows an empty list */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [sessionUser])

  // Load the per-user report period on sign-in (or when the user changes). A
  // non-custom preset is re-derived to today by normalizeReportPeriod, so
  // "This month" always means the current month on load. Absent/invalid values
  // leave the default month in place.
  useEffect(() => {
    if (!sessionUser) return
    let cancelled = false
    // Defer the setState off the synchronous effect body (the codebase's
    // async-deferred pattern — see the service-category effect) so it doesn't
    // trip the cascading-render lint rule.
    void Promise.resolve().then(() => {
      if (cancelled) return
      const stored = readStoredReportPeriod(sessionUser.id, localDateOnly())
      if (stored) setReportPeriodState(stored)
    })
    return () => {
      cancelled = true
    }
  }, [sessionUser])

  // Set the report period AND persist it for the signed-in user. Only writes
  // when a user is known, so a pre-auth change never lands under a stale key.
  const setReportPeriod = useCallback(
    (period: ReportPeriod) => {
      setReportPeriodState(period)
      if (sessionUser) writeStoredReportPeriod(sessionUser.id, period)
    },
    [sessionUser],
  )

  const addServiceCategory = useCallback(
    async (name: string, groupName?: string | null) => {
      const created = await createServiceCategoryRequest(name, groupName)
      await refreshServiceCategories()
      return created
    },
    [refreshServiceCategories],
  )

  const updateServiceCategory = useCallback(
    async (id: string, patch: { name?: string; sortOrder?: number; groupName?: string | null }) => {
      await updateServiceCategoryRequest(id, patch)
      await refreshServiceCategories()
    },
    [refreshServiceCategories],
  )

  const deleteServiceCategory = useCallback(
    async (id: string) => {
      await deleteServiceCategoryRequest(id)
      await refreshServiceCategories()
      // A deleted column clears categoryId on its templates/checklists server-
      // side; pull a fresh workspace snapshot so the board reflects that too.
      try {
        const remote = await fetchAppData(new AbortController().signal, null)
        // Server-authoritative whole-workspace replacement — it IS the saved
        // state, so it's clean (no bulk PUT echo to suppress).
        dirtyRef.current = false
        setData(remote)
      } catch {
        /* the next cross-session refetch will reconcile */
      }
    },
    [refreshServiceCategories],
  )

  // ---- Updates tracker mutation handlers (owner-only) ----
  const addFeatureRequest = useCallback(
    async (input: {
      title: string
      description: string
      type: FeatureRequestType
      priority?: FeatureRequest['priority']
      brainstorm?: boolean
    }) => {
      const created = await createFeatureRequestRequest(input)
      await refreshFeatureRequests()
      return created
    },
    [refreshFeatureRequests],
  )

  const updateFeatureRequest = useCallback(
    async (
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
    ) => {
      await updateFeatureRequestRequest(id, patch)
      await refreshFeatureRequests()
    },
    [refreshFeatureRequests],
  )

  const reorderFeatureRequests = useCallback(
    async (orderedIds: string[]) => {
      // The endpoint returns the freshly-sorted list; trust it directly so the
      // drag lands immediately without a second round-trip.
      const requests = await reorderFeatureRequestsRequest(orderedIds)
      setFeatureRequests(requests)
    },
    [],
  )

  const removeFeatureRequest = useCallback(
    async (id: string) => {
      await deleteFeatureRequestRequest(id)
      await refreshFeatureRequests()
    },
    [refreshFeatureRequests],
  )

  const refineFeatureRequest = useCallback(
    (id: string) => refineFeatureRequestRequest(id),
    [],
  )

  // Item-level deletion requests. Endpoint-managed like service categories, so
  // they're loaded on sign-in and refreshed after relevant actions.
  const refreshItemDeletionRequests = useCallback(async () => {
    try {
      setItemDeletionRequests(await listItemDeletionRequests())
    } catch {
      /* non-fatal — badges just won't show until the next refresh */
    }
  }, [])

  // Pending task edits: same endpoint-managed pattern as item deletions.
  const refreshPendingTaskEdits = useCallback(async () => {
    try {
      setPendingTaskEdits(await listPendingTaskEdits())
    } catch {
      /* non-fatal — the queue/badges just won't update until the next refresh */
    }
  }, [])

  // Skip records: owner-only. The endpoint 403s for everyone else, and this
  // early return keeps a bookkeeper from even asking — so their list stays the
  // empty array it started as and the review section never renders for them.
  const refreshChecklistSkips = useCallback(async () => {
    if (role !== 'owner') return
    try {
      setChecklistSkips(await listChecklistSkips())
    } catch {
      /* non-fatal — the review section just won't update until the next refresh */
    }
  }, [role])

  useEffect(() => {
    if (!sessionUser) return
    let cancelled = false
    void (async () => {
      if (role !== 'owner') return
      try {
        const skips = await listChecklistSkips()
        if (!cancelled) setChecklistSkips(skips)
      } catch {
        /* non-fatal */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [sessionUser, role])

  // "Waiting on you" blockers: same endpoint-managed pattern.
  const refreshWaitingOnMe = useCallback(async () => {
    try {
      setWaitingOnMe(await fetchWaitingOnMe())
    } catch {
      /* non-fatal — the card just won't update until the next refresh */
    }
  }, [])

  // All three of these endpoints answer "…for the caller", so entering or
  // leaving preview changes their answer. `previewUserId` is in the dependency
  // list for exactly that reason: without it the effect fired once on sign-in
  // and the owner's approval queues and "Waiting on you" card stayed on screen
  // under the previewed person's name. The effect that mirrors the preview
  // headers into api.ts is declared above this one, so the header is already
  // set by the time these fetches go out.
  useEffect(() => {
    if (!sessionUser) return
    let cancelled = false
    void (async () => {
      try {
        const [requests, edits, waiting] = await Promise.all([
          listItemDeletionRequests(),
          listPendingTaskEdits(),
          fetchWaitingOnMe(),
        ])
        if (!cancelled) {
          setItemDeletionRequests(requests)
          setPendingTaskEdits(edits)
          setWaitingOnMe(waiting)
        }
      } catch {
        /* non-fatal */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [sessionUser, previewUserId])

  useEffect(() => {
    if (!sessionUser) return
    // EventSource is unavailable in some test/SSR environments — degrade
    // gracefully (the app still works, just without live cross-session sync).
    if (typeof EventSource === 'undefined') return
    let refetchTimer = 0
    let cancelled = false

    const doRefetch = async () => {
      if (cancelled || previewActiveRef.current) return
      try {
        const remote = await fetchAppData(new AbortController().signal, null)
        if (cancelled) return
        // Server-authoritative whole-workspace replacement = the saved state, so
        // it's clean. (`attempt()` only reaches here when not dirty, so this
        // never discards a local-only edit.)
        dirtyRef.current = false
        setData(remote)
        setDataSyncState('synced')
        setDataRefreshCount((count) => count + 1)
      } catch {
        /* transient — the next ping (or auto-reconnect) retries */
      }
    }

    const attempt = () => {
      if (cancelled) return
      // Stale tab: the blocking notice is up and a reload is imminent. Stop
      // rescheduling — `dirtyRef` stays set (nothing was saved), so this would
      // otherwise defer-and-retry every 1.5s forever behind the modal.
      if (staleWorkspaceRef.current) return
      // Defer (rather than overwrite) whenever the user has unsaved or
      // in-progress work — including text typed into a focused field that hasn't
      // been committed to `data` yet. This is what stops a background refetch
      // from wiping "what you were working on."
      const defer = shouldDeferRefetch({
        preview: previewActiveRef.current,
        syncState: dataSyncStateRef.current,
        recentlyEdited: new Date().getTime() - lastWorkspaceEditRef.current < 2500,
        dirty: dirtyRef.current,
        editingField: isEditableElementFocused(),
      })
      if (defer) {
        window.clearTimeout(refetchTimer)
        refetchTimer = window.setTimeout(attempt, 1500)
        return
      }
      void doRefetch()
    }

    const schedule = () => {
      window.clearTimeout(refetchTimer)
      refetchTimer = window.setTimeout(attempt, 500)
    }

    const source = new EventSource('/api/events')
    source.addEventListener('data-changed', schedule)
    requestLiveRefetchRef.current = schedule

    return () => {
      requestLiveRefetchRef.current = null
      cancelled = true
      window.clearTimeout(refetchTimer)
      source.close()
    }
  }, [sessionUser])

  useEffect(() => {
    const controller = new AbortController()

    const load = async () => {
      try {
        const sessionResponse = await fetchSession(controller.signal)
        setSessionUser(sessionResponse.user)
        // Default the active employee to whoever is signed in — for OWNERS too.
        // Previously this only fired for employees, so an owner's timer/manual
        // employee picker defaulted to a stale seed id (e.g. another teammate),
        // silently logging the owner's own time under someone else. That made
        // it look like an owner "couldn't approve their own time" because it
        // never appeared under their name in the approval queue.
        if (sessionResponse.user) {
          setActiveEmployeeId(sessionResponse.user.id)
        }
      } catch {
        if (controller.signal.aborted) {
          return
        }
      } finally {
        if (!controller.signal.aborted) {
          setAuthState('ready')
        }
      }
    }

    void load()

    return () => controller.abort()
  }, [])

  // Public firm branding: load once at boot so the login screen, tab title,
  // and brand color reflect the configured firm even before sign-in.
  useEffect(() => {
    const controller = new AbortController()
    fetchPublicFirmSettings(controller.signal)
      .then((settings) => {
        if (controller.signal.aborted) return
        setPublicFirmSettings({
          name: settings.name || DEFAULT_FIRM_SETTINGS.name,
          tagline: settings.tagline ?? '',
          logoUrl: settings.logoUrl ?? '',
          brandColor: settings.brandColor || (DEFAULT_FIRM_SETTINGS.brandColor ?? '#3c2044'),
          sidebarTextColor: settings.sidebarTextColor || (DEFAULT_FIRM_SETTINGS.sidebarTextColor ?? '#ffffff'),
          sidebarActiveTextColor:
            settings.sidebarActiveTextColor ||
            (DEFAULT_FIRM_SETTINGS.sidebarActiveTextColor ?? '#ffffff'),
        })
      })
      .catch(() => {
        /* fall back to defaults */
      })
    return () => controller.abort()
  }, [])

  // Full firm settings are private to the owner outside staff preview.
  useEffect(() => {
    if (sessionUser?.role !== 'owner' || previewActive) return
    const controller = new AbortController()
    fetchFirmSettings(controller.signal)
      .then((settings) => {
        if (controller.signal.aborted) return
        const merged = { ...DEFAULT_FIRM_SETTINGS, ...settings }
        setFirmSettings(merged)
        setPublicFirmSettings({
          name: merged.name,
          tagline: merged.tagline ?? '',
          logoUrl: merged.logoUrl ?? '',
          brandColor: merged.brandColor || '#3c2044',
          sidebarTextColor: merged.sidebarTextColor || '#ffffff',
          sidebarActiveTextColor: merged.sidebarActiveTextColor || '#ffffff',
        })
      })
      .catch(() => {
        /* not fatal — keep defaults */
      })
    return () => controller.abort()
  }, [sessionUser, previewActive])

  // Apply firm name to the browser tab title.
  useEffect(() => {
    document.title = publicFirmSettings.name || DEFAULT_FIRM_SETTINGS.name
  }, [publicFirmSettings.name])

  // Push the firm brand color into the --sidebar-bg CSS variable. It drives
  // ONLY the sidebar background — deliberately decoupled from --plum (which
  // stays a fixed dark accent used for page/section header TEXT on the light
  // pages). Coupling them meant a light brand color (e.g. pale blue) turned
  // every header into invisible light-on-white text.
  useEffect(() => {
    const color = publicFirmSettings.brandColor || '#3c2044'
    document.documentElement.style.setProperty('--sidebar-bg', color)
  }, [publicFirmSettings.brandColor])

  // Sidebar text colors — kept as separate variables so any brand color
  // can still have legible text on top of it. Both run through the
  // contrast guard: a configured color is honored as long as it reads
  // against the sidebar background (≥3:1), otherwise we swap in
  // warm-white or near-black, whichever scores better. This means no
  // color combination a firm picks can ever render the nav illegible.
  useEffect(() => {
    const background = publicFirmSettings.brandColor || '#3c2044'
    const text = legibleSidebarText(publicFirmSettings.sidebarTextColor || '#ffffff', background)
    document.documentElement.style.setProperty('--sidebar-text', text)
    const active = legibleSidebarText(
      publicFirmSettings.sidebarActiveTextColor || '#ffffff',
      background,
    )
    document.documentElement.style.setProperty('--sidebar-active-text', active)
  }, [
    publicFirmSettings.brandColor,
    publicFirmSettings.sidebarTextColor,
    publicFirmSettings.sidebarActiveTextColor,
  ])

  // Invoice printing: the report-print CSS keeps the whole app shell visible,
  // which would otherwise leak the entire Invoices screen (billing queue +
  // every client) into the printout next to the formatted invoice sheet. Tag
  // <body> while an invoice print is in flight so the invoice-only print rules
  // (hide #root, show just the invoice sheet) win by specificity. Detecting
  // the mounted .invoice-print sheet means this also covers a plain Ctrl+P on
  // the Invoices page, while Reports/Productivity printing is left untouched.
  useEffect(() => {
    const onBeforePrint = () => {
      // A report print owns the page: it hides #root and shows its own sheet.
      // Stacking the invoice rules on top would print BOTH sheets, so the
      // report always wins — including clearing a class left over from an
      // earlier invoice print.
      if (document.body.classList.contains('printing-report')) {
        document.body.classList.remove('printing-invoice')
        return
      }
      // TOGGLE, never add. `printing-invoice` now blanks the page it is set on
      // (it hides #root), so a class stranded by a print that never fired
      // `afterprint` would silently ruin the NEXT print from anywhere in the
      // app. Recomputing it from what is actually mounted is self-correcting.
      document.body.classList.toggle(
        'printing-invoice',
        Boolean(document.querySelector('.invoice-print .print-sheet')),
      )
    }
    const onAfterPrint = () => {
      document.body.classList.remove('printing-invoice')
    }
    window.addEventListener('beforeprint', onBeforePrint)
    window.addEventListener('afterprint', onAfterPrint)
    return () => {
      window.removeEventListener('beforeprint', onBeforePrint)
      window.removeEventListener('afterprint', onAfterPrint)
    }
  }, [])

  // Load app data on session change AND whenever preview state changes.
  // Entering preview refetches with `?previewAs=<id>` so the whole app
  // reflects the previewed person's scoped dataset; exiting refetches as the
  // owner. The owner-only guard for `previewAs` lives server-side.
  useEffect(() => {
    if (!sessionUser) {
      return
    }

    const controller = new AbortController()
    // Owners are the only ones who can preview; for everyone else the param
    // is omitted (and would be ignored server-side anyway).
    const previewAs =
      previewUserId && sessionUser.role === 'owner' ? previewUserId : null

    const load = async () => {
      try {
        setDataSyncState('loading')
        const remoteData = ensureRecurringChecklists(
          await fetchAppData(controller.signal, previewAs),
        ).data
        // Freshly loaded server state is authoritative and clean. Any edit a
        // caller was waiting to see saved has just been replaced, so it never
        // will be: tell them now.
        saveWaitersRef.current = settleWorkspaceSaveWaiters(saveWaitersRef.current, null)
        dirtyRef.current = false
        setData(remoteData)
        setServerPersistenceEnabled(true)
        setDataSyncState('synced')
      } catch (error) {
        if (controller.signal.aborted) {
          return
        }

        if (error instanceof ApiError && error.status === 401) {
          setSessionUser(null)
          setServerPersistenceEnabled(false)
          setDataSyncState('offline')
          return
        }

        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
      }
    }

    void load()

    return () => controller.abort()
  }, [sessionUser, previewUserId])

  // Persist all pending local-only edits via the bulk PUT. Drains in a loop so
  // that edits arriving WHILE a save is in flight are still saved (the indicator
  // only goes "synced" once the data that's actually on screen has been
  // confirmed persisted). `dirtyRef` is cleared only when the loop fully drains,
  // so a failure or a concurrent edit can never leave a real change unsaved
  // while the banner claims "All changes saved."
  const saveNow = useCallback(async () => {
    // Once the server has refused this tab as stale, every further save would be
    // refused too. Stop trying — the retry effect below fires every 4s and would
    // otherwise hammer the endpoint forever while the blocking notice is up.
    if (staleWorkspaceRef.current) {
      saveWaitersRef.current = settleWorkspaceSaveWaiters(saveWaitersRef.current, null)
      return
    }
    if (!dirtyRef.current) {
      setDataSyncState((s) => (s === 'offline' ? s : 'synced'))
      return
    }
    if (saveInFlightRef.current) {
      // A save is already running; its loop re-reads dataRef and will pick up
      // whatever just changed (dirtyRef is still set).
      return
    }
    saveInFlightRef.current = true
    try {
      let firstPass = true
      while (dirtyRef.current) {
        // Throttle re-saves when edits keep landing mid-flight so a rapidly
        // mutating field can't trigger a burst of PUTs (the first pass is
        // already debounced by the autosave effect).
        if (!firstPass) {
          await new Promise((resolve) => window.setTimeout(resolve, 250))
        }
        firstPass = false
        // The very object the PUT below sends (nothing awaits in between); the
        // save waiters are settled against it.
        const payload = dataRef.current
        const payloadSnapshot = workspaceSnapshot(payload)
        setDataSyncState('saving')
        let saveResult: { refetch: boolean } | undefined
        try {
          saveResult = await saveAppData(dataRef.current)
        } catch (error) {
          if (error instanceof ApiError && error.status === 401) {
            setSessionUser(null)
            setServerPersistenceEnabled(false)
            setDataSyncState('offline')
            saveWaitersRef.current = settleWorkspaceSaveWaiters(saveWaitersRef.current, null)
            return
          }
          // The server refused this tab's snapshot as stale — nothing was
          // written. This is NOT retryable: the tab can only recover by
          // reloading, so latch it and put up the blocking notice. `dirtyRef`
          // stays set, which keeps the indicator honest ("not saved").
          if (error instanceof StaleWorkspaceApiError) {
            staleWorkspaceRef.current = true
            setStaleWorkspaceMessage(error.message)
            setDataSyncState('error')
            saveWaitersRef.current = settleWorkspaceSaveWaiters(saveWaitersRef.current, null)
            return
          }
          // The server refused a save that would delete a client with time or
          // invoices on record - nothing was written. Not retryable either: the
          // same payload would be refused again every 4s, so it takes the same
          // latch as a stale tab and ends on a reload, which re-reads the
          // client the local delete had removed.
          if (error instanceof ClientHasHistoryApiError) {
            staleWorkspaceRef.current = true
            setStaleWorkspaceTitle('A client could not be deleted')
            setStaleWorkspaceDetail('Reload to put this client back. Nothing was deleted, and any change since your last save was not saved.')
            setStaleWorkspaceMessage(error.message)
            setDataSyncState('error')
            saveWaitersRef.current = settleWorkspaceSaveWaiters(saveWaitersRef.current, null)
            return
          }
          if (error instanceof BillingMonthConflictApiError) {
            staleWorkspaceRef.current = true
            setStaleWorkspaceTitle('Choose a later billing month')
            setStaleWorkspaceDetail('Reload before trying again. Changes since the last save were not saved.')
            setStaleWorkspaceMessage(error.message)
            setDataSyncState('error')
            saveWaitersRef.current = settleWorkspaceSaveWaiters(saveWaitersRef.current, null)
            return
          }
          // The server refused a save carrying a time entry whose date is not a real day (payroll
          // week lock) - nothing was written, and the same payload would be refused every tick. Latched
          // like the two above: a notice with Reload, no retry loop.
          if (error instanceof InvalidSaveDateApiError) {
            staleWorkspaceRef.current = true
            setStaleWorkspaceTitle('A time entry could not be saved')
            setStaleWorkspaceDetail('Reload to get the current time entries. Nothing was saved, and any change since your last save was not saved.')
            setStaleWorkspaceMessage(error.message)
            setDataSyncState('error')
            saveWaitersRef.current = settleWorkspaceSaveWaiters(saveWaitersRef.current, null)
            return
          }
          // Leave dirtyRef set so the retry effect (and the next edit) try again
          // — never silently drop the change or claim it was saved.
          setDataSyncState('error')
          return
        }
        // Whoever was waiting for an edit this payload carried can go on.
        saveWaitersRef.current = settleWorkspaceSaveWaiters(saveWaitersRef.current, payload)
        // The PUT covered `payloadSnapshot`. Only declare clean/synced if no
        // newer edit landed while it was in flight; otherwise loop and save the
        // newer data.
        if (workspaceSnapshot(dataRef.current) === payloadSnapshot) {
          dirtyRef.current = false
          setDataSyncState('synced')
        }
        // The server changed the workspace beyond this payload (a pending note
        // attached to a checklist): ask for the normal live-sync refetch. It
        // defers while the tab is dirty or being typed in, like any other ping.
        if (saveResult?.refetch) requestLiveRefetchRef.current?.()
      }
    } finally {
      saveInFlightRef.current = false
    }
  }, [])

  // Debounced autosave: whenever the workspace has unsaved local edits, push
  // them after a short quiet period. When clean (e.g. a server-authoritative
  // load/refetch/dedicated-endpoint update just landed), there's nothing to do.
  useEffect(() => {
    if (!serverPersistenceEnabled) {
      return
    }
    // Preview mode is strictly read-only — never autosave the previewed
    // person's scoped dataset back over the real workspace.
    if (previewUserId && sessionUser?.role === 'owner') {
      return
    }
    if (!dirtyRef.current) {
      // Don't stomp an "offline" indicator (server unreachable) with a false
      // "synced"; otherwise the data on screen matches the server, so synced.
      setDataSyncState((s) => (s === 'offline' ? s : 'synced'))
      return
    }
    const timeoutId = window.setTimeout(() => {
      void saveNow()
    }, 250)
    return () => window.clearTimeout(timeoutId)
  }, [data, serverPersistenceEnabled, previewUserId, sessionUser, saveNow])

  // A save waiter must never be left hanging: once this tab stops saving
  // (persistence off) or the signed-in user changes, nothing it waits for
  // will land, so it hears `false` (src/lib/workspaceSaveWaiters.ts).
  useEffect(() => {
    if (!serverPersistenceEnabled) {
      saveWaitersRef.current = settleWorkspaceSaveWaiters(saveWaitersRef.current, null)
    }
  }, [serverPersistenceEnabled])
  useEffect(
    () => () => {
      saveWaitersRef.current = settleWorkspaceSaveWaiters(saveWaitersRef.current, null)
    },
    [sessionUser],
  )

  // Sticky-error retry: a failed bulk PUT keeps the workspace dirty and the
  // indicator on "error". Retry on a timer until it succeeds (or the user makes
  // another edit, which retries sooner via the debounce above) so a transient
  // outage can't strand unsaved work.
  useEffect(() => {
    if (dataSyncState !== 'error' || !serverPersistenceEnabled) {
      return
    }
    const retryId = window.setTimeout(() => {
      void saveNow()
    }, 4000)
    return () => window.clearTimeout(retryId)
  }, [dataSyncState, serverPersistenceEnabled, saveNow])

  // The edits are on the server once the save loop has drained to 'synced'.
  useEffect(() => {
    if (dataSyncState === 'synced' && !dirtyRef.current) setUnsavedWorkspaceEdits(false)
  }, [dataSyncState])

  useEffect(() => {
    if (!timer) {
      return
    }

    const intervalId = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(intervalId)
  }, [timer])

  // The timer state most recently taken FROM the store (see the subscription
  // below), boxed so that "nothing running" (null) is a value like any other.
  const receivedTimerRef = useRef<{ timer: TimerState | null } | null>(null)

  // Persist the running timer to the browser so refresh / tab-switch keeps it.
  // The one state this tab only RECEIVED is not written back: the store already
  // holds it, and by the time this effect runs the other tab may have written
  // something newer (the next keystroke, or the timer logged and gone); writing
  // the older copy back would undo that there. The skip is for that exact value
  // and is spent by whichever run comes next, so a change made HERE in the same
  // moment (a timer stopped here above all) is always written.
  useEffect(() => {
    const received = receivedTimerRef.current
    receivedTimerRef.current = null
    if (received && received.timer === timer) return
    writeStoredTimer(timer)
  }, [timer])

  // One timer, however many tabs: when ANOTHER tab or window of this browser
  // starts, edits, logs or cancels the timer, this one follows, so a timer that
  // was already logged over there is not still running (and loggable) here.
  useEffect(
    () =>
      subscribeStoredTimer((stored) => {
        setTimer((current) => {
          // Nothing new: no change of state, so no persist run to skip.
          if (sameStoredTimer(current, stored)) return current
          receivedTimerRef.current = { timer: stored }
          return stored
        })
      }),
    [],
  )

  // The EFFECTIVE identity — who the app should behave as. Outside preview
  // it is simply the session user; while an owner previews a staff member it
  // is that staff member, downgraded to 'employee'. Derived HERE, above the
  // visibility memos, because those memos must key off the effective identity:
  // they once read the session `role`/`activeEmployeeId`, so an owner
  // previewing a bookkeeper still got the owner-wide feed on every consumer
  // (Checklists In-progress list, sidebar badge, overdue pin — the
  // featreq-9b47ab5b leak). `sessionUser` stays the real owner (account pill,
  // 2FA banner, logout), and the server independently blocks preview writes
  // via the X-Preview-Mode header.
  const previewMode = previewActive
  const previewEmployee = previewMode
    ? data.employees.find((employee) => employee.id === previewUserId)
    : null
  const effectiveUser: SessionUser =
    previewMode && previewEmployee && sessionUser
      ? {
          id: previewEmployee.id,
          name: previewEmployee.name,
          email: sessionUser.email,
          role: 'employee',
          staffRole: previewEmployee.role,
        }
      : (sessionUser as SessionUser)
  // While previewing, the whole app must behave as the previewed person:
  // their role drives the sidebar, owner-only routing, and permission-gated
  // controls; their id drives the per-user data memos below.
  const effectiveRole = effectiveUser?.role ?? 'employee'
  const ownerMode = effectiveRole === 'owner'
  const effectiveEmployeeId =
    previewMode && previewEmployee ? previewEmployee.id : activeEmployeeId

  // Quietly-skipped occurrences are dropped HERE and nowhere else.
  //
  // This is the one narrowing every "my work" surface reads (Checklists tab,
  // Board, client panels, the sidebar badge), so filtering here is what makes a
  // skipped task leave the active view for the cycle — and, because the overdue
  // bucket is computed downstream of this list, what stops a skip ever reading
  // as overdue. The OVERDUE VIEW ITSELF IS UNTOUCHED: its rules are exactly what
  // they were, it simply never sees the row.
  //
  // Crucially the row is NOT removed from `data.checklists`: that list is what
  // the owner's bulk save writes back, and dropping it there would un-skip the
  // task (or delete it) on the next autosave.
  const visibleChecklists = useMemo(
    () =>
      sortChecklists(
        checklistsVisibleTo(
          data.checklists.filter((checklist) => !isChecklistSkipped(checklist)),
          {
            viewerId: effectiveEmployeeId,
            isOwner: effectiveRole === 'owner',
          },
        ),
      ),
    [effectiveEmployeeId, data.checklists, effectiveRole],
  )

  // Every client this user may SEE. For a non-owner that is the computed
  // VISIBILITY — the Assigned Team lists an owner put them on, unioned with
  // every client they hold a task on (a live checklist, a recurring template,
  // or a template STAGE). `visibleClientIdsForUser` is the same rule the
  // server scopes the workspace with, so the two cannot drift
  // (lib/data-scope.js, docs/plans/team-visibility-split-2026-09.md).
  //
  // The union used to be spelled out here and covered only checklists, which
  // left out recurring templates and template stages: a staffer whose work on
  // a client arrived as a template stage saw that client on the server and
  // nowhere in the SPA.
  //
  // Their OWN TIME ENTRIES' clients are unioned on top, deliberately — this
  // set is WIDER than the server's. It keeps history legible: a client someone
  // has logged time against keeps its name in their reports and timesheets
  // after they come off the team and the task is gone.
  const visibleClientIds = useMemo(() => {
    if (effectiveRole === 'owner') {
      return new Set(data.clients.map((client) => client.id))
    }

    return new Set([
      ...visibleClientIdsForUser(
        {
          clients: data.clients,
          checklists: data.checklists,
          checklistTemplates: data.checklistTemplates,
        },
        effectiveEmployeeId,
      ),
      ...data.timeEntries
        .filter((entry) => entry.employeeId === effectiveEmployeeId)
        .map((entry) => entry.clientId),
    ])
  }, [
    effectiveEmployeeId,
    data.checklists,
    data.checklistTemplates,
    data.clients,
    data.timeEntries,
    effectiveRole,
  ])

  const visibleClients = useMemo(
    () => data.clients.filter((client) => visibleClientIds.has(client.id)),
    [data.clients, visibleClientIds],
  )

  const visibleEntries = useMemo(() => {
    if (effectiveRole === 'owner') {
      return data.timeEntries
    }

    return data.timeEntries.filter((entry) => entry.employeeId === effectiveEmployeeId)
  }, [effectiveEmployeeId, data.timeEntries, effectiveRole])

  const updateWorkspaceData = (updater: (current: AppData) => AppData) => {
    // Preview mode is strictly read-only: every workspace-config mutator
    // (templates, clients, plans, stages) routes through here, so a single
    // early-return neutralizes all of them at once.
    if (previewActiveRef.current) {
      return
    }
    // This mutator path is local-only — there's no companion API call to
    // persist the change. The bulk autosave is the ONLY way it reaches the
    // server, so mark the workspace dirty; it stays dirty until a PUT confirms
    // it, immune to React batching with any concurrent API-backed mutation.
    dirtyRef.current = true
    setUnsavedWorkspaceEdits(true)
    // Mark the moment of this edit so a real-time refetch (SSE) defers rather
    // than overwriting an in-flight, not-yet-saved change.
    lastWorkspaceEditRef.current = new Date().getTime()
    setData((current) => ensureRecurringChecklists(updater(current)).data)
  }

  const applyServerDataUpdate = (updater: (current: AppData) => AppData) => {
    // The change was already persisted by a dedicated endpoint, so this does
    // NOT mark the workspace dirty (no bulk PUT echo). It DOES count as recent
    // local activity, so a cross-session refetch defers rather than racing it.
    lastWorkspaceEditRef.current = new Date().getTime()
    setData(updater)
  }

  // Owner item-deletion decisions. Defined after `applyServerDataUpdate` since
  // approve merges the server-returned checklist into local state.
  const approveItemDeletion = useCallback(
    async (requestId: string, scope: 'checklist' | 'series' = 'checklist'): Promise<SeriesItemDeleteResult | void> => {
      if (previewActiveRef.current) return
      let updated: Checklist | SeriesItemDeleteResult
      try {
        updated = await approveItemDeletionRequest(requestId, scope)
      } catch (error) {
        if (isCleanRejection(error) && error instanceof ApiError) {
          // The server refused this one approval (it would finish a waiting
          // step, a step that gained an open wait since the request, a stop of the
          // series delete, or the request changed since this row was drawn). The
          // request stays; nothing failed to save. Reload the request list AND the
          // workspace, so the row and the step it points at show what the server
          // sees (Approve is no longer clickable on stale state), then rethrow:
          // the caller (the Deletion requests panel) shows the server's sentence
          // inline, the way every other clean refusal here is shown by its caller.
          try {
            await refreshItemDeletionRequests()
          } catch {
            // A failed reload must not stand in for the server's refusal below.
          }
          requestLiveRefetchRef.current?.()
          throw error
        }
        if (error instanceof ApiError && error.status === 404) {
          // The step was already deleted somewhere else and the server dropped the
          // request: nothing to approve. Reload the list (the stale row leaves) and
          // the data (the step is gone from the page); no error, nothing failed.
          await refreshItemDeletionRequests()
          requestLiveRefetchRef.current?.()
          return
        }
        throw error
      }
      if (isSeriesDeleteResult(updated)) {
        // A "This + all future" request: the owner's own series delete ran.
        applyServerDataUpdate(withSeriesDeleteResult(updated))
        await refreshItemDeletionRequests()
        return updated
      }
      const approved = updated
      applyServerDataUpdate((current) => ({
        ...current,
        checklists: current.checklists.map((checklist) =>
          checklist.id === approved.id ? approved : checklist,
        ),
      }))
      await refreshItemDeletionRequests()
    },
    [refreshItemDeletionRequests],
  )

  const rejectItemDeletion = useCallback(
    async (requestId: string) => {
      if (previewActiveRef.current) return
      await rejectItemDeletionRequest(requestId)
      await refreshItemDeletionRequests()
    },
    [refreshItemDeletionRequests],
  )

  // Structured "waiting on a person" actions. Each hits its endpoint, merges the
  // returned checklist into local state (so the step chips update), then
  // refreshes the "waiting on you" list for the Dashboard card.
  const mergeChecklist = useCallback((updated: Checklist) => {
    applyServerDataUpdate((current) => ({
      ...current,
      checklists: current.checklists.map((checklist) =>
        checklist.id === updated.id ? updated : checklist,
      ),
    }))
  }, [])

  const addWaitingOn = useCallback(
    async (
      checklistId: string,
      body: {
        itemId: string
        subItemId?: string | null
        subSubItemId?: string | null
        blockerId?: string
        blockerType?: 'employee' | 'client'
        note?: string
        waitingForChecklistId?: string | null
      },
    ) => {
      if (previewActiveRef.current) return
      const updated = await addWaitingOnRequest(checklistId, body)
      mergeChecklist(updated)
      await refreshWaitingOnMe()
    },
    [mergeChecklist, refreshWaitingOnMe],
  )

  const waitingOnDone = useCallback(
    async (checklistId: string, waitingOnId: string) => {
      if (previewActiveRef.current) return
      const updated = await waitingOnDoneRequest(checklistId, waitingOnId)
      mergeChecklist(updated)
      await refreshWaitingOnMe()
    },
    [mergeChecklist, refreshWaitingOnMe],
  )

  const waitingOnVerify = useCallback(
    async (checklistId: string, waitingOnId: string) => {
      if (previewActiveRef.current) return
      const updated = await waitingOnVerifyRequest(checklistId, waitingOnId)
      mergeChecklist(updated)
      await refreshWaitingOnMe()
    },
    [mergeChecklist, refreshWaitingOnMe],
  )

  const waitingOnSendBack = useCallback(
    async (checklistId: string, waitingOnId: string, note: string) => {
      if (previewActiveRef.current) return
      const updated = await waitingOnSendBackRequest(checklistId, waitingOnId, note)
      mergeChecklist(updated)
      // It is the blocker's move again, so it reappears in THEIR queue —
      // refreshing here is what makes that show up without a reload.
      await refreshWaitingOnMe()
    },
    [mergeChecklist, refreshWaitingOnMe],
  )

  const waitingOnQuestion = useCallback(
    async (checklistId: string, waitingOnId: string, note: string) => {
      if (previewActiveRef.current) return
      const updated = await waitingOnQuestionRequest(checklistId, waitingOnId, note)
      mergeChecklist(updated)
      // The wait has not moved — it is still theirs — but the refreshed queue
      // carries the question they just asked, so their own row shows it too.
      await refreshWaitingOnMe()
    },
    [mergeChecklist, refreshWaitingOnMe],
  )

  // Pending task-edit decisions. Approve merges the server-returned (now-edited)
  // checklist into local state; both refresh the queue afterward.
  const approvePendingTaskEdit = useCallback(
    async (editId: string) => {
      if (previewActiveRef.current) return
      const updated = await approvePendingTaskEditRequest(editId)
      applyServerDataUpdate((current) => ({
        ...current,
        checklists: current.checklists.map((checklist) =>
          checklist.id === updated.id ? updated : checklist,
        ),
      }))
      await refreshPendingTaskEdits()
    },
    [refreshPendingTaskEdits],
  )

  const rejectPendingTaskEdit = useCallback(
    async (editId: string) => {
      if (previewActiveRef.current) return
      await rejectPendingTaskEditRequest(editId)
      await refreshPendingTaskEdits()
    },
    [refreshPendingTaskEdits],
  )

  /**
   * Quiet skip. The server returns the stamped checklist; merging it is what
   * makes the task drop out of `visibleChecklists` for this cycle. Nothing else
   * happens on screen — "quiet" means no interruption beyond the dialog.
   * The skip list is refreshed too so the owner's dashboard count is live.
   */
  const skipChecklistOccurrence = useCallback(
    async (checklistId: string, input: { category: SkipReasonCategory; explanation: string }) => {
      if (previewActiveRef.current) return null
      const { checklist, nextStep } = await skipChecklistOccurrenceRequest(checklistId, input)
      // Skip a step (featreq-7e1827e0): the next step the skip opened (a new row) or stamped (already open).
      const opened = stepSkipOutcomeChecklist(nextStep)
      applyServerDataUpdate((current) => {
        const merged = current.checklists.map((entry) =>
          entry.id === checklist.id ? checklist : opened && entry.id === opened.id ? opened : entry,
        )
        return {
          ...current,
          checklists:
            opened && !merged.some((entry) => entry.id === opened.id) ? [...merged, opened] : merged,
        }
      })
      if (nextStep) setStepSkipOutcome(nextStep)
      await refreshChecklistSkips()
      return nextStep ?? null
    },
    [refreshChecklistSkips],
  )

  /**
   * Push. The server returns the checklist that carries the OPEN work forward
   * (with its NEW `dueDate` and the `cycleDueDate` stamp that keeps its place
   * in the cycle) and, on a SPLIT (featreq-fbab3370), the done-only original
   * left behind as a completed record. A plain push is just a merge — the
   * lists sort by due date, so the task simply moves. A split also has to
   * ADD the new row: its id is not yet anywhere in `current.checklists`.
   */
  const pushChecklistOccurrence = useCallback(
    async (
      checklistId: string,
      input: { category: SkipReasonCategory; explanation: string; newDueDate: string },
    ) => {
      if (previewActiveRef.current) return
      const { checklist, completed, nextStep } = await pushChecklistOccurrenceRequest(checklistId, input)
      // Push a step (featreq-78f09571): the next step the push opened (a new row) or stamped (already open).
      const opened = stepSkipOutcomeChecklist(nextStep)
      applyServerDataUpdate((current) => {
        const merged = current.checklists.map((entry) =>
          entry.id === checklist.id
            ? checklist
            : entry.id === completed?.id
              ? completed
              : opened && entry.id === opened.id
                ? opened
                : entry,
        )
        const withPushed = merged.some((entry) => entry.id === checklist.id) ? merged : [...merged, checklist]
        return {
          ...current,
          checklists:
            opened && !withPushed.some((entry) => entry.id === opened.id) ? [...withPushed, opened] : withPushed,
        }
      })
      if (nextStep) setStepSkipOutcome(nextStep)
      await refreshChecklistSkips()
    },
    [refreshChecklistSkips],
  )

  /**
   * Open next step now (featreq-8b54d117). The server answers the waiting
   * checklist (unchanged - it stays open) and the NEW next-stage checklist,
   * whose id is not yet in `current.checklists`, so it is added.
   */
  const openNextStageEarly = useCallback(async (checklistId: string) => {
    if (previewActiveRef.current) return null
    let result: Awaited<ReturnType<typeof openNextStageEarlyRequest>>
    try {
      result = await openNextStageEarlyRequest(checklistId)
    } catch (error) {
      // "Step N is already open": this tab's copy is stale (the step was opened
      // elsewhere). Pull the workspace the ordinary way so the stale stalled row
      // leaves; the caller still shows the server's sentence (featreq-9c818fca).
      if (error instanceof ApiError && error.status === 409 && error.reason === 'already_spawned') {
        requestLiveRefetchRef.current?.()
      }
      throw error
    }
    const { checklist, spawned } = result
    applyServerDataUpdate((current) => {
      const merged = current.checklists.map((entry) =>
        entry.id === checklist.id ? checklist : entry.id === spawned.id ? spawned : entry,
      )
      const spawnedIsNew = !current.checklists.some((entry) => entry.id === spawned.id)
      return { ...current, checklists: spawnedIsNew ? [...merged, spawned] : merged }
    })
    return spawned
  }, [])

  /**
   * Remove case (owner only, 2026-10-27): every live step of the case goes to
   * the recycle bin - that client's steps only (a case id can span two
   * clients). Merged like `openNextStageEarly`: the removed rows move from
   * the active list to the bin with the server's stamp, so the case leaves every
   * list without a reload and the bin's restore (the Dashboard's Undo) knows the
   * set. Resolves with the removed ids, or null in preview. A 404 means this tab
   * is out of date (already removed elsewhere): the workspace is re-read and the
   * error rethrown for the caller to word.
   */
  const removeCase = useCallback(async (caseId: string, clientId: string) => {
    if (previewActiveRef.current) return null
    let result: Awaited<ReturnType<typeof removeCaseRequest>>
    try {
      result = await removeCaseRequest(caseId, clientId)
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) requestLiveRefetchRef.current?.()
      throw error
    }
    const removedIds = new Set(result.removed)
    applyServerDataUpdate((current) => {
      const moving = current.checklists.filter((checklist) => removedIds.has(checklist.id))
      return {
        ...current,
        checklists: current.checklists.filter((checklist) => !removedIds.has(checklist.id)),
        recycledChecklists: [
          ...moving.map((checklist) => ({ ...checklist, deletedAt: result.deletedAt })),
          ...(current.recycledChecklists ?? []).filter((checklist) => !removedIds.has(checklist.id)),
        ],
      }
    })
    return { removed: result.removed, deletedAt: result.deletedAt }
  }, [])

  /** Owner: "Reviewed" — clears the skip off the dashboard, keeps the record. */
  const reviewChecklistSkip = useCallback(
    async (skipId: string) => {
      if (previewActiveRef.current) return
      await reviewChecklistSkipRequest(skipId)
      await refreshChecklistSkips()
    },
    [refreshChecklistSkips],
  )

  // Saves one new entry. TRUE once it is saved. FALSE when nothing was saved
  // and nothing is wrong with the entry: a preview, or the session had ended
  // (the app goes back to sign-in). Refusals and failures throw. The answer is
  // what lets Stop & log keep a timer whose time was not saved.
  const saveNewTimeEntry = async (entry: Omit<TimeEntry, 'id' | 'approvalStatus'>): Promise<boolean> => {
    if (previewActiveRef.current) return false
    try {
      setDataSyncState('saving')
      const newEntry = await createTimeEntry(entry)
      applyServerDataUpdate((current) => ({
        ...current,
        timeEntries: [newEntry, ...current.timeEntries],
      }))
      setSelectedClientId(newEntry.clientId)
      setDataSyncState('synced')
      return true
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return false
      }
      if (isCleanRejection(error)) {
        // The server declined this one entry (e.g. the weekly-submission gate).
        // Nothing is unsaved — keep sync healthy and let the caller show the
        // reason inline, rather than firing the "contact Alex" data-loss alarm.
        setDataSyncState('synced')
        throw error
      }

      setDataSyncState('error')
      throw error
    }
  }

  const logTime = async (entry: Omit<TimeEntry, 'id' | 'approvalStatus'>) => {
    await saveNewTimeEntry(entry)
  }

  // Split a time entry across clients. ONE atomic server call replaces the old
  // create-loop-then-delete: the slices and the removal of the source entry now
  // land together (or not at all), the server owns the allocation math, and each
  // slice keeps the block's clock-in/out.
  //
  // `clientIds` is the picked target set for a REGULAR client entry; an unsplit
  // group holding block leaves it empty and the server uses its member list.
  const splitGroupEntry = async (
    holding: TimeEntry,
    mode: GroupAllocationMode,
    customMinutes: Record<string, number>,
    clientIds: string[] = [],
  ) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const { created, deletedId } = await splitTimeEntryRequest(holding.id, {
        mode,
        customMinutes,
        clientIds,
      })
      applyServerDataUpdate((current) => ({
        ...current,
        timeEntries: [
          ...created,
          ...current.timeEntries.filter((entry) => entry.id !== deletedId),
        ],
      }))
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      if (isCleanRejection(error)) {
        // Clean server refusal (gate / lock / visibility) — not a save failure.
        setDataSyncState('synced')
        throw error
      }
      setDataSyncState('error')
      throw error
    }
  }

  // Adjust an existing split: ONE atomic server call swaps the whole group for
  // a new distribution under the same group id, so reopening a split to change
  // the amounts (or the clients) no longer means deleting the slices and
  // re-entering the time from scratch.
  const adjustSplitGroup = async (
    groupId: string,
    mode: GroupAllocationMode,
    allocations: { clientId: string; minutes: number }[],
  ) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const { created, deletedIds } = await adjustSplitGroupRequest(groupId, { mode, allocations })
      const removed = new Set(deletedIds)
      applyServerDataUpdate((current) => ({
        ...current,
        timeEntries: [
          ...created,
          // Drop by id AND by group: the group is replaced wholesale, so any
          // slice this tab hadn't seen deleted must go too.
          ...current.timeEntries.filter(
            (entry) => !removed.has(entry.id) && entry.groupId !== groupId,
          ),
        ],
      }))
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      if (isCleanRejection(error)) {
        // Clean server refusal (gate / lock / visibility) — not a save failure.
        setDataSyncState('synced')
        throw error
      }
      setDataSyncState('error')
      throw error
    }
  }

  const logStoppedTimer = async (descriptionOverride?: string): Promise<TimerStopResult> => {
    if (previewActiveRef.current || !timer) {
      return { outcome: 'not_saved' }
    }
    // Clears the timer that is being stopped HERE, and only that one: by the
    // time a slow reply returns, this tab may hold a newer timer that another
    // tab started (see `withoutStoppedTimer`).
    const stoppedStartedAt = timer.startedAt
    const clearStoppedTimer = () => setTimer((current) => withoutStoppedTimer(current, stoppedStartedAt))

    const isAdministrative = Boolean(timer.isAdministrative)
    // Use the latest edited description (the timer panel lets users keep
    // editing "what did you do?" while the timer runs). Fall back to the
    // description captured at start if the field was cleared.
    // Trimmed on the way to the entry: what gets saved is exactly what a human
    // typed, with no invented default behind it (there used to be one).
    const description = (
      descriptionOverride && descriptionOverride.trim()
        ? descriptionOverride
        : timer.description ?? ''
    ).trim()
    // Audit timestamps: the timer knows exactly when it started and stopped.
    const stoppedAtMs = new Date().getTime()
    const session = {
      startAt: new Date(timer.startedAt).toISOString(),
      endAt: new Date(stoppedAtMs).toISOString(),
    }

    // Resuming an existing pending entry: append this session to it (the
    // server recomputes the total + envelope and keeps it pending) instead of
    // creating a brand-new entry.
    if (timer.resumeEntryId) {
      const existing = data.timeEntries.find((entry) => entry.id === timer.resumeEntryId)
      if (existing) {
        const prior =
          existing.sessions && existing.sessions.length > 0
            ? existing.sessions
            : existing.startAt && existing.endAt
              ? [{ startAt: existing.startAt, endAt: existing.endAt }]
              : []
        // Another tab already stopped this resumed timer: its stretch is in
        // the entry as this tab now holds it. Nothing to send.
        if (stretchAlreadyIn(prior, session.startAt)) {
          clearStoppedTimer()
          return { outcome: 'already_logged', entry: existing }
        }
        if (!(await saveTimeEntryPatch(existing.id, { sessions: [...prior, session] }))) {
          return { outcome: 'not_saved' }
        }
        clearStoppedTimer()
        return { outcome: 'logged' }
      }
      // The entry vanished (deleted) — fall through to log a fresh one.
    }

    // Group timing: save ONE unsplit holding entry (no single client, not
    // billable) carrying the member clients. The owner splits it across them
    // for billing later, which replaces it with one billable entry per client.
    const groupClientIds = Array.isArray(timer.groupClientIds) ? timer.groupClientIds : []
    if (groupClientIds.length > 0) {
      const savedBlock = await saveNewTimeEntry({
        employeeId: timer.employeeId,
        clientId: '',
        isAdministrative: false,
        // Carried onto the holding block so the slices the split creates inherit
        // it — dividing out-of-scope work does not make it scoped.
        isAdhoc: Boolean(timer.isAdhoc),
        groupClientIds,
        // The LOCAL day the work started (matches the manual form + the user's
        // wall clock); UTC would roll an evening entry to the next day/week.
        date: localDateOnly(timer.startedAt),
        minutes: Math.max(1, Math.round((stoppedAtMs - timer.startedAt) / 60000)),
        description,
        startAt: session.startAt,
        endAt: session.endAt,
        sessions: [session],
        // Not billable until split; no single client. The typed task is
        // REQUIRED (the same rule as a single entry) and every slice the split
        // creates copies it. There is no checklist to attach across several
        // clients, so it is always a typed name (the server would refuse a
        // taskId here: a checklist belongs to one client).
        billable: false,
        taskId: null,
        taskLabel: timer.taskLabel?.trim() || undefined,
        entryMethod: 'timer',
      })
      if (!savedBlock) return { outcome: 'not_saved' }
      clearStoppedTimer()
      return { outcome: 'logged' }
    }

    const saved = await saveNewTimeEntry({
      employeeId: timer.employeeId,
      clientId: timer.clientId,
      isAdministrative,
      // Whether this was a one-off outside the client's scope — ticked on the
      // timer panel while it ran, so the answer travels with the stop.
      // Administrative time never carries it (the server agrees).
      isAdhoc: !isAdministrative && !timer.isEmployeeReview && Boolean(timer.isAdhoc),
      ...(timer.isEmployeeReview && !isAdministrative ? { category: EMPLOYEE_REVIEW } : {}),
      // Local start day (see the group path above) — never the UTC day.
      date: localDateOnly(timer.startedAt),
      // Seconds-precise (min 1 second). The server recomputes this from the
      // session span; this is just the optimistic value shown until it returns.
      minutes: Math.max(1, Math.round((stoppedAtMs - timer.startedAt) / 1000)) / 60,
      description,
      startAt: session.startAt,
      endAt: session.endAt,
      sessions: [session],
      // Administrative time is never billable; the server enforces this too.
      billable: !isAdministrative && !timer.isEmployeeReview,
      taskId: timer.isEmployeeReview ? null : timer.taskId ?? null,
      // The task box keeps what was typed verbatim so it can be edited mid-run;
      // trim it here, on the way to the entry.
      taskLabel: timer.taskId ? undefined : timer.taskLabel?.trim() || undefined,
      entryMethod: 'timer',
    })
    // Not saved (the session had ended): the timer keeps running, so signing
    // back in and pressing Stop & log again saves it.
    if (!saved) return { outcome: 'not_saved' }
    clearStoppedTimer()
    return { outcome: 'logged' }
  }

  // A TIMER IS LOGGED ONCE. When the server answers that this very timer is
  // already saved (another tab or window logged it first, or the reply to an
  // earlier Stop & log never arrived), nothing was saved again. That is not a
  // failure: show the entry the first save made, clear THAT timer here too, and
  // let the panel say what happened. Every other refusal or failure is thrown
  // on, with the timer still running.
  const stopTimer = async (descriptionOverride?: string): Promise<TimerStopResult> => {
    const stoppedStartedAt = timer?.startedAt
    try {
      return await logStoppedTimer(descriptionOverride)
    } catch (error) {
      if (!isTimerAlreadyLogged(error)) throw error
      const saved = error.timeEntry
      if (saved) {
        applyServerDataUpdate((current) => ({
          ...current,
          timeEntries: withSavedTimeEntry(current.timeEntries, saved),
        }))
      }
      if (stoppedStartedAt !== undefined) {
        setTimer((current) => withoutStoppedTimer(current, stoppedStartedAt))
      }
      return saved ? { outcome: 'already_logged', entry: saved } : { outcome: 'already_logged' }
    }
  }

  // Saves a change to one entry. TRUE once saved; FALSE when nothing was saved
  // and nothing is wrong with it (a preview, or the session had ended).
  const saveTimeEntryPatch = async (
    entryId: string,
    patch: {
      minutes?: number
      description?: string
      billable?: boolean
      clientId?: string
      isAdministrative?: boolean
      isAdhoc?: boolean
      taskId?: string | null
      date?: string
      startAt?: string
      endAt?: string
      sessions?: { startAt: string; endAt: string }[]
      employeeId?: string
    },
  ): Promise<boolean> => {
    if (previewActiveRef.current) return false
    try {
      setDataSyncState('saving')
      const updated = await updateTimeEntryRequest(entryId, patch)
      applyServerDataUpdate((current) => ({
        ...current,
        timeEntries: current.timeEntries.map((entry) =>
          entry.id === entryId ? updated : entry,
        ),
      }))
      setDataSyncState('synced')
      return true
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return false
      }
      if (isDuplicateSessionRefusal(error) || isPayrollLockRefusal(error)) {
        // The server refused a list naming one stretch twice, or a week locked
        // for payroll. Nothing is unsaved, so this is not the "your work is not
        // being saved" alarm; the person reads the sentence.
        setDataSyncState('synced')
        throw error
      }
      setDataSyncState('error')
      throw error
    }
  }

  const updateTimeEntry = async (...args: Parameters<typeof saveTimeEntryPatch>) => {
    await saveTimeEntryPatch(...args)
  }

  const deleteTimeEntry = async (entryId: string) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      await deleteTimeEntryRequest(entryId)
      applyServerDataUpdate((current) => ({
        ...current,
        timeEntries: current.timeEntries.filter((entry) => entry.id !== entryId),
      }))
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      if (isPayrollLockRefusal(error)) {
        // A week locked for payroll: a clean refusal, said in words by the page.
        setDataSyncState('synced')
        throw error
      }
      setDataSyncState('error')
      throw error
    }
  }



  // Payroll review (featreq-0b4e42a1): the server already saved the change
  // (send back, deny, Undo); this only brings this tab's copy in line, the
  // way the delete above does, without a bulk save.
  const applyPayrollEntryChange = (change: {
    updated?: TimeEntry
    removedIds?: string[]
    restored?: TimeEntry[]
    /** Approve week flipped these entries to approved. */
    approved?: { ids: string[]; by: string; at: string | null }
    /** A week was locked (approved or paid): the derived list the person's pages read. */
    lock?: PayrollWeekLock
    /** A week was reopened. */
    unlock?: { userId: string; weekStart: string }
  }) => {
    if (previewActiveRef.current) return
    const removed = new Set(change.removedIds ?? [])
    const restored = change.restored ?? []
    const restoredIds = new Set(restored.map((entry) => entry.id))
    const approvedIds = new Set(change.approved?.ids ?? [])
    applyServerDataUpdate((current) => ({
      ...current,
      timeEntries: [
        ...current.timeEntries
          .filter((entry) => !removed.has(entry.id) && !restoredIds.has(entry.id))
          .map((entry) =>
            approvedIds.has(entry.id)
              ? {
                  ...entry,
                  approvalStatus: 'approved' as const,
                  approvedBy: change.approved?.by,
                  approvedAt: change.approved?.at ?? undefined,
                }
              : change.updated && entry.id === change.updated.id
                ? change.updated
                : entry,
          ),
        ...restored,
      ],
      ...(change.lock || change.unlock
        ? {
            payrollWeekLocks: [
              ...(current.payrollWeekLocks ?? []).filter(
                (lock) =>
                  !(
                    lock.userId === (change.lock?.userId ?? change.unlock?.userId) &&
                    lock.weekStart === (change.lock?.weekStart ?? change.unlock?.weekStart)
                  ),
              ),
              ...(change.lock ? [change.lock] : []),
            ],
          }
        : {}),
    }))
  }


  /**
   * Move scope tags the INVOICE save has already written (featreq-8cec48db).
   *
   * There is no request here on purpose. `PATCH /api/invoices/:id` writes the
   * lines and these two flags in ONE transaction, so the server is already
   * right by the time this runs; a second call would be a way for the two to
   * disagree. Built on `applyServerDataUpdate` for the same reason the approval
   * batch is: the change is persisted, so the workspace must NOT be marked
   * dirty and no bulk PUT may echo it back.
   */
  const applyScopeTagsLocally = (tags: Array<{ entryId: string; tag: ScopeTag }>) => {
    if (previewActiveRef.current || tags.length === 0) return
    const byId = new Map(tags.map((tag) => [tag.entryId, tag.tag]))
    applyServerDataUpdate((current) => ({
      ...current,
      timeEntries: current.timeEntries.map((entry) => {
        const tag = byId.get(entry.id)
        return tag ? { ...entry, ...entryFlagsForScopeTag(tag) } : entry
      }),
    }))
  }

  const lockTimesheet = async (userId: string, period: string) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const result = await lockTimesheetRequest(userId, period)
      const stamp = new Date().toISOString()
      applyServerDataUpdate((current) => {
        const withoutDup = (current.timesheetLocks ?? []).filter(
          (lock) => !(lock.userId === userId && lock.period === period),
        )
        const lock = result.lock ?? {
          id: `lock-${userId}-${period}`,
          userId,
          period,
          lockedBy: sessionUser?.id ?? '',
          lockedAt: stamp,
        }
        return {
          ...current,
          timesheetLocks: [...withoutDup, lock],
          // Locking auto-approves that user's pending entries for the period.
          timeEntries: current.timeEntries.map((entry) =>
            entry.employeeId === userId &&
            entry.approvalStatus === 'pending' &&
            entry.date.slice(0, 7) === period
              ? {
                  ...entry,
                  approvalStatus: 'approved' as const,
                  approvedBy: sessionUser?.id,
                  approvedAt: stamp,
                }
              : entry,
          ),
        }
      })
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
      throw error
    }
  }

  const unlockTimesheet = async (userId: string, period: string) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      await unlockTimesheetRequest(userId, period)
      applyServerDataUpdate((current) => ({
        ...current,
        timesheetLocks: (current.timesheetLocks ?? []).filter(
          (lock) => !(lock.userId === userId && lock.period === period),
        ),
      }))
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
      throw error
    }
  }

  /**
   * Submit the caller's own Sun-Sat week for owner review. The server keys
   * off `session.user.id`, so this handler only needs the week-start
   * date. The returned submission row is either upserted into
   * `data.weeklySubmissions` (re-submit on the same week reuses the row id)
   * or appended for a brand-new week.
   */
  const submitWeeklyTimesheet = async (weekStart: string) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const submission = await submitWeeklyTimesheetRequest(weekStart)
      applyServerDataUpdate((current) => {
        const list = current.weeklySubmissions ?? []
        const existsAt = list.findIndex((entry) => entry.id === submission.id)
        const next =
          existsAt >= 0
            ? list.map((entry, index) => (index === existsAt ? submission : entry))
            : [submission, ...list]
        return { ...current, weeklySubmissions: next }
      })
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
      throw error
    }
  }



  /**
   * Owner rejects a weekly submission with a note. The submission row
   * stays in `data.weeklySubmissions` with status='rejected' (so the
   * submitter sees the rationale on their time page) — no time-entry
   * mutations on this path, since the bookkeeper still owns those rows
   * and may edit / resubmit.
   */
  /**
   * Owner-only: add a reimbursement to a client. Pushes the new record
   * onto `data.reimbursements` so the InvoicesPage + ClientDetailPage
   * pick it up without a refetch.
   */
  const addReimbursement = async (input: {
    clientId: string
    date: string
    description: string
    amount: number
  }) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const created = await addReimbursementRequest(input)
      applyServerDataUpdate((current) => ({
        ...current,
        reimbursements: [created, ...(current.reimbursements ?? [])],
      }))
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
      throw error
    }
  }

  /** Owner-only: patch a reimbursement (date / description / amount). */
  const updateReimbursement = async (
    id: string,
    patch: { date?: string; description?: string; amount?: number },
  ) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const updated = await updateReimbursementRequest(id, patch)
      applyServerDataUpdate((current) => ({
        ...current,
        reimbursements: (current.reimbursements ?? []).map((entry) =>
          entry.id === id ? updated : entry,
        ),
      }))
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
      throw error
    }
  }

  /**
   * Owner-only: add a recurring reimbursement to a client. Same local
   * mirror pattern as the one-off — push onto `data.recurringReimbursements`
   * so getInvoice picks it up everywhere without a refetch.
   */
  const addRecurringReimbursement = async (input: {
    clientId: string
    description: string
    amount: number
    frequency: 'monthly' | 'quarterly' | 'annually'
    startDate: string
  } & RecurringReimbursementCoverageInput) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const created = await addRecurringReimbursementRequest(input)
      applyServerDataUpdate((current) => ({
        ...current,
        recurringReimbursements: [created, ...(current.recurringReimbursements ?? [])],
      }))
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
      throw error
    }
  }

  /** Owner-only: patch a recurring reimbursement. */
  const updateRecurringReimbursement = async (
    id: string,
    patch: {
      description?: string
      amount?: number
      frequency?: 'monthly' | 'quarterly' | 'annually'
      startDate?: string
    } & RecurringReimbursementCoverageInput,
  ) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const updated = await updateRecurringReimbursementRequest(id, patch)
      applyServerDataUpdate((current) => ({
        ...current,
        recurringReimbursements: (current.recurringReimbursements ?? []).map((entry) =>
          entry.id === id ? updated : entry,
        ),
      }))
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
      throw error
    }
  }

  /** Owner-only: stop a recurring reimbursement by removing it. */
  const deleteRecurringReimbursement = async (id: string) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      await deleteRecurringReimbursementRequest(id)
      applyServerDataUpdate((current) => ({
        ...current,
        recurringReimbursements: (current.recurringReimbursements ?? []).filter(
          (entry) => entry.id !== id,
        ),
      }))
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
      throw error
    }
  }

  /** Owner-only: remove a reimbursement. */
  const deleteReimbursement = async (id: string) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      await deleteReimbursementRequest(id)
      applyServerDataUpdate((current) => ({
        ...current,
        reimbursements: (current.reimbursements ?? []).filter((entry) => entry.id !== id),
      }))
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
      throw error
    }
  }


  const toggleChecklistItem = async (checklistId: string, itemId: string) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const { checklist: updatedChecklist, stageAdvanceFailed } = await toggleChecklistItemRequest(
        checklistId,
        itemId,
      )
      applyServerDataUpdate((current) => ({
        ...current,
        checklists: current.checklists.map((checklist) =>
          checklist.id === checklistId ? updatedChecklist : checklist,
        ),
      }))
      setDataSyncState('synced')
      // The tick saved; only the next stage of its case is missing. Keep the
      // tick and say so - a second tick retries the advance.
      if (stageAdvanceFailed) window.alert(stageAdvanceFailedNotice(stageAdvanceFailed))
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      if (isCleanRejection(error) && error instanceof ApiError) {
        // The checkbox is disabled while a step is waiting, so this is only
        // reachable from a stale render (a wait saved elsewhere since this
        // tab last synced). Nothing failed to save — say why and stop, same
        // as isCleanRejection elsewhere in this file.
        setDataSyncState('synced')
        window.alert(error.message)
        // A 409 means the tab is behind the server (the wait it was just told
        // about is not on screen), so pull the fresh workspace now.
        if (error.status === 409) requestLiveRefetchRef.current?.()
        return
      }

      setDataSyncState('error')
    }
  }

  // Sub-item mutations on live checklists go through dedicated endpoints
  // (consistent with the other live-checklist item endpoints) and merge the
  // server-confirmed checklist back in. Each early-returns in preview mode.
  const toggleSubItem = async (checklistId: string, itemId: string, subItemId: string) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const { checklist: updatedChecklist, stageAdvanceFailed } = await toggleChecklistItemRequest(
        checklistId,
        itemId,
        subItemId,
      )
      applyServerDataUpdate((current) => ({
        ...current,
        checklists: current.checklists.map((checklist) =>
          checklist.id === checklistId ? updatedChecklist : checklist,
        ),
      }))
      setDataSyncState('synced')
      if (stageAdvanceFailed) window.alert(stageAdvanceFailedNotice(stageAdvanceFailed))
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      if (isCleanRejection(error) && error instanceof ApiError) {
        // See toggleChecklistItem above — the box is disabled ahead of this,
        // so a 409 here means the render was stale, not that the save failed.
        setDataSyncState('synced')
        window.alert(error.message)
        if (error.status === 409) requestLiveRefetchRef.current?.()
        return
      }
      setDataSyncState('error')
    }
  }

  const addSubItem = async (checklistId: string, itemId: string, title: string) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const updatedChecklist = await addChecklistSubItemRequest(checklistId, itemId, title)
      applyServerDataUpdate((current) => ({
        ...current,
        checklists: current.checklists.map((checklist) =>
          checklist.id === checklistId ? updatedChecklist : checklist,
        ),
      }))
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
    }
  }

  const removeSubItem = async (checklistId: string, itemId: string, subItemId: string) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const result = await removeChecklistSubItemRequest(checklistId, itemId, subItemId)
      if (isItemDeletionFiled(result)) {
        await refreshItemDeletionRequests()
      } else {
        applyServerDataUpdate((current) => ({
          ...current,
          checklists: current.checklists.map((checklist) =>
            checklist.id === checklistId ? result : checklist,
          ),
        }))
      }
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      if (isCleanRejection(error) && error instanceof ApiError) {
        // A refused delete (an open wait on the sub-step, or a waiting parent it
        // would finish): the button is disabled ahead of this, so a 409 means the
        // render was stale. Say why, and refetch.
        setDataSyncState('synced')
        window.alert(error.message)
        if (error.status === 409) requestLiveRefetchRef.current?.()
        return
      }
      setDataSyncState('error')
    }
  }

  // Sub-sub-item mutations on live checklists — the deepest level. Same dedicated
  // endpoints / server-confirmed merge as sub-items, just one level deeper.
  // Each early-returns in preview mode.
  const toggleSubSubItem = async (
    checklistId: string,
    itemId: string,
    subItemId: string,
    subSubItemId: string,
  ) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const { checklist: updatedChecklist, stageAdvanceFailed } = await toggleChecklistItemRequest(
        checklistId,
        itemId,
        subItemId,
        subSubItemId,
      )
      applyServerDataUpdate((current) => ({
        ...current,
        checklists: current.checklists.map((checklist) =>
          checklist.id === checklistId ? updatedChecklist : checklist,
        ),
      }))
      setDataSyncState('synced')
      if (stageAdvanceFailed) window.alert(stageAdvanceFailedNotice(stageAdvanceFailed))
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      if (isCleanRejection(error) && error instanceof ApiError) {
        // See toggleChecklistItem above — the box is disabled ahead of this,
        // so a 409 here means the render was stale, not that the save failed.
        setDataSyncState('synced')
        window.alert(error.message)
        if (error.status === 409) requestLiveRefetchRef.current?.()
        return
      }
      setDataSyncState('error')
    }
  }

  const addSubSubItem = async (
    checklistId: string,
    itemId: string,
    subItemId: string,
    title: string,
  ) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const updatedChecklist = await addChecklistSubSubItemRequest(
        checklistId,
        itemId,
        subItemId,
        title,
      )
      applyServerDataUpdate((current) => ({
        ...current,
        checklists: current.checklists.map((checklist) =>
          checklist.id === checklistId ? updatedChecklist : checklist,
        ),
      }))
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
    }
  }

  const removeSubSubItem = async (
    checklistId: string,
    itemId: string,
    subItemId: string,
    subSubItemId: string,
  ) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const result = await removeChecklistSubSubItemRequest(
        checklistId,
        itemId,
        subItemId,
        subSubItemId,
      )
      if (isItemDeletionFiled(result)) {
        await refreshItemDeletionRequests()
      } else {
        applyServerDataUpdate((current) => ({
          ...current,
          checklists: current.checklists.map((checklist) =>
            checklist.id === checklistId ? result : checklist,
          ),
        }))
      }
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      if (isCleanRejection(error) && error instanceof ApiError) {
        // See removeSubItem above.
        setDataSyncState('synced')
        window.alert(error.message)
        if (error.status === 409) requestLiveRefetchRef.current?.()
        return
      }
      setDataSyncState('error')
    }
  }

  const setChecklistViewers = async (
    checklistId: string,
    viewerIds: string[],
    editorIds: string[],
  ) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const updated = await setChecklistViewersRequest(checklistId, viewerIds, editorIds)
      applyServerDataUpdate((current) => ({
        ...current,
        checklists: current.checklists.map((checklist) =>
          checklist.id === checklistId ? { ...checklist, ...updated } : checklist,
        ),
      }))
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }

      setDataSyncState('error')
    }
  }

  const setTemplateViewers = async (
    templateId: string,
    viewerIds: string[],
    editorIds: string[],
  ) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const updated = await setTemplateViewersRequest(templateId, viewerIds, editorIds)
      applyServerDataUpdate((current) => ({
        ...current,
        checklistTemplates: current.checklistTemplates.map((template) =>
          template.id === templateId ? { ...template, ...updated } : template,
        ),
      }))
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }

      setDataSyncState('error')
    }
  }

  const addChecklistTemplate = (template: Omit<ChecklistTemplate, 'id'>) => {
    const id = makeId('template')
    // Stamped here, not left for the server: this recipe is materialized by
    // the BROWSER's copy of the materializer the moment it lands in local
    // state, and the autosave then makes whatever it spawned real. Without
    // a stamp the browser has no floor, spawns the back history, and the
    // server sees the instances as already existing
    // (lib/checklist-start-floor.js). A caller that supplies its own stamp
    // — the plan-checklist clone, which dates the copy deliberately — keeps
    // it.
    const added: ChecklistTemplate = { createdAt: new Date().toISOString(), ...template, id }
    // `saved` settles when a save carrying this recipe lands: "Start the first
    // one now" needs the server to know the recipe before it can start it.
    // Preview is read-only (null: nothing to wait for or report); an offline
    // tab never saves (false).
    const saved = previewActiveRef.current
      ? null
      : !serverPersistenceEnabled
        ? Promise.resolve(false)
        : new Promise<boolean>((settle) => {
            saveWaitersRef.current = [
              ...saveWaitersRef.current,
              {
                covers: (savedData) =>
                  savedData.checklistTemplates.some((candidate) => candidate.id === id),
                settle,
              },
            ]
          })
    updateWorkspaceData((current) => ({
      ...current,
      checklistTemplates: [...current.checklistTemplates, added],
    }))
    return { id, createdAt: added.createdAt, saved }
  }

  const updateChecklistTemplate = (
    templateId: string,
    updater: (template: ChecklistTemplate) => ChecklistTemplate,
    openReview = false,
  ) => {
    if (!ownerMode || previewActiveRef.current || !sessionUser) return
    const current = dataRef.current
    const existing = setupDraftsRef.current.find(d => d.original.id === templateId && d.ownerId === sessionUser.id)
    const original = existing?.original ?? current.checklistTemplates.find(t => t.id === templateId)
    if (!original) return
    const previous = existing?.proposed ?? original
    const edited = updater(previous)
    // A stage sharing the setup's default assignee follows a change to Who does this.
    // Explicit stage assignments remain under the owner's separate stage controls.
    const proposed = previous.assigneeId === edited.assigneeId ? edited : { ...edited, stages: edited.stages.map(stage =>
      stage.assigneeId === previous.assigneeId ? {...stage,assigneeId:edited.assigneeId} : stage) }
    if (setupSignature(original) === setupSignature(proposed)) {
      if (existing) dropSetupDraft(templateId)
      return
    }
    const today = setupReviewToday()
    if (!original.isStandard && (existing || openSetupTasks(current,original).length || nextSetupOpening(current,original,today) || revisedOpening(current,proposed,today))) {
      const draft = { original, proposed, ownerId: sessionUser.id }
      replaceSetupDrafts([...setupDraftsRef.current.filter(d => d.original.id !== templateId && d.ownerId === sessionUser.id), draft])
      if (openReview || original.active !== proposed.active) setReviewSetupId(templateId)
      return
    }
    updateWorkspaceData(current => ({ ...current, checklistTemplates: current.checklistTemplates.map(t => t.id === templateId ? updater(t) : t) }))
  }

  const deleteChecklistTemplate = (templateId: string) => {
    updateWorkspaceData((current) => ({
      ...current,
      checklistTemplates: current.checklistTemplates.filter(
        (template) => template.id !== templateId,
      ),
    }))
  }

  // Edit an ACTIVE (materialized) checklist's own fields — title, concrete due
  // date, assignee. Item-level edits keep their dedicated endpoints; these
  // checklist-level fields ride the bulk autosave like other workspace edits.
  // Edit a task's DETAILS (title / due date / assignee) through the dedicated
  // endpoint so task-edit approval routing applies. Owner + the task's creator
  // apply directly (the server returns the updated checklist, merged here);
  // every other authorized editor's change is ROUTED — the server returns a
  // pending edit, which we surface to the caller (and refresh the queue). The
  // result tells the UI whether to show a "sent for approval" note.
  const updateChecklistMeta = async (
    checklistId: string,
    patch: {
      title?: string
      dueDate?: string
      assigneeId?: string
      categoryId?: string | null
      coveredDates?: { start: string; end: string } | null
    },
  ): Promise<{ pending: PendingTaskEdit } | { checklist: Checklist } | null> => {
    if (previewActiveRef.current) return null
    try {
      setDataSyncState('saving')
      const result = await updateChecklistMetaRequest(checklistId, patch)
      if ('checklist' in result) {
        const updated = result.checklist
        // Covered dates belong to the whole case, so the other steps of it
        // changed too: the server names them by id with their new label.
        const caseLabels = new Map((result.caseLabels ?? []).map((entry) => [entry.id, entry]))
        applyServerDataUpdate((current) => ({
          ...current,
          checklists: current.checklists.map((checklist) => {
            if (checklist.id === checklistId) return updated
            const relabeled = caseLabels.get(checklist.id)
            if (!relabeled) return checklist
            const next = { ...checklist, periodLabel: relabeled.periodLabel }
            if (relabeled.periodLabelManual) next.periodLabelManual = true
            else delete next.periodLabelManual
            return next
          }),
        }))
        setDataSyncState('synced')
        return { checklist: updated }
      }
      // Routed for approval — nothing changed on the task; refresh the queue.
      await refreshPendingTaskEdits()
      setDataSyncState('synced')
      return { pending: result.pending }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return null
      }
      setDataSyncState('error')
      return null
    }
  }

  // Phase 3: stage-aware mutators. Each mutator targets a specific stage by id;
  // the legacy single-list handlers are gone. Forward-only: items can move
  // across stages via remove/add, but there's no send-back chain.
  const mutateStage = (
    templateId: string,
    stageId: string,
    updater: (stage: ChecklistTemplate['stages'][number]) => ChecklistTemplate['stages'][number],
  ) => {
    updateChecklistTemplate(templateId, (template) => ({
      ...template,
      stages: (template.stages ?? []).map((stage) => (stage.id === stageId ? updater(stage) : stage)),
    }))
  }

  const addChecklistTemplateItem = (templateId: string, stageId: string) => {
    mutateStage(templateId, stageId, (stage) => ({
      ...stage,
      items: [...stage.items, { id: makeId('template-item'), label: 'New checklist item' }],
    }))
  }

  // Add an item to a recurring checklist's TEMPLATE (the "series") so every
  // future instance includes it — targeting the stage this instance belongs to
  // for a multi-stage case, else the single stage. Used when someone adds a task
  // to a live recurring instance and chooses "this + all future". Adding to the
  // current instance is separate (onBulkAddItems); this only affects the series.
  // Goes through a dedicated append endpoint (NOT the owner-only bulk save), so
  // a bookkeeper assigned to the client can do it too.
  const addSeriesChecklistItem = async (checklist: Checklist, label: string) => {
    if (previewActiveRef.current) return
    const trimmed = label.trim()
    if (!trimmed || !checklist.templateId) return
    const template = data.checklistTemplates.find((item) => item.id === checklist.templateId)
    const stages = template?.stages ?? []
    if (stages.length === 0) return
    const targetStageId =
      checklist.stageId && stages.some((stage) => stage.id === checklist.stageId)
        ? checklist.stageId
        : stages[0].id
    try {
      setDataSyncState('saving')
      const result = await appendTemplateStageItemsRequest(
        checklist.templateId,
        targetStageId,
        [trimmed],
      )
      applyServerDataUpdate((current) => ({
        ...current,
        checklistTemplates: current.checklistTemplates.map((item) =>
          item.id !== checklist.templateId
            ? item
            : {
                ...item,
                stages: (item.stages ?? []).map((stage) =>
                  stage.id === targetStageId
                    ? { ...stage, items: [...stage.items, ...result.items] }
                    : stage,
                ),
              },
        ),
      }))
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
    }
  }

  const updateChecklistTemplateItem = (
    templateId: string,
    stageId: string,
    itemId: string,
    label: string,
  ) => {
    mutateStage(templateId, stageId, (stage) => ({
      ...stage,
      items: stage.items.map((item) => (item.id === itemId ? { ...item, label } : item)),
    }))
  }

  const removeChecklistTemplateItem = (templateId: string, stageId: string, itemId: string) => {
    mutateStage(templateId, stageId, (stage) => ({
      ...stage,
      items: stage.items.filter((item) => item.id !== itemId),
    }))
  }

  // Template-item sub-items. Edited through the template-save path (like every
  // other template-item edit), so they go via mutateStage / updateWorkspaceData
  // — which already early-returns in preview mode.
  const addChecklistTemplateSubItem = (
    templateId: string,
    stageId: string,
    itemId: string,
    title: string,
  ) => {
    const trimmed = title.trim()
    if (!trimmed) return
    mutateStage(templateId, stageId, (stage) => ({
      ...stage,
      items: stage.items.map((item) =>
        item.id === itemId
          ? {
              ...item,
              subItems: [
                ...(item.subItems ?? []),
                { id: makeId('subitem'), title: trimmed },
              ],
            }
          : item,
      ),
    }))
  }

  const updateChecklistTemplateSubItem = (
    templateId: string,
    stageId: string,
    itemId: string,
    subItemId: string,
    title: string,
  ) => {
    mutateStage(templateId, stageId, (stage) => ({
      ...stage,
      items: stage.items.map((item) =>
        item.id === itemId
          ? {
              ...item,
              subItems: (item.subItems ?? []).map((sub) =>
                sub.id === subItemId ? { ...sub, title } : sub,
              ),
            }
          : item,
      ),
    }))
  }

  const removeChecklistTemplateSubItem = (
    templateId: string,
    stageId: string,
    itemId: string,
    subItemId: string,
  ) => {
    mutateStage(templateId, stageId, (stage) => ({
      ...stage,
      items: stage.items.map((item) =>
        item.id === itemId
          ? {
              ...item,
              subItems: (item.subItems ?? []).filter((sub) => sub.id !== subItemId),
            }
          : item,
      ),
    }))
  }

  // Template sub-sub-items — the deepest template level. Edited through the
  // same template-save path as every other template-item edit (mutateStage),
  // which already early-returns in preview mode.
  const addChecklistTemplateSubSubItem = (
    templateId: string,
    stageId: string,
    itemId: string,
    subItemId: string,
    title: string,
  ) => {
    const trimmed = title.trim()
    if (!trimmed) return
    mutateStage(templateId, stageId, (stage) => ({
      ...stage,
      items: stage.items.map((item) =>
        item.id === itemId
          ? {
              ...item,
              subItems: (item.subItems ?? []).map((sub) =>
                sub.id === subItemId
                  ? {
                      ...sub,
                      subItems: [
                        ...(sub.subItems ?? []),
                        { id: makeId('subsubitem'), title: trimmed },
                      ],
                    }
                  : sub,
              ),
            }
          : item,
      ),
    }))
  }

  const updateChecklistTemplateSubSubItem = (
    templateId: string,
    stageId: string,
    itemId: string,
    subItemId: string,
    subSubItemId: string,
    title: string,
  ) => {
    mutateStage(templateId, stageId, (stage) => ({
      ...stage,
      items: stage.items.map((item) =>
        item.id === itemId
          ? {
              ...item,
              subItems: (item.subItems ?? []).map((sub) =>
                sub.id === subItemId
                  ? {
                      ...sub,
                      subItems: (sub.subItems ?? []).map((subSub) =>
                        subSub.id === subSubItemId ? { ...subSub, title } : subSub,
                      ),
                    }
                  : sub,
              ),
            }
          : item,
      ),
    }))
  }

  const removeChecklistTemplateSubSubItem = (
    templateId: string,
    stageId: string,
    itemId: string,
    subItemId: string,
    subSubItemId: string,
  ) => {
    mutateStage(templateId, stageId, (stage) => ({
      ...stage,
      items: stage.items.map((item) =>
        item.id === itemId
          ? {
              ...item,
              subItems: (item.subItems ?? []).map((sub) =>
                sub.id === subItemId
                  ? {
                      ...sub,
                      subItems: (sub.subItems ?? []).filter(
                        (subSub) => subSub.id !== subSubItemId,
                      ),
                    }
                  : sub,
              ),
            }
          : item,
      ),
    }))
  }

  const setChecklistTemplateItemDueDate = (
    templateId: string,
    stageId: string,
    itemId: string,
    dueDate: string,
  ) => {
    mutateStage(templateId, stageId, (stage) => ({
      ...stage,
      items: stage.items.map((item) => {
        if (item.id !== itemId) return item
        const next = { ...item }
        if (!dueDate) delete next.dueDate
        else next.dueDate = dueDate
        return next
      }),
    }))
  }

  const setChecklistTemplateItemAssignee = (
    templateId: string,
    stageId: string,
    itemId: string,
    assigneeId: string,
  ) => {
    mutateStage(templateId, stageId, (stage) => ({
      ...stage,
      items: stage.items.map((item) => {
        if (item.id !== itemId) return item
        const next = { ...item }
        if (!assigneeId) delete next.assigneeId
        else next.assigneeId = assigneeId
        return next
      }),
    }))
  }

  const reorderChecklistTemplateItems = (
    templateId: string,
    stageId: string,
    orderedIds: string[],
  ) => {
    mutateStage(templateId, stageId, (stage) => {
      const byId = new Map(stage.items.map((item) => [item.id, item]))
      const next = orderedIds
        .map((id) => byId.get(id))
        .filter((item): item is (typeof stage.items)[number] => Boolean(item))
      const seen = new Set(orderedIds)
      const tail = stage.items.filter((item) => !seen.has(item.id))
      return { ...stage, items: [...next, ...tail] }
    })
  }

  const bulkAddChecklistTemplateItems = (
    templateId: string,
    stageId: string,
    labels: string[],
  ) => {
    if (labels.length === 0) return
    mutateStage(templateId, stageId, (stage) => ({
      ...stage,
      items: [
        ...stage.items,
        ...labels.map((label) => ({ id: makeId('template-item'), label })),
      ],
    }))
  }

  const addTemplateStage = (templateId: string) => {
    updateChecklistTemplate(templateId, (template) => {
      const existing = template.stages ?? []
      const defaultAssignee = existing[existing.length - 1]?.assigneeId || template.assigneeId
      return {
        ...template,
        stages: [
          ...existing,
          {
            id: makeId('stage'),
            name: `Stage ${existing.length + 1}`,
            assigneeId: defaultAssignee,
            offsetDays: 0,
            viewerIds: [],
            editorIds: [],
            items: [],
          },
        ],
      }
    })
  }

  const removeTemplateStage = (templateId: string, stageId: string) => {
    updateChecklistTemplate(templateId, (template) => ({
      ...template,
      stages: (template.stages ?? []).filter((stage) => stage.id !== stageId),
    }))
  }

  const patchTemplateStage = (
    templateId: string,
    stageId: string,
    patch: Partial<ChecklistTemplate['stages'][number]>,
  ) => {
    mutateStage(templateId, stageId, (stage) => ({ ...stage, ...patch }))
  }

  const reorderTemplateStages = (templateId: string, orderedStageIds: string[]) => {
    updateChecklistTemplate(templateId, (template) => {
      const byId = new Map((template.stages ?? []).map((stage) => [stage.id, stage]))
      const reordered = orderedStageIds
        .map((id) => byId.get(id))
        .filter((stage): stage is ChecklistTemplate['stages'][number] => Boolean(stage))
      const seen = new Set(orderedStageIds)
      const tail = (template.stages ?? []).filter((stage) => !seen.has(stage.id))
      return { ...template, stages: [...reordered, ...tail] }
    })
  }

  const reorderChecklistItems = async (checklistId: string, orderedIds: string[]) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const updated = await reorderChecklistItemsRequest(checklistId, orderedIds)
      applyServerDataUpdate((current) => ({
        ...current,
        checklists: current.checklists.map((checklist) =>
          checklist.id === checklistId ? updated : checklist,
        ),
      }))
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
    }
  }

  const reorderChecklistSubItems = async (
    checklistId: string,
    itemId: string,
    orderedIds: string[],
  ) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const updated = await reorderChecklistSubItemsRequest(checklistId, itemId, orderedIds)
      applyServerDataUpdate((current) => ({
        ...current,
        checklists: current.checklists.map((checklist) =>
          checklist.id === checklistId ? updated : checklist,
        ),
      }))
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
    }
  }

  const bulkAddChecklistItems = async (checklistId: string, labels: string[]) => {
    if (previewActiveRef.current || labels.length === 0) return
    try {
      setDataSyncState('saving')
      const result = await appendChecklistItemsRequest(checklistId, labels)
      if (isTaskEditPending(result)) {
        // Non-creator: the added step(s) were routed for approval, not applied.
        await refreshPendingTaskEdits()
      } else {
        applyServerDataUpdate((current) => ({
          ...current,
          checklists: current.checklists.map((checklist) =>
            checklist.id === checklistId ? result : checklist,
          ),
        }))
      }
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
    }
  }

  const createChecklist = async (payload: {
    title: string
    clientId: string
    assigneeId: string
    dueDate: string
    categoryId?: string | null
    /** Items may carry a nested `subItems` tree built in the outliner. */
    items: Array<Pick<ChecklistTemplateItem, 'label' | 'subItems'>>
  }) => {
    if (previewActiveRef.current) return null
    try {
      setDataSyncState('saving')
      const created = await createChecklistRequest(payload)
      applyServerDataUpdate((current) => ({
        ...current,
        checklists: [...current.checklists, created],
      }))
      setDataSyncState('synced')
      return created
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return null
      }
      setDataSyncState('error')
      throw error
    }
  }

  const updateChecklistItem = async (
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
  ) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const result = await updateChecklistItemRequest(checklistId, itemId, patch)
      if (isTaskEditPending(result)) {
        // Non-creator structural step edit → routed for approval, not applied.
        // (Any waiting-only fields the server applied are picked up on refresh.)
        await refreshPendingTaskEdits()
      } else {
        applyServerDataUpdate((current) => ({
          ...current,
          checklists: current.checklists.map((checklist) =>
            checklist.id === checklistId ? result : checklist,
          ),
        }))
      }
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
    }
  }

  // Update a sub-item's "waiting on" flag + note on a live checklist (the only
  // editable sub-item fields). Dedicated endpoint + server-confirmed merge.
  const updateSubItemWaiting = async (
    checklistId: string,
    itemId: string,
    subItemId: string,
    patch: { waiting?: boolean; waitingOn?: string | null; waitingForChecklistId?: string | null },
  ) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const updated = await updateChecklistSubItemRequest(checklistId, itemId, subItemId, patch)
      applyServerDataUpdate((current) => ({
        ...current,
        checklists: current.checklists.map((checklist) =>
          checklist.id === checklistId ? updated : checklist,
        ),
      }))
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
    }
  }

  const deleteChecklistItem = async (checklistId: string, itemId: string): Promise<'filed' | void> => {
    if (previewActiveRef.current) return
    let filed = false
    try {
      setDataSyncState('saving')
      const result = await deleteChecklistItemRequest(checklistId, itemId)
      if (isItemDeletionFiled(result)) {
        // Non-owner: a deletion REQUEST was filed; nothing removed. Reflect the
        // new pending state so the badge shows + the delete control disables.
        await refreshItemDeletionRequests()
        filed = true
      } else {
        applyServerDataUpdate((current) => ({
          ...current,
          checklists: current.checklists.map((checklist) =>
            checklist.id === checklistId ? result : checklist,
          ),
        }))
      }
      setDataSyncState('synced')
      return filed ? 'filed' : undefined
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      if (error instanceof ApiError && error.status === 409) {
        // A refusal, not a failure: the step now carries an open wait (added from
        // another tab), and nothing was written. The Delete button is disabled
        // ahead of this, so the render was stale: refetch, and let the card show
        // the server's own sentence.
        setDataSyncState('synced')
        requestLiveRefetchRef.current?.()
        throw error
      }
      setDataSyncState('error')
    }
  }

  // "This and every future one" delete. The owner's: the server removes the step
  // here, the recurring template's step and the later open copies in one
  // transaction. Merge ALL of that into local state through the server-update
  // path (not the dirty-marking one): a stale template left in memory would be
  // written straight back by the next autosave and the step would reappear.
  // A team member's only files a deletion request (nothing is removed yet).
  const deleteChecklistItemFromSeries = async (
    checklistId: string,
    itemId: string,
  ): Promise<SeriesItemDeleteResponse | null> => {
    if (previewActiveRef.current) return null
    try {
      setDataSyncState('saving')
      const result = await deleteChecklistItemFromSeriesRequest(checklistId, itemId)
      if (isItemDeletionFiled(result)) {
        await refreshItemDeletionRequests()
      } else {
        applyServerDataUpdate(withSeriesDeleteResult(result))
      }
      setDataSyncState('synced')
      return result
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return null
      }
      if (isCleanRejection(error) || (error instanceof ApiError && error.status === 404)) {
        // A refusal, not a failure: nothing was written (a 404 is the step
        // already gone, e.g. a second click on the same button), so the tab is
        // still in sync. On a 400 / 409 the caller shows the server's sentence
        // and keeps its prompt open.
        setDataSyncState('synced')
        // A 404 means the row the server says is gone is still on this screen:
        // the refetch removes it, and the prompt closes with its step.
        if (error instanceof ApiError && error.status === 404) requestLiveRefetchRef.current?.()
        throw error
      }
      setDataSyncState('error')
      return null
    }
  }

  /**
   * Delete a checklist. The server branches on the caller's REAL role:
   *  - Owner → soft-delete: the row gets `deleted_at` and `read()` sorts it
   *    into `recycledChecklists`. The response is `{ ok, removed }` and we
   *    mirror it locally by moving the checklist to the bin.
   *  - Authorized staff → deletion REQUEST: the checklist stays active and the
   *    response is the updated Checklist (now carrying `deletionRequestedBy/At`).
   *    We update it in place — it does NOT move to the bin.
   * We branch on the response SHAPE (not local role) so preview mode and the
   * server stay in lock-step. Time entries referencing items via `taskId` are
   * preserved server-side. 401s flip to offline.
   */
  const deleteChecklist = async (checklistId: string) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const result = await deleteChecklistRequest(checklistId)
      if ('ok' in result && result.ok) {
        // Owner soft-delete → move to bin.
        const deletedAt = new Date().toISOString()
        applyServerDataUpdate((current) => {
          const target = current.checklists.find((checklist) => checklist.id === checklistId)
          if (!target) return current
          return {
            ...current,
            checklists: current.checklists.filter((checklist) => checklist.id !== checklistId),
            recycledChecklists: [
              { ...target, deletedAt },
              ...(current.recycledChecklists ?? []),
            ],
          }
        })
      } else {
        // Staff deletion request → update the checklist in place (keep it active).
        const updated = result as Checklist
        applyServerDataUpdate((current) => ({
          ...current,
          checklists: current.checklists.map((checklist) =>
            checklist.id === checklistId ? updated : checklist,
          ),
        }))
      }
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
    }
  }

  /**
   * Owner: approve a staff deletion request. The server soft-deletes the
   * checklist; we mirror by moving it from the active list to the recycle bin.
   */
  const approveChecklistDeletion = async (checklistId: string) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      await approveChecklistDeletionRequest(checklistId)
      const deletedAt = new Date().toISOString()
      applyServerDataUpdate((current) => {
        const target = current.checklists.find((checklist) => checklist.id === checklistId)
        if (!target) return current
        return {
          ...current,
          checklists: current.checklists.filter((checklist) => checklist.id !== checklistId),
          recycledChecklists: [
            { ...target, deletedAt, deletionRequestedBy: null, deletionRequestedAt: null },
            ...(current.recycledChecklists ?? []),
          ],
        }
      })
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
    }
  }

  /**
   * Owner: reject a staff deletion request. The server clears the request
   * fields and returns the still-active Checklist; we update it in place.
   */
  const rejectChecklistDeletion = async (checklistId: string) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const updated = await rejectChecklistDeletionRequest(checklistId)
      applyServerDataUpdate((current) => ({
        ...current,
        checklists: current.checklists.map((checklist) =>
          checklist.id === checklistId ? updated : checklist,
        ),
      }))
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
    }
  }

  /**
   * Owner-only restore from the recycle bin. The server clears `deleted_at`
   * and returns the freshly-active Checklist; we drop it back into the
   * active list and remove it from the bin in one local update. A step removed
   * with its case (Remove case) comes back with every step removed alongside it
   * - the server restores that set (same case, same stamp) and we mirror it.
   */
  const restoreChecklist = async (checklistId: string): Promise<RestoreOutcome> => {
    if (previewActiveRef.current) return { ok: false, message: 'Preview mode is read-only.' }
    try {
      setDataSyncState('saving')
      const restored = await restoreChecklistRequest(checklistId)
      applyServerDataUpdate((current) => {
        const bin = current.recycledChecklists ?? []
        const target = bin.find((checklist) => checklist.id === checklistId)
        const set = target ? removedCaseSet(target, bin) : []
        const setIds = new Set([checklistId, ...set.map((checklist) => checklist.id)])
        const siblings = set
          .filter((checklist) => checklist.id !== checklistId)
          .map((checklist) => ({ ...checklist, deletedAt: null }))
        return {
          ...current,
          checklists: [
            ...current.checklists.filter((checklist) => !setIds.has(checklist.id)),
            restored,
            ...siblings,
          ],
          recycledChecklists: bin.filter((checklist) => !setIds.has(checklist.id)),
        }
      })
      setDataSyncState('synced')
      return { ok: true }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return { ok: false, message: 'You are signed out. Sign in and try again.' }
      }
      setDataSyncState('error')
      // A 409 carries the server's sentence (a step's cycle was created again since).
      const message =
        error instanceof ApiError && error.message ? error.message : 'The case could not be restored. Try again.'
      return { ok: false, message }
    }
  }

  /**
   * Owner-only "empty the bin" — permanently deletes every recycled checklist
   * server-side (the `checklist_items` FK cascade cleans up linked items).
   * Locally we just clear the array; time entries are untouched.
   */
  const emptyChecklistRecycleBin = async () => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      await emptyChecklistRecycleBinRequest()
      applyServerDataUpdate((current) => ({
        ...current,
        recycledChecklists: [],
      }))
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
    }
  }

  /**
   * Soft-delete a team member. The server stamps `inactive_at` on their
   * user row (so historical attribution on time entries / completed
   * checklists survives), reassigns FK-blocking ACTIVE work to the
   * calling owner, strips them from viewer / editor / assigned-team
   * arrays, and revokes their sessions. We mirror locally so the UI
   * reflects the change instantly:
   *  - Move them from `employees` to `inactiveEmployees` (with
   *    `inactiveAt` set) — analytics' "include former team" toggle
   *    surfaces them from there.
   *  - Reassign assignees on ACTIVE checklists / templates / stages
   *    (matching the server's `where deleted_at is null` scope; the
   *    recycle bin keeps its original assignee for the audit trail).
   *  - Strip permission arrays.
   *  - LEAVE time entries and timesheet locks alone — they're history.
   *
   * Preview mode is blocked the same way the rest of the write surface is.
   */
  const deleteTeamMember = async (userId: string) => {
    if (previewActiveRef.current) return
    const ownerId = sessionUser?.id
    if (!ownerId) return
    try {
      setDataSyncState('saving')
      await deleteTeamMemberRequest(userId)
      const inactiveAt = new Date().toISOString()

      const stripArrayId = (arr: string[] | undefined) =>
        Array.isArray(arr) ? arr.filter((id) => id !== userId) : (arr ?? [])

      applyServerDataUpdate((current) => {
        // Items use optional `assigneeId?: string`, so "unassign" is a field
        // omit (not `null`) — copy then delete so the shape matches the type
        // contract without leaving the field present-but-undefined.
        const clearAssignee = <T extends { assigneeId?: string | null }>(item: T): T => {
          const next = { ...item }
          delete next.assigneeId
          return next
        }

        const reassignActiveChecklist = (checklist: AppData['checklists'][number]) => ({
          ...checklist,
          assigneeId:
            checklist.assigneeId === userId ? ownerId : checklist.assigneeId,
          viewerIds: stripArrayId(checklist.viewerIds),
          editorIds: stripArrayId(checklist.editorIds),
          items: Array.isArray(checklist.items)
            ? checklist.items.map((item) =>
                item && item.assigneeId === userId ? clearAssignee(item) : item,
              )
            : checklist.items,
        })

        const removed = current.employees.find((employee) => employee.id === userId)
        const remainingEmployees = current.employees.filter((employee) => employee.id !== userId)
        const nextInactive = removed
          ? [{ ...removed, inactiveAt }, ...(current.inactiveEmployees ?? [])]
          : (current.inactiveEmployees ?? [])

        return {
          ...current,
          // Active checklists get reassigned; recycled ones keep their
          // original assignee (now pointing at an inactive user, which
          // is fine because the user row still exists for lookups).
          checklists: current.checklists.map(reassignActiveChecklist),
          checklistTemplates: current.checklistTemplates.map((template) => ({
            ...template,
            assigneeId:
              template.assigneeId === userId ? ownerId : template.assigneeId,
            viewerIds: stripArrayId(template.viewerIds),
            editorIds: stripArrayId(template.editorIds),
            items: Array.isArray(template.items)
              ? template.items.map((item) =>
                  item && item.assigneeId === userId ? clearAssignee(item) : item,
                )
              : template.items,
            stages: Array.isArray(template.stages)
              ? template.stages.map((stage) => ({
                  ...stage,
                  assigneeId:
                    stage.assigneeId === userId ? ownerId : stage.assigneeId,
                  viewerIds: stripArrayId(stage.viewerIds),
                  editorIds: stripArrayId(stage.editorIds),
                }))
              : template.stages,
          })),
          clients: current.clients.map((client) => ({
            ...client,
            assignedBookkeeperIds: stripArrayId(client.assignedBookkeeperIds),
            assignedEmployeeIds: stripArrayId(client.assignedEmployeeIds),
          })),
          // Time entries + timesheet locks intentionally untouched so
          // analytics can still attribute the work / sign-offs.
          employees: remainingEmployees,
          inactiveEmployees: nextInactive,
        }
      })
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
      throw error
    }
  }

  /**
   * Duplicate a repeating task, and hand the caller the copy's id so it can
   * open the copy's editor.
   *
   * The copy itself — switched off, starting today, stamped with its origin —
   * is built in src/lib/cloneChecklistTemplate.ts, shared with "Set up plan
   * checklists" on a client so the two copy paths cannot drift again. This one
   * was a bare `{ ...source }` spread that carried the source's creation stamp
   * and its stale next due date, and generated for the old client seconds after
   * the copy was made (featreq-0bc2437e); the rationale is written up there.
   */
  const duplicateChecklistTemplate = (templateId: string) => {
    if (previewActiveRef.current) return null
    // Minted out here, not inside the updater, so the id is returned even
    // though the state update lands later.
    const copyId = makeId('template')
    updateWorkspaceData((current) => {
      const source = current.checklistTemplates.find((template) => template.id === templateId)
      if (!source) {
        return current
      }

      const draft: ChecklistTemplate = {
        ...duplicateTemplateDraft(source),
        id: copyId,
      }

      return {
        ...current,
        checklistTemplates: [...current.checklistTemplates, draft],
      }
    })
    return copyId
  }

  // Wave 2: standard templates + apply/copy + on-demand generate. These hit
  // dedicated owner-only endpoints (not PUT /api/app-data) and merge the
  // server-confirmed result back in via applyServerDataUpdate.
  const createStandardTemplate = async (
    payload: Omit<ChecklistTemplate, 'id' | 'clientId' | 'isStandard'>,
  ) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const created = await createStandardTemplateRequest(payload)
      applyServerDataUpdate((current) => ({
        ...current,
        checklistTemplates: [...current.checklistTemplates, created],
      }))
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
      throw error
    }
  }

  /**
   * Preview the plan cadence through the existing owner-only route, then review
   * whether the upcoming and already-open checklists should change.
   */
  const matchTemplateToPlanCadence = async (templateId: string, planId: string) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const updated = await matchPlanCadenceRequest(templateId, planId, true)
      updateChecklistTemplate(templateId,t => ({
        ...t, frequency:updated.frequency,nextDueDate:updated.nextDueDate,
        scheduledMonths:updated.scheduledMonths,dueDayOfMonth:updated.dueDayOfMonth,repeatAnnually:updated.repeatAnnually,
      }), true)
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
      throw error
    }
  }

  const applyTemplateToClient = async (
    templateId: string,
    payload: { clientId: string; firstDueDate?: string; frequency?: string },
  ) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const created = await applyTemplateToClientRequest(templateId, payload)
      applyServerDataUpdate((current) => ({
        ...current,
        checklistTemplates: [...current.checklistTemplates, created],
      }))
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
      throw error
    }
  }

  const generateChecklistFromTemplate = async (
    templateId: string,
    payload: { dueDate?: string; next?: boolean } = {},
  ) => {
    if (previewActiveRef.current) return null
    try {
      setDataSyncState('saving')
      const created = await generateChecklistFromTemplateRequest(templateId, payload)
      // Generating is idempotent: the server hands back this cycle's Step 1
      // when it already exists (often the row this tab made and just saved),
      // so merge by id rather than appending a second copy.
      applyServerDataUpdate((current) => ({
        ...current,
        checklists: upsertChecklistById(current.checklists, created),
      }))
      // Synced only when every save pass has resolved. Edits still unsaved are
      // handed back to the save loop, which sets `synced` itself when it drains
      // (or `error` when a pass fails), so this request finishing cannot hide the
      // "not saved" banner. A tab latched as stale never saves again (saveNow
      // returns early), so it says `error` here rather than "Saving…" forever.
      if (!dirtyRef.current) setDataSyncState((s) => (s === 'offline' ? s : 'synced'))
      else if (staleWorkspaceRef.current) setDataSyncState('error')
      else void saveNow()
      return created
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return null
      }
      // A 409 is the server declining to start one (a schedule with nothing
      // left, a task switched off): the caller shows the sentence. It is not a
      // failed save, so it must not raise the "Couldn't save" banner.
      if (error instanceof ApiError && error.status === 409) {
        if (!dirtyRef.current) setDataSyncState((s) => (s === 'offline' ? s : 'synced'))
        throw error
      }
      setDataSyncState('error')
      throw error
    }
  }

  // Owner-only: start a client's onboarding case. Merges the new template,
  // Stage-1 checklist, and the now-'proposal' client into local state.
  const startOnboarding = async (clientId: string): Promise<boolean> => {
    if (previewActiveRef.current) return false
    try {
      setDataSyncState('saving')
      const result = await startOnboardingRequest(clientId)
      applyServerDataUpdate((current) => ({
        ...current,
        clients: current.clients.map((client) =>
          result.client && client.id === clientId ? result.client : client,
        ),
        checklistTemplates: [...(current.checklistTemplates ?? []), result.template],
        checklists: result.checklist
          ? [...current.checklists, result.checklist]
          : current.checklists,
      }))
      setDataSyncState('synced')
      return true
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return false
      }
      // 409 = already onboarding / missing client — surface as a soft no-op.
      if (error instanceof ApiError && error.status === 409) {
        setDataSyncState('synced')
        return false
      }
      setDataSyncState('error')
      throw error
    }
  }

  // Owner-only: retire a client, or bring them back. Goes through its own
  // endpoint rather than `updateClient` + the bulk autosave so the transition
  // lands in the activity log — and so a stale tab's next bulk save can't
  // quietly resurrect (or re-retire) the client as a side effect of an
  // unrelated edit.
  const setClientLifecycle = async (
    clientId: string,
    stage: 'inactive' | 'active',
  ): Promise<boolean> => {
    if (previewActiveRef.current) return false
    try {
      setDataSyncState('saving')
      const { client: updated } = await setClientLifecycleStageRequest(clientId, stage)
      applyServerDataUpdate((current) => ({
        ...current,
        clients: current.clients.map((client) => (client.id === clientId ? updated : client)),
      }))
      setDataSyncState('synced')
      return true
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return false
      }
      setDataSyncState('error')
      throw error
    }
  }

  const updateClientPlan = (clientId: string, billingMode: BillingMode, planId: string | null) => {
    updateWorkspaceData((current) => ({
      ...current,
      clients: current.clients.map((client) =>
        client.id === clientId ? {
          ...client, billingMode, planId, billingChangeMonth: billingPeriod,
          ...(client.billingMode !== billingMode ? { canConfirmPreviousHourly: false } : {}),
        } : client,
      ),
    }))
  }

  const updateClient = (clientId: string, patch: Partial<Client>) => {
    if (['billingMode', 'hourlyRate', 'monthlyRate', 'annualRate', 'annualBillingMonth'].some(key => key in patch)) {
      patch = { ...patch, billingChangeMonth: billingPeriod }
    }
    updateWorkspaceData((current) => ({
      ...current,
      clients: current.clients.map((client) =>
        client.id === clientId ? { ...client, ...patch } : client,
      ),
    }))
  }

  const deleteClient = (clientId: string) => {
    // Cascade the local cleanup so we don't leave orphan rows that reference a
    // client we just removed. The bulk autosave wipes-and-rewrites from local
    // state, so any orphan we keep around here would re-fail the FK on the
    // next save.
    updateWorkspaceData((current) => ({
      ...current,
      clients: current.clients.filter((client) => client.id !== clientId),
      checklistTemplates: (current.checklistTemplates ?? []).filter(
        (template) => template.clientId !== clientId,
      ),
      checklists: (current.checklists ?? []).filter(
        (checklist) => checklist.clientId !== clientId,
      ),
      recycledChecklists: (current.recycledChecklists ?? []).filter(
        (checklist) => checklist.clientId !== clientId,
      ),
      reimbursements: (current.reimbursements ?? []).filter(
        (reimbursement) => reimbursement.clientId !== clientId,
      ),
      recurringReimbursements: (current.recurringReimbursements ?? []).filter(
        (recurring) => recurring.clientId !== clientId,
      ),
      // Time entries are deliberately NOT removed: only a client with none can
      // be deleted (lib/client-delete-rule.js), and the server refuses a save
      // that would delete one that has any.
    }))
  }

  /**
   * Server-backed, NOT a local workspace mutation.
   *
   * This used to mint an id locally and leave persistence to the debounced bulk
   * save, so the client existed on screen but not in the database until that
   * save landed — and not at all if another tab's save overwrote it, with no
   * error shown. Anything targeted that referenced the new client failed in the
   * meantime (logging time raised a foreign-key error; assigning a team wrote
   * nothing; staff could not see it).
   *
   * It now creates the client through its own endpoint and merges the SERVER'S
   * record, so the id on screen is the id in the database. Deliberately does not
   * go through `updateWorkspaceData`: the workspace isn't dirty afterwards —
   * the server is already authoritative.
   */
  const addClient = async (client: NewClientInput): Promise<Client | null> => {
    if (previewActiveRef.current) return null
    const created = await createClientRequest(client)
    setData((current) => ({ ...current, clients: [created, ...current.clients] }))
    return created
  }

  const addPlan = (plan: Omit<SubscriptionPlan, 'id'>) => {
    updateWorkspaceData((current) => ({
      ...current,
      plans: [{ ...plan, id: makeId('plan') }, ...current.plans],
    }))
  }

  // Patch a plan's editable fields (name / notes). Mirrors updateContact /
  // updateClient — a local workspace mutation persisted by the bulk autosave.
  const updatePlan = (planId: string, patch: Partial<SubscriptionPlan>) => {
    updateWorkspaceData((current) => ({
      ...current,
      plans: current.plans.map((plan) =>
        plan.id === planId ? { ...plan, ...patch } : plan,
      ),
    }))
  }

  // Contacts persist the SAME WAY plans/clients do — a local-only workspace
  // mutation that reaches the server via the bulk `/api/app-data` autosave
  // (saveAppData). No dedicated endpoint, matching addPlan/addClient.
  const addContact = (contact: Omit<Contact, 'id'>) => {
    updateWorkspaceData((current) => ({
      ...current,
      contacts: [{ ...contact, id: makeId('contact') }, ...(current.contacts ?? [])],
    }))
  }

  const updateContact = (contactId: string, patch: Partial<Contact>) => {
    updateWorkspaceData((current) => ({
      ...current,
      contacts: (current.contacts ?? []).map((contact) =>
        contact.id === contactId ? { ...contact, ...patch } : contact,
      ),
    }))
  }

  const deleteContact = (contactId: string) => {
    updateWorkspaceData((current) => ({
      ...current,
      contacts: (current.contacts ?? [])
        .filter((contact) => contact.id !== contactId)
        // Also drop the deleted contact from any other contact's link list so
        // no contact references a missing one (symmetric relation upkeep).
        .map((contact) =>
          Array.isArray(contact.linkedContactIds) && contact.linkedContactIds.includes(contactId)
            ? {
                ...contact,
                linkedContactIds: contact.linkedContactIds.filter((id) => id !== contactId),
              }
            : contact,
        ),
      // Strip the deleted contact from every client so none reference a
      // missing contact id.
      clients: current.clients.map((client) =>
        Array.isArray(client.contactIds) && client.contactIds.includes(contactId)
          ? { ...client, contactIds: client.contactIds.filter((id) => id !== contactId) }
          : client,
      ),
    }))
  }

  /**
   * Owner-only: set the FULL set of contacts a contact is linked to, keeping
   * the relation SYMMETRICAL. For every contact that gains `contactId` as a
   * link we add `contactId` back to its list; for every one that loses it we
   * remove `contactId`. Local-only (persisted by the bulk autosave). A contact
   * never links to itself.
   */
  const setContactLinks = (contactId: string, nextLinkedIds: string[]) => {
    updateWorkspaceData((current) => {
      const contacts = current.contacts ?? []
      const exists = new Set(contacts.map((contact) => contact.id))
      const target = new Set(
        nextLinkedIds.filter((id) => id !== contactId && exists.has(id)),
      )
      return {
        ...current,
        contacts: contacts.map((contact) => {
          if (contact.id === contactId) {
            return { ...contact, linkedContactIds: [...target] }
          }
          const existing = Array.isArray(contact.linkedContactIds)
            ? contact.linkedContactIds
            : []
          const hasLink = existing.includes(contactId)
          const shouldLink = target.has(contact.id)
          if (shouldLink && !hasLink) {
            return { ...contact, linkedContactIds: [...existing, contactId] }
          }
          if (!shouldLink && hasLink) {
            return {
              ...contact,
              linkedContactIds: existing.filter((id) => id !== contactId),
            }
          }
          return contact
        }),
      }
    })
  }

  /**
   * Owner-only: archive / unarchive a contact. Archiving stamps `archivedAt`
   * with the current time; unarchiving clears it to null. Hidden from the
   * active list + client pickers by the consuming pages. Local-only.
   */
  const setContactArchived = (contactId: string, archived: boolean) => {
    updateWorkspaceData((current) => ({
      ...current,
      contacts: (current.contacts ?? []).map((contact) =>
        contact.id === contactId
          ? { ...contact, archivedAt: archived ? new Date().toISOString() : null }
          : contact,
      ),
    }))
  }

  /**
   * Owner-only: permanently delete a subscription plan. Server-side the
   * `clients.plan_id` FK cascades to null on delete, unlinking any clients
   * currently on the plan; we mirror that locally so the Clients page and
   * invoice calculations reflect the change instantly.
   */
  const deletePlan = async (planId: string) => {
    if (previewActiveRef.current) return
    try {
      setDataSyncState('saving')
      const result = await deletePlanRequest(planId)
      const unlinkedSet = new Set(result.unlinkedClientIds)
      applyServerDataUpdate((current) => ({
        ...current,
        plans: current.plans.filter((plan) => plan.id !== planId),
        clients: current.clients.map((client) =>
          unlinkedSet.has(client.id) ? { ...client, planId: null } : client,
        ),
      }))
      setDataSyncState('synced')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionUser(null)
        setServerPersistenceEnabled(false)
        setDataSyncState('offline')
        return
      }
      setDataSyncState('error')
      throw error
    }
  }

  const printInvoice = () => {
    // Tag the body up front so the invoice-only print rules apply even on
    // browsers that don't fire `beforeprint` (the listener above also sets
    // this for a plain Ctrl+P, and `afterprint` clears it).
    //
    // Clearing it again is NOT optional housekeeping. The class hides #root,
    // so if it outlives this print — `afterprint` is not fired by every
    // browser, nor on every cancel path — the next print of ANY page in the
    // app comes out blank. Same 2000ms backstop the report print uses.
    document.body.classList.add('printing-invoice')
    window.setTimeout(() => {
      window.print()
      window.setTimeout(() => document.body.classList.remove('printing-invoice'), 2000)
    }, 50)
  }

  const startTimer = (nextTimer: TimerState) => {
    if (previewActiveRef.current) return
    setNow(nextTimer.startedAt)
    setTimer(nextTimer)
  }

  // Patch the running timer (live description edits, client/task changes) so the
  // change survives a tab switch / refresh via the persisted timer.
  const updateTimer = (patch: Partial<TimerState>) => {
    if (previewActiveRef.current) return
    setTimer((current) => (current ? { ...current, ...patch } : current))
  }

  // Discard the running timer without logging any time.
  const cancelTimer = () => {
    if (previewActiveRef.current) return
    setTimer(null)
  }

  const handleLogout = async () => {
    // LEAVE PREVIEW FIRST, synchronously. `logoutSession` goes through the same
    // fetch wrapper as everything else, so while a preview was open the POST
    // carried `X-Preview-Mode: 1` — and preview is strictly read-only on the
    // server, so the logout was refused and the session stayed alive. Clearing
    // the module value before the call (not just the state, whose effect runs
    // after this function has already fired the request) is what makes the
    // sign-out actually revoke the session.
    setPreviewUserId(null)
    setPreviewUser(null)
    // The Dashboard's chevron presses are this visit's; the next person starts clean.
    forgetDashboardCollapseMemory()
    try {
      await logoutSession()
    } finally {
      setSessionUser(null)
      setServerPersistenceEnabled(false)
      setDataSyncState('loading')
      setTimer(null)
    }
  }

  // "What clients can this user log time against?" — drives the timer and
  // manual-entry dropdowns on TimePage. A team member is offered the clients
  // they can SEE: the Assigned Team lists an owner put them on, PLUS any
  // client they hold a task on (a live checklist, a recurring template, or a
  // template stage). That union is `visibleClientIdsForUser`, the same rule
  // the server scopes the workspace with.
  //
  // It used to be the team list alone (`assignedBookkeeperIds`), which was
  // the same answer only because every task assignment silently WROTE the
  // assignee into that list. Since the 2026-09 team/visibility split the team
  // is owner-picked and nothing else writes it, so reading it here would empty
  // the dropdown for anyone whose work arrived as a task — most of the staff
  // (docs/plans/team-visibility-split-2026-09.md). Time follows visibility;
  // only money follows the team.
  //
  // Owners outside preview mode see every client, matching how owners view the
  // rest of the app. While an owner previews a bookkeeper `effectiveRole` is
  // downgraded to 'employee' and `effectiveEmployeeId` is the bookkeeper's
  // id, so the same rule naturally scopes the dropdown to the bookkeeper's
  // view.
  // Retired clients are filtered out on top of the scoping rule: no new time
  // may be logged against a former client. Entries ALREADY logged against them
  // still render everywhere (reports, timesheets, approvals, their Time tab) —
  // this list only decides what may be picked.
  //
  // `workableClients` drops BILLING MASTERS on the same list, for a different
  // reason: a master is a payer that holds no work, and the server refuses time
  // written against one. This memo is the single source for the timer dropdown,
  // the manual-entry dropdown and the split/allocation picker (which derives
  // from it), so filtering here covers all three.
  const timeTrackingClients = useMemo(() => {
    if (effectiveRole === 'owner') return workableClients(data.clients)
    const visible = visibleClientIdsForUser(
      {
        clients: data.clients,
        checklists: data.checklists,
        checklistTemplates: data.checklistTemplates,
      },
      effectiveEmployeeId,
    )
    return workableClients(data.clients.filter((client) => visible.has(client.id)))
  }, [
    data.checklists,
    data.checklistTemplates,
    data.clients,
    effectiveRole,
    effectiveEmployeeId,
  ])
  const syncMessage =
    dataSyncState === 'loading'
      ? 'Loading…'
      : dataSyncState === 'saving'
        ? 'Saving…'
        : dataSyncState === 'synced'
          ? 'All changes saved'
          : dataSyncState === 'error'
            ? 'Couldn’t save — retrying'
            : 'Offline — changes not saved'

  if (authState === 'loading') {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <p className="eyeline">{publicFirmSettings.name}</p>
          <h1>Loading…</h1>
        </section>
      </main>
    )
  }

  if (!sessionUser) {
    // Two role-segmented entry routes — bookkeepers land on /staff (the
    // default), the owner bookmarks /owner. Anything else routes to /staff
    // so the owner URL stays unadvertised. The two /two-factor* routes are
    // reachable without a session because they're gated by the
    // pbj_2fa_pending cookie set immediately before the redirect.
    return (
      <BrowserRouter>
        <Routes>
          <Route
            path="/sign-in"
            element={<SignInScreen firmSettings={publicFirmSettings} />}
          />
          {/* Legacy role-segmented URLs — kept for bookmarks but redirected
              to the unified sign-in page. The DB already knows each user's
              role, so the form doesn't need to ask which lane to use. */}
          <Route path="/owner" element={<Navigate to="/sign-in" replace />} />
          <Route path="/staff" element={<Navigate to="/sign-in" replace />} />
          <Route path="/two-factor" element={<TwoFactorPage />} />
          <Route path="/two-factor/setup" element={<TwoFactorSetupPage forced />} />
          <Route path="*" element={<Navigate to="/sign-in" replace />} />
        </Routes>
      </BrowserRouter>
    )
  }

  // Fast per-item "is a deletion pending?" lookup, keyed by the stable path key.
  const pendingItemDeletionKeys = new Set(
    itemDeletionRequests.map((req) =>
      itemDeletionKey(req.checklistId, req.itemId, req.subItemId, req.subSubItemId),
    ),
  )

  // Fast "does this task have a pending edit?" lookup for the card badge.
  const pendingTaskEditChecklistIds = new Set(pendingTaskEdits.map((edit) => edit.checklistId))

  const visibleTimer = timer?.isEmployeeReview && (previewMode || !canLogEmployeeReview(sessionUser, timer.employeeId)) ? null : timer
  const pendingSetups = ownerMode && !previewMode ? setupDrafts.filter(d => d.ownerId === sessionUser?.id) : []
  const reviewing = pendingSetups.find(d => d.original.id === reviewSetupId)
  const contextValue: AppContextValue = {
    data: pendingSetups.length ? { ...data, checklistTemplates: data.checklistTemplates.map(t => pendingSetups.find(d => d.original.id === t.id)?.proposed ?? t) } : data,
    sessionUser,
    effectiveUser,
    // `role`/`ownerMode`/`activeEmployeeId` are the EFFECTIVE values: while an
    // owner previews a bookkeeper they reflect the bookkeeper, so the sidebar,
    // routing, and permission-gated controls match what that person sees.
    role: effectiveRole,
    ownerMode,
    previewUserId,
    setPreviewUserId,
    previewMode,
    activeEmployeeId: effectiveEmployeeId,
    visibleChecklists,
    visibleClients,
    visibleClientIds,
    timeTrackingClients,
    visibleEntries,
    billingPeriod,
    setBillingPeriod,
    reportPeriod,
    setReportPeriod,
    timer: visibleTimer,
    timerElapsed: visibleTimer ? formatTimeFromMs(now - visibleTimer.startedAt) : '0:00',
    startTimer,
    updateTimer,
    cancelTimer,
    stopTimer,
    logTime,
    splitGroupEntry,
    adjustSplitGroup,
    updateTimeEntry,
    deleteTimeEntry,
    applyPayrollEntryChange,
    applyScopeTagsLocally,
    lockTimesheet,
    unlockTimesheet,
    submitWeeklyTimesheet,
    addReimbursement,
    updateReimbursement,
    deleteReimbursement,
    addRecurringReimbursement,
    updateRecurringReimbursement,
    deleteRecurringReimbursement,
    toggleChecklistItem,
    toggleSubItem,
    addSubItem,
    removeSubItem,
    toggleSubSubItem,
    addSubSubItem,
    removeSubSubItem,
    setChecklistViewers,
    setTemplateViewers,
    addChecklistTemplate,
    updateChecklistTemplate,
    updateChecklistMeta,
    deleteChecklistTemplate,
    serviceCategories,
    addServiceCategory,
    updateServiceCategory,
    deleteServiceCategory,
    featureRequests,
    addFeatureRequest,
    updateFeatureRequest,
    reorderFeatureRequests,
    removeFeatureRequest,
    refineFeatureRequest,
    addChecklistTemplateItem,
    addSeriesChecklistItem,
    updateChecklistTemplateItem,
    setChecklistTemplateItemDueDate,
    setChecklistTemplateItemAssignee,
    reorderChecklistTemplateItems,
    bulkAddChecklistTemplateItems,
    removeChecklistTemplateItem,
    addChecklistTemplateSubItem,
    updateChecklistTemplateSubItem,
    removeChecklistTemplateSubItem,
    addChecklistTemplateSubSubItem,
    updateChecklistTemplateSubSubItem,
    removeChecklistTemplateSubSubItem,
    addTemplateStage,
    removeTemplateStage,
    patchTemplateStage,
    reorderTemplateStages,
    duplicateChecklistTemplate,
    createStandardTemplate,
    matchTemplateToPlanCadence,
    applyTemplateToClient,
    generateChecklistFromTemplate,
    startOnboarding,
    setClientLifecycle,
    reorderChecklistItems,
    reorderChecklistSubItems,
    bulkAddChecklistItems,
    createChecklist,
    updateChecklistItem,
    updateSubItemWaiting,
    deleteChecklistItem,
    deleteChecklistItemFromSeries,
    deleteChecklist,
    approveChecklistDeletion,
    rejectChecklistDeletion,
    itemDeletionRequests,
    pendingItemDeletionKeys,
    approveItemDeletion,
    rejectItemDeletion,
    pendingTaskEdits,
    pendingTaskEditChecklistIds,
    approvePendingTaskEdit,
    rejectPendingTaskEdit,
    checklistSkips,
    skipChecklistOccurrence,
    pushChecklistOccurrence,
    openNextStageEarly,
    removeCase,
    reviewChecklistSkip,
    waitingOnMe,
    addWaitingOn,
    waitingOnDone,
    waitingOnVerify,
    waitingOnSendBack,
    waitingOnQuestion,
    restoreChecklist,
    emptyChecklistRecycleBin,
    deleteTeamMember,
    updateClientPlan,
    updateClient,
    deleteClient,
    addClient,
    addPlan,
    updatePlan,
    deletePlan,
    addContact,
    updateContact,
    deleteContact,
    setContactLinks,
    setContactArchived,
    selectedClientId,
    setSelectedClientId,
    printInvoice,
    handleLogout,
    dataSyncState,
    workspaceSaving: dataSyncState === 'saving' || unsavedWorkspaceEdits,
    dataRefreshCount,
    syncMessage,
    firmSettings: ownerMode && !previewMode ? firmSettings : publicFirmSettings,
    setFirmSettings: (next: FirmSettings) => {
      const merged = { ...DEFAULT_FIRM_SETTINGS, ...next }
      setFirmSettings(merged)
      setPublicFirmSettings({
        name: merged.name,
        tagline: merged.tagline ?? '',
        logoUrl: merged.logoUrl ?? '',
        brandColor: merged.brandColor || '#3c2044',
        sidebarTextColor: merged.sidebarTextColor || '#ffffff',
        sidebarActiveTextColor: merged.sidebarActiveTextColor || '#ffffff',
      })
    },
  }

  return (
    <BrowserRouter>
      <AppContext.Provider value={contextValue}>
        <RoleAwareRoutes ownerMode={ownerMode} />
        {pendingSetups.length > 0 && !reviewing && <aside className="recurring-draft-bar" aria-label="Unsaved recurring checklist changes">
          <strong>Recurring changes are unsaved</strong>
          {pendingSetups.map(d => <button type="button" key={d.original.id} onClick={() => setReviewSetupId(d.original.id)}>Review changes to {d.original.title}</button>)}
        </aside>}
        {reviewing && <RecurringSetupReview key={reviewing.original.id} data={data} edit={reviewing}
          onDismiss={() => setReviewSetupId(null)} onDiscard={() => dropSetupDraft(reviewing.original.id)}
          onApply={(opening, ids, expected) => {
            if (staleWorkspaceRef.current || previewActiveRef.current || reviewSignature(dataRef.current,reviewing,setupReviewToday()) !== expected) return
            const at = new Date().toISOString()
            updateWorkspaceData(current => reviewSignature(current,reviewing,setupReviewToday()) === expected ? saveSetupEdit(current,reviewing,opening,ids,at) : current)
            dropSetupDraft(reviewing.original.id)
          }} />}
        {/* Deploy watchdog: prompts long-lived tabs to refresh onto the new
            bundle. Twice a stale tab caused real trouble (features "missing",
            and the June stale-tab bulk-save data loss) — this closes that. */}
        <NewVersionToast />
        <StepSkipToast outcome={stepSkipOutcome} onDismiss={dismissStepSkipOutcome} />
        {/* Data-loss watchdog: the server refused this tab's save because its
            snapshot is stale. Blocking — every further save is refused too, and
            a reload is the only recovery. */}
        {staleWorkspaceMessage ? (
          <StaleWorkspaceNotice
            message={staleWorkspaceMessage}
            title={staleWorkspaceTitle ?? undefined}
            detail={staleWorkspaceDetail ?? undefined}
          />
        ) : null}
      </AppContext.Provider>
    </BrowserRouter>
  )
}

function RoleAwareRoutes({ ownerMode }: { ownerMode: boolean }) {
  // Sanitize: when a non-owner navigates (or refreshes) on an owner-only path,
  // bounce them off it. `ownerMode` is the EFFECTIVE role, so an owner who is
  // previewing a bookkeeper is bounced too — a faithful preview must not
  // expose pages the previewed person can't reach. While previewing we land
  // them on /dashboard; a real bookkeeper keeps the existing /time landing.
  const location = useLocation()
  const navigate = useNavigate()
  const { previewMode, effectiveUser } = useAppContext()
  useEffect(() => {
    const ownerOnly = [
      '/practice-manager',
      '/time-approvals',
      '/proposals',
      '/engagements',
      '/letters',
      '/client-recap',
      '/reports',
      '/productivity',
      '/invoices',
      '/plans',
      '/contacts',
      '/team',
      '/cases',
      '/updates',
      '/settings',
    ]
    if (!ownerMode && ownerOnly.some((path) => location.pathname.startsWith(path))) {
      navigate(previewMode ? '/dashboard' : '/time', { replace: true })
    }
  }, [location.pathname, navigate, ownerMode, previewMode])

  return (
    <Routes>
      {/* Authenticated visitors who land on the unauth entry pages get */}
      {/* bounced to the role-aware dashboard. */}
      <Route path="/staff" element={<Navigate to="/dashboard" replace />} />
      <Route path="/owner" element={<Navigate to="/dashboard" replace />} />
      <Route path="/login" element={<Navigate to="/dashboard" replace />} />
      <Route element={<AppLayout />}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/practice-manager" element={<OwnerOnly ownerMode={ownerMode}><PracticeManagerPage /></OwnerOnly>} />
        <Route path="/time" element={<TimePage />} />
        <Route path="/timesheet" element={<TimesheetPage />} />
        <Route
          path="/time-approvals"
          element={
            <OwnerOnly ownerMode={ownerMode}>
              <TimeApprovalsPage />
            </OwnerOnly>
          }
        />
        <Route path="/checklists" element={<ChecklistsPage />} />
        <Route path="/board" element={<ActiveChecklistsBoardPage />} />
        <Route path="/delayed" element={<DelayedPage />} />
        <Route path="/clients" element={<ClientsPage />} />
        <Route
          path="/client-recap"
          element={
            <OwnerOnly ownerMode={ownerMode}>
              <ClientRecapPage />
            </OwnerOnly>
          }
        />
        <Route
          path="/setup"
          element={
            <OwnerOnly ownerMode={ownerMode}>
              <SetupChecklistPage />
            </OwnerOnly>
          }
        />
        <Route
          path="/updates"
          element={
            <OwnerOnly ownerMode={ownerMode}>
              <UpdatesPage />
            </OwnerOnly>
          }
        />
        <Route
          path="/contacts"
          element={
            <OwnerOnly ownerMode={ownerMode}>
              <ContactsPage />
            </OwnerOnly>
          }
        />
        <Route
          path="/clients/:clientId"
          element={<ClientDetailPage />}
        />
        <Route
          path="/reports"
          element={
            <OwnerOnly ownerMode={ownerMode}>
              <ReportsPage />
            </OwnerOnly>
          }
        />
        <Route
          path="/productivity"
          element={
            <OwnerOnly ownerMode={ownerMode}>
              <ProductivityPage />
            </OwnerOnly>
          }
        />
        <Route path="/gantt" element={<GanttPage />} />
        {/* My Week (featreq-f0e8046b): everyone plans their own week; the server
            only ever answers with the asker's own plan. */}
        <Route path="/my-week" element={<MyWeekPage />} />
        <Route
          path="/proposals"
          element={
            <OwnerOnly ownerMode={ownerMode}>
              <ProposalsPage />
            </OwnerOnly>
          }
        />
        <Route
          path="/engagements"
          element={
            <OwnerOnly ownerMode={ownerMode}>
              <EngagementsPage />
            </OwnerOnly>
          }
        />
        <Route
          path="/engagements/:engagementId"
          element={
            <OwnerOnly ownerMode={ownerMode}>
              <EngagementEditorPage />
            </OwnerOnly>
          }
        />
        <Route
          path="/letters"
          element={
            <OwnerOnly ownerMode={ownerMode}>
              <LettersPage />
            </OwnerOnly>
          }
        />
        <Route
          path="/proposals/:proposalId"
          element={
            <OwnerOnly ownerMode={ownerMode}>
              <ProposalEditorPage />
            </OwnerOnly>
          }
        />
        <Route
          path="/invoices"
          element={
            <OwnerOnly ownerMode={ownerMode}>
              <InvoicesPage
                openPeriod={new URLSearchParams(location.search).get('period')}
                onOpenPeriodHandled={() => navigate('/invoices', { replace: true })}
              />
            </OwnerOnly>
          }
        />
        {/* NOT owner-only (featreq-0c2d4ce5): the staff-facing monthly recap.
            The server scopes it by the owner-picked TEAM (teamClientIdSet) —
            never the task-widened visible set — so staff receive only the
            invoices of clients an owner put them on. */}
        <Route
          path="/invoice-recap"
          element={<InvoiceRecapPage key={effectiveUser.id} ownerEstimate={ownerMode && !previewMode} />}
        />
        <Route
          path="/plans"
          element={
            <OwnerOnly ownerMode={ownerMode}>
              <PlansPage />
            </OwnerOnly>
          }
        />
        <Route
          path="/team"
          element={
            <OwnerOnly ownerMode={ownerMode}>
              <TeamPage />
            </OwnerOnly>
          }
        />
        <Route
          path="/settings"
          element={
            <OwnerOnly ownerMode={ownerMode}>
              <SettingsPage />
            </OwnerOnly>
          }
        />
        <Route
          path="/cases/:caseId"
          element={
            <OwnerOnly ownerMode={ownerMode}>
              <CaseDetailPage />
            </OwnerOnly>
          }
        />
        <Route path="/security" element={<SecurityPage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/two-factor/setup" element={<TwoFactorSetupPage />} />
        <Route path="*" element={<Navigate to="/time" replace />} />
      </Route>
    </Routes>
  )
}

export default App
