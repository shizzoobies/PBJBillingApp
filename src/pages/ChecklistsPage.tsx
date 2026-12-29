import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  GripVertical,
  MoreHorizontal,
  Plus,
} from 'lucide-react'
import { retainedOpening } from '../../lib/retained-opening.js'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import {
  canAskWaitingOnQuestion,
  canMarkWaitingOnDone,
  canVerifyWaitingOn,
  deletionOpenWaitRefusal,
  hasLiveSavedWait,
  hasLiveSavedWaitInTree,
  isClientWait,
  isWaitingOnOpen,
  OWNER_TICK_CLEARS_WAIT_TITLE,
  REMOVAL_WOULD_COMPLETE_WAITING_STEP,
  removalWouldCompleteWaitingStep,
  removalWouldDropOpenWait,
  STEP_HAS_OPEN_WAIT_MESSAGE,
  stageFinished,
  stageOpenWorkAllWaiting,
  stepWouldDropOpenWait,
  WAITING_BLOCK_TITLES,
  waitingOnStage,
  waitingToggleRefusal,
} from '../../lib/waiting-on-state.js'
import {
  LAST_STEP_SKIP_NOTE,
  SKIP_REASON_CATEGORIES,
  canOfferPush,
  canOfferSkip,
  isLastStepOfStepSkip,
  isStepSkip,
  skipButtonLabel,
  stepPushDialogNote,
  stepSkipDialogLead,
  type SkipMode,
  type SkipReasonCategory,
} from '../../lib/checklist-skip.js'
import { SkipModeChoice } from '../components/SkipModeChoice'
import { SkipNoticeBanner } from '../components/SkipNoticeBanner'
import { useAppContext, type RestoreOutcome } from '../AppContext'
import { dismissClientPendingNoteRequest } from '../lib/api'
import { canAddPendingClientNote } from '../../lib/checklist-write-permission.js'
import { KEPT_REASON_WORK_STARTED, keptNoticeSentence } from '../../lib/series-step-delete.js'
import { removedCaseSet, stepCountLabel } from '../../lib/case-removal.js'
import { useAttachedClientNotes } from '../hooks/useAttachedClientNotes'
import { useStartFirstNote } from '../hooks/useStartFirstNote'
import { ChecklistOutliner } from '../components/ChecklistOutliner'
import { PeriodLabelChip } from '../components/PeriodLabelChip'
import {
  checklistMonthLabel,
  coverageAnchorForTemplate,
  coverageDatesFromLabel,
  coverageReference,
  occurrenceBeforeAnchor,
  openCases,
  periodLabelForInstance,
  periodLabelFromDates,
  periodWindowFor,
} from '../../lib/checklist-period-label.js'
import { CompletedTasksSection } from '../components/CompletedTasksSection'
import { CompletedWaits } from '../components/CompletedWaits'
import { WaitApprovalActions } from '../components/WaitApprovalActions'
import { WaitQuestionAction } from '../components/WaitQuestionAction'
import { FilterBar } from '../components/FilterBar'
import { ListSearch } from '../components/ListSearch'
import { ReportPeriodControl } from '../components/ReportPeriodControl'
import { useFilters } from '../components/useFilters'
import { SaveBadge } from '../components/SectionKit'
import { SharingControl } from '../components/SharingControl'
import { useSaveFlash } from '../lib/useSaveFlash'
import { ApiError } from '../lib/types'
import type {
  AppData,
  Checklist,
  ChecklistFrequency,
  ChecklistItem,
  ChecklistTemplate,
  ChecklistTemplateItem,
  Client,
  ClientPendingNote,
  Employee,
  ItemDeletionRequest,
  PendingTaskEdit,
  Role,
  TemplateStage,
  TimeEntry,
  WaitingOn,
} from '../lib/types'
import { pruneEmptyOutlineItems } from '../lib/checklistTree'
import {
  formatCycleDate,
  inheritDueLabel,
  SPECIFIC_DATE_ON_RECURRING_WARNING,
  STEP_ONE_APPEARS_LATE_WARNING,
  stageDueDatesForCycle,
  stepOneAppearsLate,
  startFirstRecipeStep,
} from '../lib/recipeFirstStep'
import { resolveTaskArea, type TaskArea } from '../lib/taskAreas'
import {
  completedTaskRows,
  isChecklistComplete,
  sortMostRecentlyCompletedFirst,
} from '../lib/completedTasks'
import { filterInProgressChecklists, waitingStepCount } from '../lib/inProgressFilter'
import { overdueChecklists } from '../lib/overdueChecklists'
import { nextStageNeverOpened as isNextStageNeverOpened, openNextStageErrorText } from '../lib/stalledCase'
import { projectUpcomingChecklists } from '../lib/projectRecurring'
import { inactiveClientIdSet, workableClients } from '../lib/clientLifecycle'
import {
  isStepDone,
  orderAfterDrag,
  orderAfterMove,
  orderStepsForDisplay,
  readHideDone,
  writeHideDone,
} from '../lib/orderSteps'
import { waitForTaskOptions } from '../lib/waitForTaskOptions'
import {
  addDays,
  advanceChecklistFrequency,
  checklistFrequencies,
  checklistHasPendingDeletionRequest,
  clientName,
  dueDateLabel,
  effectiveChecklistDue,
  employeeName,
  ensureTemplateStages,
  formatHoursMinutes,
  getChecklistFrequencyLabel,
  groupChecklist,
  isChecklistItemDone,
  itemDeletionKey,
  lastDayOfCurrentMonth,
  localDateOnly,
  makeId,
  monthShortNames,
  shortDate,
  stageNameFor,
  stepIsWaiting,
  WAITING_CLEAR_PATCH,
  WAITING_DONE_PATCH,
} from '../lib/utils'

type Group = 'overdue' | 'week' | 'month' | 'later' | 'completed'
type GroupByMode = 'status' | 'client'

const TASK_AREAS: Array<{ key: TaskArea; label: string }> = [
  { key: 'progress', label: 'In progress' },
  { key: 'repeating', label: 'Repeating' },
  { key: 'standard', label: 'Standard' },
  { key: 'completed', label: 'Completed' },
]

function TaskAreaPanel({ area, activeArea, children }: { area: TaskArea; activeArea: TaskArea; children: ReactNode }) {
  const selected = area === activeArea
  return (
    <div
      id={`task-panel-${area}`}
      role="tabpanel"
      aria-labelledby={`task-tab-${area}`}
      hidden={!selected}
      tabIndex={selected ? 0 : -1}
    >
      {selected ? children : null}
    </div>
  )
}

type CreateMode = 'one-time' | 'repeating' | null

/**
 * A date-only string as a short label, or null when it is empty or not a real
 * date. The push dialog's date field can be cleared or half-typed, and
 * `Intl.DateTimeFormat.format` throws a RangeError on an Invalid Date - which
 * took the whole page down - so every caller that formats a date the user is
 * still typing goes through here.
 */
function shortDateOrNull(dateOnly: string | null | undefined): string | null {
  if (!dateOnly) return null
  const parsed = new Date(`${dateOnly}T12:00:00`)
  return Number.isNaN(parsed.getTime()) ? null : shortDate.format(parsed)
}

function parseBulkLines(value: string): string[] {
  return value
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))
}

function firstName(employees: Employee[], employeeId: string) {
  const employee = employees.find((entry) => entry.id === employeeId)
  if (!employee) return 'Unassigned'
  return employee.name.split(' ')[0]
}

/** "every month", "every week" etc. — used in plain-language template copy. */
function frequencyCadence(frequency: ChecklistFrequency): string {
  switch (frequency) {
    case 'daily':
      return 'every day'
    case 'weekly':
      return 'every week'
    case 'biweekly':
      return 'every 2 weeks'
    case 'quarterly':
      return 'every quarter'
    case 'annually':
      return 'every year'
    case 'specific-months':
      return 'in specific months'
    default:
      return 'every month'
  }
}

/** Ordinal suffix for a day number — 1st, 2nd, 3rd, 21st… */
function ordinalDay(day: number): string {
  const mod100 = day % 100
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`
  switch (day % 10) {
    case 1:
      return `${day}st`
    case 2:
      return `${day}nd`
    case 3:
      return `${day}rd`
    default:
      return `${day}th`
  }
}

/**
 * Plain-language schedule line for a specific-months template, e.g.
 * "Runs in Jan, Apr, Jul, Oct — due on the 15th." Falls back gracefully when
 * no months are selected yet.
 */
function specificMonthsSummary(template: ChecklistTemplate): string {
  const months = (template.scheduledMonths ?? [])
    .filter((m) => Number.isInteger(m) && m >= 1 && m <= 12)
    .sort((a, b) => a - b)
  if (months.length === 0) {
    return 'Runs in specific months — pick at least one month below.'
  }
  const monthList = months.map((m) => monthShortNames[m]).join(', ')
  const dueClause =
    typeof template.dueDayOfMonth === 'number'
      ? ` — due on the ${ordinalDay(template.dueDayOfMonth)}.`
      : ' — due on the last day of the month.'
  return `Runs in ${monthList}${dueClause}`
}

export function ChecklistsPage() {
  const {
    activeEmployeeId,
    visibleChecklists,
    visibleClients,
    effectiveUser,
    data,
    role,
    ownerMode,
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
    deleteChecklistTemplate,
    addChecklistTemplateItem,
    removeChecklistTemplateItem,
    updateChecklistTemplateItem,
    setChecklistTemplateItemDueDate,
    setChecklistTemplateItemAssignee,
    reorderChecklistTemplateItems,
    bulkAddChecklistTemplateItems,
    addChecklistTemplateSubItem,
    updateChecklistTemplateSubItem,
    removeChecklistTemplateSubItem,
    addChecklistTemplateSubSubItem,
    updateChecklistTemplateSubSubItem,
    removeChecklistTemplateSubSubItem,
    duplicateChecklistTemplate,
    createStandardTemplate,
    applyTemplateToClient,
    generateChecklistFromTemplate,
    addTemplateStage,
    removeTemplateStage,
    patchTemplateStage,
    reorderTemplateStages,
    reorderChecklistItems,
    bulkAddChecklistItems,
    createChecklist,
    updateChecklistItem,
    updateSubItemWaiting,
    deleteChecklistItem,
    deleteChecklist,
    approveChecklistDeletion,
    rejectChecklistDeletion,
    itemDeletionRequests,
    approveItemDeletion,
    rejectItemDeletion,
    pendingTaskEdits,
    approvePendingTaskEdit,
    rejectPendingTaskEdit,
    restoreChecklist,
    emptyChecklistRecycleBin,
    reportPeriod,
  } = useAppContext()

  // What an approved "This + all future" request removed, as a passing notice
  // (it outlives the request row, which leaves the list when approved).
  const [deletionApprovalNote, setDeletionApprovalNote] = useState<string | null>(null)
  // The server's sentence when it refuses an approval (a wait was added since the
  // request was filed, and so on). Shown under the queue, never in an alert.
  const [deletionApprovalRefusal, setDeletionApprovalRefusal] = useState<string | null>(null)
  useEffect(() => {
    if (!deletionApprovalRefusal) return undefined
    const timer = window.setTimeout(() => setDeletionApprovalRefusal(null), 15000)
    return () => window.clearTimeout(timer)
  }, [deletionApprovalRefusal])
  useEffect(() => {
    if (!deletionApprovalNote) return undefined
    const timer = window.setTimeout(() => setDeletionApprovalNote(null), 8000)
    return () => window.clearTimeout(timer)
  }, [deletionApprovalNote])

  // Same filter state the in-progress list reads, so the tab count can apply it.
  const {
    assignee: areaAssignee,
    client: areaClient,
    status: areaStatus,
  } = useFilters()

  const [searchParams, setSearchParams] = useSearchParams()

  // Where this page was opened, and where the app is now. A focus can land
  // after a save and a server round trip ("Start the first one now"), by
  // which time the owner may have moved on: react-router keeps the setter
  // working after unmount, so an unguarded focus would pull them back here.
  const location = useLocation()
  const mountedRef = useRef(false)
  const openedPathnameRef = useRef(location.pathname)
  const pathnameRef = useRef(location.pathname)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])
  useEffect(() => {
    pathnameRef.current = location.pathname
  }, [location.pathname])

  // Point the in-progress list at a freshly-created/generated checklist. Setting
  // `?focus=<id>` both scrolls to the card and auto-expands its (possibly
  // collapsed) group, so the user always sees the new checkable task. Built
  // from the CURRENT params, not ones captured before an await, so it never
  // restores filters changed in the meantime.
  const focusChecklist = (checklistId: string) => {
    if (!mountedRef.current || pathnameRef.current !== openedPathnameRef.current) return
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.set('focus', checklistId)
        return next
      },
      { replace: true },
    )
  }

  const todayDateOnly = localDateOnly()

  // Overdue work, pinned above everything. Derived from `visibleChecklists` —
  // the same list the In-progress list below is built from — so the panel is
  // scoped to the viewer (staff see their own, owners see everything) and never
  // sees a quietly-skipped occurrence. See src/lib/overdueChecklists.ts for why
  // that scoping is NOT repeated here.
  const overdue = useMemo(
    () => overdueChecklists(visibleChecklists, todayDateOnly),
    [visibleChecklists, todayDateOnly],
  )

  // Jump from the pin to the task's card in the list below.
  //
  // The pin is a call to action; the list is the workspace — so an overdue task
  // is shown TWICE, once here and once in its normal place. That duplication is
  // the point: the panel can't be reached by a filter, but the card you actually
  // work in stays where you expect it.
  //
  // Getting there means undoing every piece of view state that could be hiding
  // that card, which is the whole reason overdue work got buried:
  //   - the wrong task-area tab. `?focus=` routes back to In progress via
  //     resolveTaskArea, but only if nothing outranks it — `?focusTemplate=`
  //     does, and it self-clears on a 1.5s timer that a busy tab can starve, so
  //     a stale one would silently swallow the jump. Both go.
  //   - the filter bar (assignee / client / status);
  //   - the list's own search box, cleared by the focus handler inside the
  //     section, where that state lives.
  // The report period is NOT touched: it is a shared, persisted preference the
  // Timesheet also reads, so the focused row is exempted from it in
  // `filterInProgressChecklists` instead. See `InProgressScope.focusId`.
  const openOverdueChecklist = (checklist: Checklist) => {
    const next = new URLSearchParams(searchParams)
    next.set('focus', checklist.id)
    next.delete('area')
    next.delete('focusTemplate')
    next.delete('assignee')
    next.delete('client')
    next.delete('status')
    setSearchParams(next, { replace: true })
  }

  // ---- Which area is open ------------------------------------------------
  // DERIVED from the URL, not stored in state, so a deep link always wins and
  // there is no flash from an effect correcting it after paint.
  //
  // Deep links MUST be able to switch area or they silently do nothing: a
  // `?focusTemplate=` link (from the Plans page's "set up checklists" card)
  // targets RepeatingTasksManager, which isn't even mounted unless its tab is
  // open. Same for `?focus=`, which targets the in-progress list.
  const activeArea = resolveTaskArea({
    areaParam: searchParams.get('area'),
    focusChecklist: searchParams.get('focus'),
    focusTemplate: searchParams.get('focusTemplate'),
  })

  // The checklist a `?focus=` jump landed on, HELD after the param clears
  // itself (~1.5 s later, so the scroll does not re-fire). The list admits the
  // focused row past the report period and the filters; before this hold that
  // lasted only while the param was in the URL, so a jump to a finished step
  // from an earlier month showed the card for a moment and then dropped it
  // again: the Dashboard's "Open step" looked like it did nothing
  // (featreq-9c818fca). The shared report period is never touched.
  //
  // Held only while the view the jump landed in is unchanged: the filter set
  // (area, assignee, client, status, report period) is captured with it, and
  // the hold is released the moment any of them changes - or the search box is
  // typed in, or another jump arrives - so a held row never leaks past a filter
  // the person has since chosen, nor into the tab count.
  const focusParam = searchParams.get('focus')
  const focusViewKey = JSON.stringify([
    searchParams.get('area'),
    areaAssignee,
    areaClient,
    areaStatus,
    reportPeriod.preset,
    reportPeriod.from,
    reportPeriod.to,
  ])
  const [heldFocus, setHeldFocus] = useState<{ id: string; viewKey: string } | null>(
    focusParam ? { id: focusParam, viewKey: focusViewKey } : null,
  )
  if (focusParam && (heldFocus?.id !== focusParam || heldFocus.viewKey !== focusViewKey)) {
    setHeldFocus({ id: focusParam, viewKey: focusViewKey })
  } else if (!focusParam && heldFocus && heldFocus.viewKey !== focusViewKey) {
    setHeldFocus(null)
  }
  // Every jump - even a second one to the same task - counts, so a group the
  // person folded after the first opens again for the next (`ChecklistGroup`).
  const [seenFocusParam, setSeenFocusParam] = useState<string | null>(focusParam)
  const [focusJump, setFocusJump] = useState(0)
  if (focusParam !== seenFocusParam) {
    setSeenFocusParam(focusParam)
    if (focusParam) setFocusJump((count) => count + 1)
  }
  const heldFocusId = heldFocus?.id ?? null
  const admittedFocusId = focusParam ?? heldFocusId

  const setArea = (next: TaskArea) => {
    setHeldFocus(null)
    const params = new URLSearchParams(searchParams)
    // 'progress' is the default, so keep it out of the URL — a bare
    // /checklists link should land somewhere sensible, not carry state.
    if (next === 'progress') params.delete('area')
    else params.set('area', next)
    // Area-scoped params from another area would be dead weight (and could
    // yank the user straight back out of the tab they just picked).
    params.delete('focus')
    params.delete('focusTemplate')
    setSearchParams(params, { replace: true })
  }

  // Counts per area. `data.checklistTemplates` is already role-scoped by the
  // server, so these read correctly for staff as well as the owner.
  //
  // The In-progress count applies the SAME report period + filters the list
  // does. It previously used the raw total, which made the tab claim 568 above
  // a body showing 13 whenever the report period was narrow — the count has to
  // describe what is actually under it or it is just noise. Search text is
  // excluded on purpose: the search box shows its own "N of M", and a tab count
  // that moved on every keystroke would be worse than useless.
  const inProgressCount = useMemo(
    () =>
      filterInProgressChecklists(visibleChecklists, {
        reportPeriod,
        assignee: areaAssignee,
        client: areaClient,
        status: areaStatus,
        today: localDateOnly(),
        // The list admits the focused (or held) row past the report period; the
        // count has to admit it too, or it contradicts what is under it.
        focusId: admittedFocusId,
      }).length,
    [visibleChecklists, reportPeriod, areaAssignee, areaClient, areaStatus, admittedFocusId],
  )
  // Completed history. Built from `data.checklists` (the server's client-scoped
  // feed), NOT `visibleChecklists` — that one is already narrowed to "mine",
  // which would hide from an accountant exactly the colleagues' work this tab is
  // supposed to show them. The people-level narrowing is `completedTaskRows`'s
  // job, and it is the same rule the open-tasks badge uses.
  const completedRows = useMemo(
    () =>
      completedTaskRows({
        checklists: data.checklists,
        viewerId: activeEmployeeId,
        isOwner: ownerMode,
        staffRole: effectiveUser?.staffRole,
        checklistTemplates: data.checklistTemplates,
        employees: data.employees,
      }),
    [
      data.checklists,
      data.checklistTemplates,
      data.employees,
      activeEmployeeId,
      ownerMode,
      effectiveUser?.staffRole,
    ],
  )

  const areaCounts: Record<TaskArea, number> = {
    progress: inProgressCount,
    repeating: data.checklistTemplates.filter((t) => !t.isStandard).length,
    standard: data.checklistTemplates.filter((t) => t.isStandard).length,
    completed: completedRows.length,
  }

  // The unified "+ New" dropdown. Mode controls whether the create form is in
  // one-time or repeating shape; both paths render the SAME NewTaskForm.
  const [createMode, setCreateMode] = useState<CreateMode>(null)
  // Why "Start the first one now" did not start anything, shown under the form.
  const startFirstNote = useStartFirstNote(data.checklists)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement | null>(null)

  // Close the dropdown when clicking outside.
  useEffect(() => {
    if (!menuOpen) return
    const onDocClick = (event: MouseEvent) => {
      if (!menuRef.current) return
      if (menuRef.current.contains(event.target as Node)) return
      setMenuOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [menuOpen])

  const handleCreateOneTime = async (payload: {
    title: string
    clientId: string
    assigneeId: string
    dueDate: string
    categoryId?: string | null
    items: Array<Pick<ChecklistTemplateItem, 'label' | 'subItems'>>
  }) => {
    const created = await createChecklist(payload)
    if (created) focusChecklist(created.id)
    setCreateMode(null)
  }

  // "Generate a task now" on a template row — materializes a Stage-1 instance
  // and focuses it so its group auto-expands.
  const handleGenerateNow = async (templateId: string, opts?: { dueDate?: string }) => {
    const created = await generateChecklistFromTemplate(templateId, opts)
    if (created) focusChecklist(created.id)
  }

  const handleCreateRepeating = async (
    template: Omit<ChecklistTemplate, 'id'>,
    startFirstNow: boolean,
  ) => {
    const { id, createdAt, saved } = addChecklistTemplate(template)
    setCreateMode(null)
    startFirstNote.dismiss()
    // "Start the first one now" starts the recipe's REAL Step 1 (its own due
    // date, step fields, Board column, sub-steps), so finishing it hands off to
    // Step 2. It used to make a plain one-off checklist due today, which ended
    // at the last step and was later joined by the recipe's own Step 1
    // (featreq-8b54d117). See src/lib/recipeFirstStep.ts.
    if (!startFirstNow) return
    const result = await startFirstRecipeStep({
      template: { ...template, createdAt },
      templateId: id,
      saved,
      generate: generateChecklistFromTemplate,
    })
    if (!result) return
    if ('started' in result) focusChecklist(result.started.id)
    else startFirstNote.show(id, result.note)
  }

  return (
    <section className="content-grid one-column" id="checklists">
      {/* First thing on the page, OUTSIDE the Tasks panel — so no tab, filter,
          group-by or collapsed section can put it out of sight. */}
      <OverduePinnedPanel
        checklists={overdue}
        clients={data.clients}
        employees={data.employees}
        onOpen={openOverdueChecklist}
        todayDateOnly={todayDateOnly}
      />
      {/* The approver queue is shown to ANY user who is the approver of ≥1
          pending edit (the server already scopes the list: owner sees all,
          staff see only edits routed to them). */}
      <PendingTaskEditsSection
        edits={pendingTaskEdits}
        checklists={visibleChecklists}
        clients={data.clients}
        employees={data.employees}
        onApprove={approvePendingTaskEdit}
        onReject={rejectPendingTaskEdit}
      />
      {ownerMode ? (
        <PendingDeletionsSection
          checklists={visibleChecklists}
          clients={data.clients}
          employees={data.employees}
          onApprove={approveChecklistDeletion}
          onReject={rejectChecklistDeletion}
          itemRequests={itemDeletionRequests}
          onApproveItem={async (requestId, scope) => {
            setDeletionApprovalRefusal(null)
            let result: Awaited<ReturnType<typeof approveItemDeletion>>
            try {
              result = await approveItemDeletion(requestId, scope)
            } catch (error) {
              // A refusal (the App has already reloaded the list and the workspace):
              // say why, right under the queue.
              if (error instanceof ApiError) {
                setDeletionApprovalRefusal(error.message)
                return
              }
              throw error
            }
            // A "This + all future" approval says what it removed, in the same
            // sentence the owner's own series delete shows.
            if (result) setDeletionApprovalNote(seriesDeleteNotice(result, data.checklists))
          }}
          onRejectItem={async (requestId) => {
            setDeletionApprovalRefusal(null)
            await rejectItemDeletion(requestId)
          }}
        />
      ) : null}
      {deletionApprovalNote ? (
        <p className="series-scope-text" role="status">
          {deletionApprovalNote}
        </p>
      ) : null}
      {deletionApprovalRefusal ? (
        <p className="waiting-editor-error" role="alert">
          {deletionApprovalRefusal}
        </p>
      ) : null}
      <section className="panel">
        <div className="section-heading">
          <div>
            <h2>Tasks</h2>
          </div>
          {ownerMode ? (
            <div className="new-task-menu" ref={menuRef}>
              <button
                type="button"
                className="primary-action"
                onClick={() => setMenuOpen((value) => !value)}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
              >
                <Plus size={14} />
                New
                <ChevronDown size={14} />
              </button>
              {menuOpen ? (
                <div className="new-task-menu-popover" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    className="new-task-menu-item"
                    onClick={() => {
                      setCreateMode('one-time')
                      setMenuOpen(false)
                    }}
                  >
                    <strong>One-time task</strong>
                    <span>For a single thing that needs to get done once.</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="new-task-menu-item"
                    onClick={() => {
                      setCreateMode('repeating')
                      setMenuOpen(false)
                    }}
                  >
                    <strong>Repeating task</strong>
                    <span>For something that comes back on a schedule.</span>
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            // Staff can create ONE-TIME tasks for their assigned clients.
            // Repeating templates stay owner-only (firm-standard recurring work).
            <button
              type="button"
              className="primary-action"
              onClick={() => setCreateMode('one-time')}
            >
              <Plus size={14} />
              New task
            </button>
          )}
        </div>

        {/* In progress / Repeating / Standard. Lives in the Tasks panel header
            so the "+ New" button stays reachable from every area. */}
        <div className="task-area-tabs" role="tablist" aria-label="Task areas">
          {TASK_AREAS.map((area, index) => {
            const isActive = area.key === activeArea
            const count = areaCounts[area.key]
            const classes = [
              'task-area-tab',
              isActive ? 'is-active' : '',
              count === 0 ? 'is-empty' : '',
            ]
              .filter(Boolean)
              .join(' ')
            return (
              <button
                key={area.key}
                type="button"
                role="tab"
                id={`task-tab-${area.key}`}
                aria-selected={isActive}
                aria-controls={`task-panel-${area.key}`}
                tabIndex={isActive ? 0 : -1}
                onKeyDown={(event) => {
                  const last = TASK_AREAS.length - 1
                  let next: number
                  switch (event.key) {
                    case 'ArrowLeft': next = index === 0 ? last : index - 1; break
                    case 'ArrowRight': next = index === last ? 0 : index + 1; break
                    case 'Home': next = 0; break
                    case 'End': next = last; break
                    default: return
                  }
                  event.preventDefault()
                  const nextArea = TASK_AREAS[next].key
                  setArea(nextArea)
                  document.getElementById(`task-tab-${nextArea}`)?.focus()
                }}
                className={classes}
                onClick={() => setArea(area.key)}
              >
                {area.label}
                <span className="task-area-tab-count">{count}</span>
              </button>
            )
          })}
        </div>

        {createMode && (ownerMode || createMode === 'one-time') ? (
          <NewTaskForm
            mode={createMode}
            activeEmployeeId={activeEmployeeId}
            clients={data.clients}
            employees={data.employees}
            role={role}
            onCancel={() => setCreateMode(null)}
            onCreateOneTime={handleCreateOneTime}
            onCreateRepeating={handleCreateRepeating}
          />
        ) : null}
        {startFirstNote.text ? (
          <p className="series-scope-text" role="status">
            {startFirstNote.text}{' '}
            <button type="button" className="link-action" onClick={startFirstNote.dismiss}>
              Dismiss
            </button>
          </p>
        ) : null}

        <TaskAreaPanel area="progress" activeArea={activeArea}>
          <ChecklistInProgressSection
            activeEmployeeId={activeEmployeeId}
            checklists={visibleChecklists}
            checklistTemplates={data.checklistTemplates}
            clients={data.clients}
            employees={data.employees}
            onAddSubItem={addSubItem}
            onAddSubSubItem={addSubSubItem}
            onBulkAddItems={bulkAddChecklistItems}
            onDeleteChecklist={deleteChecklist}
            onDeleteItem={deleteChecklistItem}
            onRemoveSubItem={removeSubItem}
            onRemoveSubSubItem={removeSubSubItem}
            onReorderItems={reorderChecklistItems}
            onSetViewers={setChecklistViewers}
            onToggle={toggleChecklistItem}
            onToggleSubItem={toggleSubItem}
            onUpdateSubItemWaiting={updateSubItemWaiting}
            onToggleSubSubItem={toggleSubSubItem}
            onUpdateItem={updateChecklistItem}
            ownerMode={ownerMode}
            role={role}
            timeEntries={data.timeEntries}
            heldFocusId={heldFocusId}
            focusJump={focusJump}
            onReleaseHeldFocus={() => setHeldFocus(null)}
          />
        </TaskAreaPanel>
      </section>

      {/* Outside the Tasks panel, like the other area managers — the tabs live
          in that panel's header but each area renders its own panel below. */}
      <TaskAreaPanel area="completed" activeArea={activeArea}>
        <CompletedTasksSection
          rows={completedRows}
          clients={data.clients}
          employees={ownerMode ? [...data.employees, ...(data.inactiveEmployees ?? [])] : data.employees}
        />
      </TaskAreaPanel>

      <TaskAreaPanel area="repeating" activeArea={activeArea}>
        {ownerMode ? (
          <RepeatingTasksManager
            clients={data.clients}
            employees={data.employees}
            onAddItem={addChecklistTemplateItem}
            onAddStage={addTemplateStage}
            onAddSubItem={addChecklistTemplateSubItem}
            onAddSubSubItem={addChecklistTemplateSubSubItem}
            onApplyToClient={applyTemplateToClient}
            onBulkAddItems={bulkAddChecklistTemplateItems}
            onDeleteItem={removeChecklistTemplateItem}
            onDeleteTemplate={deleteChecklistTemplate}
            onDuplicate={duplicateChecklistTemplate}
            onGenerateNow={handleGenerateNow}
            onPatchStage={patchTemplateStage}
            onRemoveSubItem={removeChecklistTemplateSubItem}
            onRemoveSubSubItem={removeChecklistTemplateSubSubItem}
            onRemoveStage={removeTemplateStage}
            onReorderItems={reorderChecklistTemplateItems}
            onReorderStages={reorderTemplateStages}
            onSetItemAssignee={setChecklistTemplateItemAssignee}
            onSetItemDueDate={setChecklistTemplateItemDueDate}
            onSetViewers={setTemplateViewers}
            onUpdateItem={updateChecklistTemplateItem}
            onUpdateSubItem={updateChecklistTemplateSubItem}
            onUpdateSubSubItem={updateChecklistTemplateSubSubItem}
            onUpdateTemplate={updateChecklistTemplate}
            templates={data.checklistTemplates}
          />
        ) : (
          <StaffRecurringTemplatesView data={data} />
        )}
      </TaskAreaPanel>

      <TaskAreaPanel area="standard" activeArea={activeArea}>
        {ownerMode ? (
          <StandardTemplatesManager
            clients={data.clients}
            employees={data.employees}
            onAddItem={addChecklistTemplateItem}
            onAddStage={addTemplateStage}
            onAddSubItem={addChecklistTemplateSubItem}
            onAddSubSubItem={addChecklistTemplateSubSubItem}
            onApplyToClient={applyTemplateToClient}
            onBulkAddItems={bulkAddChecklistTemplateItems}
            onCreateStandard={createStandardTemplate}
            onDeleteItem={removeChecklistTemplateItem}
            onDeleteTemplate={deleteChecklistTemplate}
            onPatchStage={patchTemplateStage}
            onRemoveStage={removeTemplateStage}
            onRemoveSubItem={removeChecklistTemplateSubItem}
            onRemoveSubSubItem={removeChecklistTemplateSubSubItem}
            onReorderItems={reorderChecklistTemplateItems}
            onReorderStages={reorderTemplateStages}
            onSetItemAssignee={setChecklistTemplateItemAssignee}
            onSetItemDueDate={setChecklistTemplateItemDueDate}
            onSetViewers={setTemplateViewers}
            onUpdateItem={updateChecklistTemplateItem}
            onUpdateSubItem={updateChecklistTemplateSubItem}
            onUpdateSubSubItem={updateChecklistTemplateSubSubItem}
            onUpdateTemplate={updateChecklistTemplate}
            templates={data.checklistTemplates}
          />
        ) : (
          <StaffStandardTemplatesView
            templates={data.checklistTemplates}
            employees={data.employees}
            // Accountants only — a bookkeeper still asks an owner. `visibleClients`
            // is already scoped to this person's assignments, and the server
            // re-checks it, so a stale client list can't widen anything.
            canApply={effectiveUser?.staffRole === 'Accountant'}
            clients={visibleClients}
            onApplyToClient={applyTemplateToClient}
          />
        )}
      </TaskAreaPanel>

      {ownerMode ? (
        <RecycleBinSection
          clients={data.clients}
          employees={data.employees}
          onEmptyBin={emptyChecklistRecycleBin}
          onRestore={restoreChecklist}
          recycledChecklists={data.recycledChecklists ?? []}
        />
      ) : null}
    </section>
  )
}

/**
 * Overdue work, pinned to the top of the Checklists page.
 *
 * The reported problem was that overdue tasks "can get buried" — behind the
 * task-area tabs, the filter bar, the report period, a collapsed group, or
 * simply a long list. So this panel deliberately reads NONE of that state: it
 * is handed the already-scoped overdue list and renders it, or renders nothing.
 *
 * Nothing is the good state. An empty overdue list means the panel is absent —
 * no "all caught up" banner, because a banner that appears every day is
 * furniture, and furniture is what people stop seeing.
 *
 * Loud, but in the app's own voice: the red left rule and the red count are the
 * same danger language the Board's overdue chip and the due cue on a card
 * already use. Not a modal and not a toast — this is a standing call to action,
 * not an interruption, and it must still be there tomorrow morning.
 *
 * COLLAPSED by default (Alex's revision, 2026-08-18: "we don't need it to be
 * so much"): the standing element is one slim bar — Overdue + the count — and
 * the rows appear only when it is expanded. The count is the signal; the list
 * is on demand. Collapse state is deliberately per-mount, not persisted: every
 * visit starts at the quiet bar.
 */
function OverduePinnedPanel({
  checklists,
  clients,
  employees,
  onOpen,
  todayDateOnly,
}: {
  /** Already overdue, already viewer-scoped, already oldest-first. */
  checklists: Checklist[]
  clients: Client[]
  employees: Employee[]
  onOpen: (checklist: Checklist) => void
  todayDateOnly: string
}) {
  // State before the empty-return so hook order survives the list emptying
  // while mounted (finishing the last overdue task removes the panel).
  const [expanded, setExpanded] = useState(false)
  if (checklists.length === 0) return null

  return (
    <section className="panel overdue-pin" aria-labelledby="overdue-pin-heading">
      <button
        type="button"
        className="overdue-pin-heading"
        aria-expanded={expanded}
        aria-controls="overdue-pin-list"
        onClick={() => setExpanded((current) => !current)}
      >
        <AlertTriangle size={18} aria-hidden="true" />
        {/* A span, not an h2 — headings are not valid inside a <button>. The
            section's accessible name still comes from this via aria-labelledby. */}
        <span id="overdue-pin-heading" className="overdue-pin-title-text">
          Overdue
        </span>
        <span className="overdue-pin-count">{checklists.length}</span>
        {expanded ? (
          <ChevronDown size={16} aria-hidden="true" />
        ) : (
          <ChevronRight size={16} aria-hidden="true" />
        )}
      </button>
      {expanded ? (
        <ul className="overdue-pin-list" id="overdue-pin-list">
        {checklists.map((checklist) => {
          const due = effectiveChecklistDue(checklist)
          return (
            <li key={checklist.id}>
              <button
                type="button"
                className="overdue-pin-row"
                onClick={() => onOpen(checklist)}
              >
                <span className="overdue-pin-client">
                  {clientName(clients, checklist.clientId)}
                </span>
                <span className="overdue-pin-title">{checklist.title}</span>
                <span className="overdue-pin-meta">
                  <span>Due {shortDate.format(new Date(`${due}T12:00:00`))}</span>
                  <span className="overdue-pin-late">{dueDateLabel(due, todayDateOnly)}</span>
                  <span>{employeeName(employees, checklist.assigneeId)}</span>
                </span>
              </button>
            </li>
          )
        })}
        </ul>
      ) : null}
    </section>
  )
}

/**
 * Read-only view of the RECURRING checklists the owner set up for the clients
 * this team member is assigned to (the server already scopes `checklistTemplates`
 * to those clients). Grouped by client, collapsible, searchable, each template
 * showing its cadence + next due date and its steps — so staff can see what's
 * coming up on their clients and don't re-create a recurring checklist that
 * already exists. Writes stay with the owner; adding items happens on the live
 * (generated) checklist instance. Renders nothing when there are none.
 */
function StaffRecurringTemplatesView({ data }: { data: AppData }) {
  const { clients, employees, checklistTemplates } = data
  const [query, setQuery] = useState('')
  const [openClients, setOpenClients] = useState<Set<string>>(new Set())

  // Soonest upcoming occurrence per template, so each row can show "next: <date>".
  const nextDueByTemplate = useMemo(() => {
    const today = localDateOnly()
    const ghosts = projectUpcomingChecklists(data, {
      fromDateOnly: today,
      horizonEndDateOnly: addDays(today, 120),
    })
    const map = new Map<string, string>()
    for (const ghost of ghosts) {
      if (!ghost.templateId) continue
      const current = map.get(ghost.templateId)
      if (!current || ghost.dueDate < current) map.set(ghost.templateId, ghost.dueDate)
    }
    return map
  }, [data])

  const groups = useMemo(() => {
    const byClient = new Map<
      string,
      { clientId: string; clientName: string; templates: ChecklistTemplate[] }
    >()
    for (const template of checklistTemplates) {
      if (template.isStandard) continue
      const group = byClient.get(template.clientId) ?? {
        clientId: template.clientId,
        clientName: clientName(clients, template.clientId),
        templates: [],
      }
      group.templates.push(template)
      byClient.set(template.clientId, group)
    }
    const list = [...byClient.values()]
    list.forEach((group) => group.templates.sort((a, b) => a.title.localeCompare(b.title)))
    return list.sort((a, b) => a.clientName.localeCompare(b.clientName))
  }, [checklistTemplates, clients])

  // featreq-60f24838: a retired client's repeating setups are hidden here
  // WHETHER OR NOT anything is typed. The general rule is that an empty query
  // leaves a base list alone, because history must keep its subject — but these
  // are templates, i.e. work the app intends to KEEP generating, and a retired
  // client has none. Hiding them only while someone typed left the retired
  // names sitting in the list the moment the search box was cleared. This is
  // the base list for the count and the empty check too, so the header can
  // never promise more setups than the list shows.
  const liveGroups = useMemo(() => {
    const inactiveIds = inactiveClientIdSet(clients)
    return groups.filter((group) => !inactiveIds.has(group.clientId))
  }, [groups, clients])

  const q = query.trim().toLowerCase()
  const filtered = useMemo(() => {
    if (!q) return liveGroups
    return liveGroups
      .map((group) => {
        if (group.clientName.toLowerCase().includes(q)) return group
        return {
          ...group,
          templates: group.templates.filter((template) =>
            template.title.toLowerCase().includes(q),
          ),
        }
      })
      .filter((group) => group.templates.length > 0)
  }, [liveGroups, q])

  if (liveGroups.length === 0) return null
  const totalTemplates = liveGroups.reduce((sum, group) => sum + group.templates.length, 0)
  const searching = q.length > 0

  const toggleClient = (clientId: string) =>
    setOpenClients((prev) => {
      const next = new Set(prev)
      if (next.has(clientId)) next.delete(clientId)
      else next.add(clientId)
      return next
    })

  return (
    <section className="panel">
      <div className="section-heading">
        <div>
          <p className="section-kicker">Your clients</p>
          <h2>Recurring checklists</h2>
          <p className="section-subtitle">
            The repeating checklists set up for your clients, grouped by client and shown
            read-only. Check here before starting one so you don&apos;t duplicate it — add your
            work on the active checklist once it&apos;s generated.
          </p>
        </div>
      </div>
      <ListSearch
        value={query}
        onChange={setQuery}
        placeholder={`Search ${totalTemplates} recurring checklist${totalTemplates === 1 ? '' : 's'} or client…`}
      />
      {filtered.length === 0 ? (
        <p className="muted-text">No recurring checklists match &ldquo;{query.trim()}&rdquo;.</p>
      ) : (
        <div className="staff-recurring-groups">
          {filtered.map((group) => {
            const open = searching || openClients.has(group.clientId)
            return (
              <div className="staff-recurring-client" key={group.clientId}>
                <button
                  type="button"
                  className="setup-cat-header"
                  aria-expanded={open}
                  onClick={() => toggleClient(group.clientId)}
                >
                  {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  <span className="section-kicker">{group.clientName}</span>
                  <span className="setup-cat-count">
                    {group.templates.length} recurring
                  </span>
                </button>
                {open ? (
                  <ul className="staff-template-list">
                    {group.templates.map((template) => {
                      const nextDue = nextDueByTemplate.get(template.id)
                      return (
                        <StaffStandardTemplateRow
                          key={template.id}
                          template={template}
                          employees={employees}
                          extraMeta={
                            <>
                              {template.frequency
                                ? getChecklistFrequencyLabel(template.frequency)
                                : 'recurring'}
                              {nextDue
                                ? ` · next ${shortDate.format(new Date(`${nextDue}T12:00:00`))}`
                                : ''}
                            </>
                          }
                        />
                      )
                    })}
                  </ul>
                ) : null}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

/**
 * Read-only view of the firm's STANDARD (client-agnostic) checklist blueprints,
 * shown to team members. They can browse the standard steps but cannot edit,
 * apply, or delete — that stays with the owner. Renders nothing when there are
 * no standard templates.
 */
function StaffStandardTemplatesView({
  templates,
  employees,
  canApply,
  clients,
  onApplyToClient,
}: {
  templates: ChecklistTemplate[]
  employees: Employee[]
  /**
   * ACCOUNTANTS may put a blueprint to work themselves; bookkeepers still ask
   * an owner. Comes from `staffRole === 'Accountant'` — NOT from the session
   * `role`, which is only ever 'owner' | 'employee'. The server enforces this
   * independently, so hiding the control is convenience, not the boundary.
   */
  canApply: boolean
  /** Only the clients this person is assigned to; the server re-checks. */
  clients: Client[]
  onApplyToClient: (
    templateId: string,
    payload: { clientId: string; firstDueDate?: string; frequency?: string },
  ) => Promise<void>
}) {
  const standards = useMemo(
    () =>
      templates
        .filter((template) => template.isStandard)
        .slice()
        .sort((a, b) => a.title.localeCompare(b.title)),
    [templates],
  )
  if (standards.length === 0) return null
  return (
    <section className="panel">
      <div className="section-heading">
        <div>
          <p className="section-kicker">Blueprints</p>
          <h2>Standard templates</h2>
          <p className="section-subtitle">
            {canApply
              ? 'Your firm’s reusable checklist blueprints. The blueprint itself stays read-only — copy one onto a client and that copy is yours to edit.'
              : 'Your firm’s reusable checklist blueprints, shown read-only. Ask an owner to apply one to a client to put it to work.'}
          </p>
        </div>
      </div>
      <ul className="staff-template-list">
        {standards.map((template) => (
          <StaffStandardTemplateRow
            key={template.id}
            template={template}
            employees={employees}
            canApply={canApply}
            clients={clients}
            onApplyToClient={onApplyToClient}
          />
        ))}
      </ul>
    </section>
  )
}

/** One collapsible, read-only template row (title → its steps). `extraMeta`
 *  appends context (e.g. a recurring template's cadence + next due date). */
function StaffStandardTemplateRow({
  template,
  employees,
  extraMeta,
  canApply = false,
  clients = [],
  onApplyToClient,
}: {
  template: ChecklistTemplate
  employees: Employee[]
  extraMeta?: React.ReactNode
  canApply?: boolean
  clients?: Client[]
  onApplyToClient?: (
    templateId: string,
    payload: { clientId: string; firstDueDate?: string; frequency?: string },
  ) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const stages = ensureTemplateStages(template).stages
  const totalSteps = stages.reduce((sum, stage) => sum + stage.items.length, 0)
  const multiStage = stages.length > 1
  return (
    <li className="staff-template-row">
      <button
        type="button"
        className="staff-template-summary"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <strong>{template.title}</strong>
        <span className="staff-template-meta">
          {totalSteps} step{totalSteps === 1 ? '' : 's'}
          {multiStage ? ` · ${stages.length} hand-off steps` : ''}
          {extraMeta ? <> · {extraMeta}</> : null}
        </span>
      </button>
      {/* Accountants can put a blueprint to work without waiting on an owner.
          The list is already only their assigned clients, and the server
          re-checks both that and "standard only" — this control is the
          convenience, not the boundary. */}
      {canApply && onApplyToClient && clients.length > 0 ? (
        <div className="staff-template-actions">
          <ApplyToClientControl
            clients={clients}
            label="Copy to client…"
            title="Copy this standard checklist onto one of your clients — the copy is yours to edit, the blueprint stays unchanged"
            onApply={(clientId) =>
              onApplyToClient(template.id, { clientId, frequency: template.frequency })
            }
          />
        </div>
      ) : null}
      {open ? (
        <div className="staff-template-body">
          {totalSteps === 0 ? (
            <p className="muted-text">No steps defined yet.</p>
          ) : (
            stages.map((stage) => (
              <div key={stage.id} className="staff-template-stage">
                {multiStage ? (
                  <p className="staff-template-stage-name">
                    {stage.name}
                    {stage.assigneeId ? ` · ${employeeName(employees, stage.assigneeId)}` : ''}
                  </p>
                ) : null}
                <ul className="staff-template-steps">
                  {stage.items.map((item) => (
                    <li key={item.id}>
                      {item.label}
                      {item.subItems && item.subItems.length > 0 ? (
                        <ul className="staff-template-substeps">
                          {item.subItems.map((sub) => (
                            <li key={sub.id}>{sub.title}</li>
                          ))}
                        </ul>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </div>
      ) : null}
    </li>
  )
}

/**
 * Owner-only recycle bin. Lists every soft-deleted checklist with a Restore
 * action, plus a single "Empty bin" button that permanently purges them all.
 * Collapsed by default so the bottom of the Checklists page stays clean; the
 * pill in the header counts what's inside so an owner sees at a glance
 * whether there's anything to clean up.
 */
/**
 * Owner-only queue of checklists a staff member has asked to delete. Sits at
 * the top of the Checklists page; each row offers Approve (soft-delete to bin)
 * or Reject (clear the request). Hidden entirely when there are none pending.
 */
function PendingDeletionsSection({
  checklists,
  clients,
  employees,
  onApprove,
  onReject,
  itemRequests,
  onApproveItem,
  onRejectItem,
}: {
  checklists: Checklist[]
  clients: Client[]
  employees: Employee[]
  onApprove: (checklistId: string) => Promise<void>
  onReject: (checklistId: string) => Promise<void>
  itemRequests: ItemDeletionRequest[]
  onApproveItem: (requestId: string, scope: 'checklist' | 'series') => Promise<void>
  onRejectItem: (requestId: string) => Promise<void>
}) {
  const pending = checklists
    .filter(checklistHasPendingDeletionRequest)
    .sort((a, b) =>
      (b.deletionRequestedAt ?? '').localeCompare(a.deletionRequestedAt ?? ''),
    )
  const pendingItems = [...itemRequests].sort((a, b) =>
    String(b.requestedAt ?? '').localeCompare(String(a.requestedAt ?? '')),
  )
  const total = pending.length + pendingItems.length
  if (total === 0) return null

  const checklistTitleFor = (checklistId: string) =>
    checklists.find((c) => c.id === checklistId)?.title ?? 'a task'

  return (
    <section className="panel">
      <div className="section-heading">
        <div>
          <h2>Deletion requests</h2>
          <p className="section-subtitle">
            A bookkeeper asked to delete these. Approve a whole task to move it to the recycle bin,
            or approve a single item to remove just that item. Reject to keep things as they are.
          </p>
        </div>
        <span className="status-pill">{total}</span>
      </div>
      {pending.length > 0 ? (
        <ul
          className="pending-deletions-list"
          style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}
        >
          {pending.map((checklist) => (
            <li
              key={checklist.id}
              className="pending-deletion-item"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '8px 0',
                borderTop: '1px solid var(--border-subtle, #eee)',
              }}
            >
              <div>
                <strong>{checklist.title}</strong>
                <div className="checklist-meta-line">
                  {clientName(clients, checklist.clientId)} ·{' '}
                  Requested by{' '}
                  {checklist.deletionRequestedBy
                    ? employeeName(employees, checklist.deletionRequestedBy)
                    : 'a team member'}{' '}
                  ·{' '}
                  {checklist.deletionRequestedAt
                    ? shortDate.format(new Date(checklist.deletionRequestedAt))
                    : 'recently'}
                </div>
              </div>
              <div style={{ display: 'inline-flex', gap: 8 }}>
                <button
                  type="button"
                  className="secondary-action danger"
                  onClick={() => void onApprove(checklist.id)}
                  title="Approve — move this task to the recycle bin"
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="secondary-action"
                  onClick={() => void onReject(checklist.id)}
                  title="Reject — keep this task active"
                >
                  Reject
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {pendingItems.length > 0 ? (
        <>
          <p className="section-subtitle" style={{ marginTop: pending.length > 0 ? 16 : 0 }}>
            Item deletions
          </p>
          <ul
            className="pending-deletions-list"
            style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}
          >
            {pendingItems.map((req) => {
              // Approving would finish a step that is waiting, so the server
              // would refuse it. Ask the same simulation up front and say why.
              const approveItem = checklists
                .find((c) => c.id === req.checklistId)
                ?.items.find((entry) => entry.id === req.itemId)
              // (An open wait on the step, or beneath it for a whole step: the same
              // answer the server gives, so a disabled Approve is never a surprise.)
              const approveHasOpenWait =
                deletionOpenWaitRefusal(
                  approveItem,
                  req.subItemId ?? undefined,
                  req.subSubItemId ?? undefined,
                ) !== null
              const approveBlocked =
                approveHasOpenWait ||
                removalWouldCompleteWaitingStep(
                  approveItem,
                  req.subItemId ?? undefined,
                  req.subSubItemId ?? undefined,
                )
              return (
              <li
                key={req.id}
                className="pending-deletion-item"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '8px 0',
                  borderTop: '1px solid var(--border-subtle, #eee)',
                }}
              >
                <div>
                  <strong>{req.label || '(item)'}</strong>
                  <span className="checklist-meta-line" style={{ marginLeft: 8 }}>
                    {req.scope === 'series' ? 'This + all future' : 'This checklist only'}
                  </span>
                  <div className="checklist-meta-line">
                    {clientName(clients, req.clientId)} · in &ldquo;{checklistTitleFor(req.checklistId)}
                    &rdquo; · Requested by{' '}
                    {req.requestedByName ||
                      (req.requestedBy ? employeeName(employees, req.requestedBy) : 'a team member')}{' '}
                    ·{' '}
                    {req.requestedAt ? shortDate.format(new Date(req.requestedAt)) : 'recently'}
                  </div>
                </div>
                <div style={{ display: 'inline-flex', gap: 8 }}>
                  <button
                    type="button"
                    className="secondary-action danger"
                    disabled={approveBlocked}
                    onClick={() => void onApproveItem(req.id, req.scope ?? 'checklist')}
                    title={
                      approveHasOpenWait
                        ? STEP_HAS_OPEN_WAIT_MESSAGE
                        : approveBlocked
                        ? REMOVAL_WOULD_COMPLETE_WAITING_STEP
                        : req.scope === 'series'
                          ? 'Approve — remove this step here and from the recurring checklist and upcoming copies'
                          : 'Approve — remove this item'
                    }
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    className="secondary-action"
                    onClick={() => void onRejectItem(req.id)}
                    title="Reject — keep this item"
                  >
                    Reject
                  </button>
                </div>
              </li>
              )
            })}
          </ul>
        </>
      ) : null}
    </section>
  )
}

/**
 * Queue of task edits routed to the current user for approval (a non-creator
 * edited someone else's task). Shown to any user who is the approver of ≥1
 * pending edit (the server scopes the list: owner sees all, staff see only
 * edits routed to them). Each row: task title + client, requester, the readable
 * summary, and Approve / Reject. Hidden entirely when there's nothing pending.
 */
function PendingTaskEditsSection({
  edits,
  checklists,
  clients,
  employees,
  onApprove,
  onReject,
}: {
  edits: PendingTaskEdit[]
  checklists: Checklist[]
  clients: Client[]
  employees: Employee[]
  onApprove: (editId: string) => Promise<void>
  onReject: (editId: string) => Promise<void>
}) {
  const pending = [...edits].sort((a, b) =>
    String(b.requestedAt ?? '').localeCompare(String(a.requestedAt ?? '')),
  )
  if (pending.length === 0) return null

  const checklistFor = (checklistId: string) => checklists.find((c) => c.id === checklistId)

  return (
    <section className="panel">
      <div className="section-heading">
        <div>
          <h2>Edits awaiting your approval</h2>
          <p className="section-subtitle">
            A team member proposed changes to a task you created. Approve to apply the change, or
            reject to discard it — the task stays as-is until you decide.
          </p>
        </div>
        <span className="status-pill">{pending.length}</span>
      </div>
      <ul
        className="pending-deletions-list"
        style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}
      >
        {pending.map((edit) => {
          const target = checklistFor(edit.checklistId)
          const title = target?.title ?? 'a task'
          const clientLabel = target ? clientName(clients, target.clientId) : ''
          return (
            <li
              key={edit.id}
              className="pending-deletion-item"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '8px 0',
                borderTop: '1px solid var(--border-subtle, #eee)',
              }}
            >
              <div>
                <strong>{title}</strong>
                <div className="checklist-meta-line">
                  {clientLabel ? `${clientLabel} · ` : ''}
                  Requested by{' '}
                  {edit.requestedByName ||
                    (edit.requestedBy ? employeeName(employees, edit.requestedBy) : 'a team member')}
                </div>
                <div className="checklist-meta-line pending-edit-summary">{edit.summary}</div>
              </div>
              <div style={{ display: 'inline-flex', gap: 8 }}>
                <button
                  type="button"
                  className="primary-action"
                  onClick={() => void onApprove(edit.id)}
                  title="Approve — apply this change"
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="secondary-action"
                  onClick={() => void onReject(edit.id)}
                  title="Reject — discard this change"
                >
                  Reject
                </button>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function RecycleBinSection({
  clients,
  employees,
  onEmptyBin,
  onRestore,
  recycledChecklists,
}: {
  clients: Client[]
  employees: Employee[]
  onEmptyBin: () => Promise<void>
  onRestore: (checklistId: string) => Promise<RestoreOutcome>
  recycledChecklists: Checklist[]
}) {
  const [open, setOpen] = useState(false)
  // A refused restore's sentence, under its row (e.g. the step's cycle exists again).
  const [restoreError, setRestoreError] = useState<{ id: string; text: string } | null>(null)
  const restore = async (checklistId: string) => {
    setRestoreError(null)
    const outcome = await onRestore(checklistId)
    if (!outcome.ok) setRestoreError({ id: checklistId, text: outcome.message })
  }
  const count = recycledChecklists.length

  const handleEmpty = () => {
    if (count === 0) return
    const confirmed = window.confirm(
      `Empty the recycle bin?\n\n${count} task${count === 1 ? '' : 's'} will be permanently deleted. This cannot be undone. Time entries logged against them are kept either way.`,
    )
    if (confirmed) {
      void onEmptyBin()
    }
  }

  // Newest deletions first so the most recent cleanup is what the owner sees.
  const sorted = [...recycledChecklists].sort((a, b) => {
    const aTime = a.deletedAt ?? ''
    const bTime = b.deletedAt ?? ''
    return bTime.localeCompare(aTime)
  })

  return (
    <section className="panel">
      <div className="section-heading">
        <button
          type="button"
          className="recycle-bin-toggle"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          style={{
            background: 'transparent',
            border: 0,
            padding: 0,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          <h2 style={{ margin: 0 }}>Recycle bin</h2>
          <span className="status-pill">{count}</span>
        </button>
        {open && count > 0 ? (
          <button
            type="button"
            className="secondary-action danger"
            onClick={handleEmpty}
            title="Permanently delete every task in the bin"
          >
            Empty bin ({count})
          </button>
        ) : null}
      </div>

      {open ? (
        count === 0 ? (
          <p className="checklist-empty-hint">The recycle bin is empty.</p>
        ) : (
          <>
          {/* Remove case (Dashboard / case page) sends every step of a case here
              together; those steps restore together too. */}
          {sorted.some((checklist) => removedCaseSet(checklist, recycledChecklists).length > 1) ? (
            <p className="checklist-meta-line">
              Steps removed with their case come back together: restoring any one of them restores the whole case.
            </p>
          ) : null}
          <ul
            className="recycle-bin-list"
            style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}
          >
            {sorted.map((checklist) => {
              // The other steps removed with this one (same case, same stamp).
              const caseSet = removedCaseSet(checklist, recycledChecklists)
              const withCase = caseSet.length > 1
              return (
              <li
                key={checklist.id}
                className="recycle-bin-item"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '8px 0',
                  borderTop: '1px solid var(--border-subtle, #eee)',
                }}
              >
                <div>
                  <strong>{checklist.title}</strong>
                  <div className="checklist-meta-line">
                    {clientName(clients, checklist.clientId)} ·{' '}
                    {employeeName(employees, checklist.assigneeId)} ·{' '}
                    Deleted{' '}
                    {checklist.deletedAt
                      ? shortDate.format(new Date(checklist.deletedAt))
                      : 'recently'}
                  </div>
                  {withCase ? (
                    <div className="checklist-meta-line">
                      Removed with its case ({stepCountLabel(caseSet.length)}): restoring brings back all of them.
                    </div>
                  ) : null}
                  {restoreError?.id === checklist.id ? (
                    <p className="waiting-editor-error" role="alert">
                      {restoreError.text}
                    </p>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="secondary-action"
                  onClick={() => void restore(checklist.id)}
                  title={
                    withCase
                      ? 'Restore every step of this case to the in-progress list'
                      : 'Restore this task to the in-progress list'
                  }
                >
                  {withCase ? `Restore case (${stepCountLabel(caseSet.length)})` : 'Restore'}
                </button>
              </li>
              )
            })}
          </ul>
          </>
        )
      ) : null}
    </section>
  )
}

function ChecklistInProgressSection({
  activeEmployeeId,
  checklists,
  checklistTemplates,
  clients,
  employees,
  onAddSubItem,
  onAddSubSubItem,
  onBulkAddItems,
  onDeleteChecklist,
  onDeleteItem,
  onRemoveSubItem,
  onRemoveSubSubItem,
  onReorderItems,
  onSetViewers,
  onToggle,
  onToggleSubItem,
  onUpdateSubItemWaiting,
  onToggleSubSubItem,
  onUpdateItem,
  ownerMode,
  role,
  timeEntries,
  heldFocusId = null,
  focusJump = 0,
  onReleaseHeldFocus,
}: {
  activeEmployeeId: string
  checklists: Checklist[]
  checklistTemplates: ChecklistTemplate[]
  clients: Client[]
  employees: Employee[]
  onAddSubItem: (checklistId: string, itemId: string, title: string) => void
  onAddSubSubItem: (
    checklistId: string,
    itemId: string,
    subItemId: string,
    title: string,
  ) => void
  onBulkAddItems: (checklistId: string, labels: string[]) => void
  onDeleteChecklist: (checklistId: string) => Promise<void>
  onDeleteItem: (checklistId: string, itemId: string) => Promise<'filed' | void>
  onRemoveSubItem: (checklistId: string, itemId: string, subItemId: string) => void
  onRemoveSubSubItem: (
    checklistId: string,
    itemId: string,
    subItemId: string,
    subSubItemId: string,
  ) => void
  onReorderItems: (checklistId: string, orderedIds: string[]) => void
  onSetViewers: (
    checklistId: string,
    viewerIds: string[],
    editorIds: string[],
  ) => Promise<void> | void
  onToggle: (checklistId: string, itemId: string) => Promise<void> | void
  onToggleSubItem: (checklistId: string, itemId: string, subItemId: string) => void
  onUpdateSubItemWaiting: (
    checklistId: string,
    itemId: string,
    subItemId: string,
    patch: { waiting?: boolean; waitingOn?: string | null; waitingForChecklistId?: string | null },
  ) => void
  onToggleSubSubItem: (
    checklistId: string,
    itemId: string,
    subItemId: string,
    subSubItemId: string,
  ) => void
  onUpdateItem: (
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
  ) => Promise<void>
  ownerMode: boolean
  role: Role
  timeEntries: TimeEntry[]
  /** The last `?focus=` row, kept in view after the param clears (see the page). */
  heldFocusId?: string | null
  /** Counts jumps, so a second jump to the same row re-opens its group. */
  focusJump?: number
  /** Typing a search releases the held row (the page owns the hold). */
  onReleaseHeldFocus?: () => void
}) {
  const todayDateOnly = localDateOnly()
  const { reportPeriod, setReportPeriod } = useAppContext()
  const { assignee, client, status } = useFilters()
  const [query, setQuery] = useState('')
  const [searchParams, setSearchParams] = useSearchParams()
  const focusId = searchParams.get('focus')
  // Admitted past the period and filters, and opens the group it sits in:
  // the live param, else the held one while no search is typed (featreq-9c818fca).
  const admittedFocusId = focusId ?? (query.trim() ? null : heldFocusId) ?? null
  /** Changes with every jump and every newly admitted row (see `ChecklistGroup`). */
  const focusToken = admittedFocusId ? `${admittedFocusId}#${focusJump}` : null
  const focusTokenIfIn = (rows: Checklist[]) =>
    focusToken && rows.some((c) => c.id === admittedFocusId) ? focusToken : null
  const focusRef = useRef<HTMLElement | null>(null)

  // Group-by choice is persisted in a URL search param (?group=client), the
  // same pattern FilterBar uses with useSearchParams.
  const groupBy: GroupByMode = searchParams.get('group') === 'client' ? 'client' : 'status'
  const setGroupBy = (next: GroupByMode) => {
    const params = new URLSearchParams(searchParams)
    if (next === 'client') {
      params.set('group', 'client')
    } else {
      params.delete('group')
    }
    setSearchParams(params, { replace: true })
  }

  useEffect(() => {
    if (!focusId) return
    // Deferred out of the effect body (no synchronous setState-in-effect),
    // exactly like the ?focusTemplate= handler below.
    const scrollTimer = window.setTimeout(() => {
      // Drop any active search, or the card we just jumped to stays filtered
      // out and the deep link — or a click in the pinned Overdue panel —
      // appears to do nothing. Same reasoning as that sibling handler. The
      // functional form bails out when the box is already empty, so this can't
      // cascade. The report period needs no such handling: `filtered` admits
      // the focused row past it outright.
      setQuery((current) => (current ? '' : current))
      focusRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 50)
    // clear focus param after handling so it doesn't keep re-firing
    const clearTimer = window.setTimeout(() => {
      const next = new URLSearchParams(searchParams)
      next.delete('focus')
      setSearchParams(next, { replace: true })
    }, 1500)
    return () => {
      window.clearTimeout(scrollTimer)
      window.clearTimeout(clearTimer)
    }
  }, [focusId, searchParams, setSearchParams])

  const filtered = useMemo(
    () =>
      filterInProgressChecklists(checklists, {
        reportPeriod,
        assignee,
        client,
        status,
        today: todayDateOnly,
        query,
        clients,
        focusId: admittedFocusId,
      }),
    [checklists, assignee, client, status, todayDateOnly, query, clients, reportPeriod, admittedFocusId],
  )

  // The notes attached to the rendered cards, fetched ONCE for all of them (a
  // projected card has no id the server knows). Keyed on the set WITHOUT the
  // search box applied, so typing in it does not refetch. Requests are already
  // chunked (300 ids each), so this is not about a cap: every chunk costs a
  // full server read, and a refetch per keystroke would repeat that cost.
  const notesScope = useMemo(
    () =>
      filterInProgressChecklists(checklists, {
        reportPeriod,
        assignee,
        client,
        status,
        today: todayDateOnly,
        query: '',
        clients,
        focusId: admittedFocusId,
      }),
    [checklists, assignee, client, status, todayDateOnly, clients, reportPeriod, admittedFocusId],
  )
  const attachedNotesFor = useAttachedClientNotes(
    notesScope.filter((checklist) => !checklist.projected).map((checklist) => checklist.id),
  )

  // Status grouping (current behavior, unchanged).
  const groupedByStatus: Record<Group, Checklist[]> = {
    overdue: [],
    week: [],
    month: [],
    later: [],
    completed: [],
  }
  for (const checklist of filtered) {
    groupedByStatus[groupChecklist(checklist, todayDateOnly)].push(checklist)
  }
  // Within each bucket, soonest-due first (by effective due — same basis as
  // the bucketing — so the most urgent task is at the top).
  for (const key of Object.keys(groupedByStatus) as Group[]) {
    groupedByStatus[key].sort((a, b) =>
      effectiveChecklistDue(a).localeCompare(effectiveChecklistDue(b)),
    )
  }
  // Except Completed: most recently completed first (featreq-6c7ff53b), so a
  // task finished just now is at the top; undated ones last, in due order.
  groupedByStatus.completed = sortMostRecentlyCompletedFirst(groupedByStatus.completed)

  const groupConfig: Array<{ key: Group; label: string; defaultOpen: boolean }> = [
    { key: 'overdue', label: 'Overdue', defaultOpen: true },
    { key: 'week', label: 'Due this week', defaultOpen: true },
    { key: 'month', label: 'Due this month', defaultOpen: true },
    { key: 'later', label: 'Later', defaultOpen: false },
    { key: 'completed', label: 'Completed', defaultOpen: false },
  ]

  // Client grouping: each client is a collapsible section, sorted alphabetically;
  // checklists within a client sorted by due date. Completed checklists (the
  // same rule as the Due-date grouping's Completed bucket) are split out into a
  // nested, collapsed "Completed" sub-group at the bottom of their client
  // (featreq-5a44c051), so the client's list - and its count - is open work.
  const clientGroups = useMemo(() => {
    const byClient = new Map<string, Checklist[]>()
    for (const checklist of filtered) {
      const list = byClient.get(checklist.clientId) ?? []
      list.push(checklist)
      byClient.set(checklist.clientId, list)
    }
    return [...byClient.entries()]
      .map(([clientId, list]) => {
        const sorted = [...list].sort((a, b) => a.dueDate.localeCompare(b.dueDate))
        const isDone = (checklist: Checklist) =>
          groupChecklist(checklist, todayDateOnly) === 'completed'
        return {
          clientId,
          label: clientName(clients, clientId),
          open: sorted.filter((checklist) => !isDone(checklist)),
          // Most recently completed first (featreq-6c7ff53b), like the
          // Due-date grouping's Completed bucket.
          completed: sortMostRecentlyCompletedFirst(sorted.filter(isDone)),
        }
      })
      .sort((a, b) => a.label.localeCompare(b.label))
  }, [filtered, clients, todayDateOnly])

  const renderCard = (checklist: Checklist) => (
    <ChecklistCard
      key={checklist.id}
      activeEmployeeId={activeEmployeeId}
      checklist={checklist}
      stageName={stageNameFor(checklistTemplates, checklist)}
      clients={clients}
      employees={employees}
      focused={checklist.id === focusId}
      focusRef={checklist.id === focusId ? focusRef : null}
      onAddSubItem={onAddSubItem}
      onAddSubSubItem={onAddSubSubItem}
      onBulkAddItems={onBulkAddItems}
      onDeleteChecklist={onDeleteChecklist}
      onDeleteItem={onDeleteItem}
      onRemoveSubItem={onRemoveSubItem}
      onRemoveSubSubItem={onRemoveSubSubItem}
      onReorderItems={onReorderItems}
      onSetViewers={onSetViewers}
      onToggle={onToggle}
      onToggleSubItem={onToggleSubItem}
      onUpdateSubItemWaiting={onUpdateSubItemWaiting}
      onToggleSubSubItem={onToggleSubSubItem}
      onUpdateItem={onUpdateItem}
      ownerMode={ownerMode}
      role={role}
      timeEntries={timeEntries}
      attachedNotes={attachedNotesFor(checklist.id)}
    />
  )

  return (
    <div className="checklist-in-progress">
      <div className="subsection-heading">
        <h3>In progress</h3>
        <div className="group-by-toggle" role="group" aria-label="Group by">
          <span className="group-by-label">Group by:</span>
          <button
            type="button"
            className={groupBy === 'status' ? 'group-by-btn active' : 'group-by-btn'}
            aria-pressed={groupBy === 'status'}
            onClick={() => setGroupBy('status')}
          >
            Due date
          </button>
          <button
            type="button"
            className={groupBy === 'client' ? 'group-by-btn active' : 'group-by-btn'}
            aria-pressed={groupBy === 'client'}
            onClick={() => setGroupBy('client')}
          >
            Client
          </button>
        </div>
      </div>
      <div className="filter-row">
        <FilterBar employees={employees} clients={clients} />
        <ReportPeriodControl value={reportPeriod} onChange={setReportPeriod} />
        <ListSearch
          value={query}
          onChange={(value) => {
            setQuery(value)
            if (value.trim()) onReleaseHeldFocus?.()
          }}
          placeholder="Search checklists…"
          resultCount={filtered.length}
          total={checklists.length}
        />
      </div>
      <div className="checklist-stack">
        {checklists.length === 0 ? (
          <p className="empty-state">No tasks in progress. Hit + New to add one.</p>
        ) : filtered.length === 0 && query.trim() ? (
          <p className="empty-state">No tasks match "{query.trim()}".</p>
        ) : filtered.length === 0 ? (
          <p className="empty-state">No tasks match your filters.</p>
        ) : null}
        {groupBy === 'status'
          ? groupConfig.map((group) =>
              groupedByStatus[group.key].length === 0 ? null : (
                <ChecklistGroup
                  key={group.key}
                  defaultOpen={group.defaultOpen}
                  label={group.label}
                  count={groupedByStatus[group.key].length}
                  focusToken={focusTokenIfIn(groupedByStatus[group.key])}
                >
                  {groupedByStatus[group.key].map(renderCard)}
                </ChecklistGroup>
              ),
            )
          : clientGroups.map((group) => {
              const completedFocusToken = focusTokenIfIn(group.completed)
              return (
                <ChecklistGroup
                  // A client with only completed work in the period stays
                  // listed, but folded away. `defaultOpen` is read only at
                  // mount, so the key carries "has open work": a period change
                  // that flips it remounts the group in the right state.
                  key={`${group.clientId}:${group.open.length > 0}`}
                  defaultOpen={group.open.length > 0}
                  label={group.label}
                  // Open work is the count; with none, say how many are done
                  // rather than a bare "0".
                  count={
                    group.open.length > 0
                      ? group.open.length
                      : `${group.completed.length} done`
                  }
                  focusToken={completedFocusToken ?? focusTokenIfIn(group.open)}
                >
                  {group.open.map(renderCard)}
                  {group.completed.length > 0 ? (
                    <ChecklistGroup
                      className="checklist-group-nested"
                      defaultOpen={false}
                      label="Completed"
                      count={group.completed.length}
                      focusToken={completedFocusToken}
                    >
                      {group.completed.map(renderCard)}
                    </ChecklistGroup>
                  ) : null}
                </ChecklistGroup>
              )
            })}
      </div>
    </div>
  )
}

function ChecklistGroup({
  defaultOpen,
  label,
  count,
  children,
  focusToken = null,
  className,
}: {
  defaultOpen: boolean
  label: string
  /** The header pill: usually a number; the client grouping may say "N done". */
  count: number | string
  children: React.ReactNode
  /** Extra class on the group, e.g. the nested per-client Completed group. */
  className?: string
  /**
   * Set while the `?focus=` checklist (or the row the page holds after the
   * param clears) is inside this group, so a just-created one-time task, a
   * just-generated instance or a jumped-to finished step is visible even if it
   * landed in a collapsed group ("Later" / "Completed"). A NEW token - another
   * row, or another jump to the same one - opens the group again.
   */
  focusToken?: string | null
}) {
  // Opens the group whenever a new focus token arrives, rather than forcing it
  // open: the page HOLDS the focused row after the param clears
  // (featreq-9c818fca), so the token can stay set and the person must still be
  // able to fold the group away. A second jump into a folded group opens it
  // again. Adjusted during render, no effect needed.
  const [userOpen, setUserOpen] = useState(defaultOpen || Boolean(focusToken))
  const [seenFocusToken, setSeenFocusToken] = useState(focusToken)
  if (focusToken !== seenFocusToken) {
    setSeenFocusToken(focusToken)
    if (focusToken) setUserOpen(true)
  }
  const open = userOpen
  return (
    <div className={className ? `checklist-group ${className}` : 'checklist-group'}>
      <button
        type="button"
        className="checklist-group-header"
        onClick={() => setUserOpen((value) => !value)}
        aria-expanded={open}
      >
        {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        <strong>{label}</strong>
        <span>{count}</span>
      </button>
      {open ? <div className="checklist-group-body">{children}</div> : null}
    </div>
  )
}

/**
 * The skip / push dialog — the ONLY interruption either move produces.
 *
 * ONE dialog, two modes, because Brittany asked for the two buttons to carry
 * the same requirements: a required category from the three-option dropdown and
 * a required written explanation. Push adds the one thing that makes it a push
 * — the new due date — pre-filled with the next cycle so the common case is a
 * single click. Everything is re-checked server-side; the disabled Confirm here
 * is a courtesy so nobody submits an empty form, not the boundary. Whatever the
 * server refuses is shown verbatim, because its wording is the friendly one.
 */
function SkipTaskDialog({
  mode,
  title,
  currentDueDate,
  defaultNewDueDate,
  doneStepCount,
  openStepCount,
  stepSkip = null,
  lastStepOfStepSkip = false,
  stepPush = null,
  onCancel,
  onConfirm,
}: {
  mode: 'skip' | 'push'
  title: string
  /** The date the task is due now — a push must land strictly after it. */
  currentDueDate: string
  /** Pre-filled push date: the next cycle of this task's own schedule. */
  defaultNewDueDate: string
  /**
   * Split push (featreq-fbab3370): how many of this checklist's steps are
   * already done vs. still open, so the dialog can say what a push will
   * actually do before anyone confirms it. Unused in skip mode.
   */
  doneStepCount: number
  openStepCount: number
  /**
   * Skip a step (featreq-7e1827e0): set when this skip skips only this STEP of a
   * 'step' recipe, so the dialog says the next step opens for the next person.
   */
  stepSkip?: {
    stageNumber: number
    stageCount: number
    stageName: string
    nextPersonName: string
    /** The next step is already open: its person is told rather than a step opened. */
    nextAlreadyOpen?: boolean
  } | null
  /** The last step of a 'step' recipe: the skip ends the cycle, and the dialog says so. */
  lastStepOfStepSkip?: boolean
  /**
   * Push a step (featreq-78f09571): set when pushing this step of a 'step' recipe
   * also opens the next step, so the form says so before anyone confirms.
   */
  stepPush?: {
    stageNumber: number
    nextPersonName: string
    nextAlreadyOpen?: boolean
    /** The already-open next step is finished: a push opens nothing and tells nobody. */
    nextFinished?: boolean
  } | null
  onCancel: () => void
  onConfirm: (input: {
    category: SkipReasonCategory
    explanation: string
    newDueDate: string
  }) => Promise<void>
}) {
  const isPush = mode === 'push'
  const [category, setCategory] = useState<SkipReasonCategory | ''>('')
  const [explanation, setExplanation] = useState('')
  const [newDueDate, setNewDueDate] = useState(defaultNewDueDate)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const dateIsLater = newDueDate > currentDueDate
  const ready =
    category !== '' && explanation.trim().length > 0 && (!isPush || (!!newDueDate && dateIsLater))

  const submit = async () => {
    if (!ready || saving) return
    setSaving(true)
    setError('')
    try {
      await onConfirm({
        category: category as SkipReasonCategory,
        explanation: explanation.trim(),
        newDueDate,
      })
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isPush
            ? 'Could not push this task.'
            : 'Could not skip this task.',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="skip-task-dialog"
      role="group"
      aria-label={
        isPush
          ? `Push ${title} to a new date`
          : stepSkip
            ? `Skip this step of ${title}`
            : `Skip ${title} this cycle`
      }
    >
      <p className="skip-task-dialog-lead">
        {isPush ? (
          // Split push (featreq-fbab3370): say exactly what this push is about
          // to do, in the three cases it can be: nothing done yet (the usual
          // one: every step moves), a mix (the done steps stay as a record), or
          // no steps at all.
          doneStepCount + openStepCount === 0 ? (
            <>
              Pushing “{title}” to a new date. It stays on your list and stays open, and it keeps
              its place in the cycle, so the next occurrence still generates as normal.
            </>
          ) : doneStepCount === 0 ? (
            <>
              {openStepCount === 1 ? 'Its one step moves' : `All ${openStepCount} steps move`} to{' '}
              {shortDateOrNull(newDueDate) ?? 'the new date'}. Nothing is completed. A step with
              some sub-steps done moves whole.
            </>
          ) : (
            <>
              {doneStepCount} done {doneStepCount === 1 ? 'step stays' : 'steps stay'} here as a
              completed record; {openStepCount} open {openStepCount === 1 ? 'step moves' : 'steps move'}{' '}
              to {shortDateOrNull(newDueDate) ?? 'the new date'}. A step with some sub-steps done
              moves whole.
            </>
          )
        ) : stepSkip ? (
          stepSkipDialogLead(stepSkip)
        ) : (
          <>
            Skipping “{title}” for this cycle. It leaves your list now and the next occurrence still
            generates as normal.
            {lastStepOfStepSkip ? ` ${LAST_STEP_SKIP_NOTE}` : null}
          </>
        )}
      </p>
      {isPush && stepPush ? (
        <p className="skip-task-dialog-lead" data-testid="step-push-note">
          {stepPushDialogNote(stepPush)}
        </p>
      ) : null}
      <label className="field">
        <span>Who could not complete it?</span>
        <select
          className="input"
          value={category}
          onChange={(event) => setCategory(event.target.value as SkipReasonCategory | '')}
        >
          <option value="">Choose one…</option>
          {SKIP_REASON_CATEGORIES.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      {isPush ? (
        <label className="field">
          <span>New due date</span>
          <input
            className="input"
            type="date"
            value={newDueDate}
            // The day AFTER the current due date: the current one is refused
            // (a push has to move the task), so offering it in the picker only
            // invites the error message below.
            min={addDays(currentDueDate, 1)}
            onChange={(event) => setNewDueDate(event.target.value)}
          />
        </label>
      ) : null}
      <label className="field">
        <span>What happened?</span>
        <textarea
          className="input"
          rows={3}
          placeholder="A sentence is plenty — this is what the owner reads when she reviews it."
          value={explanation}
          onChange={(event) => setExplanation(event.target.value)}
        />
      </label>
      {isPush && newDueDate && !dateIsLater ? (
        <p className="form-error">
          Pick a date after the one it is due on now — pushing only ever moves a task forward.
        </p>
      ) : null}
      {error ? <p className="form-error">{error}</p> : null}
      <div className="series-scope-actions">
        <button
          type="button"
          className="primary-action"
          disabled={!ready || saving}
          onClick={() => void submit()}
        >
          {isPush
            ? saving
              ? 'Pushing…'
              : 'Push to this date'
            : saving
              ? 'Skipping…'
              : skipButtonLabel(Boolean(stepSkip))}
        </button>
        <button type="button" className="link-button" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </div>
  )
}

/** What a team member sees after a step delete that only asked the owner (the passing notice). */
const DELETE_REQUEST_SENT_NOTICE = 'Sent to the owner for approval.'
const SERIES_DELETE_REQUEST_SENT_NOTICE =
  'Sent to the owner for approval - this checklist and all future ones.'

/**
 * What the "this + all future" step delete did, in a sentence for the owner. The
 * kept copies are named by month and by why they stayed (an open wait, or work
 * that had started). The server names each month from its fresh row (`label`); a
 * kept checklist is never handed back to be merged, so when `label` is absent (an
 * older server) the page falls back to its own copy in `known`. Kept copies read
 * in date order, so both backends say the same thing.
 */
function seriesDeleteNotice(
  result: {
    removedFromTemplate: boolean
    removedFromChecklists: string[]
    keptOnChecklists: string[]
    keptReasons?: {
      checklistId: string
      reason: string
      label?: string | null
      occurrence?: string | null
    }[]
  },
  known: Checklist[] = [],
): string {
  const count = result.removedFromChecklists.length
  const upcoming = `${count} upcoming ${count === 1 ? 'checklist' : 'checklists'}`
  // An older server answers without reasons: every kept copy then reads as work started.
  const keptEntries = (
    result.keptReasons ??
    result.keptOnChecklists.map((checklistId) => ({ checklistId, reason: KEPT_REASON_WORK_STARTED }))
  )
    .map((entry) => {
      const local = known.find((candidate) => candidate.id === entry.checklistId)
      return {
        label: ('label' in entry ? entry.label : null) || checklistMonthLabel(local),
        reason: entry.reason,
        occurrence: ('occurrence' in entry ? entry.occurrence : null) || local?.cycleDueDate || local?.dueDate || '',
      }
    })
    .sort(
      (a, b) =>
        (a.occurrence || '9999').localeCompare(b.occurrence || '9999') ||
        String(a.label ?? '').localeCompare(String(b.label ?? '')),
    )
  const keptText = keptNoticeSentence(keptEntries)
  const kept = keptText ? ` ${keptText}` : ''
  if (result.removedFromTemplate) {
    return count > 0 ? `Removed from the recurring checklist and ${upcoming}.${kept}` : `Removed from the recurring checklist.${kept}`
  }
  const notOnTemplate = 'This step is not on the recurring checklist under that name'
  return count > 0
    ? `${notOnTemplate}, but it was removed from ${upcoming}.${kept}`
    : `${notOnTemplate}, so only this checklist changed.${kept}`
}

/**
 * "Notes from the client page" (featreq-b688e73c): a note flagged against
 * this checklist's recurring template, kind 'note', that attached here once
 * this checklist populated. Checklists have no notes field, so these come from
 * the pending-notes table — fetched ONCE per page by `useAttachedClientNotes`
 * (GET /api/pending-notes/attached) and handed to the card, never fetched by
 * the card itself. Renders read-only above the item list. Kind 'task' notes
 * are excluded here: they already landed as an ordinary item.
 */
export function AttachedClientNotes({
  notes: attached,
  canDismiss = () => true,
}: {
  notes: ClientPendingNote[]
  /** Who may dismiss a copy: the card passes the server's own rule
   *  (`canAddPendingClientNote`). Absent, every copy offers it and the server decides. */
  canDismiss?: (note: ClientPendingNote) => boolean
}) {
  // Notes dismissed from this card: gone at once, while the page's own list (one
  // fetch for every card) catches up on the server's data-changed signal.
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set())
  const [dismissError, setDismissError] = useState<{ id: string; message: string } | null>(null)
  const notes = attached.filter((note) => note.kind === 'note' && !dismissed.has(note.id))
  if (notes.length === 0) return null

  return (
    <div className="checklist-client-notes">
      <span className="field-label-row">Notes from the client page</span>
      <ul className="checklist-client-notes-list">
        {notes.map((note) => (
          <li key={note.id}>
            <span className="client-note-body">{note.body}</span>
            <strong>{note.authorName || 'Unknown'}</strong>
            {note.createdAt ? (
              <span className="muted-text">
                {new Date(note.createdAt).toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </span>
            ) : null}
            {note.repeatOf ? (
              <>
                <span className="muted-text"> (repeat)</span>
                {canDismiss(note) ? (
                  <DismissRepeatNoteButton
                    note={note}
                    onDismissed={() => {
                      setDismissError(null)
                      setDismissed((current) => new Set(current).add(note.id))
                    }}
                    onRefused={(message) => setDismissError({ id: note.id, message })}
                  />
                ) : null}
                {dismissError?.id === note.id ? (
                  <p className="waiting-editor-error" role="alert">
                    {dismissError.message}
                  </p>
                ) : null}
              </>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** What the Dismiss control says it does, as its tooltip. */
const DISMISS_REPEAT_NOTE_TITLE =
  "Take this note off this month's checklist. It will still be added to future months until the repeating note is stopped."

/**
 * "Dismiss" on a note a repeating note put on this checklist: it leaves the card
 * (and the client's list) but the server keeps the row as a hidden tombstone, so
 * the note is not added here again. A text button with its own name, no
 * confirmation; a refusal shows the server's sentence under the note.
 */
function DismissRepeatNoteButton({
  note,
  onDismissed,
  onRefused,
}: {
  note: ClientPendingNote
  onDismissed: () => void
  onRefused: (message: string) => void
}) {
  const { previewMode } = useAppContext()
  const [busy, setBusy] = useState(false)
  return (
    <button
      type="button"
      className="link-button"
      disabled={busy || Boolean(previewMode)}
      title={previewMode ? 'Disabled in preview mode' : DISMISS_REPEAT_NOTE_TITLE}
      onClick={() => {
        void (async () => {
          setBusy(true)
          try {
            await dismissClientPendingNoteRequest(note.clientId, note.id)
            onDismissed()
          } catch (error) {
            setBusy(false)
            onRefused(error instanceof Error ? error.message : 'Could not dismiss the note.')
          }
        })()
      }}
    >
      Dismiss
    </button>
  )
}

export function ChecklistCard({
  activeEmployeeId,
  checklist,
  stageName,
  clients,
  employees,
  focused,
  focusRef,
  hideClientName = false,
  onAddSubItem,
  onAddSubSubItem,
  onBulkAddItems,
  onDeleteChecklist,
  onDeleteItem,
  onRemoveSubItem,
  onRemoveSubSubItem,
  onReorderItems,
  onSetViewers,
  onToggle,
  onToggleSubItem,
  onUpdateSubItemWaiting,
  onToggleSubSubItem,
  onUpdateItem,
  ownerMode,
  role,
  timeEntries,
  attachedNotes = [],
}: {
  activeEmployeeId: string
  checklist: Checklist
  /** Notes that attached to this checklist from the client page. The PAGE
   *  fetches them once for every card it renders (`useAttachedClientNotes`);
   *  the card only displays what it is handed. */
  attachedNotes?: ClientPendingNote[]
  /** Current stage's name for multi-stage checklists (resolved from template). */
  stageName?: string
  clients: Client[]
  employees: Employee[]
  focused: boolean
  focusRef: React.MutableRefObject<HTMLElement | null> | null
  /** On the client's own page the client is already obvious — hide the big
   *  client-name heading and lead with the checklist title instead. */
  hideClientName?: boolean
  onAddSubItem: (checklistId: string, itemId: string, title: string) => void
  onAddSubSubItem: (
    checklistId: string,
    itemId: string,
    subItemId: string,
    title: string,
  ) => void
  onBulkAddItems: (checklistId: string, labels: string[]) => void
  onDeleteChecklist: (checklistId: string) => Promise<void>
  onDeleteItem: (checklistId: string, itemId: string) => Promise<'filed' | void>
  onRemoveSubItem: (checklistId: string, itemId: string, subItemId: string) => void
  onRemoveSubSubItem: (
    checklistId: string,
    itemId: string,
    subItemId: string,
    subSubItemId: string,
  ) => void
  onReorderItems: (checklistId: string, orderedIds: string[]) => void
  onSetViewers: (
    checklistId: string,
    viewerIds: string[],
    editorIds: string[],
  ) => Promise<void> | void
  onToggle: (checklistId: string, itemId: string) => Promise<void> | void
  onToggleSubItem: (checklistId: string, itemId: string, subItemId: string) => void
  onUpdateSubItemWaiting: (
    checklistId: string,
    itemId: string,
    subItemId: string,
    patch: { waiting?: boolean; waitingOn?: string | null; waitingForChecklistId?: string | null },
  ) => void
  onToggleSubSubItem: (
    checklistId: string,
    itemId: string,
    subItemId: string,
    subSubItemId: string,
  ) => void
  onUpdateItem: (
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
  ) => Promise<void>
  ownerMode: boolean
  role: Role
  timeEntries: TimeEntry[]
}) {
  const todayDateOnly = localDateOnly()
  // ONE reading of "done" for the progress badge, the progress bar, the push
  // dialog and the server's split (lib/checklist-step-done.js): a step marked
  // done with an unchecked sub-step is still open, and moves.
  const doneStepCount = checklist.items.filter((item) => isChecklistItemDone(item)).length
  const completed = doneStepCount
  // "All done" (hand-off, due cue) keeps the stored flags, the way the page's Completed
  // group and the tab counts decide it (`groupChecklist`).
  const allDone =
    checklist.items.length > 0 && checklist.items.every((item) => item.done)
  const viewerIds = checklist.viewerIds ?? []
  const editorIds = checklist.editorIds ?? []
  const isAssignee = checklist.assigneeId === activeEmployeeId
  const isEditor = editorIds.includes(activeEmployeeId)
  // Being assigned to the CLIENT used to be enough to edit any task on it. It
  // is not: on a client two bookkeepers share, that handed each of them a live
  // editor for the other's work (featreq-9b47ab5b). Client assignment governs
  // what you can SEE; the assignee and named editors govern what you can
  // change. The server refuses the writes either way — see
  // lib/checklist-write-permission.js — so these two flags exist to keep the
  // controls honest, not to be the boundary.
  const isViewerOnly = role !== 'owner' && !isAssignee && !isEditor
  // Whether the current viewer can edit checklist structure (reorder, bulk add)
  const canEditStructure = role === 'owner' || isAssignee || isEditor
  // A staff member has asked an owner to delete this task; surfaces a badge and
  // (for owners) Approve / Reject actions, and disables re-requesting.
  const pendingDeletion = checklistHasPendingDeletionRequest(checklist)

  // Inline edit of the active checklist's own fields (title, due date,
  // assignee). Item-level edits stay on their own controls below. Any authorized
  // editor (owner / assignee / editor / client-assigned) can open this; the
  // server applies the owner's + the creator's edits directly and ROUTES
  // everyone else's to the task's approver.
  const {
    updateChecklistMeta,
    approveChecklistDeletion,
    rejectChecklistDeletion,
    pendingTaskEditChecklistIds,
    serviceCategories,
    addSeriesChecklistItem,
    deleteChecklistItemFromSeries,
    data: contextData,
    skipChecklistOccurrence,
    pushChecklistOccurrence,
    openNextStageEarly,
    previewMode,
  } = useAppContext()
  // Dismiss on a repeating note's copy is for the people the server lets dismiss
  // it: the SAME predicate as `pendingNoteWriteDenial` in the dismiss route
  // (lib/checklist-write-permission.js), fed the same template and live checklists.
  const canDismissNote = (note: ClientPendingNote) =>
    canAddPendingClientNote({
      user: { id: activeEmployeeId, role: ownerMode ? 'owner' : undefined },
      clientVisible: true,
      template: (contextData.checklistTemplates ?? []).find(
        (entry) => entry.id === note.templateId && entry.clientId === note.clientId,
      ),
      checklists: (contextData.checklists ?? []).filter(
        (entry) =>
          entry.templateId === note.templateId && entry.clientId === note.clientId && !entry.deletedAt,
      ),
    })
  const [editingMeta, setEditingMeta] = useState(false)
  // Quiet skip. The affordance renders ONLY when the task's recurring template
  // has skipping turned on — a task with it off shows nothing at all, because
  // "they don't necessarily know skipping is an option unless enabled". A
  // projected ghost isn't a real instance, so it is never skippable.
  // `null` = closed; otherwise which of the two moves the dialog is asking about.
  const [skipOpen, setSkipOpen] = useState<'skip' | 'push' | null>(null)
  const canSkip =
    !checklist.projected &&
    canOfferSkip({
      checklist,
      templates: contextData.checklistTemplates,
      canWrite: canEditStructure,
    })
  // Push is on EVERY task this viewer can edit, one-offs included — it does NOT
  // ride skipping's per-template opt-in any more (featreq-68638ed2: that flag is
  // on 6 of 150 templates, so the button was invisible). A projected ghost is
  // still excluded: there is no instance yet to move. A COMPLETE checklist is
  // excluded too (featreq-fbab3370): every step is already done, so there is
  // no open work left to carry forward and the server refuses with
  // NOTHING_TO_PUSH.
  // "Complete" here is the server's rule (a done step with an unchecked
  // sub-step is still open), not the raw flag.
  const hasOpenSteps =
    checklist.items.length === 0 || doneStepCount < checklist.items.length
  const canPush =
    !checklist.projected && hasOpenSteps && canOfferPush({ checklist, canWrite: canEditStructure })
  // The push date the dialog pre-fills: this task's own next cycle. A missing
  // template (a stray instance whose repeating setup was deleted) falls back to
  // a month, which is what the frequency helper defaults to anyway.
  const pushDefaultDueDate = useMemo(() => {
    const template = contextData.checklistTemplates.find(
      (entry) => entry.id === checklist.templateId,
    )
    return advanceChecklistFrequency(checklist.dueDate, template?.frequency ?? 'monthly')
  }, [contextData.checklistTemplates, checklist.templateId, checklist.dueDate])
  // "Pushed · was <Mon D>" — shown only once the row actually carries a cycle
  // date that differs from where it now sits, so an ordinary task says nothing.
  const pushedFromDate =
    checklist.cycleDueDate && checklist.cycleDueDate !== checklist.dueDate
      ? checklist.cycleDueDate
      : null
  // A split push leaves the done steps here as a completed record and moves the
  // open ones to a new checklist. Say so on the record, with the date the open
  // work now sits on when that row is in local data.
  const pushedToDate = checklist.pushedToChecklistId
    ? shortDateOrNull(
        contextData.checklists.find((entry) => entry.id === checklist.pushedToChecklistId)?.dueDate,
      )
    : null
  // When the owner adds a task to a live RECURRING instance, ask whether it's
  // for this checklist only or the whole series. Holds the pending label(s)
  // until they pick; null = no prompt open.
  const [seriesPromptLabels, setSeriesPromptLabels] = useState<string[] | null>(null)
  // The step whose x was clicked, while the "this checklist only / this + all
  // future" question is open. A checklist with no template has no series, so it
  // gets a plain confirm instead and never sets this.
  const [stepDeletePrompt, setStepDeletePrompt] = useState<{ itemId: string; label: string } | null>(null)
  // True while a delete chosen in that prompt is in flight, so a second click
  // cannot send the same delete twice (the series delete is not repeatable).
  const [stepDeleteBusy, setStepDeleteBusy] = useState(false)
  // What the series delete did (or why the server refused it), shown under the step list.
  const [stepDeleteNote, setStepDeleteNote] = useState<string | null>(null)
  const [stepDeleteError, setStepDeleteError] = useState<string | null>(null)
  const requestStepDelete = (itemId: string) => {
    setStepDeleteNote(null)
    setStepDeleteError(null)
    if (checklist.templateId) {
      // One question at a time on a card: opening this closes the add prompt.
      setSeriesPromptLabels(null)
      setStepDeletePrompt({ itemId, label: checklist.items.find((item) => item.id === itemId)?.label ?? '' })
    } else if (window.confirm('Delete this step?')) {
      void (async () => {
        try {
          await onDeleteItem(checklist.id, itemId)
        } catch (error) {
          // The server refused (a wait added from another tab): its own sentence.
          setStepDeleteError(error instanceof Error ? error.message : 'Could not remove the step.')
        }
      })()
    }
  }
  // The result sentence is a passing notice: it clears after 8 seconds, or on
  // the next click or keypress anywhere on this card (see the article below).
  useEffect(() => {
    if (!stepDeleteNote) return undefined
    const timer = window.setTimeout(() => setStepDeleteNote(null), 8000)
    return () => window.clearTimeout(timer)
  }, [stepDeleteNote])
  const [metaTitle, setMetaTitle] = useState(checklist.title)
  const [metaDue, setMetaDue] = useState(checklist.dueDate)
  const [metaAssignee, setMetaAssignee] = useState(checklist.assigneeId)
  // Board column (service category). '' = Uncategorized. Editing this is how an
  // uncategorized checklist gets moved into the right board column.
  const [metaCategoryId, setMetaCategoryId] = useState(checklist.categoryId ?? '')
  // Covered dates, on THIS checklist (featreq-6678d532: "there is not a way for
  // us to update once it becomes active"). The label is stored as its finished
  // phrase, so the two dates are read back out of it when the editor opens; a
  // phrase this app did not write opens the fields empty.
  const [metaCoverStart, setMetaCoverStart] = useState('')
  const [metaCoverEnd, setMetaCoverEnd] = useState('')
  const [metaCoverOpened, setMetaCoverOpened] = useState({ start: '', end: '' })
  const [metaCoverError, setMetaCoverError] = useState<string | null>(null)
  const hasCoveredDates = Boolean(checklist.periodLabel) || checklist.periodLabelManual === true
  // Inline "sent for approval" note shown after a routed save.
  const [metaPendingNote, setMetaPendingNote] = useState<string | null>(null)
  // True when this task already has a pending edit awaiting approval.
  const hasPendingEdit = pendingTaskEditChecklistIds.has(checklist.id)
  const openMetaEditor = () => {
    setMetaTitle(checklist.title)
    setMetaDue(checklist.dueDate)
    setMetaAssignee(checklist.assigneeId)
    setMetaCategoryId(checklist.categoryId ?? '')
    const covered = coverageDatesFromLabel(checklist.periodLabel) ?? { start: '', end: '' }
    setMetaCoverStart(covered.start)
    setMetaCoverEnd(covered.end)
    setMetaCoverOpened(covered)
    setMetaCoverError(null)
    setMetaPendingNote(null)
    setEditingMeta(true)
  }
  // "Use the repeating task's dates": hand a hand-set label back to the recipe.
  // It saves the rest of the editor with it, so a title she changed in the same
  // sitting is not thrown away when the editor closes.
  const useRecipeCoveredDates = () => saveMetaEditor({ handBackCoveredDates: true })
  const saveMetaEditor = ({ handBackCoveredDates = false } = {}) => {
    // Don't route a projected ghost (never persisted server-side).
    if (checklist.projected) {
      setEditingMeta(false)
      return
    }
    const title = metaTitle.trim()
    // The covered dates are sent ONLY when she changed them: saving a new
    // title must not turn the recipe's dates into hand-set ones.
    const coverChanged =
      !handBackCoveredDates &&
      hasCoveredDates &&
      (metaCoverStart !== metaCoverOpened.start || metaCoverEnd !== metaCoverOpened.end)
    if (coverChanged && !periodLabelFromDates(metaCoverStart, metaCoverEnd)) {
      setMetaCoverError('Pick both covered dates, with the first on or before the second.')
      return
    }
    void (async () => {
      const result = await updateChecklistMeta(checklist.id, {
        title: title || checklist.title,
        dueDate: metaDue || checklist.dueDate,
        assigneeId: metaAssignee || checklist.assigneeId,
        // '' → null so choosing "Uncategorized" clears the column.
        categoryId: metaCategoryId || null,
        ...(coverChanged ? { coveredDates: { start: metaCoverStart, end: metaCoverEnd } } : {}),
        ...(handBackCoveredDates ? { coveredDates: null } : {}),
      })
      if (result && 'pending' in result) {
        const approverName = employeeName(employees, result.pending.approverId ?? '')
        setMetaPendingNote(`Sent to ${approverName} for approval.`)
      } else {
        setMetaPendingNote(null)
      }
    })()
    setEditingMeta(false)
  }

  const stageCount = checklist.stageCount ?? 1
  const stageIndex = checklist.stageIndex ?? 0
  const showStageBadge = stageCount > 1
  const stageNumber = stageIndex + 1
  const isLastStage = stageNumber >= stageCount
  // When all items are checked off and there's a next stage, the next stage's
  // assignee gets a fresh checklist; show a hand-off indicator instead of the
  // toggle controls. We don't know the next assignee's name from this scope,
  // so we just report the hand-off generically. (Defined below, after
  // `nextStageNeverOpened`: a finished step whose next one never opened handed
  // nothing off.)

  // Open next step now (featreq-8b54d117): "when a task under a step gets a
  // delayed [waiting] but all other steps checked off, a button to open next step
  // populates to push the next step while waiting." Offered when every open step
  // here is waiting (the predicate the server refuses by), the case has a next
  // step that is not open yet, and the viewer is the owner or this step's
  // assignee (not in preview). Onboarding, skipped and pushed-away rows never.
  const [openingNextStage, setOpeningNextStage] = useState(false)
  const [openedNextStage, setOpenedNextStage] = useState<{ id: string; number: number } | null>(null)
  const [openNextStageError, setOpenNextStageError] = useState<string | null>(null)
  const nextStageName =
    contextData.checklistTemplates.find((entry) => entry.id === checklist.templateId)?.stages?.[
      stageIndex + 1
    ]?.name ?? ''
  // Skip a step (featreq-7e1827e0): on a recipe set to 'step', skipping a stage
  // with a stage after it skips only this step - the next one opens for the next
  // person. The recipe's last step still ends the cycle, and the dialog says so.
  const skipRecipe = contextData.checklistTemplates.find((entry) => entry.id === checklist.templateId)
  const stepSkip = isStepSkip(skipRecipe, checklist)
  const caseKey = checklist.caseId || checklist.id
  const nextStageAlreadyOpen = contextData.checklists.some(
    (entry) => (entry.caseId || entry.id) === caseKey && entry.stageIndex === stageIndex + 1,
  )
  // The live next step, when someone already opened it (Open next step now): the
  // skip then tells ITS person rather than opening one (the server stamps it).
  const openNextStageRow = nextStageAlreadyOpen
    ? contextData.checklists.find(
        (entry) =>
          (entry.caseId || entry.id) === caseKey &&
          entry.stageIndex === stageIndex + 1 &&
          !entry.deletedAt &&
          !entry.skippedAt,
      )
    : undefined
  // The next stage's own person, as the spawn assigns it (a stage with none reads
  // "the next person"), or whoever holds the already-open next step.
  const nextStageAssigneeId = openNextStageRow?.assigneeId || skipRecipe?.stages?.[stageIndex + 1]?.assigneeId
  const stepSkipDialog = stepSkip
    ? {
        stageNumber,
        stageCount,
        stageName: skipRecipe?.stages?.[stageIndex]?.name ?? stageName ?? '',
        nextPersonName: nextStageAssigneeId ? employeeName(employees, nextStageAssigneeId) : '',
        nextAlreadyOpen: Boolean(openNextStageRow),
      }
    : null
  // featreq-ed73d181: every step here is done, yet the next step never opened
  // (a stall from before the 10-12 hardening). The same button revives it. The
  // rule (src/lib/stalledCase.ts) is the Dashboard's too.
  const nextStageNeverOpened = isNextStageNeverOpened(checklist, contextData.checklists)
  const handedOff = allDone && !isLastStage && !nextStageNeverOpened
  const canOpenNextStage =
    !checklist.projected &&
    !isLastStage &&
    Boolean(checklist.templateId) &&
    !checklist.onboardingForClientId &&
    !checklist.pushedToChecklistId &&
    !checklist.skippedAt &&
    (role === 'owner' || isAssignee) &&
    !previewMode &&
    !nextStageAlreadyOpen &&
    (stageOpenWorkAllWaiting(checklist) || nextStageNeverOpened)
  const openNextStageNow = async () => {
    setOpeningNextStage(true)
    setOpenNextStageError(null)
    try {
      const spawned = await openNextStageEarly(checklist.id)
      if (spawned) setOpenedNextStage({ id: spawned.id, number: stageNumber + 1 })
    } catch (error) {
      setOpenNextStageError(openNextStageErrorText(error))
    } finally {
      setOpeningNextStage(false)
    }
  }

  // Checking a step off is PERSONAL — only the person it's assigned to (its own
  // assignee, else the checklist's) can do it, plus the owner. Mirrors the
  // server gate on /items/:id/toggle, so a disabled box here is never a
  // surprise 403. Being assigned to the client still lets you see and edit the
  // checklist — just not complete someone else's work.
  const canToggleItem = (item: ChecklistItem) => {
    if (role === 'owner') return true
    const responsibleId = item.assigneeId || checklist.assigneeId || ''
    return Boolean(responsibleId) && responsibleId === activeEmployeeId
  }

  return (
    <article
      className={focused ? 'checklist-block focused' : 'checklist-block'}
      ref={focusRef as React.RefObject<HTMLElement>}
      onClickCapture={() => {
        if (stepDeleteNote) setStepDeleteNote(null)
      }}
      onKeyDownCapture={() => {
        if (stepDeleteNote) setStepDeleteNote(null)
      }}
    >
      <header>
        <div>
          {editingMeta ? (
            <div className="checklist-meta-editor">
              <input
                className="input"
                aria-label="Checklist title"
                value={metaTitle}
                onChange={(event) => setMetaTitle(event.target.value)}
              />
              <div className="checklist-meta-editor-row">
                <label className="field">
                  <span>Due date</span>
                  <input
                    className="input"
                    type="date"
                    value={metaDue}
                    onChange={(event) => setMetaDue(event.target.value)}
                  />
                </label>
                <label className="field">
                  <span>Assignee</span>
                  <select
                    className="input"
                    value={metaAssignee}
                    onChange={(event) => setMetaAssignee(event.target.value)}
                  >
                    {employees.map((employee) => (
                      <option key={employee.id} value={employee.id}>
                        {employee.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Board column</span>
                  <select
                    className="input"
                    value={metaCategoryId}
                    onChange={(event) => setMetaCategoryId(event.target.value)}
                  >
                    <option value="">Uncategorized</option>
                    {serviceCategories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {hasCoveredDates ? (
                <div className="checklist-meta-covers">
                  <div className="checklist-meta-editor-row">
                    <label className="field">
                      <span>Covers from</span>
                      <input
                        className="input"
                        type="date"
                        value={metaCoverStart}
                        onChange={(event) => {
                          setMetaCoverStart(event.target.value)
                          setMetaCoverError(null)
                        }}
                      />
                    </label>
                    <label className="field">
                      <span>Covers to</span>
                      <input
                        className="input"
                        type="date"
                        value={metaCoverEnd}
                        onChange={(event) => {
                          setMetaCoverEnd(event.target.value)
                          setMetaCoverError(null)
                        }}
                      />
                    </label>
                  </div>
                  <p className="checklist-meta-covers-note">
                    {checklist.periodLabelManual === true
                      ? 'These dates were set on this checklist, so its repeating task no longer changes them.'
                      : (checklist.stageCount ?? 1) > 1
                        ? 'Changing these changes them on every step of this case, and only this case.'
                        : 'Changing these changes this checklist only. The next one still follows its repeating task.'}
                    {checklist.periodLabelManual === true && checklist.templateId ? (
                      <>
                        {' '}
                        <button type="button" className="link-button" onClick={useRecipeCoveredDates}>
                          Use the repeating task's dates
                        </button>
                      </>
                    ) : null}
                  </p>
                  {metaCoverError ? <p className="auth-error">{metaCoverError}</p> : null}
                </div>
              ) : null}
              <div className="button-row">
                <button type="button" className="primary-action" onClick={() => saveMetaEditor()}>
                  Save
                </button>
                <button
                  type="button"
                  className="secondary-action"
                  onClick={() => setEditingMeta(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* The period this task's work COVERS, beside the title — her
                  answer was "next to the title". Renders nothing at all when the
                  task has no label, which is most of them. It is a label and
                  only a label: nothing keys off it. */}
              {hideClientName ? (
                <strong className="checklist-card-title">
                  {checklist.title}
                  <PeriodLabelChip
                    label={checklist.periodLabel}
                    byHand={checklist.periodLabelManual === true}
                  />
                </strong>
              ) : (
                <>
                  {/* Client name leads (bold + larger) so a long list is easy to
                      scan by client; the checklist name sits just below it. */}
                  <strong className="checklist-card-client">
                    {clientName(clients, checklist.clientId)}
                  </strong>
                  <span className="checklist-card-title-sub">
                    {checklist.title}
                    <PeriodLabelChip
                      label={checklist.periodLabel}
                      byHand={checklist.periodLabelManual === true}
                    />
                  </span>
                </>
              )}
              {showStageBadge ? (
                <span className="stage-badge">
                  {/* Her ask (featreq-6e3fb656): "bold the step and name of it
                      on the active checklist so it is easier to call out". The
                      step and its name carry the weight; the count beside them
                      steps back so the two do not compete. */}
                  <strong className="stage-badge-step">
                    Step {stageNumber} of {stageCount}
                    {stageName ? ` · ${stageName}` : ''}
                  </strong>
                  <span className="stage-badge-progress">
                    · {completed}/{checklist.items.length} done
                  </span>
                  {checklist.caseId && ownerMode ? (
                    <Link
                      className="stage-badge-link"
                      to={`/cases/${encodeURIComponent(checklist.caseId)}`}
                    >
                      Open case
                    </Link>
                  ) : null}
                </span>
              ) : checklist.items.length > 0 ? (
                <span className="checklist-progress-badge">
                  {completed}/{checklist.items.length} done
                </span>
              ) : null}
              <span className="checklist-meta-line">
                {employeeName(employees, checklist.assigneeId)} · Due{' '}
                <strong>{shortDate.format(new Date(`${checklist.dueDate}T12:00:00`))}</strong>
                {checklist.frequency
                  ? ` · ${getChecklistFrequencyLabel(checklist.frequency)}`
                  : ''}
                {!allDone
                  ? (() => {
                      const effDue = effectiveChecklistDue(checklist)
                      const fromStep = effDue !== checklist.dueDate
                      return (
                        <span
                          className={`checklist-due-cue${effDue < todayDateOnly ? ' overdue' : ''}`}
                        >
                          {fromStep ? 'next step ' : ''}
                          {dueDateLabel(effDue, todayDateOnly)}
                        </span>
                      )
                    })()
                  : null}
                {/* A pushed task is due somewhere it was not originally. Say so
                    quietly, and say where it came from, so "why is this in
                    October?" answers itself on the card. */}
                {pushedFromDate ? (
                  <span className="checklist-pushed-flag">
                    Pushed · was {shortDate.format(new Date(`${pushedFromDate}T12:00:00`))}
                  </span>
                ) : null}
                {checklist.pushedToChecklistId ? (
                  <span className="checklist-pushed-flag">
                    {pushedToDate
                      ? `Pushed · open steps moved to ${pushedToDate}`
                      : 'Pushed · open steps moved'}
                  </span>
                ) : null}
                {(() => {
                  const waitingSteps = waitingStepCount(checklist)
                  return waitingSteps > 0 ? (
                    <span
                      className="board-chip board-chip-pending checklist-waiting-badge"
                      title={`${waitingSteps} ${waitingSteps === 1 ? 'step or sub-step' : 'steps or sub-steps'} waiting`}
                    >
                      {waitingSteps} waiting
                    </span>
                  ) : null
                })()}
              </span>
            </>
          )}
          {(() => {
            const totalMinutes = timeEntries
              .filter((entry) => entry.taskId === checklist.id)
              .reduce((sum, entry) => sum + entry.minutes, 0)
            return totalMinutes > 0 ? (
              <span className="checklist-meta-line">Time logged: {formatHoursMinutes(totalMinutes)}</span>
            ) : null
          })()}
          {metaPendingNote ? (
            <span className="checklist-meta-line pending-edit-note">{metaPendingNote}</span>
          ) : null}
          {/* Skip a step (featreq-7e1827e0): the step before this one was skipped.
              Who and why, so the next person never has to ask. */}
          <SkipNoticeBanner notice={checklist.skipNotice} />
        </div>
        <div className="checklist-meta">
          {handedOff ? <span className="status-pill">Handed off</span> : null}
          {isViewerOnly ? <span className="status-pill">View only</span> : null}
          {hasPendingEdit ? (
            <span
              className="status-pill pending-edit-pill"
              title="An edit to this task is waiting for approval."
            >
              Edit pending approval
            </span>
          ) : null}
          {pendingDeletion ? (
            <span className="status-pill" title="A bookkeeper asked to delete this — an owner must approve.">
              Deletion requested
            </span>
          ) : null}
          {ownerMode && pendingDeletion ? (
            <>
              <button
                type="button"
                className="secondary-action danger"
                onClick={() => void approveChecklistDeletion(checklist.id)}
                title="Approve the deletion request — moves the task to the recycle bin"
              >
                Approve deletion
              </button>
              <button
                type="button"
                className="secondary-action"
                onClick={() => void rejectChecklistDeletion(checklist.id)}
                title="Reject the deletion request — keeps the task active"
              >
                Reject
              </button>
            </>
          ) : null}
          {canSkip ? (
            <button
              type="button"
              className="secondary-action"
              onClick={() => setSkipOpen('skip')}
              title={
                stepSkip
                  ? 'Skip only your step this cycle - the next step opens for the next person, who sees who skipped and why.'
                  : 'Not doing this one this cycle? Skip it — the next occurrence still generates.'
              }
            >
              {skipButtonLabel(stepSkip)}
            </button>
          ) : null}
          {canPush ? (
            <button
              type="button"
              className="secondary-action"
              onClick={() => setSkipOpen('push')}
              title="Still doing it, just later? Push its open steps to a new date - finished steps stay here as a record, and it keeps its place in the cycle."
            >
              Push to a new date
            </button>
          ) : null}
          {canOpenNextStage ? (
            <button
              type="button"
              className="secondary-action"
              disabled={openingNextStage}
              onClick={() => void openNextStageNow()}
              title={
                nextStageNeverOpened
                  ? `Every step here is done. Open Step ${stageNumber + 1}${nextStageName ? ` (${nextStageName})` : ''} now.`
                  : `Steps here are waiting. Start Step ${stageNumber + 1}${nextStageName ? ` (${nextStageName})` : ''} now; this step stays open until its waits clear.`
              }
            >
              {openingNextStage ? 'Opening…' : 'Open next step now'}
            </button>
          ) : null}
          {canOpenNextStage && nextStageNeverOpened && !openedNextStage ? (
            <span className="muted-text">This step is done but the next one never opened.</span>
          ) : null}
          {openedNextStage ? (
            <Link className="status-pill" to={`/checklists?focus=${encodeURIComponent(openedNextStage.id)}`}>
              Step {openedNextStage.number} opened
            </Link>
          ) : null}
          {openNextStageError ? (
            <p className="waiting-editor-error" role="alert">
              {openNextStageError}
            </p>
          ) : null}
          {/* The actions menu is available to anyone who can edit the task's
              structure (owner, assignee, or editor). For an owner "Delete"
              soft-deletes immediately; for staff it sends a deletion REQUEST
              the owner approves. Re-requesting is disabled once pending. */}
          {canEditStructure ? (
            <CardActionsMenu
              showEdit={!editingMeta && !checklist.projected}
              showDelete={!pendingDeletion}
              deleteLabel={ownerMode ? 'Delete task' : 'Request deletion'}
              onEdit={openMetaEditor}
              onDelete={() => {
                if (ownerMode) {
                  // Owner: deletion moves the task to the owner-only recycle bin
                  // (recoverable until the bin is emptied). The confirm names the
                  // task and calls out that billing data survives.
                  const confirmed = window.confirm(
                    `Move "${checklist.title}" to the recycle bin?\n\nIt will disappear from the in-progress list and any time entries logged against it stay intact. You can restore it (or empty the bin) from the Recycle bin section below.`,
                  )
                  if (confirmed) {
                    void onDeleteChecklist(checklist.id)
                  }
                } else {
                  // Staff: request deletion — needs owner approval.
                  const confirmed = window.confirm(
                    `Request deletion of "${checklist.title}"?\n\nAn owner must approve before it's removed. The task stays active until then.`,
                  )
                  if (confirmed) {
                    void onDeleteChecklist(checklist.id)
                  }
                }
              }}
            />
          ) : null}
        </div>
      </header>
      {skipOpen ? (
        <SkipTaskDialog
          mode={skipOpen}
          title={checklist.title}
          currentDueDate={checklist.dueDate}
          defaultNewDueDate={pushDefaultDueDate}
          doneStepCount={doneStepCount}
          openStepCount={checklist.items.length - doneStepCount}
          stepSkip={skipOpen === 'skip' ? stepSkipDialog : null}
          // The same recipes and steps a step skip applies to (`isStepPush`).
          stepPush={
            skipOpen === 'push' && stepSkipDialog
              ? { ...stepSkipDialog, nextFinished: Boolean(openNextStageRow && stageFinished(openNextStageRow)) }
              : null
          }
          lastStepOfStepSkip={skipOpen === 'skip' && isLastStepOfStepSkip(skipRecipe, checklist)}
          onCancel={() => setSkipOpen(null)}
          onConfirm={async ({ category, explanation, newDueDate }) => {
            if (skipOpen === 'push') {
              await pushChecklistOccurrence(checklist.id, { category, explanation, newDueDate })
            } else {
              await skipChecklistOccurrence(checklist.id, { category, explanation })
            }
            setSkipOpen(null)
          }}
        />
      ) : null}
      <div className="progress-track">
        <span
          style={{
            width: `${checklist.items.length === 0 ? 0 : (completed / checklist.items.length) * 100}%`,
          }}
        />
      </div>
      <AttachedClientNotes notes={attachedNotes} canDismiss={canDismissNote} />
      {canEditStructure && checklist.items.length === 0 ? (
        <p className="checklist-empty-hint">No items yet — add one below.</p>
      ) : null}
      <DraggableTaskList
        canEdit={canEditStructure}
        canReorder={canEditStructure}
        checklistId={checklist.id}
        employees={employees}
        items={checklist.items}
        onAddSubItem={(itemId, title) => onAddSubItem(checklist.id, itemId, title)}
        onAddSubSubItem={(itemId, subItemId, title) =>
          onAddSubSubItem(checklist.id, itemId, subItemId, title)
        }
        onCanToggle={canToggleItem}
        onDeleteItem={async (itemId) => requestStepDelete(itemId)}
        deletePromptItemId={stepDeletePrompt?.itemId ?? null}
        onDeletePromptHidden={() => {
          setStepDeletePrompt(null)
          setStepDeleteError(null)
        }}
        renderDeletePrompt={() =>
          stepDeletePrompt ? (
            <StepDeletePrompt
              label={stepDeletePrompt.label}
              busy={stepDeleteBusy}
              error={stepDeleteError}
              onThisOnly={() => {
                void (async () => {
                  setStepDeleteBusy(true)
                  setStepDeleteError(null)
                  let outcome: 'filed' | void
                  try {
                    outcome = await onDeleteItem(checklist.id, stepDeletePrompt.itemId)
                  } catch (error) {
                    // A refusal (an open wait added from another tab): keep the
                    // prompt open and say why, in the server's own sentence.
                    setStepDeleteError(error instanceof Error ? error.message : 'Could not remove the step.')
                    return
                  } finally {
                    setStepDeleteBusy(false)
                  }
                  setStepDeletePrompt(null)
                  // A team member's delete only asks the owner; say so.
                  if (outcome === 'filed') setStepDeleteNote(DELETE_REQUEST_SENT_NOTICE)
                })()
              }}
              onSeries={() => {
                void (async () => {
                  setStepDeleteBusy(true)
                  setStepDeleteError(null)
                  try {
                    const result = await deleteChecklistItemFromSeries(checklist.id, stepDeletePrompt.itemId)
                    setStepDeletePrompt(null)
                    if (result) {
                      setStepDeleteNote(
                        'request' in result
                          ? SERIES_DELETE_REQUEST_SENT_NOTICE
                          : seriesDeleteNotice(result, contextData.checklists),
                      )
                    }
                  } catch (error) {
                    // A refusal (the recurring checklist's last step, a step that is already
                    // gone): keep the prompt open and say why, in the server's own sentence.
                    setStepDeleteError(error instanceof Error ? error.message : 'Could not remove the step.')
                  } finally {
                    setStepDeleteBusy(false)
                  }
                })()
              }}
              onCancel={() => {
                setStepDeletePrompt(null)
                setStepDeleteError(null)
              }}
            />
          ) : null
        }
        onRemoveSubItem={(itemId, subItemId) =>
          onRemoveSubItem(checklist.id, itemId, subItemId)
        }
        onRemoveSubSubItem={(itemId, subItemId, subSubItemId) =>
          onRemoveSubSubItem(checklist.id, itemId, subItemId, subSubItemId)
        }
        onReorderItems={onReorderItems}
        onToggle={onToggle}
        onToggleSubItem={(itemId, subItemId) =>
          onToggleSubItem(checklist.id, itemId, subItemId)
        }
        onUpdateSubItemWaiting={(itemId, subItemId, patch) =>
          onUpdateSubItemWaiting(checklist.id, itemId, subItemId, patch)
        }
        onToggleSubSubItem={(itemId, subItemId, subSubItemId) =>
          onToggleSubSubItem(checklist.id, itemId, subItemId, subSubItemId)
        }
        onUpdateItem={(itemId, patch) => onUpdateItem(checklist.id, itemId, patch)}
        todayDateOnly={todayDateOnly}
      />
      {stepDeleteNote ? (
        <p className="series-scope-text" role="status">
          {stepDeleteNote}
        </p>
      ) : null}
      {stepDeleteError && !stepDeletePrompt ? (
        <p className="waiting-editor-error" role="alert">
          {stepDeleteError}
        </p>
      ) : null}
      {canEditStructure
        ? (() => {
            // On a live recurring instance ANYONE who can edit the checklist
            // chooses: just this checklist, or the whole series (the template →
            // future instances). Adds never need approval — only deletes do.
            // One-off (non-recurring) checklists have no series, so no prompt.
            const canSeries = Boolean(checklist.templateId)
            const handleAdd = (labels: string[]) => {
              const clean = labels.map((label) => label.trim()).filter(Boolean)
              if (clean.length === 0) return
              if (canSeries) {
                // One question at a time on a card: opening this closes the delete prompt.
                setStepDeletePrompt(null)
                setStepDeleteError(null)
                setSeriesPromptLabels(clean)
              } else onBulkAddItems(checklist.id, clean)
            }
            return (
              <>
                <InlineAddItemRow onAdd={(label) => handleAdd([label])} placeholder="Add an item..." />
                <ChecklistBulkAdd label="Paste a list" onAdd={(labels) => handleAdd(labels)} />
                {seriesPromptLabels ? (
                  <div className="series-scope-prompt" role="group" aria-label="Where to add this task">
                    <span className="series-scope-text">
                      Add{' '}
                      {seriesPromptLabels.length === 1
                        ? `“${seriesPromptLabels[0]}”`
                        : `${seriesPromptLabels.length} items`}{' '}
                      to…
                    </span>
                    <div className="series-scope-actions">
                      <button
                        type="button"
                        className="secondary-action"
                        onClick={() => {
                          onBulkAddItems(checklist.id, seriesPromptLabels)
                          setSeriesPromptLabels(null)
                        }}
                      >
                        This checklist only
                      </button>
                      <button
                        type="button"
                        className="primary-action"
                        onClick={() => {
                          onBulkAddItems(checklist.id, seriesPromptLabels)
                          seriesPromptLabels.forEach((label) => {
                            void addSeriesChecklistItem(checklist, label)
                          })
                          setSeriesPromptLabels(null)
                        }}
                      >
                        This + all future
                      </button>
                      <button
                        type="button"
                        className="link-button"
                        onClick={() => setSeriesPromptLabels(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : null}
              </>
            )
          })()
        : null}
      {ownerMode ? (
        <SharingControl
          assigneeId={checklist.assigneeId}
          editorIds={editorIds}
          employees={employees}
          onChange={(nextViewerIds, nextEditorIds) =>
            void onSetViewers(checklist.id, nextViewerIds, nextEditorIds)
          }
          viewerIds={viewerIds}
        />
      ) : null}
    </article>
  )
}

/**
 * The editor shown under a checklist item / sub-item once it's flagged
 * "waiting". Gives a roomy note textarea, a quick "waiting on a person" picker
 * (fills the note with a team member's name), and a Clear button to un-flag it.
 */
/**
 * "…" overflow menu for a task card's owner actions (edit / delete).
 * Same handlers the two standalone buttons used to call — only the
 * presentation moved behind a menu so every card isn't shouting a
 * Delete button. Click-outside and Escape both close it.
 */
function CardActionsMenu({
  showEdit,
  showDelete = true,
  deleteLabel = 'Delete task',
  onEdit,
  onDelete,
}: {
  showEdit: boolean
  showDelete?: boolean
  deleteLabel?: string
  onEdit: () => void
  onDelete: () => void
}) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const onPointer = (event: globalThis.MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onPointer)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="card-menu" ref={containerRef}>
      <button
        type="button"
        className="card-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Task actions"
        title="Task actions"
        onClick={() => setOpen((current) => !current)}
      >
        <MoreHorizontal size={16} />
      </button>
      {open ? (
        <div className="card-menu-list" role="menu">
          {showEdit ? (
            <button
              type="button"
              role="menuitem"
              className="card-menu-item"
              onClick={() => {
                setOpen(false)
                onEdit()
              }}
            >
              Edit details
            </button>
          ) : null}
          {showDelete ? (
            <button
              type="button"
              role="menuitem"
              className="card-menu-item danger"
              onClick={() => {
                setOpen(false)
                onDelete()
              }}
            >
              {deleteLabel}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/**
 * The amber "waiting on" panel on a checklist step: create a wait, and act on
 * the live ones. Exported so its button semantics can be pinned directly —
 * reaching it through the whole page would mean asserting on the hand-off
 * through three layers of unrelated list rendering.
 */
export function WaitingEditor({
  note,
  employees,
  availableTasks,
  waitingForChecklistId,
  waitingOns,
  activeEmployeeId,
  isOwner,
  stepAssigneeId,
  clientName,
  onSetNote,
  onSetWaitingFor,
  onClear,
  onDone,
  onAddWaitingOn,
  onDoneWaitingOn,
  onVerifyWaitingOn,
  onSendBackWaitingOn,
  onAskWaitingOn,
  stepDone = false,
}: {
  note: string
  employees: Employee[]
  availableTasks: Array<{ id: string; title: string }>
  waitingForChecklistId?: string
  /**
   * Structured blockers on this node — including ones already closed out, which
   * stay as the record of who did the check.
   */
  waitingOns: WaitingOn[]
  activeEmployeeId: string
  isOwner: boolean
  /** The step's assignee — they're the one actually held up, so they can confirm too. */
  stepAssigneeId: string | null
  /** This task's client, for the "waiting on the client" option and chip. */
  clientName: string
  onSetNote: (next: string | null) => void
  onSetWaitingFor: (next: string | null) => void
  onClear: () => void
  /**
   * Retire the blocker: resolves the wait and KEEPS the waiting note on this
   * instance as a record (unlike Clear, which erases it). Does NOT check the
   * step off — completing stays with the checkboxes (owner feedback).
   */
  onDone: () => Promise<void> | void
  /**
   * Save the composed wait — the ONE write that creates one. `'client'` means
   * this task's own client, which is never asked for (the server reads it off
   * the checklist). The note and the waited-for task travel with it because
   * every one of them is locked the moment it lands.
   */
  onAddWaitingOn: (
    blocker: string | 'client',
    note: string,
    /** `undefined` leaves the step's existing link alone; `null` clears it. */
    waitingForChecklistId: string | null | undefined,
  ) => Promise<void> | void
  /** Stage 1 — the person being waited on reports their part finished. */
  onDoneWaitingOn: (waitingOnId: string) => Promise<void> | void
  /** Stage 2 — the person who asked approves and closes it out. */
  onVerifyWaitingOn: (waitingOnId: string) => Promise<void> | void
  /** Stage 2's other door — not approved, back to the blocker with a new note. */
  onSendBackWaitingOn: (waitingOnId: string, note: string) => Promise<void> | void
  /** Stage 1's other door — a question for whoever asked, finishing nothing. */
  onAskWaitingOn: (waitingOnId: string, note: string) => Promise<void> | void
  /**
   * The step itself is ticked off but a wait on it is still live. The editor
   * then shows the wait and nothing else: no picker, no Done, no Clear — just
   * the chips, so "Approve / Send back" stays reachable from the step instead of
   * being hidden the moment somebody checks the box.
   */
  stepDone?: boolean
}) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const { state, flash } = useSaveFlash()
  // This editor is for waits that are still LIVE. A confirmed one has left the
  // hand-off entirely and renders on the step itself as a completed sub-item
  // (see {@link CompletedWaits}) — which is also what keeps it on screen after
  // the last wait closes and this editor unmounts.
  const openWaitingOns = waitingOns.filter(isWaitingOnOpen)
  // In-flight + last-failure state for the buttons in this editor. Every
  // waiting mutation is routed through `run` so a server refusal (the
  // waiting-on endpoints answer 403 when you're not allowed to retire a
  // blocker) surfaces right here instead of dying as an unhandled promise
  // rejection — a swallowed rejection is exactly what "the button does
  // nothing" looks like from the outside.
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /**
   * A wait being COMPOSED, not yet created. Her fourth round: "when you click
   * waiting you choose the name of person you are waiting on put in the note
   * and then click save or clear should you accidentally have clicked waiting -
   * there should be no additional edits available once it is created."
   *
   * Picking a name used to POST immediately, with no note attached — so the
   * note she describes had nowhere to go and a misclick created a real wait
   * somebody had to cancel. Now ALL THREE fields — who, the message, and the
   * task this step is waiting for — are held here until Save, which writes them
   * in one atomic create. Clear throws the draft away and writes nothing at all.
   *
   * After that they are frozen: her annotated screenshots (featreq-8b7d06d7)
   * say "all info is locked and cannot be changed", which is why the boxes
   * below disappear rather than going read-only, and why the server refuses the
   * PATCHes that used to reach them (lib/waiting-on-state.js).
   */
  const [draftBlocker, setDraftBlocker] = useState<string | null>(null)
  const [draftNote, setDraftNote] = useState('')
  /**
   * The draft's task choice, or null for UNTOUCHED. Null is not "no task": it
   * means the picker was never used, so Save omits the field entirely and the
   * step keeps whatever link it already had. That also makes the value
   * self-refreshing — an untouched draft always reads the live prop, so a link
   * changed elsewhere can never be resurrected from stale component state.
   */
  const [draftWaitFor, setDraftWaitFor] = useState<string | null>(null)
  const composing = draftBlocker !== null
  /**
   * A saved wait is live on this step, and nothing about it is editable. The
   * step's own note box, its task picker, Clear and Done all go — the wait's
   * own chip below carries the only actions left. Keyed on LIVE waits: once
   * every wait is approved the step is ordinary again and gets its controls
   * back, which is the only way an amber step ever goes quiet.
   */
  const locked = !composing && openWaitingOns.length > 0
  /**
   * The saved "waiting for another task" link, resolved for display while the
   * step is locked. `availableTasks` always carries the saved selection even
   * when the filter would not offer it (see src/lib/waitForTaskOptions.ts), so
   * a cross-client or skipped link still reads instead of vanishing.
   */
  const savedWaitForTask = waitingForChecklistId
    ? (availableTasks.find((task) => task.id === waitingForChecklistId) ?? null)
    : null
  /**
   * Whether the draft may choose a task at all. A step already carrying a live
   * wait has that field LOCKED — and composing a second wait must not become
   * the back door into it, which is exactly what the server refuses. So the
   * picker only appears on the first wait; the server enforces the same rule.
   */
  const draftCanPickTask = openWaitingOns.length === 0 && availableTasks.length > 0
  const clearDraft = () => {
    setDraftBlocker(null)
    setDraftNote('')
    setDraftWaitFor(null)
  }

  /**
   * Every waiting mutation goes through here so a refusal lands in the red line
   * instead of dying as an unhandled rejection.
   *
   * `rethrow` is for the callers that ALSO need to know it failed — the question
   * composer keeps what was typed on failure, which it can only do if the
   * failure reaches it. The error is still shown either way; rethrowing only
   * adds a second listener, so those callers must handle it.
   */
  const run = async (work: () => Promise<void> | void, { rethrow = false } = {}) => {
    setError(null)
    setBusy(true)
    try {
      await work()
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : "Couldn't update this wait — please try again.",
      )
      if (rethrow) throw err
    } finally {
      // A success usually unmounts this editor (the step stops being
      // "waiting"); setting state on an unmounted component is a no-op.
      setBusy(false)
    }
  }

  /**
   * Done = un-flag a step that was only ever waiting the OLD free-text way.
   *
   * It no longer has anything to say about saved waits, because it is no longer
   * rendered while one is live — those are finished from their own chip (Mark
   * done) and closed from it (Approve / Send back), which is exactly the pair
   * her screenshots leave on an "awaiting your OK" wait. A Done sitting above
   * them was a third door onto the same two moves, and the one she crossed out.
   */
  const handleDone = () => run(async () => onDone())

  // SAVE — create the composed wait. Same button element as Done above; only
  // the label and the action change while a name is picked but uncreated.
  const handleSave = () =>
    run(async () => {
      if (!draftBlocker) return
      // `undefined` — the picker was never rendered or never touched — omits the
      // field, so the step keeps the link it had. The draft is only discarded
      // AFTER the create resolves: if the server refuses, everything typed is
      // still on screen beside the reason.
      await onAddWaitingOn(
        draftBlocker,
        draftNote.trim(),
        draftWaitFor === null ? undefined : draftWaitFor || null,
      )
      clearDraft()
    })

  // Save the note (trimmed); null clears it. Flashes the "Saved" badge.
  const save = (value: string) => {
    const next = value.trim()
    if (next !== (note ?? '')) {
      onSetNote(next === '' ? null : next)
      flash()
    }
  }

  return (
    <div className="waiting-editor">
      {/* Ticked off with a wait still open. Nothing here is startable or
          editable — the chips below are the whole point of still rendering. */}
      {stepDone ? (
        <p className="waiting-editor-done-note">
          This step is checked off, but a wait on it is still open.
        </p>
      ) : (
      <div className="waiting-editor-row">
        <span className="waiting-editor-label">⏳ Waiting on</span>
        <SaveBadge state={state} />
        <select
          className="waiting-person-select"
          aria-label="Waiting on a person"
          disabled={busy}
          value={draftBlocker ?? ''}
          onChange={(event) => {
            // Held, not posted. Save is what creates it.
            setDraftBlocker(event.target.value || null)
          }}
        >
          <option value="">+ Waiting on…</option>
          {/* Her words: "it should either be waiting on another employee or the
              client". No client picker — the task already belongs to one.
              ANOTHER employee: you are not in this list, because a wait names
              who you are waiting ON. The server refuses a self-wait too. */}
          <option value="client">{clientName || 'The client'}</option>
          <optgroup label="Team">
            {employees
              .filter((emp) => emp.id !== activeEmployeeId)
              .map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name}
                </option>
              ))}
          </optgroup>
        </select>
        {composing ? (
          <button
            type="button"
            className="waiting-done-btn"
            disabled={busy}
            title={
              busy
                ? 'Saving this wait — one moment…'
                : 'Create this wait and notify them. The person, the message and the task it waits for are all fixed once saved.'
            }
            onClick={() => void handleSave()}
          >
            {busy ? 'Saving…' : 'Save'}
          </button>
        ) : locked ? null : (
          <button
            type="button"
            className="waiting-done-btn"
            disabled={busy}
            title={
              busy
                ? 'Retiring this wait — one moment…'
                : 'Wait resolved — keep this note on the checklist as the record. The step itself stays unchecked until you tick it off.'
            }
            onClick={() => void handleDone()}
          >
            {busy ? 'Retiring…' : 'Done'}
          </button>
        )}
        {/* Clear is the escape hatch for a misclick, and ONLY that: it exists
            while a draft is being composed, and on a step with no saved wait to
            protect. Once one is saved it disappears — "user should not be able
            to remove the information once it is saved". */}
        {locked ? null : (
          <button
            type="button"
            className="waiting-clear-btn"
            disabled={busy}
            title={
              composing
                ? 'Never mind — discard this before it is created'
                : busy
                  ? 'Retiring this wait — one moment…'
                  : 'Un-flag without finishing — removes the free-text note entirely (saved waits are not affected)'
            }
            onClick={composing ? clearDraft : onClear}
          >
            Clear
          </button>
        )}
      </div>
      )}
      {/* Everything the wait carries is composed here and then frozen — there is
          no edit path for any of it afterwards, by her instruction. */}
      {composing ? (
        <>
          <textarea
            className="waiting-note-textarea"
            rows={2}
            autoFocus
            aria-label="Note for this wait"
            placeholder="What do you need from them? (saved with the wait)"
            value={draftNote}
            onChange={(event) => setDraftNote(event.target.value)}
          />
          {draftCanPickTask ? (
            <label className="waiting-for-row">
              <span>Waiting for another task to finish? (we'll notify you when it's done)</span>
              <select
                className="waiting-person-select"
                value={draftWaitFor ?? (waitingForChecklistId ?? '')}
                onChange={(event) => setDraftWaitFor(event.target.value)}
              >
                <option value="">— not waiting on a task —</option>
                {availableTasks.map((task) => (
                  <option key={task.id} value={task.id}>
                    {task.title}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </>
      ) : null}
      {error ? (
        <p className="waiting-editor-error" role="alert">
          {error}
        </p>
      ) : null}
      {openWaitingOns.length > 0 ? (
        <ul className="waiting-blocker-list">
          {openWaitingOns.map((entry) => {
            // A client wait names the client; blockerId points at the client
            // record, so looking it up among employees would print a stranger.
            const blockerName = isClientWait(entry)
              ? clientName || 'the client'
              : employeeName(employees, entry.blockerId)
            const stage = waitingOnStage(entry)
            const permission = {
              entry,
              userId: activeEmployeeId,
              isOwner,
              assigneeId: stepAssigneeId,
            }
            const resolvedByName = entry.resolvedBy
              ? employeeName(employees, entry.resolvedBy)
              : null
            const lastSendBack = entry.sendBacks?.[entry.sendBacks.length - 1]
            const lastQuestion = entry.questions?.[entry.questions.length - 1]
            return (
              <li key={entry.id} className={`waiting-blocker-chip is-${stage}`}>
                {/* The name is the point: it survives both stages, so there is
                    still a record of who did the check after it closes. */}
                <span className="waiting-blocker-name">
                  {stage === 'waiting' ? `Waiting on ${blockerName}` : blockerName}
                </span>
                {stage !== 'waiting' && resolvedByName ? (
                  <span className="waiting-blocker-stamp">
                    {`done by ${resolvedByName}${
                      entry.resolvedAt
                        ? ` · ${shortDate.format(new Date(entry.resolvedAt))}`
                        : ''
                    }`}
                  </span>
                ) : null}
                {stage === 'resolved' ? (
                  <span className="waiting-blocker-pending">awaiting your OK</span>
                ) : null}
                {entry.note ? (
                  <span className="waiting-blocker-note">{entry.note}</span>
                ) : null}
                {/* The ORIGINAL note above is never overwritten; each rejection
                    appends. Only the latest is shown inline — the full list is
                    the record on the server. */}
                {lastSendBack ? (
                  <span className="waiting-blocker-note">
                    {`Sent back by ${employeeName(employees, lastSendBack.by)}${
                      lastSendBack.note ? ` — ${lastSendBack.note}` : ''
                    }`}
                  </span>
                ) : null}
                {/* The other direction: what the person being waited on asked
                    without finishing. It changes nothing about the wait — it is
                    here so whoever asked can actually read it. */}
                {lastQuestion ? (
                  <span className="waiting-blocker-note">
                    {`Question from ${employeeName(employees, lastQuestion.by)}${
                      lastQuestion.note ? ` — ${lastQuestion.note}` : ''
                    }`}
                  </span>
                ) : null}
                {canMarkWaitingOnDone(permission) ? (
                  <button
                    type="button"
                    className="waiting-blocker-done"
                    disabled={busy}
                    title={
                      busy
                        ? 'Working on it — one moment…'
                        : isClientWait(entry)
                          ? 'The client came back — close this out. Clients have no login, so there is nobody to hand it back to.'
                          : 'Mark your part done — tells whoever asked that they can continue'
                    }
                    onClick={() => void run(() => onDoneWaitingOn(entry.id))}
                  >
                    {isClientWait(entry) ? 'Heard back' : 'Mark done'}
                  </button>
                ) : null}
                {/* RESOLVED, seen by the requester: "we just need one button to
                    approve and mark completed or a button to not approve and
                    send back with another note." Exactly two, at every stage —
                    the × that removed a wait outright is gone. Her fifth round:
                    "User should not be able to remove the information once it is
                    saved." */}
                {/* The blocker's other door, the same one the Delayed page
                    gives them: ask instead of finishing. Here for parity — you
                    should not have to leave the checklist to say "which
                    account?" when Mark done is right there. */}
                {canAskWaitingOnQuestion(permission) ? (
                  <WaitQuestionAction
                    busy={busy}
                    requesterName={
                      entry.requestedBy ? employeeName(employees, entry.requestedBy) : 'whoever asked'
                    }
                    onAsk={(questionNote) =>
                      run(() => onAskWaitingOn(entry.id, questionNote), { rethrow: true })
                    }
                  />
                ) : null}
                {canVerifyWaitingOn(permission) ? (
                  <WaitApprovalActions
                    busy={busy}
                    blockerName={blockerName}
                    onApprove={() => void run(() => onVerifyWaitingOn(entry.id))}
                    onSendBack={(sendBackNote) =>
                      void run(() => onSendBackWaitingOn(entry.id, sendBackNote))
                    }
                  />
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : null}
      {/* Hidden while composing: the step's own free-text note is a different
          field from the new wait's, and two note boxes side by side is exactly
          the ambiguity "put in the note" was meant to remove. Hidden once a wait
          is saved, for the opposite reason — there is nothing left to edit. */}
      {composing || locked ? null : (
        <textarea
          ref={textareaRef}
          key={note}
          className="waiting-note-textarea"
          rows={2}
          placeholder="e.g. the client to send statements (free-text note)"
          defaultValue={note}
          onBlur={(event) => save(event.target.value)}
        />
      )}
      {/* The saved task link is read-only from here on: it was chosen with the
          wait and is part of what Save froze. It still READS, so the step says
          what it is waiting for. */}
      {locked && savedWaitForTask ? (
        <p className="waiting-for-locked">Waiting for: {savedWaitForTask.title}</p>
      ) : null}
      {!composing && !locked && availableTasks.length > 0 ? (
        <label className="waiting-for-row">
          <span>Waiting for another task to finish? (we'll notify you when it's done)</span>
          <select
            className="waiting-person-select"
            value={waitingForChecklistId ?? ''}
            onChange={(event) => {
              onSetWaitingFor(event.target.value || null)
              flash()
            }}
          >
            <option value="">— not waiting on a task —</option>
            {availableTasks.map((task) => (
              <option key={task.id} value={task.id}>
                {task.title}
              </option>
            ))}
          </select>
        </label>
      ) : null}
    </div>
  )
}

/**
 * The "where to delete this step" question on a recurring checklist, rendered
 * INSIDE the row of the step being deleted (so on a long card or a narrow Board
 * column the question is right where the person clicked). It takes focus when it
 * opens, Escape closes it, and every button waits while a request is running.
 * The server's own sentence for a refusal shows under the buttons.
 */
function StepDeletePrompt({
  label,
  busy,
  error,
  onThisOnly,
  onSeries,
  onCancel,
}: {
  label: string
  busy: boolean
  error: string | null
  onThisOnly: () => void
  onSeries: () => void
  onCancel: () => void
}) {
  const { previewMode } = useAppContext()
  const containerRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    containerRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  }, [])
  // Closing without deleting hands focus back to the x that opened the question.
  const cancelAndRestoreFocus = () => {
    containerRef.current
      ?.closest('.task-item')
      ?.querySelector<HTMLButtonElement>('button.item-delete-btn')
      ?.focus()
    onCancel()
  }
  const locked = busy || Boolean(previewMode)
  const lockedTitle = previewMode ? 'Disabled in preview mode' : undefined
  return (
    <div
      ref={containerRef}
      className="series-scope-prompt step-delete-prompt"
      role="group"
      aria-label="Where to delete this step"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !busy) {
          event.stopPropagation()
          cancelAndRestoreFocus()
        }
      }}
    >
      <span className="series-scope-text">Delete “{label}” from…</span>
      <div className="series-scope-actions">
        <button
          type="button"
          className="secondary-action"
          disabled={locked}
          title={lockedTitle}
          onClick={onThisOnly}
        >
          This checklist only
        </button>
        <button
          type="button"
          className="primary-action"
          disabled={locked}
          title={lockedTitle}
          onClick={onSeries}
        >
          This + all future
        </button>
        <button type="button" className="link-button" disabled={busy} onClick={cancelAndRestoreFocus}>
          Cancel
        </button>
      </div>
      {error ? (
        <p className="waiting-editor-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}

/**
 * The tooltip for a checkbox the waiting guard disables, or undefined when the
 * tick is allowed. It asks the very simulation the toggle route refuses with, so
 * a disabled box is never a surprise 409 and an enabled one is never refused.
 *
 * For the owner (`ownerTicks`: the real owner, not previewing someone) the same
 * simulation finds the same ticks, but they are NOT blocked: the title says her
 * tick closes the wait, and the caller leaves the box enabled.
 */
function toggleWaitTitle(
  item: Parameters<typeof waitingToggleRefusal>[0],
  subItemId?: string,
  subSubItemId?: string,
  ownerTicks = false,
): string | undefined {
  const refusal = waitingToggleRefusal(item, subItemId, subSubItemId)
  if (!refusal) return undefined
  return ownerTicks ? OWNER_TICK_CLEARS_WAIT_TITLE : WAITING_BLOCK_TITLES[refusal.where]
}

function DraggableTaskList({
  canEdit,
  canReorder,
  checklistId,
  employees,
  items,
  onAddSubItem,
  onAddSubSubItem,
  onCanToggle,
  onDeleteItem,
  deletePromptItemId = null,
  onDeletePromptHidden,
  renderDeletePrompt,
  onRemoveSubItem,
  onRemoveSubSubItem,
  onReorderItems,
  onToggle,
  onToggleSubItem,
  onUpdateSubItemWaiting,
  onToggleSubSubItem,
  onUpdateItem,
  todayDateOnly,
}: {
  canEdit: boolean
  canReorder: boolean
  checklistId: string
  employees: Employee[]
  items: ChecklistItem[]
  onAddSubItem: (itemId: string, title: string) => void
  onAddSubSubItem: (itemId: string, subItemId: string, title: string) => void
  onCanToggle: (item: ChecklistItem) => boolean
  onDeleteItem: (itemId: string) => Promise<void>
  /** The step whose "where to delete" question is open: it renders INSIDE that step's row. */
  deletePromptItemId?: string | null
  /** Called when that step is hidden by "Hide completed", so Show never revives an old question. */
  onDeletePromptHidden?: () => void
  renderDeletePrompt?: () => ReactNode
  onRemoveSubItem: (itemId: string, subItemId: string) => void
  onRemoveSubSubItem: (itemId: string, subItemId: string, subSubItemId: string) => void
  onReorderItems: (checklistId: string, orderedIds: string[]) => void
  onToggle: (checklistId: string, itemId: string) => Promise<void> | void
  onToggleSubItem: (itemId: string, subItemId: string) => void
  onUpdateSubItemWaiting: (
    itemId: string,
    subItemId: string,
    patch: { waiting?: boolean; waitingOn?: string | null; waitingForChecklistId?: string | null },
  ) => void
  onToggleSubSubItem: (itemId: string, subItemId: string, subSubItemId: string) => void
  onUpdateItem: (
    itemId: string,
    patch: {
      title?: string
      dueDate?: string | null
      assigneeId?: string | null
      waitingOn?: string | null
      waiting?: boolean
      waitingForChecklistId?: string | null
    },
  ) => Promise<void>
  todayDateOnly: string
}) {
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dropTargetId, setDropTargetId] = useState<string | null>(null)
  // Other checklists for this client — candidates to "wait on" (notified when
  // that one is completed). Pulled from context to avoid prop-drilling.
  // `pendingItemDeletionKeys` drives the per-item "Deletion requested" badge +
  // disabling its delete control (can't re-request a pending deletion).
  const {
    data: appData,
    visibleChecklists,
    pendingItemDeletionKeys,
    activeEmployeeId: meId,
    addWaitingOn,
    waitingOnDone,
    waitingOnVerify,
    waitingOnSendBack,
    waitingOnQuestion,
    reorderChecklistSubItems,
    role,
    previewMode,
  } = useAppContext()
  const isOwner = role === 'owner'
  // The owner may tick a waiting step: it closes the wait. Previewing someone
  // else stays read-only, so it is the real owner only.
  const ownerTicksWaits = isOwner && !previewMode
  // "Hide completed" is a per-checklist, per-browser preference (like the
  // section collapse bools), never workspace data.
  const [hideDone, setHideDone] = useState(() => readHideDone(checklistId))
  const setHideDonePref = (next: boolean) => {
    setHideDone(next)
    writeHideDone(checklistId, next)
  }
  // A sub-step being dragged, and the one it is over. Sub-steps only reorder
  // within their own step, so the step id rides along.
  const [draggingSub, setDraggingSub] = useState<{ itemId: string; subId: string } | null>(null)
  const [dropSubTargetId, setDropSubTargetId] = useState<string | null>(null)
  // This task's client — the "waiting on the client" option needs a name to
  // show, and a resolved client wait needs one to keep showing afterwards.
  const clientName = useMemo(() => {
    const current = appData.checklists.find((entry) => entry.id === checklistId)
    if (!current) return ''
    return appData.clients.find((client) => client.id === current.clientId)?.name ?? ''
  }, [appData.checklists, appData.clients, checklistId])
  const hasPendingDeletion = (
    itemId: string,
    subItemId?: string | null,
    subSubItemId?: string | null,
  ) => pendingItemDeletionKeys.has(itemDeletionKey(checklistId, itemId, subItemId, subSubItemId))
  // Nodes whose wait was retired a moment ago. Retiring can otherwise leave
  // very little to notice — if no note was ever typed there is no record to
  // keep — so the badge announces the change for a beat and animates.
  const [justRetired, setJustRetired] = useState<string[]>([])
  const retiredTimers = useRef<number[]>([])
  useEffect(
    () => () => {
      retiredTimers.current.forEach((timer) => window.clearTimeout(timer))
      retiredTimers.current = []
    },
    [],
  )
  const markRetired = (nodeId: string) => {
    setJustRetired((prev) => (prev.includes(nodeId) ? prev : [...prev, nodeId]))
    retiredTimers.current.push(
      window.setTimeout(
        () => setJustRetired((prev) => prev.filter((id) => id !== nodeId)),
        2400,
      ),
    )
  }
  // Every task a saved link could point at — the active feed plus the owner's
  // recycle bin, which the store keeps as a separate array. Only ever used to
  // RESOLVE an existing choice, never to offer one.
  const allTasksForResolution = useMemo(
    () => [...appData.checklists, ...(appData.recycledChecklists ?? [])],
    [appData.checklists, appData.recycledChecklists],
  )
  // The "waiting for another task" choices for one step. Per-step rather than
  // one shared list, because the rule depends on what that step already points
  // at: see {@link waitForTaskOptions}, which keeps a saved link in the list
  // (even a skipped, recycled or cross-client one) so opening the editor can't
  // quietly break it.
  const tasksWaitableFrom = useCallback(
    (selectedId?: string | null) =>
      waitForTaskOptions({
        offerable: visibleChecklists,
        all: allTasksForResolution,
        clients: appData.clients,
        checklistId,
        selectedId,
      }),
    [allTasksForResolution, appData.clients, checklistId, visibleChecklists],
  )

  const handleDragStart = (event: DragEvent<HTMLDivElement>, itemId: string) => {
    if (!canReorder) return
    setDraggingId(itemId)
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', itemId)
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>, itemId: string) => {
    if (!canReorder || !draggingId || draggingId === itemId) return
    // A done step is not part of the open group a drag reorders, so it takes no
    // drop and shows no drop line.
    const target = items.find((entry) => entry.id === itemId)
    if (!target || isStepDone(target)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setDropTargetId(itemId)
  }

  const handleDragLeave = () => {
    setDropTargetId(null)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>, targetId: string) => {
    event.preventDefault()
    if (!canReorder || !draggingId || draggingId === targetId) {
      setDraggingId(null)
      setDropTargetId(null)
      return
    }
    // Done steps sit below the open ones on screen only; a drag acts within the
    // open group and sends the new open order followed by the existing done
    // order, so nothing about where a done step is saved ever changes.
    const orderedIds = orderAfterDrag(items, draggingId, targetId)
    if (orderedIds) onReorderItems(checklistId, orderedIds)
    setDraggingId(null)
    setDropTargetId(null)
  }

  const moveItem = (itemId: string, direction: 'up' | 'down') => {
    const orderedIds = orderAfterMove(items, itemId, direction)
    if (orderedIds) onReorderItems(checklistId, orderedIds)
  }

  const handleSubDragStart = (
    event: DragEvent<HTMLDivElement>,
    itemId: string,
    subId: string,
  ) => {
    if (!canReorder) return
    setDraggingSub({ itemId, subId })
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', subId)
  }

  const handleSubDragOver = (event: DragEvent<HTMLDivElement>, itemId: string, subId: string) => {
    if (!canReorder || !draggingSub || draggingSub.itemId !== itemId || draggingSub.subId === subId) {
      return
    }
    // Same as a step: a done sub-step is no drop target.
    const parent = items.find((entry) => entry.id === itemId)
    const target = (parent?.subItems ?? []).find((entry) => entry.id === subId)
    if (!target || isStepDone(target)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setDropSubTargetId(subId)
  }

  const handleSubDrop = (event: DragEvent<HTMLDivElement>, itemId: string, targetSubId: string) => {
    event.preventDefault()
    if (canReorder && draggingSub && draggingSub.itemId === itemId) {
      const parent = items.find((entry) => entry.id === itemId)
      const orderedIds = orderAfterDrag(
        parent?.subItems ?? [],
        draggingSub.subId,
        targetSubId,
      )
      if (orderedIds) reorderChecklistSubItems(checklistId, itemId, orderedIds)
    }
    setDraggingSub(null)
    setDropSubTargetId(null)
  }

  const handleSubDragEnd = () => {
    setDraggingSub(null)
    setDropSubTargetId(null)
  }

  const moveSubItem = (itemId: string, subId: string, direction: 'up' | 'down') => {
    const parent = items.find((entry) => entry.id === itemId)
    const orderedIds = orderAfterMove(parent?.subItems ?? [], subId, direction)
    if (orderedIds) reorderChecklistSubItems(checklistId, itemId, orderedIds)
  }

  // What "Hide completed" can hide: done steps, and the done sub-steps of an
  // open step. "Done" is the roll-up, the reading the ordering and the guards
  // share, so a step stored done with an open sub-step is open and never hidden.
  // A done step with a LIVE saved wait anywhere in it - on the step, a sub-step or
  // a sub-sub-step - stays put: the Approve controls live on the row holding the
  // wait, and hiding the step would bury an open hand-off.
  // Hiding is display only; no step's data changes.
  const hideable = (node: ChecklistItem | NonNullable<ChecklistItem['subItems']>[number]) =>
    isStepDone(node) && !hasLiveSavedWaitInTree(node)
  // Nothing open would remain on a fully complete checklist, so there is nothing
  // to fold away and no toggle to offer (a saved preference is simply not applied).
  const everyStepDone = items.every((item) => isStepDone(item))
  const hiding = hideDone && !everyStepDone
  const hiddenCount = items.reduce(
    (count, item) =>
      count +
      (hideable(item)
        ? 1
        : isStepDone(item)
          ? 0
          : (item.subItems ?? []).filter(hideable).length),
    0,
  )
  const orderedItems = orderStepsForDisplay(items)
  const visibleItems = hiding ? orderedItems.filter((item) => !hideable(item)) : orderedItems
  const openItemIds = items.filter((entry) => !isStepDone(entry)).map((entry) => entry.id)
  // The question belongs to a step that is on screen: when its step is gone (deleted, or
  // removed by a refetch) or hidden by Hide completed, the question closes, so nothing old
  // comes back when the step returns or Show is pressed.
  const deletePromptHidden =
    deletePromptItemId !== null && !visibleItems.some((item) => item.id === deletePromptItemId)
  useEffect(() => {
    if (deletePromptHidden) onDeletePromptHidden?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the callback only clears state
  }, [deletePromptHidden])

  const handleDragEnd = () => {
    setDraggingId(null)
    setDropTargetId(null)
  }

  return (
    <div className="task-list">
      {!everyStepDone && (hiddenCount > 0 || hideDone) ? (
        <div className="task-list-controls">
          <button
            type="button"
            className="hide-completed-toggle"
            aria-pressed={hideDone}
            onClick={() => setHideDonePref(!hideDone)}
          >
            Hide completed ({hiddenCount})
          </button>
          {hiding && hiddenCount > 0 ? (
            <span className="completed-hidden-note">
              {hiddenCount} completed {hiddenCount === 1 ? 'step' : 'steps'} hidden -{' '}
              <button
                type="button"
                className="completed-hidden-show"
                onClick={() => setHideDonePref(false)}
              >
                Show
              </button>
            </span>
          ) : null}
        </div>
      ) : null}
      {visibleItems.map((item) => {
        const subItems = item.subItems ?? []
        const hasSubItems = subItems.length > 0
        const allowToggle = onCanToggle(item)
        // The waiting guard's verdict for this step's own checkbox, asked once:
        // the box disables on it and titles with it.
        const itemWaitTitle = toggleWaitTitle(item, undefined, undefined, ownerTicksWaits)
        // Done sub-steps sit below the open ones, and fold away with the
        // checklist's "Hide completed" (an open step only - a done step is
        // hidden whole, or shown whole).
        const shownSubItems = orderStepsForDisplay(subItems).filter(
          (sub) => !(hiding && !isStepDone(item) && hideable(sub)),
        )
        const itemOpenIndex = openItemIds.indexOf(item.id)
        const openSubIds = subItems.filter((sub) => !isStepDone(sub)).map((sub) => sub.id)
        // Reordering follows the display order, which reads done by the roll-up.
        const itemInOpenGroup = !isStepDone(item)
        const overdue = Boolean(
          item.dueDate && !item.done && item.dueDate < todayDateOnly,
        )
        const classes = ['task-row']
        if (item.done) classes.push('done')
        if (hasSubItems) classes.push('has-sub-items')
        if (draggingId === item.id) classes.push('dragging')
        if (dropTargetId === item.id) classes.push('drop-target')
        const subDoneCount = subItems.filter((sub) => sub.done).length
        return (
          <div key={item.id} className="task-item">
            <div
              className={classes.join(' ')}
              draggable={canReorder && itemInOpenGroup}
              onDragStart={(event) => handleDragStart(event, item.id)}
              onDragOver={(event) => handleDragOver(event, item.id)}
              onDragLeave={handleDragLeave}
              onDrop={(event) => handleDrop(event, item.id)}
              onDragEnd={handleDragEnd}
            >
              {canReorder ? (
                // Visible at rest. A done step is not part of the open group a
                // drag reorders, so its handle is kept (for alignment) but idle.
                <span
                  className={itemInOpenGroup ? 'drag-handle' : 'drag-handle drag-handle-idle'}
                  aria-hidden="true"
                  title={itemInOpenGroup ? 'Drag to reorder' : undefined}
                >
                  <GripVertical size={14} />
                </span>
              ) : null}
              {canReorder && itemInOpenGroup ? (
                <span className="reorder-buttons">
                  <button
                    type="button"
                    className="reorder-btn"
                    aria-label={`Move ${item.label} up`}
                    title={previewMode ? 'Disabled in preview mode' : 'Move up'}
                    disabled={Boolean(previewMode) || itemOpenIndex <= 0}
                    onClick={() => moveItem(item.id, 'up')}
                  >
                    <ChevronUp size={13} />
                  </button>
                  <button
                    type="button"
                    className="reorder-btn"
                    aria-label={`Move ${item.label} down`}
                    title={previewMode ? 'Disabled in preview mode' : 'Move down'}
                    disabled={Boolean(previewMode) || itemOpenIndex === openItemIds.length - 1}
                    onClick={() => moveItem(item.id, 'down')}
                  >
                    <ChevronDown size={13} />
                  </button>
                </span>
              ) : null}
              <input
                aria-label={item.label}
                checked={item.done}
                disabled={!allowToggle || (itemWaitTitle !== undefined && !ownerTicksWaits)}
                onChange={() => void onToggle(checklistId, item.id)}
                title={
                  !allowToggle
                    ? "This step is assigned to someone else — only they can check it off."
                    : itemWaitTitle
                      ? itemWaitTitle
                      : hasSubItems
                        ? 'Checking this checks every sub-step'
                        : undefined
                }
                type="checkbox"
              />
              <span className="task-row-body">
                <span className="task-row-title">
                  {overdue ? (
                    <span
                      className="overdue-dot"
                      aria-label="Overdue"
                      title="Overdue"
                    />
                  ) : null}
                  {item.label}
                  {hasSubItems ? (
                    <span className="sub-item-count">
                      {subDoneCount}/{subItems.length}
                    </span>
                  ) : null}
                </span>
                {stepIsWaiting(item) && !isChecklistItemDone(item) ? (
                  <span className="task-row-waiting" title="Why this step isn't done yet">
                    {item.waitingOn ? `Waiting on: ${item.waitingOn}` : 'Waiting'}
                  </span>
                ) : (item.waitingOn ?? '').trim() ? (
                  // Resolved via the waiting editor's Done — the note is kept
                  // on this instance as the record of what it waited on,
                  // whether or not the step itself is checked off yet.
                  <span
                    className={`task-row-waiting task-row-waiting-resolved${
                      justRetired.includes(item.id) ? ' is-just-retired' : ''
                    }`}
                    title="This step was waiting — note kept for the record. The step itself is still yours to check off."
                  >
                    Was waiting on: {item.waitingOn} ✓
                  </span>
                ) : justRetired.includes(item.id) ? (
                  // Retired with no note typed, so there is no record to keep —
                  // say so for a beat, otherwise the only visible change would
                  // be the amber editor disappearing.
                  <span className="task-row-waiting task-row-waiting-resolved is-just-retired">
                    Wait retired ✓
                  </span>
                ) : null}
                {canEdit ? (
                  <span className="task-row-inline-controls">
                    <input
                      aria-label="Due date"
                      className="item-date-input"
                      title="Item due date (optional)"
                      type="date"
                      value={item.dueDate ?? ''}
                      onChange={(e) => {
                        void onUpdateItem(item.id, {
                          dueDate: e.target.value === '' ? null : e.target.value,
                        })
                      }}
                    />
                    <select
                      aria-label="Who does this step"
                      className="item-assignee-select"
                      title="Who does this step — defaults to the checklist's assignee"
                      value={item.assigneeId ?? ''}
                      onChange={(e) => {
                        void onUpdateItem(item.id, {
                          assigneeId: e.target.value === '' ? null : e.target.value,
                        })
                      }}
                    >
                      <option value="">Same as checklist</option>
                      {employees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.name.split(' ')[0]}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      aria-label="Toggle waiting on"
                      aria-pressed={item.waiting ?? false}
                      className={`item-waiting-toggle${item.waiting ? ' is-waiting' : ''}`}
                      // A live saved wait owns this flag: un-flagging would take
                      // the wait off everyone's Delayed page, which is exactly
                      // what the server refuses. Disabled rather than left to
                      // fail, so the button never looks dead.
                      disabled={hasLiveSavedWait(item)}
                      title={
                        hasLiveSavedWait(item)
                          ? 'A saved wait is live on this step — mark it done and approve it to clear it'
                          : item.waiting
                            ? 'Waiting on — click to clear'
                            : 'Flag as waiting on something'
                      }
                      onClick={() => {
                        if (item.waiting) {
                          void onUpdateItem(item.id, { waiting: false, waitingOn: null })
                        } else {
                          void onUpdateItem(item.id, { waiting: true })
                        }
                      }}
                    >
                      ⏳ Waiting
                    </button>
                    <button
                      type="button"
                      aria-label="Delete item"
                      className="item-delete-btn"
                      // An open wait on this step (or beneath it) blocks deleting it,
                      // for everyone and on every scope: the wait record would go too.
                      disabled={hasPendingDeletion(item.id) || stepWouldDropOpenWait(item)}
                      title={
                        hasPendingDeletion(item.id)
                          ? 'Deletion already requested — waiting on owner approval'
                          : stepWouldDropOpenWait(item)
                            ? STEP_HAS_OPEN_WAIT_MESSAGE
                            : 'Delete item'
                      }
                      onClick={() => void onDeleteItem(item.id)}
                    >
                      ×
                    </button>
                    {hasPendingDeletion(item.id) ? (
                      <span className="item-deletion-pending" title="An owner must approve this deletion.">
                        Deletion requested
                      </span>
                    ) : null}
                  </span>
                ) : (
                  item.dueDate || item.assigneeId ? (
                    <span className="task-row-chips">
                      {item.dueDate ? (
                        <span className="task-chip">
                          Due {shortDate.format(new Date(`${item.dueDate}T12:00:00`))}
                        </span>
                      ) : null}
                      {item.assigneeId ? (
                        <span className="task-chip">{firstName(employees, item.assigneeId)}</span>
                      ) : null}
                    </span>
                  ) : null
                )}
              </span>
            </div>
            {deletePromptItemId === item.id && renderDeletePrompt ? renderDeletePrompt() : null}
            {/* Ticking a step off used to unmount this outright, taking a LIVE
                wait's only controls with it — the wait was still open, still on
                the Delayed page, and suddenly had no Approve on the step. A done
                step with an open wait still shows it (chips only). */}
            {canEdit && stepIsWaiting(item) && (!item.done || hasLiveSavedWait(item)) ? (
              <WaitingEditor
                note={item.waitingOn ?? ''}
                employees={employees}
                availableTasks={tasksWaitableFrom(item.waitingForChecklistId)}
                waitingForChecklistId={item.waitingForChecklistId}
                waitingOns={item.waitingOns ?? []}
                activeEmployeeId={meId}
                isOwner={isOwner}
                stepAssigneeId={item.assigneeId ?? null}
                clientName={clientName}
                onSetNote={(next) => void onUpdateItem(item.id, { waitingOn: next })}
                onSetWaitingFor={(next) =>
                  void onUpdateItem(item.id, { waitingForChecklistId: next })
                }
                onClear={() => void onUpdateItem(item.id, WAITING_CLEAR_PATCH)}
                onDone={async () => {
                  // Resolve the wait but KEEP the note — it renders as a
                  // "was waiting" record on this instance only (future
                  // recurrences materialize fresh, without it). Deliberately
                  // does NOT check the step off (owner feedback: completing
                  // is the checkboxes' job — Done only retires the blocker).
                  // The editor has already retired any person-blockers.
                  await onUpdateItem(item.id, WAITING_DONE_PATCH)
                  markRetired(item.id)
                }}
                // RETURNED, never `void`ed: the editor awaits these to decide
                // whether the draft is safe to discard, to keep Save disabled
                // until the create lands (a double press would otherwise create
                // a second permanent wait), and to show a refusal instead of
                // swallowing it as an unhandled rejection.
                onAddWaitingOn={(blocker, waitNote, waitFor) =>
                  addWaitingOn(
                    checklistId,
                    blocker === 'client'
                      ? {
                          itemId: item.id,
                          blockerType: 'client',
                          note: waitNote,
                          ...(waitFor === undefined ? {} : { waitingForChecklistId: waitFor }),
                        }
                      : {
                          itemId: item.id,
                          blockerId: blocker,
                          note: waitNote,
                          ...(waitFor === undefined ? {} : { waitingForChecklistId: waitFor }),
                        },
                  )
                }
                onDoneWaitingOn={(waitingOnId) => waitingOnDone(checklistId, waitingOnId)}
                onVerifyWaitingOn={(waitingOnId) => waitingOnVerify(checklistId, waitingOnId)}
                onSendBackWaitingOn={(waitingOnId, sendBackNote) =>
                  waitingOnSendBack(checklistId, waitingOnId, sendBackNote)
                }
                onAskWaitingOn={(waitingOnId, questionNote) =>
                  waitingOnQuestion(checklistId, waitingOnId, questionNote)
                }
                stepDone={item.done}
              />
            ) : null}
            {/* Outside the editor on purpose — the editor unmounts the moment
                the last wait is confirmed, which is exactly when this has to
                appear. Unconditional: a closed-out wait is part of the step's
                history whether or not the step is done, waiting, or editable. */}
            <CompletedWaits
              waitingOns={item.waitingOns}
              employees={employees}
              clientLabel={clientName}
            />
            {(hasSubItems || canEdit) ? (
              <div className="sub-item-list">
                {shownSubItems.map((sub) => {
                  const subSubItems = sub.subItems ?? []
                  const hasSubSubItems = subSubItems.length > 0
                  const subSubDoneCount = subSubItems.filter((s) => s.done).length
                  const subOpenIndex = openSubIds.indexOf(sub.id)
                  const subInOpenGroup = !isStepDone(sub)
                  // Both verdicts of the waiting guard, asked once per row.
                  const subWaitTitle = toggleWaitTitle(item, sub.id, undefined, ownerTicksWaits)
                  const subRemovalBlocked = removalWouldCompleteWaitingStep(item, sub.id)
                  // An open wait on this sub-step (or beneath it) blocks deleting it.
                  const subHasOpenWait = removalWouldDropOpenWait(item, sub.id)
                  const subRowClasses = ['sub-item-row']
                  if (sub.done) subRowClasses.push('done')
                  if (draggingSub?.subId === sub.id) subRowClasses.push('dragging')
                  if (dropSubTargetId === sub.id) subRowClasses.push('drop-target')
                  return (
                    <div key={sub.id} className="sub-item-group">
                      <div
                        className={subRowClasses.join(' ')}
                        draggable={canReorder && subInOpenGroup}
                        onDragStart={(event) => handleSubDragStart(event, item.id, sub.id)}
                        onDragOver={(event) => handleSubDragOver(event, item.id, sub.id)}
                        onDragLeave={() => setDropSubTargetId(null)}
                        onDrop={(event) => handleSubDrop(event, item.id, sub.id)}
                        onDragEnd={handleSubDragEnd}
                      >
                        {canReorder ? (
                          <span
                            className={
                              subInOpenGroup ? 'drag-handle' : 'drag-handle drag-handle-idle'
                            }
                            aria-hidden="true"
                            title={subInOpenGroup ? 'Drag to reorder' : undefined}
                          >
                            <GripVertical size={12} />
                          </span>
                        ) : null}
                        {canReorder && subInOpenGroup ? (
                          <span className="reorder-buttons">
                            <button
                              type="button"
                              className="reorder-btn"
                              aria-label={`Move ${sub.title} up`}
                              title={previewMode ? 'Disabled in preview mode' : 'Move up'}
                              disabled={Boolean(previewMode) || subOpenIndex <= 0}
                              onClick={() => moveSubItem(item.id, sub.id, 'up')}
                            >
                              <ChevronUp size={12} />
                            </button>
                            <button
                              type="button"
                              className="reorder-btn"
                              aria-label={`Move ${sub.title} down`}
                              title={previewMode ? 'Disabled in preview mode' : 'Move down'}
                              disabled={Boolean(previewMode) || subOpenIndex === openSubIds.length - 1}
                              onClick={() => moveSubItem(item.id, sub.id, 'down')}
                            >
                              <ChevronDown size={12} />
                            </button>
                          </span>
                        ) : null}
                        <input
                          aria-label={sub.title}
                          checked={sub.done}
                          disabled={!allowToggle || (subWaitTitle !== undefined && !ownerTicksWaits)}
                          onChange={() => onToggleSubItem(item.id, sub.id)}
                          title={
                            !allowToggle
                              ? "This step is assigned to someone else — only they can check it off."
                              : subWaitTitle
                                ? subWaitTitle
                                : hasSubSubItems
                                ? 'Checking this checks every sub-step'
                                : undefined
                          }
                          type="checkbox"
                        />
                        <span className="sub-item-title">{sub.title}</span>
                        {hasSubSubItems ? (
                          <span className="sub-item-count">
                            {subSubDoneCount}/{subSubItems.length}
                          </span>
                        ) : null}
                        {stepIsWaiting(sub) && !isChecklistItemDone(sub) ? (
                          <span
                            className="task-row-waiting sub-waiting-badge"
                            title="Why this sub-step isn't done yet"
                          >
                            {sub.waitingOn ? `Waiting on: ${sub.waitingOn}` : 'Waiting'}
                          </span>
                        ) : (sub.waitingOn ?? '').trim() ? (
                          <span
                            className={`task-row-waiting sub-waiting-badge task-row-waiting-resolved${
                              justRetired.includes(sub.id) ? ' is-just-retired' : ''
                            }`}
                            title="This sub-step was waiting — note kept for the record. The sub-step itself is still yours to check off."
                          >
                            Was waiting on: {sub.waitingOn} ✓
                          </span>
                        ) : justRetired.includes(sub.id) ? (
                          <span className="task-row-waiting sub-waiting-badge task-row-waiting-resolved is-just-retired">
                            Wait retired ✓
                          </span>
                        ) : null}
                        {canEdit ? (
                          <button
                            type="button"
                            aria-label="Toggle waiting on"
                            aria-pressed={sub.waiting ?? false}
                            className={`item-waiting-toggle sub-item-waiting-toggle${
                              sub.waiting ? ' is-waiting' : ''
                            }`}
                            // Same rule as the item-level toggle above.
                            disabled={hasLiveSavedWait(sub)}
                            title={
                              hasLiveSavedWait(sub)
                                ? 'A saved wait is live on this sub-step — mark it done and approve it to clear it'
                                : sub.waiting
                                  ? 'Waiting on — click to clear'
                                  : 'Flag as waiting on something'
                            }
                            onClick={() => {
                              if (sub.waiting) {
                                void onUpdateSubItemWaiting(item.id, sub.id, {
                                  waiting: false,
                                  waitingOn: null,
                                })
                              } else {
                                void onUpdateSubItemWaiting(item.id, sub.id, { waiting: true })
                              }
                            }}
                          >
                            ⏳ Waiting
                          </button>
                        ) : null}
                        {canEdit ? (
                          <button
                            type="button"
                            aria-label="Delete sub-step"
                            className="item-delete-btn sub-item-delete"
                            disabled={
                              hasPendingDeletion(item.id, sub.id) ||
                              subHasOpenWait ||
                              subRemovalBlocked
                            }
                            title={
                              hasPendingDeletion(item.id, sub.id)
                                ? 'Deletion already requested — waiting on owner approval'
                                : subHasOpenWait
                                  ? STEP_HAS_OPEN_WAIT_MESSAGE
                                  : subRemovalBlocked
                                  ? REMOVAL_WOULD_COMPLETE_WAITING_STEP
                                  : 'Delete sub-step'
                            }
                            onClick={() => onRemoveSubItem(item.id, sub.id)}
                          >
                            ×
                          </button>
                        ) : null}
                        {hasPendingDeletion(item.id, sub.id) ? (
                          <span className="item-deletion-pending" title="An owner must approve this deletion.">
                            Deletion requested
                          </span>
                        ) : null}
                      </div>
                      {/* Same rule as the item level: a ticked sub-step keeps a
                          live wait's chips. */}
                      {canEdit && stepIsWaiting(sub) && (!sub.done || hasLiveSavedWait(sub)) ? (
                        <WaitingEditor
                          note={sub.waitingOn ?? ''}
                          employees={employees}
                          availableTasks={tasksWaitableFrom(sub.waitingForChecklistId)}
                          waitingForChecklistId={sub.waitingForChecklistId}
                          waitingOns={sub.waitingOns ?? []}
                          activeEmployeeId={meId}
                          isOwner={isOwner}
                          stepAssigneeId={item.assigneeId ?? null}
                          clientName={clientName}
                          onSetNote={(next) =>
                            void onUpdateSubItemWaiting(item.id, sub.id, { waitingOn: next })
                          }
                          onSetWaitingFor={(next) =>
                            void onUpdateSubItemWaiting(item.id, sub.id, {
                              waitingForChecklistId: next,
                            })
                          }
                          onClear={() =>
                            void onUpdateSubItemWaiting(item.id, sub.id, WAITING_CLEAR_PATCH)
                          }
                          onDone={() => {
                            // Same retention semantics as the item-level Done
                            // (and same rule: never checks the sub-step off).
                            onUpdateSubItemWaiting(item.id, sub.id, WAITING_DONE_PATCH)
                            markRetired(sub.id)
                          }}
                          // Returned, not `void`ed — see the item level.
                          onAddWaitingOn={(blocker, waitNote, waitFor) =>
                            addWaitingOn(
                              checklistId,
                              blocker === 'client'
                                ? {
                                    itemId: item.id,
                                    subItemId: sub.id,
                                    blockerType: 'client',
                                    note: waitNote,
                                    ...(waitFor === undefined
                                      ? {}
                                      : { waitingForChecklistId: waitFor }),
                                  }
                                : {
                                    itemId: item.id,
                                    subItemId: sub.id,
                                    blockerId: blocker,
                                    note: waitNote,
                                    ...(waitFor === undefined
                                      ? {}
                                      : { waitingForChecklistId: waitFor }),
                                  },
                            )
                          }
                          onDoneWaitingOn={(waitingOnId) =>
                            waitingOnDone(checklistId, waitingOnId)
                          }
                          onVerifyWaitingOn={(waitingOnId) =>
                            waitingOnVerify(checklistId, waitingOnId)
                          }
                          onSendBackWaitingOn={(waitingOnId, sendBackNote) =>
                            waitingOnSendBack(checklistId, waitingOnId, sendBackNote)
                          }
                          onAskWaitingOn={(waitingOnId, questionNote) =>
                            waitingOnQuestion(checklistId, waitingOnId, questionNote)
                          }
                          stepDone={sub.done}
                        />
                      ) : null}
                      {/* Same reasoning as the item level — see above. */}
                      <CompletedWaits
                        className="waiting-record-list-sub"
                        waitingOns={sub.waitingOns}
                        employees={employees}
                        clientLabel={clientName}
                      />
                      {(hasSubSubItems || canEdit) ? (
                        <div className="sub-sub-item-list">
                          {subSubItems.map((subSub) => {
                            // Both verdicts of the waiting guard, asked once per row.
                            const subSubWaitTitle = toggleWaitTitle(
                              item,
                              sub.id,
                              subSub.id,
                              ownerTicksWaits,
                            )
                            const subSubRemovalBlocked = removalWouldCompleteWaitingStep(
                              item,
                              sub.id,
                              subSub.id,
                            )
                            const subSubHasOpenWait = removalWouldDropOpenWait(
                              item,
                              sub.id,
                              subSub.id,
                            )
                            return (
                            <div
                              key={subSub.id}
                              className={
                                subSub.done ? 'sub-item-row done' : 'sub-item-row'
                              }
                            >
                              <input
                                aria-label={subSub.title}
                                checked={subSub.done}
                                disabled={
                                  !allowToggle || (subSubWaitTitle !== undefined && !ownerTicksWaits)
                                }
                                onChange={() =>
                                  onToggleSubSubItem(item.id, sub.id, subSub.id)
                                }
                                title={
                                  !allowToggle
                                    ? "This step is assigned to someone else — only they can check it off."
                                    : subSubWaitTitle
                                }
                                type="checkbox"
                              />
                              <span className="sub-item-title">{subSub.title}</span>
                              {canEdit ? (
                                <button
                                  type="button"
                                  aria-label="Delete sub-step"
                                  className="item-delete-btn sub-item-delete"
                                  disabled={
                                    hasPendingDeletion(item.id, sub.id, subSub.id) ||
                                    subSubHasOpenWait ||
                                    subSubRemovalBlocked
                                  }
                                  title={
                                    hasPendingDeletion(item.id, sub.id, subSub.id)
                                      ? 'Deletion already requested — waiting on owner approval'
                                      : subSubHasOpenWait
                                        ? STEP_HAS_OPEN_WAIT_MESSAGE
                                        : subSubRemovalBlocked
                                        ? REMOVAL_WOULD_COMPLETE_WAITING_STEP
                                        : 'Delete sub-step'
                                  }
                                  onClick={() =>
                                    onRemoveSubSubItem(item.id, sub.id, subSub.id)
                                  }
                                >
                                  ×
                                </button>
                              ) : null}
                              {hasPendingDeletion(item.id, sub.id, subSub.id) ? (
                                <span className="item-deletion-pending" title="An owner must approve this deletion.">
                                  Deletion requested
                                </span>
                              ) : null}
                            </div>
                            )
                          })}
                          {canEdit ? (
                            <SubItemAddRow
                              onAdd={(title) => onAddSubSubItem(item.id, sub.id, title)}
                            />
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
                {canEdit ? (
                  <SubItemAddRow onAdd={(title) => onAddSubItem(item.id, title)} />
                ) : null}
              </div>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

/**
 * Inline "+ Add sub-step" affordance, rendered under a checklist item. Starts
 * as a clearly-labeled control; expands into a tiny input on click. Visible
 * only to users who can edit the checklist. The `label` defaults to a clear
 * "Add sub-step" so the affordance is discoverable (the client asked for the
 * scattered sub-step controls to be obvious).
 */
function SubItemAddRow({
  onAdd,
  label = 'Add sub-step',
}: {
  onAdd: (title: string) => void
  label?: string
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)

  const submit = () => {
    const value = draft.trim()
    if (!value) return
    onAdd(value)
    setDraft('')
    inputRef.current?.focus()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      submit()
    }
    if (event.key === 'Escape') {
      setDraft('')
      setOpen(false)
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        className="sub-item-add-link"
        onClick={() => setOpen(true)}
      >
        <Plus size={12} />
        {label}
      </button>
    )
  }

  return (
    <div className="sub-item-add-row">
      <input
        ref={inputRef}
        autoFocus
        className="sub-item-add-input"
        aria-label="Add a sub-step"
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={() => {
          if (!draft.trim()) setOpen(false)
        }}
        placeholder="Sub-step..."
        type="text"
        value={draft}
      />
      <button
        type="button"
        aria-label="Add sub-step"
        className="inline-add-btn"
        disabled={draft.trim().length === 0}
        onClick={submit}
        title="Add sub-step (Enter)"
      >
        <Plus size={12} />
      </button>
    </div>
  )
}

function InlineAddItemRow({
  onAdd,
  placeholder,
}: {
  onAdd: (label: string) => void
  placeholder: string
}) {
  const [draft, setDraft] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)

  const submit = () => {
    const value = draft.trim()
    if (!value) return
    onAdd(value)
    setDraft('')
    // Keep focus so users can rapid-fire add multiple items.
    inputRef.current?.focus()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      submit()
    }
  }

  return (
    <div className="inline-add-row">
      <span className="inline-add-checkbox" aria-hidden="true" />
      <input
        ref={inputRef}
        className="inline-add-input"
        aria-label="Add an item"
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        type="text"
        value={draft}
      />
      <button
        type="button"
        aria-label="Add item"
        className="inline-add-btn"
        disabled={draft.trim().length === 0}
        onClick={submit}
        title="Add item (Enter)"
      >
        <Plus size={14} />
      </button>
    </div>
  )
}

function ChecklistBulkAdd({
  label = 'Bulk add',
  onAdd,
}: {
  label?: string
  onAdd: (labels: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const lines = useMemo(() => parseBulkLines(draft), [draft])

  const handleAdd = () => {
    if (lines.length === 0) return
    onAdd(lines)
    setDraft('')
    setOpen(false)
  }

  return (
    <div className="bulk-add">
      <button
        type="button"
        className="secondary-action bulk-add-toggle"
        onClick={() => setOpen((value) => !value)}
      >
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        {label}
      </button>
      {open ? (
        <div className="bulk-add-body">
          <textarea
            className="input"
            placeholder={'One item per line.\n# lines starting with # are ignored'}
            onChange={(event) => setDraft(event.target.value)}
            rows={4}
            value={draft}
          />
          <div className="bulk-add-footer">
            <span className="bulk-add-preview">
              Will add {lines.length} item{lines.length === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              className="secondary-action"
              disabled={lines.length === 0}
              onClick={handleAdd}
            >
              <Plus size={14} />
              Add as items
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

/**
 * "Specific months" scheduling editor: 12 month checkboxes (Jan–Dec) plus a
 * "Due day of month" number input (1–28). Used by both the create form and the
 * template editor when frequency is `specific-months`.
 */
function SpecificMonthsPicker({
  scheduledMonths,
  monthlyDueDays,
  onChangeMonths,
  onChangeMonthDue,
  repeatAnnually,
  onChangeRepeatAnnually,
}: {
  scheduledMonths: number[]
  monthlyDueDays: Record<string, number> | undefined
  onChangeMonths: (months: number[]) => void
  onChangeMonthDue: (month: number, day: number | undefined) => void
  repeatAnnually: boolean
  onChangeRepeatAnnually: (value: boolean) => void
}) {
  const toggleMonth = (month: number) => {
    const set = new Set(scheduledMonths)
    if (set.has(month)) {
      set.delete(month)
    } else {
      set.add(month)
    }
    onChangeMonths([...set].sort((a, b) => a - b))
  }

  const currentYear = new Date().getFullYear()
  const todayStr = localDateOnly()

  return (
    <div className="specific-months">
      <span className="specific-months-label">Which months</span>
      <div className="specific-months-grid">
        {Array.from({ length: 12 }, (_, index) => index + 1).map((month) => (
          <label key={month} className="specific-months-month">
            <input
              type="checkbox"
              checked={scheduledMonths.includes(month)}
              onChange={() => toggleMonth(month)}
            />
            <span>{monthShortNames[month]}</span>
          </label>
        ))}
      </div>
      <label className="specific-months-repeat">
        <input
          type="checkbox"
          checked={repeatAnnually}
          onChange={(event) => onChangeRepeatAnnually(event.target.checked)}
        />
        <span>Repeat every year</span>
      </label>
      {scheduledMonths.length > 0 ? (
        <div className="specific-months-due-dates">
          <span className="specific-months-label">Due date in each month</span>
          {scheduledMonths.map((month) => {
            const lastDay = new Date(currentYear, month, 0).getDate()
            const stored = monthlyDueDays ? Number(monthlyDueDays[month]) : NaN
            const day = Number.isFinite(stored) && stored >= 1 ? Math.min(stored, lastDay) : lastDay
            const value = `${currentYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
            // A month whose due date has already passed is auto-completed by the
            // materializer; flag it here so the owner sees that at a glance.
            const isPast = value < todayStr
            return (
              <label key={month} className="specific-months-due-row">
                <span className="specific-months-due-month">{monthShortNames[month]}</span>
                <input
                  className="input"
                  type="date"
                  value={value}
                  onChange={(event) => {
                    const raw = event.target.value
                    if (!raw) {
                      onChangeMonthDue(month, undefined)
                      return
                    }
                    const picked = Number(raw.split('-')[2])
                    if (!Number.isFinite(picked)) return
                    onChangeMonthDue(month, Math.min(Math.max(1, picked), lastDay))
                  }}
                />
                {isPast ? (
                  <span className="specific-months-complete-badge">Complete</span>
                ) : null}
              </label>
            )
          })}
          <small className="new-task-hint">
            Each selected month&apos;s task is due on the day you pick — any day of
            that month. The due date always stays within its month; clear a date
            to use that month&apos;s last day.
          </small>
        </div>
      ) : null}
    </div>
  )
}

/**
 * The unified create form. Used for BOTH one-time and repeating tasks.
 * The only differences are:
 *   - "How often" picker is rendered only in repeating mode
 *   - "+ Add a hand-off step" link is rendered only in repeating mode
 *   - On submit, repeating mode constructs a ChecklistTemplate (with stages),
 *     one-time mode posts a Checklist
 */
export function NewTaskForm({
  mode,
  activeEmployeeId,
  clients,
  employees,
  role,
  onCancel,
  onCreateOneTime,
  onCreateRepeating,
}: {
  mode: 'one-time' | 'repeating'
  activeEmployeeId: string
  clients: Client[]
  employees: Employee[]
  role: Role
  onCancel: () => void
  onCreateOneTime: (payload: {
    title: string
    clientId: string
    assigneeId: string
    dueDate: string
    categoryId?: string | null
    items: Array<Pick<ChecklistTemplateItem, 'label' | 'subItems'>>
  }) => Promise<void>
  onCreateRepeating: (
    template: Omit<ChecklistTemplate, 'id'>,
    startFirstNow: boolean,
  ) => void
}) {
  // Board columns (service categories), so a new task can be filed into one.
  const { serviceCategories } = useAppContext()

  // Owners can pick any employee. Non-owners are filtered out at the panel
  // level today (server only permits owners to create), but keep this guard
  // so that if the server later allows employees, they only see themselves.
  const assignableEmployees = useMemo(() => {
    if (role === 'owner') return employees
    return employees.filter((employee) => employee.id === activeEmployeeId)
  }, [employees, role, activeEmployeeId])

  // Smart defaults. Retired clients are out: this form only ever creates NEW
  // work, and a task or recipe aimed at a former client would never be worked.
  // Billing masters are out for the same reason from the other direction — a
  // master holds no work at all, and the server refuses checklists against one.
  const sortedClients = useMemo(
    () => workableClients(clients).sort((a, b) => a.name.localeCompare(b.name)),
    [clients],
  )
  const defaultAssigneeId =
    assignableEmployees.find((emp) => emp.id === activeEmployeeId)?.id ??
    assignableEmployees[0]?.id ??
    ''

  const [title, setTitle] = useState('')
  const [clientId, setClientId] = useState(sortedClients[0]?.id ?? '')
  const [assigneeId, setAssigneeId] = useState(defaultAssigneeId)
  const [dueDate, setDueDate] = useState(lastDayOfCurrentMonth())
  const [categoryId, setCategoryId] = useState('')
  const [frequency, setFrequency] = useState<ChecklistFrequency>('monthly')
  const [scheduledMonths, setScheduledMonths] = useState<number[]>([])
  const [monthlyDueDays, setMonthlyDueDays] = useState<Record<string, number>>({})
  // Specific-months "Repeat every year" toggle. Defaults ON to match the
  // historical (always-repeat) behavior.
  const [repeatAnnually, setRepeatAnnually] = useState(true)

  const setMonthDue = (month: number, day: number | undefined) => {
    setMonthlyDueDays((prev) => {
      const next = { ...prev }
      if (day === undefined) {
        delete next[month]
      } else {
        next[month] = day
      }
      return next
    })
  }
  // The first stage's steps as a nested outliner tree (item → sub → sub-sub).
  const [itemTree, setItemTree] = useState<ChecklistTemplateItem[]>([])
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  // Specific-months mode hides the next-due-date picker (it isn't used) and
  // shows the 12-month checkboxes instead.
  const isSpecificMonths = mode === 'repeating' && frequency === 'specific-months'
  // Repeating mode: default ON. When checked, a checkable Stage-1 instance is
  // created immediately on save so the user can start right away, independent
  // of the recurrence schedule.
  const [startFirstNow, setStartFirstNow] = useState(true)
  // Quiet skip: OFF by default, deliberately. Skipping is an exception the owner
  // grants per recipe, not a capability every recurring task carries.
  const [skipAllowed, setSkipAllowed] = useState(false)
  // How a skip works (featreq-7e1827e0); 'whole' unless the owner picks 'step'.
  const [skipMode, setSkipMode] = useState<SkipMode>('whole')
  const [periodLabelEnabled, setPeriodLabelEnabled] = useState(false)
  const [periodCoverageStart, setPeriodCoverageStart] = useState('')
  const [periodCoverageEnd, setPeriodCoverageEnd] = useState('')

  // Hand-off (multi-stage) toggle. Only available in repeating mode.
  // When enabled, we render an editor for additional stages.
  const [extraStages, setExtraStages] = useState<TemplateStage[]>([])
  const showHandOffControls = mode === 'repeating'
  // Each hand-off step's date in the first cycle: Step 1 is due on the Due
  // date above, and every later step chains from the step before it.
  const handOffCycleDues = isSpecificMonths ? [] : stageDueDatesForCycle(extraStages, dueDate)

  const addHandOffStage = () => {
    setExtraStages((current) => [
      ...current,
      {
        id: makeId('stage'),
        name: `Step ${current.length + 2}`,
        assigneeId: defaultAssigneeId,
        offsetDays: 0,
        viewerIds: [],
        editorIds: [],
        items: [],
      },
    ])
  }

  const updateExtraStage = (stageId: string, patch: Partial<TemplateStage>) => {
    setExtraStages((current) =>
      current.map((stage) => (stage.id === stageId ? { ...stage, ...patch } : stage)),
    )
  }

  const removeExtraStage = (stageId: string) => {
    setExtraStages((current) => current.filter((stage) => stage.id !== stageId))
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting) return

    const trimmedTitle = title.trim()
    // The outliner can leave blank rows mid-edit — drop empties at every level.
    const items = pruneEmptyOutlineItems(itemTree)

    if (!trimmedTitle) {
      setError('Give the task a title.')
      return
    }
    if (!clientId) {
      setError('Pick a client.')
      return
    }
    if (!assigneeId) {
      setError('Pick who does this.')
      return
    }
    // Specific-months templates don't use a fixed due date; they need at
    // least one designated month instead.
    if (!isSpecificMonths && !dueDate) {
      setError('Pick a due date.')
      return
    }
    if (isSpecificMonths && scheduledMonths.length === 0) {
      setError('Pick at least one month.')
      return
    }
    if (items.length === 0) {
      setError('Add at least one step.')
      return
    }

    setError('')

    if (mode === 'one-time') {
      setSubmitting(true)
      try {
        await onCreateOneTime({
          title: trimmedTitle,
          clientId,
          assigneeId,
          dueDate,
          categoryId: categoryId || null,
          items,
        })
        setTitle('')
        setItemTree([])
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not create task.')
      } finally {
        setSubmitting(false)
      }
      return
    }

    // Repeating mode: build a ChecklistTemplate. The first stage is the
    // user's main step list (nested outliner tree); extra hand-off stages
    // are appended.
    const firstStage: TemplateStage = {
      id: makeId('stage'),
      name: 'Step 1',
      assigneeId,
      offsetDays: 0,
      viewerIds: [],
      editorIds: [],
      items,
    }
    onCreateRepeating(
      {
        title: trimmedTitle,
        clientId,
        assigneeId,
        frequency,
        // Specific-months templates have no fixed next-due date — the
        // designated months drive generation instead.
        nextDueDate: isSpecificMonths ? '' : dueDate,
        active: true,
        viewerIds: [],
        editorIds: [],
        categoryId: categoryId || null,
        skipAllowed,
        // A one-step recipe always skips whole; the choice only means something with more.
        skipMode: skipAllowed && extraStages.length > 0 ? skipMode : 'whole',
        periodLabelEnabled,
        // The first covered window, anchored to the occurrence that carries it —
        // this recipe's first due date, and for specific-months the first
        // designated month, because those have no meaningful due date at all.
        periodCoverageStart: periodLabelEnabled && periodCoverageStart ? periodCoverageStart : null,
        periodCoverageEnd: periodLabelEnabled && periodCoverageEnd ? periodCoverageEnd : null,
        periodCoverageAnchorDue:
          periodLabelEnabled && periodCoverageStart
            ? isSpecificMonths
              ? coverageAnchorForTemplate({ frequency, scheduledMonths }, localDateOnly())
              : dueDate
            : null,
        stages: [firstStage, ...extraStages],
        ...(isSpecificMonths
          ? {
              scheduledMonths,
              monthlyDueDays,
              repeatAnnually,
              // Pin the year so a non-repeating template only fires this year.
              scheduleYear: new Date().getFullYear(),
            }
          : {}),
      },
      // "Start the first one now" is not offered for specific-months — those
      // generate automatically when a designated month arrives.
      isSpecificMonths ? false : startFirstNow,
    )
    setTitle('')
    setItemTree([])
    setExtraStages([])
  }

  return (
    <form className="new-task-form" onSubmit={handleSubmit}>
      <div className="new-task-form-mode-pill">
        {mode === 'one-time' ? 'New one-time task' : 'New repeating task'}
      </div>

      <label className="new-task-field">
        <span>Title</span>
        <input
          className="input"
          placeholder="What needs to get done?"
          onChange={(event) => setTitle(event.target.value)}
          value={title}
          autoFocus
        />
      </label>

      <div className="new-task-field-row">
        <label className="new-task-field">
          <span>For which client</span>
          <select
            className="input"
            value={clientId}
            onChange={(event) => setClientId(event.target.value)}
          >
            {sortedClients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.name}
              </option>
            ))}
          </select>
        </label>

        <label className="new-task-field">
          <span>Who does this</span>
          <select
            className="input"
            value={assigneeId}
            onChange={(event) => setAssigneeId(event.target.value)}
          >
            {assignableEmployees.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.name}
              </option>
            ))}
          </select>
        </label>

        <label className="new-task-field">
          {/* A repeating recipe's column is the default for its steps; each
              hand-off step below can pick its own (featreq-3e81b386). */}
          <span>{mode === 'repeating' ? 'Default board column' : 'Board column'}</span>
          <select
            className="input"
            title="Which column on the Active Checklists board this appears in"
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
          >
            <option value="">Uncategorized</option>
            {serviceCategories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </label>

        {isSpecificMonths ? null : (
          <label className="new-task-field">
            <span>Due</span>
            <input
              className="input"
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
            />
          </label>
        )}

        {mode === 'repeating' ? (
          <label className="new-task-field">
            <span>How often</span>
            <select
              className="input"
              value={frequency}
              onChange={(event) =>
                setFrequency(event.target.value as ChecklistFrequency)
              }
            >
              {checklistFrequencies.map((option) => (
                <option key={option} value={option}>
                  {getChecklistFrequencyLabel(option)}
                </option>
              ))}
            </select>
            <small className="new-task-hint">
              Tasks repeat at this rate. The next one will appear automatically.
            </small>
          </label>
        ) : null}
      </div>

      {isSpecificMonths ? (
        <SpecificMonthsPicker
          scheduledMonths={scheduledMonths}
          monthlyDueDays={monthlyDueDays}
          onChangeMonths={setScheduledMonths}
          onChangeMonthDue={setMonthDue}
          repeatAnnually={repeatAnnually}
          onChangeRepeatAnnually={setRepeatAnnually}
        />
      ) : null}

      <div className="new-task-field">
        <span>Steps</span>
        <ChecklistOutliner
          items={itemTree}
          onChange={setItemTree}
          ariaLabel="Task steps"
          addPlaceholder="Add a step, then press Enter"
        />
      </div>

      {showHandOffControls ? (
        <div className="hand-off-block">
          {extraStages.length === 0 ? (
            <button
              type="button"
              className="link-action"
              onClick={addHandOffStage}
            >
              + Add a hand-off step
            </button>
          ) : (
            <div className="hand-off-stages">
              {extraStages.map((stage, index) => (
                <div key={stage.id} className="hand-off-stage-row stage-card">
                  <div className="hand-off-stage-header">
                    <span className="stage-index-pill">Step {index + 2}</span>
                    <input
                      className="input stage-name-input"
                      value={stage.name}
                      aria-label="Step name"
                      onChange={(event) =>
                        updateExtraStage(stage.id, { name: event.target.value })
                      }
                    />
                    <button
                      type="button"
                      className="item-delete-btn"
                      title="Remove this hand-off"
                      aria-label="Remove hand-off"
                      onClick={() => removeExtraStage(stage.id)}
                    >
                      ×
                    </button>
                  </div>
                  <div className="hand-off-stage-fields">
                    <label className="new-task-field">
                      <span>Who picks it up</span>
                      <select
                        className="input"
                        value={stage.assigneeId}
                        onChange={(event) =>
                          updateExtraStage(stage.id, { assigneeId: event.target.value })
                        }
                      >
                        {employees.map((employee) => (
                          <option key={employee.id} value={employee.id}>
                            {employee.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <StageBoardColumnSelect
                      fieldClassName="new-task-field"
                      value={stage.categoryId}
                      recipeCategoryId={categoryId || null}
                      categories={serviceCategories}
                      onChange={(next) => updateExtraStage(stage.id, { categoryId: next })}
                    />
                  </div>
                  <StageScheduleControl
                    dueDate={stage.dueDate}
                    dueDayOfMonth={stage.dueDayOfMonth}
                    inheritLabel={inheritDueLabel(index + 1, stage.offsetDays, isSpecificMonths)}
                    cycleDue={handOffCycleDues[index]}
                    cycleLabel="First cycle"
                    onChange={(next) =>
                      updateExtraStage(stage.id, {
                        dueDate: next.dueDate,
                        dueDayOfMonth: next.dueDayOfMonth,
                      })
                    }
                  />
                  <div className="new-task-field">
                    <span>Steps for this hand-off</span>
                    <ChecklistOutliner
                      items={stage.items}
                      onChange={(items) => updateExtraStage(stage.id, { items })}
                      ariaLabel={`Steps for ${stage.name}`}
                      addPlaceholder="Add a step, then press Enter"
                    />
                  </div>
                </div>
              ))}
              <button type="button" className="link-action" onClick={addHandOffStage}>
                + Add another hand-off step
              </button>
            </div>
          )}
          <small className="new-task-hint">
            Use this if a different person picks up after the first person finishes.
          </small>
        </div>
      ) : null}

      {mode === 'repeating' && !isSpecificMonths ? (
        <label className="start-first-now-row">
          <input
            type="checkbox"
            checked={startFirstNow}
            onChange={(event) => setStartFirstNow(event.target.checked)}
          />
          <span>Create the first checklist now so you can start right away.</span>
        </label>
      ) : null}

      {/* Quiet skip is decided when the recipe is created, and defaults to off:
          if it isn't turned on here, nobody working the task will ever see a
          skip control. */}
      {mode === 'repeating' ? (
        <label className="start-first-now-row">
          <input
            type="checkbox"
            checked={skipAllowed}
            onChange={(event) => setSkipAllowed(event.target.checked)}
          />
          <span>
            Allow skipping an occurrence (with a reason) when it will be caught next cycle.
          </span>
        </label>
      ) : null}
      {mode === 'repeating' && skipAllowed ? (
        <SkipModeChoice
          name="new-recipe-skip-mode"
          skipMode={skipMode}
          stageCount={1 + extraStages.length}
          onChange={setSkipMode}
        />
      ) : null}

      {mode === 'repeating' ? (
        <label className="start-first-now-row">
          <input
            type="checkbox"
            checked={periodLabelEnabled}
            onChange={(event) => setPeriodLabelEnabled(event.target.checked)}
          />
          <span>
            Show the period the work covers next to the title, and move it forward each time.
          </span>
        </label>
      ) : null}

      {mode === 'repeating' && periodLabelEnabled ? (
        <div className="repeating-task-coverage-row">
          <label>
            <span>First period covered — from</span>
            <input
              className="compact-input"
              type="date"
              value={periodCoverageStart}
              onChange={(event) => setPeriodCoverageStart(event.target.value)}
            />
          </label>
          <label>
            <span>to</span>
            <input
              className="compact-input"
              type="date"
              value={periodCoverageEnd}
              onChange={(event) => setPeriodCoverageEnd(event.target.value)}
            />
          </label>
        </div>
      ) : null}

      {error ? <p className="auth-error">{error}</p> : null}

      <div className="form-row-actions">
        <button
          type="button"
          className="secondary-action"
          onClick={onCancel}
          disabled={submitting}
        >
          Cancel
        </button>
        <button className="primary-action" type="submit" disabled={submitting}>
          <Plus size={16} />
          {submitting ? 'Saving...' : 'Create'}
        </button>
      </div>
    </form>
  )
}

/**
 * Inline "pick a client → apply" control. Used by the row-level "Copy to
 * client" action on every template on the Checklists tab — standard blueprints
 * and client-bound repeating templates alike. Opens a small client picker; on
 * confirm, calls `onApply`, then names the client it landed on so the copy is
 * visibly confirmed without leaving the page.
 */
function ApplyToClientControl({
  clients,
  label,
  title,
  onApply,
}: {
  clients: Client[]
  label: string
  title: string
  onApply: (clientId: string) => Promise<void>
}) {
  // Copy targets exclude retired clients — copying a template onto a former
  // client produces a recipe the materializer will refuse to run. Billing
  // masters are excluded on the same grounds: nothing is ever worked on one.
  const sortedClients = useMemo(
    () => workableClients(clients).sort((a, b) => a.name.localeCompare(b.name)),
    [clients],
  )
  const [open, setOpen] = useState(false)
  const [clientId, setClientId] = useState(sortedClients[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copiedTo, setCopiedTo] = useState('')

  const handleApply = async () => {
    if (!clientId || busy) return
    setBusy(true)
    setError('')
    try {
      await onApply(clientId)
      setCopiedTo(sortedClients.find((client) => client.id === clientId)?.name ?? '')
      setOpen(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not copy template.')
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <div className="apply-to-client">
        <button
          type="button"
          className="secondary-action"
          title={title}
          onClick={() => {
            setCopiedTo('')
            setOpen(true)
          }}
        >
          <Copy size={14} />
          {label}
        </button>
        {copiedTo ? (
          <span className="apply-to-client-done">Copied to {copiedTo}</span>
        ) : null}
      </div>
    )
  }

  return (
    <div className="apply-to-client">
      <select
        className="compact-input"
        aria-label="Target client"
        value={clientId}
        onChange={(event) => setClientId(event.target.value)}
      >
        {sortedClients.map((client) => (
          <option key={client.id} value={client.id}>
            {client.name}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="primary-action"
        disabled={busy || !clientId}
        onClick={handleApply}
      >
        {busy ? 'Copying...' : label}
      </button>
      <button
        type="button"
        className="secondary-action"
        disabled={busy}
        onClick={() => {
          setOpen(false)
          setError('')
        }}
      >
        Cancel
      </button>
      {error ? <span className="apply-to-client-error">{error}</span> : null}
    </div>
  )
}

type RepeatingTasksManagerProps = {
  clients: Client[]
  employees: Employee[]
  onAddItem: (templateId: string, stageId: string) => void
  onAddStage: (templateId: string) => void
  /** Wave 2: copy a standard OR regular template onto a (possibly different) client. */
  onApplyToClient: (
    templateId: string,
    payload: { clientId: string; firstDueDate?: string; frequency?: string },
  ) => Promise<void>
  onBulkAddItems: (templateId: string, stageId: string, labels: string[]) => void
  onDeleteItem: (templateId: string, stageId: string, itemId: string) => void
  onDeleteTemplate: (templateId: string) => void
  /**
   * Optional: "Duplicate" a regular repeating task. Omitted for standard
   * templates. Returns the copy's id (null in preview mode) so this list can
   * open the copy — it is born switched off and has to be re-aimed at a client
   * and turned on (featreq-0bc2437e).
   */
  onDuplicate?: (templateId: string) => string | null
  /** Sub-bullet editing on template items (flows into generated checklists). */
  onAddSubItem: (templateId: string, stageId: string, itemId: string, title: string) => void
  onUpdateSubItem: (
    templateId: string,
    stageId: string,
    itemId: string,
    subItemId: string,
    title: string,
  ) => void
  onRemoveSubItem: (
    templateId: string,
    stageId: string,
    itemId: string,
    subItemId: string,
  ) => void
  /** Sub-sub-bullet editing on template items (the deepest template level). */
  onAddSubSubItem: (
    templateId: string,
    stageId: string,
    itemId: string,
    subItemId: string,
    title: string,
  ) => void
  onUpdateSubSubItem: (
    templateId: string,
    stageId: string,
    itemId: string,
    subItemId: string,
    subSubItemId: string,
    title: string,
  ) => void
  onRemoveSubSubItem: (
    templateId: string,
    stageId: string,
    itemId: string,
    subItemId: string,
    subSubItemId: string,
  ) => void
  /** Wave 2: materialize a Stage-1 instance on demand ("Generate a task now"). */
  onGenerateNow?: (templateId: string, opts?: { dueDate?: string }) => Promise<void>
  /** Wave 2: present standard templates differently (no client / no recurrence). */
  standardMode?: boolean
  onPatchStage: (
    templateId: string,
    stageId: string,
    patch: Partial<TemplateStage>,
  ) => void
  onRemoveStage: (templateId: string, stageId: string) => void
  onReorderItems: (templateId: string, stageId: string, orderedIds: string[]) => void
  onReorderStages: (templateId: string, orderedStageIds: string[]) => void
  onSetItemAssignee: (
    templateId: string,
    stageId: string,
    itemId: string,
    assigneeId: string,
  ) => void
  onSetItemDueDate: (
    templateId: string,
    stageId: string,
    itemId: string,
    dueDate: string,
  ) => void
  onSetViewers: (templateId: string, viewerIds: string[], editorIds: string[]) => void
  onUpdateItem: (
    templateId: string,
    stageId: string,
    itemId: string,
    label: string,
  ) => void
  onUpdateTemplate: (
    templateId: string,
    updater: (template: ChecklistTemplate) => ChecklistTemplate,
  ) => void
  templates: ChecklistTemplate[]
}

/**
 * Compact list of repeating tasks. Each row collapses by default to a single
 * inbox-style line; only one row open at a time.
 */
function RepeatingTasksManager(props: RepeatingTasksManagerProps) {
  const [openId, setOpenId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  // The copy "Duplicate" just made. It lands switched off, so the list opens
  // its editor and scrolls to it — otherwise the button appears to do nothing
  // and the copy sits further down the list, off, waiting for a client
  // (featreq-0bc2437e).
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const copiedRef = useRef<HTMLElement | null>(null)
  // Per-client groups, COLLAPSED BY DEFAULT — an empty set means nothing is
  // open. With 135 repeating setups spread across clients, defaulting to
  // expanded meant the tab opened as one continuous wall and you had to scroll
  // to find a business. Collapsed by default turns it into a list of client
  // names you can scan.
  //
  // Mirrors StaffRecurringTemplatesView, which already worked this way (same
  // `openClients` shape, same searching-forces-open rule) — the owner's copy of
  // this list was simply the one that never got it.
  const [openClients, setOpenClients] = useState<Set<string>>(new Set())
  const [searchParams, setSearchParams] = useSearchParams()
  const focusTemplateId = searchParams.get('focusTemplate')
  const focusRef = useRef<HTMLElement | null>(null)

  const toggleOpen = (templateId: string) => {
    setOpenId((current) => (current === templateId ? null : templateId))
  }
  const toggleClient = (clientId: string) => {
    setOpenClients((prev) => {
      const next = new Set(prev)
      if (next.has(clientId)) next.delete(clientId)
      else next.add(clientId)
      return next
    })
  }
  // A copy starts life on the source's client, whose group is already open —
  // all this has to do is open the copy's own editor instead of the source's.
  const focusCopy = (copyTemplateId: string) => {
    setOpenId(copyTemplateId)
    setQuery('')
    setCopiedId(copyTemplateId)
  }

  useEffect(() => {
    if (!copiedId) return
    // A tick for the new row to render before scrolling to it.
    const timer = window.setTimeout(() => {
      copiedRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 50)
    return () => window.clearTimeout(timer)
  }, [copiedId])

  // Client-bound repeating tasks only — standard (client-agnostic) templates
  // live in their own section.
  const allRegularTemplates = props.templates.filter((template) => !template.isStandard)

  // Search by BUSINESS or task name. The whole reason this section was hard to
  // use is that it holds 135 repeating setups across every client, so scrolling
  // to one business was the only way in. Matching the client name first is the
  // point: "jump to a business" is the actual job.
  const q = query.trim().toLowerCase()
  // featreq-60f24838: a retired client's repeating tasks are gone from this
  // list whether or not anything is typed. These are setups that keep
  // GENERATING work, so a client the firm no longer works for has none —
  // dropping them only while a query was live meant the retired names came
  // straight back when the box was cleared.
  const inactiveIds = inactiveClientIdSet(props.clients)
  const liveRegularTemplates = allRegularTemplates.filter(
    (template) => !inactiveIds.has(template.clientId),
  )
  const regularTemplates = q
    ? liveRegularTemplates.filter(
        (template) =>
          clientName(props.clients, template.clientId).toLowerCase().includes(q) ||
          template.title.toLowerCase().includes(q),
      )
    : liveRegularTemplates

  // Group the repeating tasks under their client so the list stays organized.
  const clientGroups = (() => {
    const byClient = new Map<string, ChecklistTemplate[]>()
    for (const template of regularTemplates) {
      const list = byClient.get(template.clientId) ?? []
      list.push(template)
      byClient.set(template.clientId, list)
    }
    return [...byClient.entries()]
      .map(([clientId, templates]) => ({
        clientId,
        label: clientName(props.clients, clientId),
        templates: templates.slice().sort((a, b) => a.title.localeCompare(b.title)),
      }))
      .sort((a, b) => a.label.localeCompare(b.label))
  })()

  // Deep-link support: another page (e.g. the client detail "Recurring
  // checklists" card) can navigate here with ?focusTemplate=<id> to open and
  // scroll to a specific repeating task. We expand it, scroll it into view,
  // then strip the param so it doesn't keep re-firing.
  useEffect(() => {
    if (!focusTemplateId) return
    const exists = allRegularTemplates.some((template) => template.id === focusTemplateId)
    if (!exists) return
    // Defer the open + scroll out of the effect body (avoids a synchronous
    // setState-in-effect) and gives the row a tick to expand before scrolling.
    const scrollTimer = window.setTimeout(() => {
      setOpenId(focusTemplateId)
      // Drop any active search, or the row we just opened stays filtered out
      // and the deep link appears to do nothing. The lookup above deliberately
      // uses the UNFILTERED list for the same reason.
      setQuery('')
      // Make sure the focused task's client group is OPEN so it's visible.
      // Now that groups start collapsed this is load-bearing rather than a
      // nicety: without it a ?focusTemplate= link would scroll to a row that is
      // inside a closed group and therefore not rendered at all.
      const focusTemplate = allRegularTemplates.find((t) => t.id === focusTemplateId)
      if (focusTemplate) {
        setOpenClients((prev) => {
          if (prev.has(focusTemplate.clientId)) return prev
          const next = new Set(prev)
          next.add(focusTemplate.clientId)
          return next
        })
      }
      focusRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 50)
    const clearTimer = window.setTimeout(() => {
      const next = new URLSearchParams(searchParams)
      next.delete('focusTemplate')
      setSearchParams(next, { replace: true })
    }, 1500)
    return () => {
      window.clearTimeout(scrollTimer)
      window.clearTimeout(clearTimer)
    }
  }, [focusTemplateId, allRegularTemplates, searchParams, setSearchParams])

  return (
    <section className="panel">
      <div className="section-heading">
        <div>
          <h2>Repeating tasks</h2>
        </div>
      </div>
      <div className="filter-row">
        <ListSearch
          value={query}
          onChange={setQuery}
          placeholder="Search by business or task…"
          resultCount={regularTemplates.length}
          total={allRegularTemplates.length}
        />
      </div>
      <div className="repeating-task-list">
        {allRegularTemplates.length === 0 ? (
          <p className="empty-state">No repeating tasks yet. Hit + New to add one.</p>
        ) : regularTemplates.length === 0 ? (
          // Distinguish "you have none" from "your search matched none" — the
          // first is a prompt to create one, the second is a prompt to retype.
          <p className="empty-state">No repeating tasks match "{query.trim()}".</p>
        ) : null}
        {clientGroups.map((group) => {
          // A live search forces every matching group open — otherwise typing a
          // business name would return a collapsed header and hide the very
          // rows you searched for.
          const collapsed = !(q.length > 0 || openClients.has(group.clientId))
          return (
            <div className="repeating-client-group" key={group.clientId}>
              <button
                type="button"
                className="repeating-client-header"
                aria-expanded={!collapsed}
                onClick={() => toggleClient(group.clientId)}
              >
                {collapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                <strong>{group.label}</strong>
                <span className="repeating-client-count">{group.templates.length}</span>
              </button>
              {collapsed ? null : (
                <div className="repeating-client-body">
                  {group.templates.map((template) => (
                    <RepeatingTaskRow
                      key={template.id}
                      {...props}
                      template={template}
                      open={openId === template.id}
                      onToggleOpen={() => toggleOpen(template.id)}
                      onDuplicated={focusCopy}
                      rowRef={
                        template.id === focusTemplateId
                          ? focusRef
                          : template.id === copiedId
                            ? copiedRef
                            : undefined
                      }
                    />
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

type RepeatingTaskRowProps = Omit<RepeatingTasksManagerProps, 'templates'> & {
  template: ChecklistTemplate
  open: boolean
  onToggleOpen: () => void
  /** Hands the copy's id back to the list so it can open and scroll to it. */
  onDuplicated?: (copyTemplateId: string) => void
  rowRef?: RefObject<HTMLElement | null>
}

function RepeatingTaskRow(props: RepeatingTaskRowProps) {
  const { template, open, onToggleOpen, rowRef } = props
  const isSpecificMonths = template.frequency === 'specific-months'
  const dueLabel = template.nextDueDate
    ? shortDate.format(new Date(`${template.nextDueDate}T12:00:00`))
    : '—'
  // Plain-language reminder that a repeating task is a recipe, not a checklist.
  // Standard templates are blueprints — they never generate on their own.
  const explainerLine = props.standardMode
    ? 'A reusable blueprint — it never generates a checklist on its own. Use "Copy to client" to put it to work.'
    : isSpecificMonths
      ? specificMonthsSummary(template)
      : `Generates a checklist ${frequencyCadence(template.frequency)} — next on ${dueLabel}.`

  return (
    <article
      ref={rowRef}
      className={`${open ? 'repeating-task-row open' : 'repeating-task-row'}${
        rowRef ? ' repeating-task-row-focused' : ''
      }`}
    >
      <button
        type="button"
        className="repeating-task-summary"
        onClick={onToggleOpen}
        aria-expanded={open}
      >
        <span className="repeating-task-title">{template.title}</span>
        <span className="repeating-task-meta">
          {props.standardMode
            ? 'Standard template'
            : clientName(props.clients, template.clientId)}
        </span>
        <span className="repeating-task-meta">
          Who: {employeeName(props.employees, template.assigneeId)}
        </span>
        <span className="repeating-task-meta">
          How often: {getChecklistFrequencyLabel(template.frequency)}
        </span>
        <span className="repeating-task-meta">
          {props.standardMode
            ? ''
            : isSpecificMonths
              ? `Months: ${
                  (template.scheduledMonths ?? [])
                    .filter((m) => m >= 1 && m <= 12)
                    .sort((a, b) => a - b)
                    .map((m) => monthShortNames[m])
                    .join(', ') || 'none yet'
                }`
              : `Next due: ${dueLabel}`}
        </span>
        <span
          className={
            template.active
              ? 'repeating-task-toggle-pill on'
              : 'repeating-task-toggle-pill off'
          }
        >
          {template.active ? 'On' : 'Off'}
        </span>
        <span className="repeating-task-chevron" aria-hidden="true">
          {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </span>
      </button>
      {/* "Copy to client" sits on the row itself, not inside the expanded
          editor: from the Checklists tab you must be able to pick a template
          and copy it onto a client without first expanding anything (business
          groups on the Repeating tab start collapsed, which buried it). Same
          action for standard blueprints and client-bound repeating templates,
          and the same apply-to-client call the Clients page uses. */}
      <div className="repeating-task-quick-actions">
        <p className="repeating-task-explainer">{explainerLine}</p>
        <ApplyToClientControl
          clients={props.clients}
          label="Copy to client…"
          title={
            props.standardMode
              ? 'Copy this standard template onto a client as a real repeating task'
              : 'Copy this repeating checklist onto another client'
          }
          onApply={(clientId) =>
            props.onApplyToClient(template.id, {
              clientId,
              frequency: template.frequency,
            })
          }
        />
      </div>
      {open ? <TemplateEditor {...props} /> : null}
    </article>
  )
}

function TemplateEditor(props: RepeatingTaskRowProps) {
  const { template } = props
  // The Active Checklists board columns — lets the owner sort this template
  // (and the checklists it generates) into a board column.
  const { serviceCategories, data } = useAppContext()
  const stages = template.stages ?? []
  // The tasks this recipe has already produced. An instance's client is a
  // SNAPSHOT taken when it was born — re-aiming the recipe never moves them —
  // so both things below turn on this count (featreq-0bc2437e).
  const liveInstances = (data.checklists ?? []).filter(
    (checklist) => checklist.templateId === template.id && !checklist.deletedAt,
  )
  const everGenerated =
    liveInstances.length > 0 ||
    (data.recycledChecklists ?? []).some((checklist) => checklist.templateId === template.id)
  // A fresh copy: off, never generated, made from another recipe. Say why it is
  // off, because an owner who doesn't turn it on gets nothing at all.
  const isUnstartedCopy = Boolean(template.sourceTemplateId) && !template.active && !everGenerated
  // Which checklist the covered dates below are FOR (featreq-6678d532). They
  // used to belong to the recipe's NEXT due date, so correcting them skipped
  // the checklist already open - the one she was looking at - and landed a
  // month off on the one after. Now they are the dates of the earliest
  // checklist still open, and with nothing open, of the next one. The two
  // fields show that checklist's dates as they stand, so what she reads here
  // is what its title says.
  const openRecipeCases = openCases(
    template.id,
    data.checklists ?? [],
    data.recycledChecklists ?? [],
    isChecklistComplete,
  )
  const coverageRef = coverageReference(
    template,
    openRecipeCases.map((entry) => entry.occurrence),
    localDateOnly(),
  )
  // A recipe whose dates were last typed under the old rule is anchored to an
  // occurrence AFTER the open checklist, so its dates do not govern that
  // checklist (the re-stamp leaves it alone) and working them out would show
  // dates its title does not say. There the fields read the checklist's own
  // label instead. The first change re-anchors to it, and from then on the
  // recipe's dates are that checklist's dates.
  const openLabelDates =
    coverageRef.open && occurrenceBeforeAnchor(template, coverageRef.date)
      ? coverageDatesFromLabel(
          openRecipeCases.find((entry) => entry.occurrence === coverageRef.date)?.periodLabel,
        )
      : null
  const coverageShown = openLabelDates ??
    periodWindowFor(template, coverageRef.date) ?? {
      start: template.periodCoverageStart ?? '',
      end: template.periodCoverageEnd ?? '',
    }
  return (
    <div className="repeating-task-body">
      {/* "Copy to client" is not repeated here — it lives on the row header
          above, visible whether or not this editor is open. */}
      <div className="template-card-actions">
        {props.standardMode || !props.onGenerateNow ? null : (
          <button
            className="primary-action"
            onClick={() => {
              if (!template.active && !retainedOpening(template)) {
                if (window.confirm('This setup is off. Create one checklist now without turning it back on?')) void props.onGenerateNow?.(template.id,{ dueDate:template.nextDueDate || localDateOnly() })
                return
              }
              void props.onGenerateNow?.(template.id)
            }}
            type="button"
            title="Pull the next occurrence forward — create a checkable checklist now without waiting for the schedule"
          >
            <Plus size={14} />
            Start now
          </button>
        )}
        {props.onDuplicate ? (
          <button
            className="secondary-action"
            onClick={() => {
              const copyId = props.onDuplicate?.(template.id)
              if (copyId) props.onDuplicated?.(copyId)
            }}
            type="button"
            title="Create a new repeating task pre-filled from this one — switched off until you pick its client"
          >
            <Copy size={14} />
            Duplicate
          </button>
        ) : null}
        <button
          className="secondary-action danger"
          onClick={() => props.onDeleteTemplate(template.id)}
          type="button"
        >
          Remove
        </button>
      </div>
      {isUnstartedCopy ? (
        <p className="repeating-task-explainer">
          Switched off until you pick the client and turn it on — nothing generates for the
          old client meanwhile.
        </p>
      ) : null}
      <div className="template-grid">
        <label className="field">
          <span>Title</span>
          <input
            className="input"
            onChange={(event) =>
              props.onUpdateTemplate(template.id, (current) => ({
                ...current,
                title: event.target.value,
              }))
            }
            value={template.title}
          />
        </label>
        {props.standardMode ? null : (
          <label className="field">
            <span>Client</span>
            <select
              className="input"
              onChange={(event) => {
                const nextClientId = event.target.value
                if (nextClientId === template.clientId) return
                // Re-aiming the recipe does NOT move the tasks it already made:
                // each one carries the client it was born with, and nothing
                // repoints them. Say so, with the count, before the change —
                // "it keeps creating one for Let's Eat" was this, discovered
                // afterwards (featreq-0bc2437e).
                if (liveInstances.length > 0) {
                  const staying =
                    liveInstances.length === 1
                      ? '1 existing task stays'
                      : `${liveInstances.length} existing tasks stay`
                  const confirmed = window.confirm(
                    `${staying} with ${clientName(props.clients, template.clientId)}. Only new tasks will be created for ${clientName(props.clients, nextClientId)}. Change the client?`,
                  )
                  if (!confirmed) {
                    // Nothing changed in state, so React has no re-render to
                    // put the select back on its old option — do it by hand.
                    event.target.value = template.clientId
                    return
                  }
                }
                props.onUpdateTemplate(template.id, (current) => ({
                  ...current,
                  clientId: nextClientId,
                }))
              }}
              value={template.clientId}
            >
              {/* Retired clients are not offered as a new owner for this
                  recipe — except the one it is already bound to, which has to
                  stay listed or the select would render blank and silently
                  re-point the template on the next edit. */}
              {workableClients(props.clients, [template.clientId]).map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span>Who does this</span>
          <select
            className="input"
            onChange={(event) =>
              props.onUpdateTemplate(template.id, (current) => ({
                ...current,
                assigneeId: event.target.value,
              }))
            }
            value={template.assigneeId}
          >
            {props.employees.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Default board column</span>
          <select
            className="input"
            title="The Active Checklists board column for every step that does not pick its own"
            value={template.categoryId ?? ''}
            onChange={(event) =>
              props.onUpdateTemplate(template.id, (current) => ({
                ...current,
                categoryId: event.target.value === '' ? null : event.target.value,
              }))
            }
          >
            <option value="">Uncategorized</option>
            {serviceCategories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>How often</span>
          <select
            className="input"
            onChange={(event) => {
              const nextFrequency = event.target.value as ChecklistFrequency
              props.onUpdateTemplate(template.id, (current) => ({
                ...current,
                frequency: nextFrequency,
                // Switching INTO specific-months clears the unused next-due
                // date; switching OUT of it restores a sensible default.
                nextDueDate:
                  nextFrequency === 'specific-months'
                    ? ''
                    : current.nextDueDate || lastDayOfCurrentMonth(),
              }))
            }}
            value={template.frequency}
          >
            {checklistFrequencies.map((option) => (
              <option key={option} value={option}>
                {getChecklistFrequencyLabel(option)}
              </option>
            ))}
          </select>
        </label>
        {template.frequency === 'specific-months' ? null : (
          <label className="field">
            <span>Next due</span>
            <input
              className="input"
              onChange={(event) =>
                props.onUpdateTemplate(template.id, (current) => ({
                  ...current,
                  nextDueDate: event.target.value,
                }))
              }
              type="date"
              value={template.nextDueDate}
            />
          </label>
        )}
        {template.frequency === 'specific-months' ? null : (
          <label className="field">
            <span>Show before Next due (days)</span>
            <input
              className="input"
              type="number"
              min="0"
              max="120"
              title="How many days before the Next due date Step 1 appears, so the team can start it early. 0 = it appears on the Next due date."
              value={template.leadDays ?? 0}
              onChange={(event) => {
                const value = Number(event.target.value)
                const leadDays =
                  Number.isFinite(value) && value > 0 ? Math.min(Math.floor(value), 120) : 0
                props.onUpdateTemplate(template.id, (current) => ({ ...current, leadDays }))
              }}
            />
            <small className="new-task-hint">
              Step 1 appears this many days before the recipe&apos;s Next due date; each step then
              has its own due date below.
            </small>
          </label>
        )}
        {/* Quiet skip. Whether skipping is offered at all is set here, on the
            recipe — never per instance. Off unless the owner turns it on, and
            with it off the staff card shows no skip control at all. */}
        <label className="repeating-task-on-off-row">
          <input
            checked={template.skipAllowed === true}
            onChange={(event) =>
              props.onUpdateTemplate(template.id, (current) => ({
                ...current,
                skipAllowed: event.target.checked,
              }))
            }
            type="checkbox"
            title="Let whoever is on this task skip one occurrence (with a reason) when they'll catch it next cycle."
          />
          <span>Skipping allowed</span>
        </label>
        {template.skipAllowed === true ? (
          <SkipModeChoice
            name={`skip-mode-${template.id}`}
            skipMode={template.skipMode}
            stageCount={Math.max(1, template.stages?.length ?? 0)}
            onChange={(skipMode) =>
              props.onUpdateTemplate(template.id, (current) => ({ ...current, skipMode }))
            }
          />
        ) : null}
        {/* The period label. Set on the RECIPE like skipping is, never per
            instance: every occurrence this template makes from now on is born
            with the period it covers, and the next one springs forward on its
            own because the label is derived from that instance's own due date. */}
        <label className="repeating-task-on-off-row">
          <input
            checked={template.periodLabelEnabled === true}
            onChange={(event) =>
              props.onUpdateTemplate(template.id, (current) => ({
                ...current,
                periodLabelEnabled: event.target.checked,
              }))
            }
            type="checkbox"
            title="Show the period this task's work covers — like “July 2026” — next to its title."
          />
          <span>Show the period it covers</span>
        </label>
        {template.periodLabelEnabled === true ? (
          <div className="repeating-task-coverage">
            {/* Her words on the rework: "The period covers should allow me to
                pick dates and then the how often should determine the next
                period." So she sets ONE window here and nothing else — every
                later occurrence steps forward by this task's own schedule.
                Changing a date re-anchors the cycle to the checklist these
                dates are for (`coverageRef`), so a correction shows on the
                checklist in front of her and carries on from there. */}
            <p className="repeating-task-coverage-hint">
              {coverageRef.open
                ? 'The dates the open checklist covers. Change them here and that checklist changes too; each one after it moves forward on its own, by however often the task repeats.'
                : 'The dates the next checklist covers. Each one after it moves forward on its own, by however often the task repeats.'}
            </p>
            <div className="repeating-task-coverage-row">
              <label>
                <span>From</span>
                <input
                  className="compact-input"
                  type="date"
                  value={coverageShown.start ?? ''}
                  onChange={(event) => {
                    // Read now: the updater may run after React has put the
                    // field back to the value it controls.
                    const typed = event.target.value
                    props.onUpdateTemplate(template.id, (current) => ({
                      ...current,
                      periodCoverageStart: typed || null,
                      // The other date is written as it is SHOWN, because both
                      // now count from the same checklist.
                      periodCoverageEnd: coverageShown.end || null,
                      periodCoverageAnchorDue: coverageRef.date,
                    }))
                  }}
                />
              </label>
              <label>
                <span>To</span>
                <input
                  className="compact-input"
                  type="date"
                  value={coverageShown.end ?? ''}
                  onChange={(event) => {
                    const typed = event.target.value
                    props.onUpdateTemplate(template.id, (current) => ({
                      ...current,
                      periodCoverageStart: coverageShown.start || null,
                      periodCoverageEnd: typed || null,
                      periodCoverageAnchorDue: coverageRef.date,
                    }))
                  }}
                />
              </label>
            </div>
            {template.periodCoverageStart && template.periodCoverageEnd ? (
              <p className="repeating-task-coverage-preview">
                {coverageRef.open && coverageRef.date
                  ? `The checklist first due ${shortDate.format(new Date(`${coverageRef.date}T12:00:00`))} reads`
                  : 'Next one reads'}{' '}
                <strong>
                  {periodLabelFromDates(coverageShown.start, coverageShown.end) ??
                    periodLabelForInstance(template, coverageRef.date ?? template.nextDueDate) ??
                    '—'}
                </strong>
              </p>
            ) : (
              <p className="repeating-task-coverage-preview muted-text">
                Pick both dates and the label appears on new occurrences.
              </p>
            )}
          </div>
        ) : null}
        <label className="repeating-task-on-off-row">
          <input
            checked={template.active}
            onChange={(event) =>
              props.onUpdateTemplate(template.id, (current) => ({
                ...current,
                active: event.target.checked,
              }))
            }
            type="checkbox"
          />
          <span>{template.active ? 'On' : 'Off'}</span>
        </label>
      </div>
      {template.frequency === 'specific-months' ? (
        <SpecificMonthsPicker
          scheduledMonths={template.scheduledMonths ?? []}
          monthlyDueDays={template.monthlyDueDays}
          repeatAnnually={template.repeatAnnually !== false}
          onChangeRepeatAnnually={(value) =>
            props.onUpdateTemplate(template.id, (current) => ({
              ...current,
              repeatAnnually: value,
              // Pin the schedule year the moment annual repeat is turned off so
              // the materializer knows which single year to fire in.
              ...(value ? {} : { scheduleYear: current.scheduleYear ?? new Date().getFullYear() }),
            }))
          }
          onChangeMonths={(months) =>
            props.onUpdateTemplate(template.id, (current) => ({
              ...current,
              scheduledMonths: months,
            }))
          }
          onChangeMonthDue={(month, day) =>
            props.onUpdateTemplate(template.id, (current) => {
              const next = { ...current }
              const map = { ...(next.monthlyDueDays ?? {}) }
              if (day === undefined) {
                delete map[month]
              } else {
                map[month] = day
              }
              next.monthlyDueDays = map
              return next
            })
          }
        />
      ) : null}
      <StagesAccordion {...props} stages={stages} />
      <button
        className="secondary-action"
        onClick={() => props.onAddStage(template.id)}
        type="button"
      >
        <Plus size={16} />
        Add hand-off step
      </button>
      <SharingControl
        assigneeId={template.assigneeId}
        editorIds={template.editorIds ?? []}
        employees={props.employees}
        onChange={(nextViewerIds, nextEditorIds) =>
          props.onSetViewers(template.id, nextViewerIds, nextEditorIds)
        }
        viewerIds={template.viewerIds ?? []}
      />
    </div>
  )
}

/**
 * A step's own Board column (featreq-3e81b386: "the board setting under each
 * step and not the checklist as a whole"). '' = "Same as recipe": the step uses
 * the recipe's default column. A task copies its step's column when the step is
 * generated, so a change here files the NEXT tasks; ones that exist stay put.
 */
function StageBoardColumnSelect({
  value,
  recipeCategoryId,
  categories,
  onChange,
  fieldClassName = 'field',
}: {
  value: string | null | undefined
  recipeCategoryId: string | null | undefined
  categories: readonly { id: string; name: string }[]
  onChange: (categoryId: string | null) => void
  fieldClassName?: string
}) {
  const recipeName =
    categories.find((category) => category.id === recipeCategoryId)?.name ?? 'Uncategorized'
  return (
    <label className={fieldClassName}>
      <span>Board column</span>
      <select
        className="input"
        title="Which column on the Active Checklists board this step's task lands in"
        value={value ?? ''}
        onChange={(event) => onChange(event.target.value === '' ? null : event.target.value)}
      >
        <option value="">Same as recipe ({recipeName})</option>
        {categories.map((category) => (
          <option key={category.id} value={category.id}>
            {category.name}
          </option>
        ))}
      </select>
    </label>
  )
}

function StagesAccordion(props: RepeatingTaskRowProps & { stages: TemplateStage[] }) {
  const { stages, template } = props
  const specificMonths = template.frequency === 'specific-months'
  // Each step's due date this cycle, shown under its due control. A
  // specific-months recipe has no single Next due date to chain from.
  // Shown only for a live repeating recipe: a recipe that is off makes no
  // cycles, and an onboarding case's later steps date from the day the step
  // before finished.
  const showCycleHints = template.active && !template.onboardingForClientId
  const cycleDues =
    specificMonths || !showCycleHints ? [] : stageDueDatesForCycle(stages, template.nextDueDate)
  // The stored Next due has already moved past any cycle in progress, so the
  // preview is for the NEXT one, named by its Next due date.
  const cycleLabel = template.nextDueDate
    ? `Next cycle (Next due ${formatCycleDate(template.nextDueDate)})`
    : 'Next cycle'
  // A Step 1 due before the day it appears would be born overdue.
  const stepOneLate = stepOneAppearsLate(cycleDues[0], template.nextDueDate, template.leadDays)
  const { serviceCategories } = useAppContext()
  // Stage-level drag-and-drop reorders entire stages by their header.
  const [draggingStageId, setDraggingStageId] = useState<string | null>(null)
  const [dropTargetStageId, setDropTargetStageId] = useState<string | null>(null)
  // Single-stage templates auto-expand for the common case; multi-stage stays
  // collapsed by default.
  const [openStageIds, setOpenStageIds] = useState<Set<string>>(() =>
    stages.length === 1 ? new Set(stages.map((stage) => stage.id)) : new Set(),
  )
  const toggleStageOpen = (stageId: string) => {
    setOpenStageIds((current) => {
      const next = new Set(current)
      if (next.has(stageId)) {
        next.delete(stageId)
      } else {
        next.add(stageId)
      }
      return next
    })
  }

  const handleStageDragStart = (event: DragEvent<HTMLDivElement>, stageId: string) => {
    setDraggingStageId(stageId)
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', stageId)
  }

  const handleStageDragOver = (event: DragEvent<HTMLDivElement>, stageId: string) => {
    if (!draggingStageId || draggingStageId === stageId) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setDropTargetStageId(stageId)
  }

  const handleStageDrop = (event: DragEvent<HTMLDivElement>, targetId: string) => {
    event.preventDefault()
    if (!draggingStageId || draggingStageId === targetId) {
      setDraggingStageId(null)
      setDropTargetStageId(null)
      return
    }
    const order = stages.map((stage) => stage.id)
    const fromIdx = order.indexOf(draggingStageId)
    const toIdx = order.indexOf(targetId)
    if (fromIdx === -1 || toIdx === -1) {
      setDraggingStageId(null)
      setDropTargetStageId(null)
      return
    }
    order.splice(fromIdx, 1)
    order.splice(toIdx, 0, draggingStageId)
    props.onReorderStages(template.id, order)
    setDraggingStageId(null)
    setDropTargetStageId(null)
  }

  const handleStageDragEnd = () => {
    setDraggingStageId(null)
    setDropTargetStageId(null)
  }

  return (
    <div className="stages-accordion">
      {stepOneLate ? (
        <p className="stage-schedule-warning" role="note">
          {STEP_ONE_APPEARS_LATE_WARNING}
        </p>
      ) : null}
      {stages.map((stage, index) => {
        const stageClasses = ['stage-card']
        if (draggingStageId === stage.id) stageClasses.push('dragging')
        if (dropTargetStageId === stage.id) stageClasses.push('drop-target')
        const isOpen = openStageIds.has(stage.id)
        return (
          <div key={stage.id} className={stageClasses.join(' ')}>
            <div
              className="stage-card-header"
              draggable
              onDragStart={(event) => handleStageDragStart(event, stage.id)}
              onDragOver={(event) => handleStageDragOver(event, stage.id)}
              onDragLeave={() => setDropTargetStageId(null)}
              onDrop={(event) => handleStageDrop(event, stage.id)}
              onDragEnd={handleStageDragEnd}
            >
              <span className="drag-handle" aria-hidden="true" title="Drag to reorder">
                <GripVertical size={14} />
              </span>
              <button
                type="button"
                className="stage-toggle-btn"
                aria-expanded={isOpen}
                aria-label={isOpen ? 'Collapse step' : 'Expand step'}
                title={isOpen ? 'Collapse step' : 'Expand step'}
                onClick={() => toggleStageOpen(stage.id)}
              >
                {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </button>
              <span className="stage-index-pill">Step {index + 1}</span>
              <input
                className="input stage-name-input"
                value={stage.name}
                onChange={(event) =>
                  props.onPatchStage(template.id, stage.id, { name: event.target.value })
                }
              />
              <button
                aria-label="Remove step"
                className="item-delete-btn"
                title="Remove step"
                type="button"
                onClick={() => {
                  if (
                    stage.items.length > 0 &&
                    !window.confirm('This step has items. Remove anyway?')
                  ) {
                    return
                  }
                  props.onRemoveStage(template.id, stage.id)
                }}
              >
                ×
              </button>
            </div>
            {isOpen ? (
            <div className="stage-card-body">
              <div className="stage-meta-row">
                <label className="field">
                  <span>Who does this step</span>
                  <select
                    className="input"
                    value={stage.assigneeId}
                    onChange={(event) =>
                      props.onPatchStage(template.id, stage.id, {
                        assigneeId: event.target.value,
                      })
                    }
                  >
                    {props.employees.map((employee) => (
                      <option key={employee.id} value={employee.id}>
                        {employee.name}
                      </option>
                    ))}
                  </select>
                </label>
                <StageBoardColumnSelect
                  value={stage.categoryId}
                  recipeCategoryId={template.categoryId}
                  categories={serviceCategories}
                  onChange={(categoryId) =>
                    props.onPatchStage(template.id, stage.id, { categoryId })
                  }
                />
              </div>
              <StageScheduleControl
                dueDate={stage.dueDate}
                dueDayOfMonth={stage.dueDayOfMonth}
                inheritLabel={inheritDueLabel(index, stage.offsetDays, specificMonths)}
                cycleDue={cycleDues[index]}
                cycleLabel={cycleLabel}
                warnFixedDate={showCycleHints}
                onChange={(next) =>
                  props.onPatchStage(template.id, stage.id, {
                    dueDate: next.dueDate ?? '',
                    dueDayOfMonth: next.dueDayOfMonth,
                  })
                }
              />
              <div className="stage-steps-outline">
                <span className="stage-steps-box-label">Steps</span>
                <ChecklistOutliner
                  items={stage.items}
                  onChange={(items) =>
                    props.onUpdateTemplate(template.id, (current) => ({
                      ...current,
                      stages: (current.stages ?? []).map((s) =>
                        s.id === stage.id ? { ...s, items } : s,
                      ),
                    }))
                  }
                  ariaLabel={`Steps for ${stage.name}`}
                  addPlaceholder="Add a step, then press Enter"
                />
              </div>
              {stage.items.length > 0 ? (
                <details className="stage-fine-tune">
                  <summary>Fine-tune items (reorder, dates, assignees)</summary>
                  <DraggableTemplateItems
                    employees={props.employees}
                    items={stage.items}
                    onAddSubItem={(itemId, title) =>
                      props.onAddSubItem(template.id, stage.id, itemId, title)
                    }
                    onAddSubSubItem={(itemId, subItemId, title) =>
                      props.onAddSubSubItem(template.id, stage.id, itemId, subItemId, title)
                    }
                    onDeleteItem={(itemId) =>
                      props.onDeleteItem(template.id, stage.id, itemId)
                    }
                    onRemoveSubItem={(itemId, subItemId) =>
                      props.onRemoveSubItem(template.id, stage.id, itemId, subItemId)
                    }
                    onRemoveSubSubItem={(itemId, subItemId, subSubItemId) =>
                      props.onRemoveSubSubItem(
                        template.id,
                        stage.id,
                        itemId,
                        subItemId,
                        subSubItemId,
                      )
                    }
                    onReorderItems={(orderedIds) =>
                      props.onReorderItems(template.id, stage.id, orderedIds)
                    }
                    onSetItemAssignee={(itemId, assigneeId) =>
                      props.onSetItemAssignee(template.id, stage.id, itemId, assigneeId)
                    }
                    onSetItemDueDate={(itemId, dueDate) =>
                      props.onSetItemDueDate(template.id, stage.id, itemId, dueDate)
                    }
                    onUpdateItem={(itemId, label) =>
                      props.onUpdateItem(template.id, stage.id, itemId, label)
                    }
                    onUpdateSubItem={(itemId, subItemId, title) =>
                      props.onUpdateSubItem(template.id, stage.id, itemId, subItemId, title)
                    }
                    onUpdateSubSubItem={(itemId, subItemId, subSubItemId, title) =>
                      props.onUpdateSubSubItem(
                        template.id,
                        stage.id,
                        itemId,
                        subItemId,
                        subSubItemId,
                        title,
                      )
                    }
                  />
                  <InlineAddItemRow
                    onAdd={(label) =>
                      props.onBulkAddItems(template.id, stage.id, [label])
                    }
                    placeholder="Add an item..."
                  />
                </details>
              ) : null}
              <SharingControl
                assigneeId={stage.assigneeId}
                editorIds={stage.editorIds ?? []}
                employees={props.employees}
                onChange={(nextViewerIds, nextEditorIds) =>
                  props.onPatchStage(template.id, stage.id, {
                    viewerIds: nextViewerIds,
                    editorIds: nextEditorIds,
                  })
                }
                viewerIds={stage.viewerIds ?? []}
              />
            </div>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

/**
 * Per-stage due-date control. A step either has no date of its own (Step 1
 * then takes the recipe's Next due date and every later step the date of the
 * step before it, less any legacy `offsetDays`), a day of the month in the
 * cycle, or one fixed calendar date. A fixed date suits no repeating recipe
 * (it never moves, so later cycles keep it), so it is only shown for a step
 * that already has one, with a warning (unless `warnFixedDate` is off), an
 * explicit "Remove fixed date", and an input that ignores an emptied value (so
 * clearing one segment from the keyboard never deletes it). `cycleDue` is the
 * date the step gets in the cycle `cycleLabel` names, chained the way the app
 * assigns it (src/lib/recipeFirstStep.ts).
 * Independent *repeat cadence* per stage is intentionally not offered: the
 * template repeats as a whole.
 */
export function StageScheduleControl({
  dueDate,
  dueDayOfMonth,
  inheritLabel,
  cycleDue,
  cycleLabel = 'This cycle',
  warnFixedDate = true,
  onChange,
}: {
  dueDate?: string
  dueDayOfMonth?: number
  /** What "no date of its own" means for this step (`inheritDueLabel`). */
  inheritLabel: string
  /** This step's due date in the cycle `cycleLabel` names, when known. */
  cycleDue?: string
  /** Which cycle `cycleDue` is for, e.g. "First cycle". */
  cycleLabel?: string
  /** Warn about a fixed date (off for a recipe that is off or an onboarding case). */
  warnFixedDate?: boolean
  /**
   * Sets the stage's due spec. Setting one of `dueDate` / `dueDayOfMonth`
   * clears the other; the "no date of its own" choice clears both.
   */
  onChange: (next: { dueDate?: string; dueDayOfMonth?: number }) => void
}) {
  const { state, flash } = useSaveFlash()
  const emit = (next: { dueDate?: string; dueDayOfMonth?: number }) => {
    onChange(next)
    flash()
  }
  const mode: 'none' | 'day' | 'date' = dueDate
    ? 'date'
    : typeof dueDayOfMonth === 'number'
      ? 'day'
      : 'none'
  return (
    <div className="stage-schedule">
      <span className="stage-schedule-title">
        Due <SaveBadge state={state} />
      </span>
      <div className="stage-schedule-options">
        <label className="stage-schedule-radio">
          <input
            type="radio"
            checked={mode === 'none'}
            onChange={() => emit({ dueDate: undefined, dueDayOfMonth: undefined })}
          />
          <span>{inheritLabel}</span>
        </label>
        <label className="stage-schedule-radio">
          <input
            type="radio"
            checked={mode === 'day'}
            onChange={() => emit({ dueDate: undefined, dueDayOfMonth: dueDayOfMonth ?? 1 })}
          />
          <span>
            Day of the month
            {mode === 'day' ? (
              <input
                className="compact-input stage-schedule-offset"
                type="number"
                min={1}
                max={31}
                value={dueDayOfMonth ?? 1}
                onChange={(event) => {
                  const value = Math.min(Math.max(Number(event.target.value) || 1, 1), 31)
                  emit({ dueDate: undefined, dueDayOfMonth: value })
                }}
              />
            ) : null}
          </span>
        </label>
        {mode === 'date' ? (
          <label className="stage-schedule-radio">
            <input type="radio" checked readOnly />
            <span>
              Specific date
              <input
                className="compact-input stage-schedule-date"
                type="date"
                value={dueDate ?? ''}
                onChange={(event) => {
                  if (!event.target.value) return
                  emit({ dueDate: event.target.value, dueDayOfMonth: undefined })
                }}
              />
              <button
                type="button"
                className="link-action"
                onClick={() => emit({ dueDate: undefined, dueDayOfMonth: undefined })}
              >
                Remove fixed date
              </button>
            </span>
          </label>
        ) : null}
      </div>
      {mode === 'date' && warnFixedDate ? (
        <p className="stage-schedule-warning" role="note">
          {SPECIFIC_DATE_ON_RECURRING_WARNING}
        </p>
      ) : null}
      {cycleDue ? (
        <p className="stage-schedule-preview">
          {cycleLabel}: due {formatCycleDate(cycleDue)}
        </p>
      ) : null}
    </div>
  )
}

function DraggableTemplateItems({
  employees,
  items,
  onAddSubItem,
  onAddSubSubItem,
  onDeleteItem,
  onRemoveSubItem,
  onRemoveSubSubItem,
  onReorderItems,
  onSetItemAssignee,
  onSetItemDueDate,
  onUpdateItem,
  onUpdateSubItem,
  onUpdateSubSubItem,
}: {
  employees: Employee[]
  items: ChecklistTemplateItem[]
  onAddSubItem: (itemId: string, title: string) => void
  onAddSubSubItem: (itemId: string, subItemId: string, title: string) => void
  onDeleteItem: (itemId: string) => void
  onRemoveSubItem: (itemId: string, subItemId: string) => void
  onRemoveSubSubItem: (itemId: string, subItemId: string, subSubItemId: string) => void
  onReorderItems: (orderedIds: string[]) => void
  onSetItemAssignee: (itemId: string, assigneeId: string) => void
  onSetItemDueDate: (itemId: string, dueDate: string) => void
  onUpdateItem: (itemId: string, label: string) => void
  onUpdateSubItem: (itemId: string, subItemId: string, title: string) => void
  onUpdateSubSubItem: (
    itemId: string,
    subItemId: string,
    subSubItemId: string,
    title: string,
  ) => void
}) {
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dropTargetId, setDropTargetId] = useState<string | null>(null)

  const handleDragStart = (event: DragEvent<HTMLDivElement>, itemId: string) => {
    setDraggingId(itemId)
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', itemId)
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>, itemId: string) => {
    if (!draggingId || draggingId === itemId) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setDropTargetId(itemId)
  }

  const handleDragLeave = () => {
    setDropTargetId(null)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>, targetId: string) => {
    event.preventDefault()
    if (!draggingId || draggingId === targetId) {
      setDraggingId(null)
      setDropTargetId(null)
      return
    }
    const orderedIds = items.map((item) => item.id)
    const fromIdx = orderedIds.indexOf(draggingId)
    const toIdx = orderedIds.indexOf(targetId)
    if (fromIdx === -1 || toIdx === -1) {
      setDraggingId(null)
      setDropTargetId(null)
      return
    }
    orderedIds.splice(fromIdx, 1)
    orderedIds.splice(toIdx, 0, draggingId)
    onReorderItems(orderedIds)
    setDraggingId(null)
    setDropTargetId(null)
  }

  const handleDragEnd = () => {
    setDraggingId(null)
    setDropTargetId(null)
  }

  return (
    <div className="template-items">
      {items.map((item) => {
        const classes = ['template-item-row']
        if (draggingId === item.id) classes.push('dragging')
        if (dropTargetId === item.id) classes.push('drop-target')
        const subItems = item.subItems ?? []
        return (
          <div key={item.id} className="template-item">
            <div
              className={classes.join(' ')}
              draggable
              onDragStart={(event) => handleDragStart(event, item.id)}
              onDragOver={(event) => handleDragOver(event, item.id)}
              onDragLeave={handleDragLeave}
              onDrop={(event) => handleDrop(event, item.id)}
              onDragEnd={handleDragEnd}
            >
              <span className="drag-handle" aria-hidden="true">
                <GripVertical size={14} />
              </span>
              <input
                className="input"
                onChange={(event) => onUpdateItem(item.id, event.target.value)}
                value={item.label}
              />
              <input
                aria-label="Item due date"
                className="compact-input"
                onChange={(event) => onSetItemDueDate(item.id, event.target.value)}
                type="date"
                value={item.dueDate ?? ''}
              />
              <select
                aria-label="Who does this step"
                className="compact-input"
                title="Who does this step — defaults to the checklist's assignee"
                onChange={(event) => onSetItemAssignee(item.id, event.target.value)}
                value={item.assigneeId ?? ''}
              >
                <option value="">Same as checklist</option>
                {employees.map((employee) => (
                  <option key={employee.id} value={employee.id}>
                    {employee.name}
                  </option>
                ))}
              </select>
              <button
                className="secondary-action danger"
                onClick={() => onDeleteItem(item.id)}
                type="button"
              >
                Remove
              </button>
            </div>
            <div className="sub-item-list template-sub-item-list">
              {subItems.map((sub) => {
                const subSubItems = sub.subItems ?? []
                return (
                  <div key={sub.id} className="sub-item-group">
                    <div className="sub-item-row template-sub-item-row">
                      <span className="sub-item-bullet" aria-hidden="true" />
                      <input
                        aria-label="Sub-step"
                        className="input sub-item-edit-input"
                        onChange={(event) =>
                          onUpdateSubItem(item.id, sub.id, event.target.value)
                        }
                        value={sub.title}
                      />
                      <button
                        type="button"
                        aria-label="Delete sub-step"
                        className="item-delete-btn sub-item-delete"
                        title="Delete sub-step"
                        onClick={() => onRemoveSubItem(item.id, sub.id)}
                      >
                        ×
                      </button>
                    </div>
                    <div className="sub-sub-item-list template-sub-item-list">
                      {subSubItems.map((subSub) => (
                        <div
                          key={subSub.id}
                          className="sub-item-row template-sub-item-row"
                        >
                          <span className="sub-item-bullet" aria-hidden="true" />
                          <input
                            aria-label="Sub-step"
                            className="input sub-item-edit-input"
                            onChange={(event) =>
                              onUpdateSubSubItem(
                                item.id,
                                sub.id,
                                subSub.id,
                                event.target.value,
                              )
                            }
                            value={subSub.title}
                          />
                          <button
                            type="button"
                            aria-label="Delete sub-step"
                            className="item-delete-btn sub-item-delete"
                            title="Delete sub-step"
                            onClick={() =>
                              onRemoveSubSubItem(item.id, sub.id, subSub.id)
                            }
                          >
                            ×
                          </button>
                        </div>
                      ))}
                      <SubItemAddRow
                        onAdd={(title) => onAddSubSubItem(item.id, sub.id, title)}
                      />
                    </div>
                  </div>
                )
              })}
              <SubItemAddRow onAdd={(title) => onAddSubItem(item.id, title)} />
            </div>
          </div>
        )
      })}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Wave 2 C5: standard (client-agnostic) templates                            */
/* -------------------------------------------------------------------------- */

type StandardTemplatesManagerProps = Omit<
  RepeatingTasksManagerProps,
  'templates' | 'onDuplicate' | 'onGenerateNow' | 'standardMode'
> & {
  /** Create a new standard (client-agnostic) blueprint template. */
  onCreateStandard: (
    payload: Omit<ChecklistTemplate, 'id' | 'clientId' | 'isStandard'>,
  ) => Promise<void>
  templates: ChecklistTemplate[]
}

/**
 * Owner-only library of reusable, client-agnostic templates. A standard
 * template never materializes a checklist on its own — it is a blueprint that
 * gets copied onto a client via "Apply to client".
 */
function StandardTemplatesManager(props: StandardTemplatesManagerProps) {
  const [openId, setOpenId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [query, setQuery] = useState('')

  const allStandardTemplates = props.templates.filter((template) => template.isStandard)
  // Standard blueprints are client-agnostic, so there is no business to match —
  // title only, unlike the repeating list.
  const sq = query.trim().toLowerCase()
  const standardTemplates = sq
    ? allStandardTemplates.filter((template) => template.title.toLowerCase().includes(sq))
    : allStandardTemplates

  const toggleOpen = (templateId: string) => {
    setOpenId((current) => (current === templateId ? null : templateId))
  }

  return (
    <section className="panel">
      <div className="section-heading">
        <div>
          <h2>Standard templates</h2>
          <p className="section-subtext">
            Reusable, client-agnostic blueprints. Apply one to a client to turn
            it into a real repeating task.
          </p>
        </div>
        <button
          type="button"
          className="primary-action"
          onClick={() => setCreating((value) => !value)}
        >
          <Plus size={14} />
          {creating ? 'Close' : 'New standard template'}
        </button>
      </div>

      {creating ? (
        <StandardTemplateForm
          employees={props.employees}
          onCancel={() => setCreating(false)}
          onCreate={async (payload) => {
            await props.onCreateStandard(payload)
            setCreating(false)
          }}
        />
      ) : null}

      <div className="filter-row">
        <ListSearch
          value={query}
          onChange={setQuery}
          placeholder="Search standard templates…"
          resultCount={standardTemplates.length}
          total={allStandardTemplates.length}
        />
      </div>

      <div className="repeating-task-list">
        {allStandardTemplates.length === 0 ? (
          <p className="empty-state">
            No standard templates yet. Create one to reuse across clients.
          </p>
        ) : standardTemplates.length === 0 ? (
          <p className="empty-state">No standard templates match "{query.trim()}".</p>
        ) : null}
        {standardTemplates.map((template) => (
          <RepeatingTaskRow
            key={template.id}
            {...props}
            standardMode
            template={template}
            open={openId === template.id}
            onToggleOpen={() => toggleOpen(template.id)}
          />
        ))}
      </div>
    </section>
  )
}

/**
 * Create-a-standard-template form. Same shape as a repeating task minus the
 * client field — a standard template carries title, who, frequency and steps,
 * but is not bound to any client.
 */
function StandardTemplateForm({
  employees,
  onCancel,
  onCreate,
}: {
  employees: Employee[]
  onCancel: () => void
  onCreate: (
    payload: Omit<ChecklistTemplate, 'id' | 'clientId' | 'isStandard'>,
  ) => Promise<void>
}) {
  const [title, setTitle] = useState('')
  const [assigneeId, setAssigneeId] = useState(employees[0]?.id ?? '')
  const [frequency, setFrequency] = useState<ChecklistFrequency>('monthly')
  // The template's steps as a nested outliner tree (item → sub → sub-sub).
  const [itemTree, setItemTree] = useState<ChecklistTemplateItem[]>([])
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting) return

    const trimmedTitle = title.trim()
    // The outliner can leave blank rows mid-edit — drop empties at every level.
    const items = pruneEmptyOutlineItems(itemTree)

    if (!trimmedTitle) {
      setError('Give the template a title.')
      return
    }
    if (!assigneeId) {
      setError('Pick who does this.')
      return
    }
    if (items.length === 0) {
      setError('Add at least one step.')
      return
    }

    setError('')
    const firstStage: TemplateStage = {
      id: makeId('stage'),
      name: 'Step 1',
      assigneeId,
      offsetDays: 0,
      viewerIds: [],
      editorIds: [],
      items,
    }

    setSubmitting(true)
    try {
      await onCreate({
        title: trimmedTitle,
        assigneeId,
        frequency,
        // Standard templates never materialize, so the next-due date is only a
        // default the client-bound copies inherit. End of month is sensible.
        nextDueDate: lastDayOfCurrentMonth(),
        active: true,
        viewerIds: [],
        editorIds: [],
        stages: [firstStage],
      })
      setTitle('')
      setItemTree([])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create template.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form className="new-task-form" onSubmit={handleSubmit}>
      <div className="new-task-form-mode-pill">New standard template</div>

      <label className="new-task-field">
        <span>Title</span>
        <input
          className="input"
          placeholder="e.g. Monthly close checklist"
          onChange={(event) => setTitle(event.target.value)}
          value={title}
          autoFocus
        />
      </label>

      <div className="new-task-field-row">
        <label className="new-task-field">
          <span>Who does this</span>
          <select
            className="input"
            value={assigneeId}
            onChange={(event) => setAssigneeId(event.target.value)}
          >
            {employees.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.name}
              </option>
            ))}
          </select>
        </label>

        <label className="new-task-field">
          <span>How often</span>
          <select
            className="input"
            value={frequency}
            onChange={(event) =>
              setFrequency(event.target.value as ChecklistFrequency)
            }
          >
            {checklistFrequencies.map((option) => (
              <option key={option} value={option}>
                {getChecklistFrequencyLabel(option)}
              </option>
            ))}
          </select>
          <small className="new-task-hint">
            Copies applied to a client inherit this as their default cadence.
          </small>
        </label>
      </div>

      <div className="new-task-field">
        <span>Steps</span>
        <ChecklistOutliner
          items={itemTree}
          onChange={setItemTree}
          ariaLabel="Template steps"
          addPlaceholder="Add a step, then press Enter"
        />
      </div>

      {error ? <p className="auth-error">{error}</p> : null}

      <div className="form-row-actions">
        <button
          type="button"
          className="secondary-action"
          onClick={onCancel}
          disabled={submitting}
        >
          Cancel
        </button>
        <button className="primary-action" type="submit" disabled={submitting}>
          <Plus size={16} />
          {submitting ? 'Saving...' : 'Create standard template'}
        </button>
      </div>
    </form>
  )
}
