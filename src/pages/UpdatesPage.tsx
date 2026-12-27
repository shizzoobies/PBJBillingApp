import { Link } from 'react-router-dom'
import { showMePath } from '../lib/practice'
import { FeedbackAttachments } from '../components/FeedbackAttachments'
import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react'
import {
  Brain,
  Bug,
  Check,
  Clipboard,
  ClipboardList,
  GripVertical,
  HelpCircle,
  Lightbulb,
  Pencil,
  Plus,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { useAppContext } from '../AppContext'
import {
  createFeedbackAbortController,
  confirmRejectFeedbackRequest,
  spitballNewSessionRequest,
  spitballRequest,
  spitballSessionRequest,
  walkthroughFeatureRequestRequest,
} from '../lib/api'
import {
  formatBacklogForClaude,
  formatRequestForClaude,
  PRIORITY_LABELS,
  sortFeatureRequests,
} from '../lib/updatesCopy'
import type {
  FeatureRequest,
  FeatureRequestPriority,
  FeatureRequestStatus,
  FeatureRequestType,
} from '../lib/types'

const PRIORITY_OPTIONS: Array<{ value: FeatureRequestPriority; label: string }> = [
  { value: 'urgent', label: 'Urgent' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
]

const TYPE_OPTIONS: Array<{ value: FeatureRequestType; label: string }> = [
  { value: 'feature', label: 'Feature' },
  { value: 'bug', label: 'Bug' },
  { value: 'improvement', label: 'Improvement' },
]

const STATUS_OPTIONS: Array<{ value: FeatureRequestStatus; label: string }> = [
  { value: 'new', label: 'New' },
  { value: 'planned', label: 'Planned' },
  { value: 'planned_not_eom', label: 'Planned (not near EOM)' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'needs_input', label: 'Needs answer' },
  { value: 'brainstorm', label: "Britt's Brain" },
  { value: 'shipped', label: 'Shipped' },
  { value: 'done', label: 'Done' },
  { value: 'wont_do', label: "Won't do" },
]

/** Closed statuses — visually de-emphasized and hidable via the filter. */
const CLOSED_STATUSES: ReadonlySet<FeatureRequestStatus> = new Set<FeatureRequestStatus>([
  'done',
  'wont_do',
])

/**
 * Section display order: Shipped pinned to the TOP (so the owner lands on
 * just-shipped work awaiting sign-off), then the rest in workflow order.
 */
const SECTION_OPTIONS: typeof STATUS_OPTIONS = [
  // 'needs_input' is rendered by its own pinned "Needs your answer" panel
  // above the sections, so it's excluded from the generic loop.
  ...STATUS_OPTIONS.filter((option) => option.value === 'shipped'),
  ...STATUS_OPTIONS.filter(
    (option) => option.value !== 'shipped' && option.value !== 'needs_input',
  ),
]

/** "Jul 24 · 9:12 PM" for the shipped-at stamp next to a Shipped item's title. */
function formatShippedAt(iso: string | null | undefined): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  const day = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return `${day} · ${time}`
}

/** Format an approval timestamp for the "Approved by … · <date>" line. */
function formatApprovedAt(iso: string | null | undefined): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

function TypeBadge({ type }: { type: FeatureRequestType }) {
  const Icon = type === 'bug' ? Bug : type === 'improvement' ? Lightbulb : Sparkles
  const label = TYPE_OPTIONS.find((o) => o.value === type)?.label ?? 'Feature'
  return (
    <span className={`updates-type-badge updates-type-${type}`}>
      <Icon size={12} aria-hidden="true" />
      {label}
    </span>
  )
}

function PriorityBadge({ priority }: { priority: FeatureRequestPriority }) {
  return (
    <span className={`updates-priority-badge updates-priority-${priority}`}>
      {PRIORITY_LABELS[priority]}
    </span>
  )
}

/**
 * Owner-only "Updates" page — a tracker for pending feature/bug/improvement
 * items. Set a priority level (Urgent/High/Medium/Low — items group by level
 * first), drag to rank within a level, move through statuses, have the AI
 * refine rough notes into a dev-ready spec, and copy a paste-ready block for
 * Claude Code.
 */
export function UpdatesPage() {
  const { ownerMode, previewMode, sessionUser } = useAppContext()
  if (!ownerMode || previewMode) return null
  return <OwnerUpdatesPage key={sessionUser.id} />
}

function OwnerUpdatesPage() {
  const {
    ownerMode,
    data,
    featureRequests,
    addFeatureRequest,
    updateFeatureRequest,
    reorderFeatureRequests,
    removeFeatureRequest,
    refineFeatureRequest,
  } = useAppContext()

  // Resolve an approver's user id to a readable name for the "Approved by" line.
  const employeeName = (userId: string | null | undefined): string | null => {
    if (!userId) return null
    return data.employees.find((emp) => emp.id === userId)?.name ?? null
  }

  // Add-item form.
  const creationLifecycle = useRef<AbortController | null>(null)
  useEffect(() => {
    const controller = createFeedbackAbortController()
    creationLifecycle.current = controller
    return () => controller.abort()
  }, [])
  const [savedRequestId, setSavedRequestId] = useState<string | null>(null)
  const [draftNumber, setDraftNumber] = useState(0)
  const [newTitle, setNewTitle] = useState('')
  const [newDescription, setNewDescription] = useState('')
  const [newType, setNewType] = useState<FeatureRequestType>('feature')
  const [newPriority, setNewPriority] = useState<FeatureRequestPriority>('medium')
  const [adding, setAdding] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const [hideDone, setHideDone] = useState(false)
  // One status at a time, chosen from the tab bar. Tabs beat the old accordion
  // here because every category's COUNT stays visible at once — you can see the
  // whole queue's shape without opening anything. Defaults to Shipped, so the
  // owner still lands on work awaiting her sign-off.
  const [activeStatus, setActiveStatus] = useState<FeatureRequestStatus>('shipped')

  // Transient "Copied ✓" flash, keyed by a copy-source id ('all' or item id).
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  // Drag-to-reorder.
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dropTargetId, setDropTargetId] = useState<string | null>(null)

  // Per-item refine state: the suggestion panel + busy/error flags.
  const [refineState, setRefineState] = useState<
    Record<string, { busy: boolean; error: string | null; suggestion: { title: string; description: string } | null }>
  >({})

  // Per-item "Not approved" reject panel: the open draft reason text, keyed by
  // item id. An entry's presence means the reason textarea is open for that
  // shipped item.
  const [rejectDrafts, setRejectDrafts] = useState<Record<string, string>>({})
  // AI read-back of the rejection reason (per item): busy while the model runs,
  // then either the confirmation to approve or an error with a plain fallback.
  const [rejectConfirm, setRejectConfirm] = useState<
    Record<
      string,
      {
        busy: boolean
        error: string | null
        confirmation: string | null
        forDeveloper: string | null
      }
    >
  >({})
  // Per-item "Walk me through it" panel (shipped items). `text`/`at` shadow
  // what's stored on the item so a freshly generated walkthrough shows without
  // waiting for the tracker to reload.
  const [walkthroughState, setWalkthroughState] = useState<
    Record<
      string,
      { open: boolean; busy: boolean; error: string | null; text: string | null; at: string | null }
    >
  >({})
  // Clarification answers being typed in the pinned "Needs your answer" panel,
  // keyed by item id (local drafts; saved only on the Answer button).
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({})
  // "Just spitballing" brainstorm modal.
  const [spitballOpen, setSpitballOpen] = useState(false)
  // Title + description editing draft (local, so typing never saves per-keystroke).
  const [editDraft, setEditDraft] = useState<{
    id: string
    title: string
    description: string
  } | null>(null)

  const sorted = useMemo(() => sortFeatureRequests(featureRequests), [featureRequests])
  // One collapsible section per status (New → Planned → In Progress → Shipped →
  // Done → Won't do). Items keep their priority order inside a section and are
  // drag-reorderable within it.
  const byStatus = useMemo(() => {
    const map = new Map<FeatureRequestStatus, FeatureRequest[]>()
    for (const option of STATUS_OPTIONS) map.set(option.value, [])
    for (const item of sorted) map.get(item.status)?.push(item)
    return map
  }, [sorted])
  const statusOfId = (id: string) => sorted.find((item) => item.id === id)?.status
  const openCount = sorted.filter((i) => !CLOSED_STATUSES.has(i.status)).length

  if (!ownerMode) return null

  const flashCopied = (key: string) => {
    setCopiedKey(key)
    window.setTimeout(() => {
      setCopiedKey((current) => (current === key ? null : current))
    }, 1600)
  }

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text)
      flashCopied(key)
    } catch {
      /* clipboard blocked (e.g. insecure context) — silently no-op */
    }
  }

  const handleAdd = async (event: FormEvent) => {
    event.preventDefault()
    const signal = creationLifecycle.current?.signal
    if (!signal || signal.aborted || savedRequestId || adding) return
    const title = newTitle.trim()
    const description = newDescription.trim()
    if (!title || !description) {
      setFormError('A title and description are required.')
      return
    }
    setAdding(true)
    setFormError(null)
    try {
      const created = await addFeatureRequest({ title, description, type: newType, priority: newPriority })
      if (signal.aborted) return
      setSavedRequestId(created.id)
      setActiveStatus('new')
    } catch (error) {
      if (!signal.aborted) setFormError(error instanceof Error ? error.message : 'Could not add that update.')
    } finally {
      if (!signal.aborted) setAdding(false)
    }
  }

  const handleDragStart = (event: DragEvent<HTMLElement>, id: string) => {
    setDraggingId(id)
    event.dataTransfer.effectAllowed = 'move'
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>, id: string) => {
    event.preventDefault()
    // Re-ranking only makes sense within the same status section.
    if (draggingId && draggingId !== id && statusOfId(draggingId) === statusOfId(id)) {
      setDropTargetId(id)
    }
  }

  const handleDragLeave = () => setDropTargetId(null)

  const handleDrop = (event: DragEvent<HTMLDivElement>, targetId: string) => {
    event.preventDefault()
    if (!draggingId || draggingId === targetId || statusOfId(draggingId) !== statusOfId(targetId)) {
      setDraggingId(null)
      setDropTargetId(null)
      return
    }
    // Reorder within the full sorted list. The sort groups by priority level
    // first, so dragging effectively re-ranks within a level; crossing a level
    // boundary just re-groups under the item's own level on the next sort.
    const orderedIds = sorted.map((i) => i.id)
    const fromIdx = orderedIds.indexOf(draggingId)
    const toIdx = orderedIds.indexOf(targetId)
    setDraggingId(null)
    setDropTargetId(null)
    if (fromIdx === -1 || toIdx === -1) return
    orderedIds.splice(fromIdx, 1)
    orderedIds.splice(toIdx, 0, draggingId)
    void reorderFeatureRequests(orderedIds)
  }

  const handleDragEnd = () => {
    setDraggingId(null)
    setDropTargetId(null)
  }

  // Every status gets a tab — including empty ones, because "In progress 0" is
  // itself useful ("nothing is being worked on"). "Hide done" drops the closed
  // tabs entirely rather than showing them at zero.
  const visibleTabs = SECTION_OPTIONS.filter(
    (option) => !(hideDone && CLOSED_STATUSES.has(option.value)),
  )
  // Derived, not stored: if the selected tab is hidden (e.g. she ticks "Hide
  // done" while sitting on Done) fall back to the first tab instead of showing
  // an empty page. Deriving avoids the flash an effect-based reset would cause.
  const activeTab = visibleTabs.some((option) => option.value === activeStatus)
    ? activeStatus
    : (visibleTabs[0]?.value ?? 'shipped')
  const activeItems = byStatus.get(activeTab) ?? []

  const handleRefine = async (item: FeatureRequest) => {
    setRefineState((prev) => ({
      ...prev,
      [item.id]: { busy: true, error: null, suggestion: prev[item.id]?.suggestion ?? null },
    }))
    try {
      const suggestion = await refineFeatureRequest(item.id)
      setRefineState((prev) => ({
        ...prev,
        [item.id]: { busy: false, error: null, suggestion },
      }))
    } catch (error) {
      setRefineState((prev) => ({
        ...prev,
        [item.id]: {
          busy: false,
          error: error instanceof Error ? error.message : 'The AI could not refine this.',
          suggestion: null,
        },
      }))
    }
  }

  const acceptRefine = async (item: FeatureRequest) => {
    const suggestion = refineState[item.id]?.suggestion
    if (!suggestion) return
    await updateFeatureRequest(item.id, {
      title: suggestion.title || item.title,
      description: suggestion.description || item.description,
    })
    setRefineState((prev) => {
      const next = { ...prev }
      delete next[item.id]
      return next
    })
  }

  const discardRefine = (id: string) => {
    setRefineState((prev) => {
      const next = { ...prev }
      delete next[id]
      return next
    })
  }

  // "Walk me through it": ask the AI to explain a shipped change in her terms.
  // Nothing here touches the item's status — a walkthrough is reading material
  // for the approve/not-approved decision sitting right beside it.
  const fetchWalkthrough = async (item: FeatureRequest, regenerate: boolean) => {
    setWalkthroughState((prev) => ({
      ...prev,
      [item.id]: {
        open: true,
        busy: true,
        error: null,
        // Regenerating clears the old text so she can't read a stale one as new.
        text: regenerate ? null : (prev[item.id]?.text ?? null),
        at: regenerate ? null : (prev[item.id]?.at ?? null),
      },
    }))
    try {
      const result = await walkthroughFeatureRequestRequest(
        item.id,
        regenerate ? { regenerate: true } : {},
      )
      setWalkthroughState((prev) => ({
        ...prev,
        [item.id]: {
          open: true,
          busy: false,
          error: null,
          text: result.walkthrough,
          at: result.walkthroughAt,
        },
      }))
    } catch (error) {
      setWalkthroughState((prev) => ({
        ...prev,
        [item.id]: {
          open: true,
          busy: false,
          error:
            error instanceof Error
              ? error.message
              : 'The AI could not put a walkthrough together right now.',
          text: prev[item.id]?.text ?? null,
          at: prev[item.id]?.at ?? null,
        },
      }))
    }
  }

  // The button toggles the inline panel. A walkthrough already stored on the
  // item shows instantly; only a card that has never had one costs a call.
  const toggleWalkthrough = (item: FeatureRequest) => {
    const current = walkthroughState[item.id]
    if (current?.open) {
      setWalkthroughState((prev) => ({ ...prev, [item.id]: { ...current, open: false } }))
      return
    }
    const stored = current?.text ?? item.walkthrough ?? null
    setWalkthroughState((prev) => ({
      ...prev,
      [item.id]: {
        open: true,
        busy: false,
        error: null,
        text: stored,
        at: current?.at ?? item.walkthroughAt ?? null,
      },
    }))
    if (!stored) void fetchWalkthrough(item, false)
  }

  // "Not approved" flow: open/close the reason textarea and send the item back
  // to the developer with the rejection note.
  const openReject = (id: string) =>
    setRejectDrafts((prev) => (id in prev ? prev : { ...prev, [id]: '' }))

  const setRejectText = (id: string, text: string) =>
    setRejectDrafts((prev) => ({ ...prev, [id]: text }))

  const cancelReject = (id: string) => {
    setRejectDrafts((prev) => {
      const next = { ...prev }
      delete next[id]
      return next
    })
    setRejectConfirm((prev) => {
      const next = { ...prev }
      delete next[id]
      return next
    })
  }

  // AI read-back step: before her reason is filed, the AI restates it for her
  // confirmation (and produces the dev-ready version filed alongside). Sending
  // back returns the item to PLANNED — same as answering a clarification — so
  // the dev queue picks it up with the confirmed feedback attached.
  const requestRejectConfirm = async (item: FeatureRequest) => {
    const note = (rejectDrafts[item.id] ?? '').trim()
    if (!note) return
    setRejectConfirm((prev) => ({
      ...prev,
      [item.id]: { busy: true, error: null, confirmation: null, forDeveloper: null },
    }))
    try {
      const result = await confirmRejectFeedbackRequest(item.id, note)
      setRejectConfirm((prev) => ({
        ...prev,
        [item.id]: {
          busy: false,
          error: null,
          confirmation: result.confirmation,
          forDeveloper: result.forDeveloper,
        },
      }))
    } catch (error) {
      setRejectConfirm((prev) => ({
        ...prev,
        [item.id]: {
          busy: false,
          error:
            error instanceof Error
              ? error.message
              : 'The AI could not review this feedback right now.',
          confirmation: null,
          forDeveloper: null,
        },
      }))
    }
  }

  const fileReject = async (item: FeatureRequest, forDeveloper: string | null) => {
    const note = (rejectDrafts[item.id] ?? '').trim()
    if (!note) return
    const reviewNote = forDeveloper ? `${note}\n\n[Confirmed rework spec] ${forDeveloper}` : note
    await updateFeatureRequest(item.id, { status: 'planned', reviewNote })
    cancelReject(item.id)
  }

  // Title + description editing: the draft (state above) is only persisted when
  // the user clicks Save — typing never saves per-keystroke (which used to
  // re-sort the list and steal focus).
  const startEdit = (item: FeatureRequest) =>
    setEditDraft({ id: item.id, title: item.title, description: item.description })

  const saveEdit = async (item: FeatureRequest) => {
    if (!editDraft || editDraft.id !== item.id) return
    const title = editDraft.title.trim()
    if (!title) return
    await updateFeatureRequest(item.id, { title, description: editDraft.description.trim() })
    setEditDraft(null)
  }

  const handleDelete = async (item: FeatureRequest) => {
    if (!window.confirm(`Delete “${item.title}”? This can't be undone.`)) return
    await removeFeatureRequest(item.id)
  }

  const renderCard = (item: FeatureRequest) => {
    const closed = CLOSED_STATUSES.has(item.status)
    const showMe = showMePath(item)
    const refine = refineState[item.id]
    const walkthrough = walkthroughState[item.id]
    const walkthroughText = walkthrough?.text ?? item.walkthrough ?? null
    const walkthroughWhen = formatApprovedAt(walkthrough?.at ?? item.walkthroughAt)
    const rejectOpen = item.id in rejectDrafts
    const isEditing = editDraft?.id === item.id
    const classes = ['updates-card', `updates-priority-card-${item.priority}`]
    if (closed) classes.push('closed')
    if (item.status === 'in_progress') classes.push('updates-card-in-progress')
    if (draggingId === item.id) classes.push('dragging')
    if (dropTargetId === item.id) classes.push('drop-target')
    const reviewedWhen = formatApprovedAt(item.reviewedAt)
    return (
      <div
        key={item.id}
        className={classes.join(' ')}
        onDragOver={(event) => handleDragOver(event, item.id)}
        onDragLeave={handleDragLeave}
        onDrop={(event) => handleDrop(event, item.id)}
        onDragEnd={handleDragEnd}
      >
        <div className="updates-card-main">
          {/* Only the handle is draggable — making the whole card draggable
              hijacked mousedown on the buttons/inputs inside it (Refine, Save,
              Edit, the textareas), so they wouldn't reliably click/focus. */}
          <span
            className="drag-handle"
            title="Drag to reorder"
            draggable
            onDragStart={(event) => handleDragStart(event, item.id)}
            onDragEnd={handleDragEnd}
          >
            <GripVertical size={14} />
          </span>
          <div className="updates-card-body">
            <div className="updates-card-titlerow">
              {isEditing ? (
                <input
                  className="updates-title-input"
                  type="text"
                  value={editDraft.title}
                  maxLength={120}
                  aria-label="Title"
                  autoFocus
                  onChange={(event) =>
                    setEditDraft((draft) =>
                      draft ? { ...draft, title: event.target.value } : draft,
                    )
                  }
                />
              ) : (
                <button
                  type="button"
                  className="updates-title-static"
                  title="Click to edit the title"
                  onClick={() => startEdit(item)}
                >
                  {item.title}
                </button>
              )}
              {item.status === 'shipped' && formatShippedAt(item.shippedAt) ? (
                // When this change went live — right of the title while the
                // item awaits the owner's review.
                <span
                  className="updates-shipped-at"
                  title="When this was shipped (deployed and live)"
                >
                  Shipped {formatShippedAt(item.shippedAt)}
                </span>
              ) : null}
              <select
                className={`updates-priority-select updates-priority-${item.priority}`}
                value={item.priority}
                aria-label="Priority"
                title="Priority level"
                onChange={(event) =>
                  void updateFeatureRequest(item.id, {
                    priority: event.target.value as FeatureRequestPriority,
                  })
                }
              >
                {PRIORITY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="updates-card-meta">
              <PriorityBadge priority={item.priority} />
              <TypeBadge type={item.type} />
              <select
                className={`updates-status-select${
                  item.status === 'shipped' ? ' updates-status-shipped' : ''
                }`}
                value={item.status}
                aria-label="Status"
                onChange={(event) =>
                  void updateFeatureRequest(item.id, {
                    status: event.target.value as FeatureRequestStatus,
                  })
                }
              >
                {STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>

              {item.status === 'shipped' ? (
                <>
                  {showMe && <Link className="updates-walkthrough-button" to={showMe}>Show me</Link>}
                  <button
                    type="button"
                    className="updates-approve-button"
                    title="Mark this shipped update as approved (closes it)"
                    onClick={() => void updateFeatureRequest(item.id, { status: 'done' })}
                  >
                    <Check size={13} aria-hidden="true" /> Mark approved
                  </button>
                  <button
                    type="button"
                    className="updates-reject-button"
                    title="Send this shipped update back to the developer with a reason"
                    onClick={() => openReject(item.id)}
                  >
                    <X size={13} aria-hidden="true" /> Not approved
                  </button>
                  {/* Sits WITH the two review controls, because it exists for
                      the same moment: deciding between them. */}
                  <button
                    type="button"
                    className="updates-walkthrough-button"
                    title="A plain-language tour of what this change did, so you can decide with the whole picture"
                    onClick={() => toggleWalkthrough(item)}
                  >
                    <HelpCircle size={13} aria-hidden="true" /> Walk me through it
                  </button>
                </>
              ) : null}

              {item.status === 'done'
                ? (() => {
                    const approver = employeeName(item.approvedBy)
                    const when = formatApprovedAt(item.approvedAt)
                    return (
                      <span className="updates-approved-by">
                        {approver
                          ? `Approved by ${approver}${when ? ` · ${when}` : ''}`
                          : 'Done'}
                      </span>
                    )
                  })()
                : null}
            </div>

            {item.id !== savedRequestId && item.status !== 'needs_input' ? <FeedbackAttachments requestId={item.id} /> : null}

            {item.reviewNote ? (
              <p className="updates-review-note">
                Not approved{reviewedWhen ? ` — ${reviewedWhen}` : ''}: {item.reviewNote}
              </p>
            ) : null}

            {item.clarificationAnswer ? (
              // The answered clarification stays on the card as the record of
              // what was decided (question + the owner's answer).
              <p className="updates-clarification-line">
                {item.clarificationQuestion?.trim()
                  ? `Q: ${item.clarificationQuestion} — A: ${item.clarificationAnswer}`
                  : `Owner's answer: ${item.clarificationAnswer}`}
              </p>
            ) : null}

            {walkthrough?.open ? (
              // Inline, not a modal: she is reading this AGAINST the card —
              // the title, the description and the two review buttons all stay
              // on screen beside it.
              <div className="updates-refine-panel updates-walkthrough-panel">
                <p className="updates-refine-kicker">Walk me through it</p>
                {walkthrough.busy ? (
                  <p className="updates-refine-description">Preparing your walkthrough…</p>
                ) : null}
                {!walkthrough.busy && walkthroughText ? (
                  <>
                    <pre className="updates-refine-description">{walkthroughText}</pre>
                    <div className="updates-refine-actions">
                      {walkthroughWhen ? (
                        <span className="updates-approved-by">Generated {walkthroughWhen}</span>
                      ) : null}
                      <button
                        type="button"
                        className="link-button"
                        onClick={() => void fetchWalkthrough(item, true)}
                      >
                        Regenerate
                      </button>
                    </div>
                  </>
                ) : null}
                {walkthrough.error ? (
                  <p className="updates-form-error">{walkthrough.error}</p>
                ) : null}
              </div>
            ) : null}

            {rejectOpen ? (
              <div className="updates-reject-panel">
                <p className="updates-reject-kicker">Send back to the developer</p>
                <textarea
                  className="updates-reject-input"
                  value={rejectDrafts[item.id] ?? ''}
                  maxLength={2000}
                  rows={3}
                  aria-label="Rejection reason"
                  placeholder="What still needs fixing? Plain language is fine — you'll get a read-back to confirm."
                  onChange={(event) => {
                    setRejectText(item.id, event.target.value)
                    // Editing the reason invalidates a previous read-back.
                    setRejectConfirm((prev) => {
                      if (!(item.id in prev)) return prev
                      const next = { ...prev }
                      delete next[item.id]
                      return next
                    })
                  }}
                />
                {(() => {
                  const confirm = rejectConfirm[item.id]
                  if (confirm?.confirmation) {
                    return (
                      <div className="updates-reject-confirm">
                        <p className="updates-reject-confirm-text">{confirm.confirmation}</p>
                        <div className="updates-reject-actions">
                          <button
                            type="button"
                            className="primary-action"
                            onClick={() => void fileReject(item, confirm.forDeveloper)}
                          >
                            <Check size={14} aria-hidden="true" /> Yes — send back
                          </button>
                          <button
                            type="button"
                            className="secondary-action"
                            onClick={() =>
                              setRejectConfirm((prev) => {
                                const next = { ...prev }
                                delete next[item.id]
                                return next
                              })
                            }
                          >
                            Not quite — let me reword
                          </button>
                        </div>
                      </div>
                    )
                  }
                  return (
                    <>
                      {confirm?.error ? (
                        <p className="updates-form-error">{confirm.error}</p>
                      ) : null}
                      <div className="updates-reject-actions">
                        <button
                          type="button"
                          className="primary-action"
                          disabled={!(rejectDrafts[item.id] ?? '').trim() || confirm?.busy}
                          onClick={() => void requestRejectConfirm(item)}
                        >
                          <X size={14} aria-hidden="true" />{' '}
                          {confirm?.busy ? 'Reading it back…' : 'Send back'}
                        </button>
                        {confirm?.error ? (
                          <button
                            type="button"
                            className="secondary-action"
                            onClick={() => void fileReject(item, null)}
                          >
                            Send back without the read-back
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="secondary-action"
                          disabled={confirm?.busy}
                          onClick={() => cancelReject(item.id)}
                        >
                          Cancel
                        </button>
                      </div>
                    </>
                  )
                })()}
              </div>
            ) : null}

            {isEditing ? (
              <>
                <textarea
                  className="updates-description-input"
                  value={editDraft.description}
                  maxLength={2000}
                  rows={4}
                  aria-label="Description"
                  placeholder="Description…"
                  onChange={(event) =>
                    setEditDraft((draft) =>
                      draft ? { ...draft, description: event.target.value } : draft,
                    )
                  }
                />
                <div className="updates-edit-actions">
                  <button
                    type="button"
                    className="primary-action"
                    disabled={!editDraft.title.trim()}
                    onClick={() => void saveEdit(item)}
                  >
                    <Check size={14} aria-hidden="true" /> Save
                  </button>
                  <button
                    type="button"
                    className="secondary-action"
                    onClick={() => setEditDraft(null)}
                  >
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <div className="updates-description-static-row">
                {item.description ? (
                  <p className="updates-description-static">{item.description}</p>
                ) : (
                  <p className="updates-description-static muted-text">No description yet.</p>
                )}
                <button
                  type="button"
                  className="updates-edit-button"
                  title="Edit title &amp; description"
                  onClick={() => startEdit(item)}
                >
                  <Pencil size={13} aria-hidden="true" /> Edit
                </button>
              </div>
            )}

            {refine?.suggestion ? (
              <div className="updates-refine-panel">
                <p className="updates-refine-kicker">Suggested rewrite</p>
                <strong>{refine.suggestion.title}</strong>
                <pre className="updates-refine-description">{refine.suggestion.description}</pre>
                <div className="updates-refine-actions">
                  <button
                    type="button"
                    className="primary-action"
                    onClick={() => void acceptRefine(item)}
                  >
                    <Check size={14} aria-hidden="true" /> Accept
                  </button>
                  <button
                    type="button"
                    className="secondary-action"
                    onClick={() => discardRefine(item.id)}
                  >
                    Discard
                  </button>
                </div>
              </div>
            ) : null}
            {refine?.error ? <p className="updates-form-error">{refine.error}</p> : null}

            <div className="updates-card-actions">
              <button
                type="button"
                className="secondary-action"
                disabled={refine?.busy}
                onClick={() => void handleRefine(item)}
              >
                <Sparkles size={14} aria-hidden="true" />{' '}
                {refine?.busy ? 'Refining…' : 'Refine for dev'}
              </button>
              <button
                type="button"
                className="secondary-action"
                onClick={() => void copyText(formatRequestForClaude(item), `item-${item.id}`)}
              >
                {copiedKey === `item-${item.id}` ? (
                  <>
                    <Check size={14} aria-hidden="true" /> Copied
                  </>
                ) : (
                  <>
                    <Clipboard size={14} aria-hidden="true" /> Copy for Claude Code
                  </>
                )}
              </button>
              <button
                type="button"
                className="danger-action updates-delete"
                title="Delete"
                onClick={() => void handleDelete(item)}
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <section className="content-grid" id="updates-page">
      <div className="panel">
        <div className="section-heading">
          <div>
            <p className="section-kicker">Feature &amp; bug tracker</p>
            <h2>Updates</h2>
          </div>
          <div className="updates-header-actions">
            <button
              type="button"
              className="secondary-action"
              disabled={openCount === 0}
              onClick={() => void copyText(formatBacklogForClaude(featureRequests), 'all')}
            >
              {copiedKey === 'all' ? (
                <>
                  <Check size={15} aria-hidden="true" /> Copied
                </>
              ) : (
                <>
                  <ClipboardList size={15} aria-hidden="true" /> Copy all (prioritized)
                </>
              )}
            </button>
            <button
              type="button"
              className="updates-spitball-button"
              title="Not a request yet — just an idea to think out loud about. The AI asks a few questions and helps organize it into Britt's Brain."
              onClick={() => setSpitballOpen(true)}
            >
              <Brain size={15} aria-hidden="true" /> Just spitballing…
            </button>
          </div>
        </div>

        <form className="updates-add-form" onSubmit={handleAdd}>
          <div className="updates-add-row">
            <input
              type="text"
              placeholder="Title — e.g. Saving notes sometimes loses my edits"
              value={newTitle}
              disabled={adding || Boolean(savedRequestId)}
              maxLength={120}
              onChange={(event) => setNewTitle(event.target.value)}
              aria-label="Update title"
            />
            <select
              value={newType}
              disabled={adding || Boolean(savedRequestId)}
              onChange={(event) => setNewType(event.target.value as FeatureRequestType)}
              aria-label="Update type"
            >
              {TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <select
              className={`updates-priority-select updates-priority-${newPriority}`}
              value={newPriority}
              disabled={adding || Boolean(savedRequestId)}
              onChange={(event) => setNewPriority(event.target.value as FeatureRequestPriority)}
              aria-label="Priority"
              title="Priority — set it right here so you don't have to find the item afterwards"
            >
              {PRIORITY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <textarea
            placeholder="Describe what you want or what's broken — plain language is fine. Use “Refine for dev” after adding to clean it up."
            value={newDescription}
              disabled={adding || Boolean(savedRequestId)}
            maxLength={2000}
            rows={3}
            onChange={(event) => setNewDescription(event.target.value)}
            aria-label="Update description"
          />
          <FeedbackAttachments key={draftNumber} requestId={savedRequestId} draft />
          {savedRequestId ? <div className="feedback-draft-saved" role="status">
            <p>Update saved. Any files that failed can be retried here without adding the update again.</p>
            <button type="button" className="secondary-action" onClick={() => {
              if (!window.confirm('Start another update? Any files still waiting to upload will be cleared.')) return
              setSavedRequestId(null); setDraftNumber((value) => value + 1)
              setNewTitle(''); setNewDescription(''); setNewType('feature'); setNewPriority('medium')
            }}>Start another update</button>
          </div> : null}
          {formError ? <p className="updates-form-error">{formError}</p> : null}
          <div className="updates-add-actions">
            <button type="submit" className="primary-action" disabled={adding || Boolean(savedRequestId)}>
              <Plus size={15} aria-hidden="true" /> {savedRequestId ? 'Update saved' : adding ? 'Adding…' : 'Add update'}
            </button>
          </div>
        </form>

        <div className="updates-list-toolbar">
          <span className="muted-text">
            {openCount} open · {sorted.length} total
          </span>
          <div className="updates-toolbar-controls">
            <label className="updates-filter-toggle">
              <input
                type="checkbox"
                checked={hideDone}
                onChange={(event) => setHideDone(event.target.checked)}
              />
              Hide Done / Won&apos;t do
            </label>
          </div>
        </div>

        {(byStatus.get('needs_input') ?? []).length > 0 ? (
          <div className="updates-needs-input-panel">
            <div className="updates-needs-input-head">
              <HelpCircle size={16} aria-hidden="true" />
              <strong>Needs your answer</strong>
              <span className="muted-text">
                the developer is blocked on these — answering sends the item back to Planned
              </span>
            </div>
            {(byStatus.get('needs_input') ?? []).map((item) => {
              const draft = answerDrafts[item.id] ?? ''
              const submitAnswer = async () => {
                const answer = draft.trim()
                if (!answer) return
                await updateFeatureRequest(item.id, {
                  clarificationAnswer: answer,
                  status: 'planned',
                })
                setAnswerDrafts((current) => {
                  const next = { ...current }
                  delete next[item.id]
                  return next
                })
              }
              return (
                <div key={item.id} className="updates-needs-input-card">
                  <p className="updates-needs-input-title">{item.title}</p>
                  <FeedbackAttachments requestId={item.id} />
                  <p className="updates-needs-input-question">
                    {item.clarificationQuestion?.trim() ||
                      'The developer flagged this as needing your input — see its notes for details.'}
                  </p>
                  <textarea
                    className="updates-needs-input-answer"
                    value={draft}
                    rows={2}
                    maxLength={2000}
                    placeholder="Your answer — one or two sentences is plenty…"
                    aria-label={`Answer for ${item.title}`}
                    onChange={(event) =>
                      setAnswerDrafts((current) => ({
                        ...current,
                        [item.id]: event.target.value,
                      }))
                    }
                  />
                  <div className="updates-needs-input-actions">
                    <button
                      type="button"
                      className="primary-action"
                      disabled={!draft.trim()}
                      onClick={() => void submitAnswer()}
                    >
                      <Check size={14} aria-hidden="true" /> Answer &amp; return to Planned
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        ) : null}

        {sorted.length === 0 ? (
          <p className="muted-text updates-empty">
            No updates yet. Add one above, or send one from the assistant — they show up here.
          </p>
        ) : (
          <>
            <div className="updates-tabs" role="tablist" aria-label="Filter updates by status">
              {visibleTabs.map((option) => {
                const count = (byStatus.get(option.value) ?? []).length
                const isActive = option.value === activeTab
                // Empty statuses stay visible (the 0 is informative) but recede,
                // so the eye lands on the tabs that actually hold work.
                const classes = [
                  'updates-tab',
                  isActive ? 'is-active' : '',
                  count === 0 ? 'is-empty' : '',
                ]
                  .filter(Boolean)
                  .join(' ')
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={classes}
                    onClick={() => setActiveStatus(option.value)}
                  >
                    {option.label}
                    <span className="updates-tab-count">{count}</span>
                  </button>
                )
              })}
            </div>
            <div
              className={`updates-status-section updates-status-section--${activeTab}`}
              role="tabpanel"
            >
              {activeTab === 'shipped' && activeItems.length > 0 ? (
                <p className="muted-text updates-tab-note">Awaiting your approval.</p>
              ) : null}
              {activeItems.length === 0 ? (
                <p className="muted-text updates-empty">
                  Nothing in {SECTION_OPTIONS.find((o) => o.value === activeTab)?.label ?? 'this'}{' '}
                  right now.
                </p>
              ) : (
                <div className="updates-list">{activeItems.map((item) => renderCard(item))}</div>
              )}
            </div>
          </>
        )}
      </div>
      {spitballOpen ? <SpitballModal onClose={() => setSpitballOpen(false)} /> : null}
    </section>
  )
}

type SpitballMessage = { role: 'user' | 'assistant'; text: string }

const SPITBALL_GREETING: SpitballMessage = {
  role: 'assistant',
  text: "What's rattling around? It doesn't need to be a plan — just tell me what you've been thinking about and we'll untangle it together.",
}

/**
 * "Just spitballing" — a small chat where the AI helps the owner think an
 * idea out loud (a few questions per turn, no spec pressure). When the idea
 * has enough shape the AI offers an organized draft; saving files it into
 * Britt's Brain (status 'brainstorm', NOT the dev queue) with the transcript
 * kept in dev notes. If the AI is down, the raw notes can still be saved.
 *
 * The conversation lives on the SERVER (`spitball_sessions`), not in this
 * component's state: closing the window used to destroy it, which is exactly
 * what "it stops partway through" meant. On open we load whatever session is
 * active, so the chat is simply THERE — across close/reopen and across devices.
 * "Start fresh" archives the current one (summarized, so the next brainstorm
 * can recall it) rather than deleting it.
 */
function SpitballModal({ onClose }: { onClose: () => void }) {
  const { addFeatureRequest, updateFeatureRequest } = useAppContext()
  const [messages, setMessages] = useState<SpitballMessage[]>([])
  const [loading, setLoading] = useState(true)
  const [remembers, setRemembers] = useState(false)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState<{ title: string; description: string } | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const state = await spitballSessionRequest()
        if (cancelled) return
        setMessages(state.session?.messages ?? [])
        setRemembers(state.pastSummaries.length > 0)
      } catch (err) {
        if (cancelled) return
        // A failed load must not lock her out of thinking out loud — fall back
        // to an empty conversation and let the send surface any real problem.
        setError(err instanceof Error ? err.message : 'Could not load your brainstorm.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // The greeting is a UI affordance for an EMPTY conversation, never a stored
  // turn — otherwise it would be re-persisted on every reopen.
  const shown: SpitballMessage[] = messages.length === 0 ? [SPITBALL_GREETING] : messages

  const sendText = async (text: string) => {
    const trimmed = text.trim()
    if (!trimmed || busy || saving || loading) return
    setMessages([...messages, { role: 'user', text: trimmed }])
    setInput('')
    setBusy(true)
    setError('')
    try {
      const result = await spitballRequest(trimmed)
      setMessages((current) => [...current, { role: 'assistant', text: result.reply }])
      if (result.draft) setDraft(result.draft)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The spitballing chat hit a snag.')
    } finally {
      setBusy(false)
    }
  }

  const startFresh = async () => {
    if (busy || saving || loading) return
    if (
      messages.length > 0 &&
      !window.confirm(
        "Start a fresh brainstorm? This one gets tucked away — I'll still remember it next time.",
      )
    ) {
      return
    }
    setBusy(true)
    setError('')
    try {
      const state = await spitballNewSessionRequest()
      setMessages(state.session?.messages ?? [])
      setRemembers(state.pastSummaries.length > 0)
      setDraft(null)
      setInput('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start a fresh brainstorm.')
    } finally {
      setBusy(false)
    }
  }

  const transcript = () =>
    `From a "Just spitballing" session, ${new Date().toLocaleDateString()}:\n` +
    messages
      .concat(input.trim() ? [{ role: 'user', text: input.trim() }] : [])
      .map((m) => `${m.role === 'user' ? 'Britt' : 'AI'}: ${m.text}`)
      .join('\n')
      .slice(0, 3800)

  const saveToBrain = async (title: string, description: string) => {
    if (saving) return
    setSaving(true)
    setError('')
    try {
      const created = await addFeatureRequest({
        title,
        description,
        type: 'improvement',
        brainstorm: true,
      })
      await updateFeatureRequest(created.id, { devNotes: transcript() })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save — try again.')
      setSaving(false)
    }
  }

  // Non-AI fallback: her words, saved as-is, so a model outage never eats an idea.
  const saveRaw = () => {
    const userText = messages
      .filter((m) => m.role === 'user')
      .map((m) => m.text)
      .concat(input.trim() ? [input.trim()] : [])
      .join('\n\n')
    if (!userText.trim()) return
    const title = userText.split('\n')[0].slice(0, 80) || 'Spitballed idea'
    void saveToBrain(title, `The idea (raw notes):\n${userText}`.slice(0, 2000))
  }

  const hasUserContent =
    messages.some((m) => m.role === 'user') || input.trim().length > 0

  return (
    <div className="modal-overlay" role="presentation" onClick={onClose}>
      <div
        className="modal-panel spitball-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Just spitballing"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className="modal-title">
          <Brain size={18} aria-hidden="true" /> Just spitballing
        </h2>
        <p className="muted-text spitball-subtitle">
          Think out loud — this lands in Britt&apos;s Brain, not the work queue. Alex moves an
          idea to Planned when you&apos;re ready.
          {remembers ? ' I remember your past brainstorms, so you can pick a thread back up.' : ''}
        </p>

        <div className="spitball-messages">
          {loading ? (
            <div className="spitball-message spitball-message--assistant">
              Picking up where we left off…
            </div>
          ) : (
            shown.map((message, index) => (
              <div
                key={index}
                className={`spitball-message spitball-message--${message.role}`}
              >
                {message.text}
              </div>
            ))
          )}
          {busy ? <div className="spitball-message spitball-message--assistant">…</div> : null}
        </div>

        {draft ? (
          <div className="spitball-draft">
            <p className="spitball-draft-kicker">
              <Sparkles size={13} aria-hidden="true" /> Here&apos;s the idea, organized:
            </p>
            <strong>{draft.title}</strong>
            <p className="spitball-draft-body">{draft.description}</p>
            <div className="button-row">
              <button
                type="button"
                className="primary-action"
                disabled={saving}
                onClick={() => void saveToBrain(draft.title, draft.description)}
              >
                <Brain size={14} aria-hidden="true" />{' '}
                {saving ? 'Saving…' : "Save to Britt's Brain"}
              </button>
              <button
                type="button"
                className="secondary-action"
                disabled={saving}
                onClick={() => setDraft(null)}
              >
                Keep talking
              </button>
            </div>
          </div>
        ) : null}

        {error ? (
          <div className="spitball-error">
            <p className="auth-error">{error}</p>
            {hasUserContent ? (
              <button
                type="button"
                className="secondary-action"
                disabled={saving}
                onClick={saveRaw}
              >
                Save my notes as-is to Britt&apos;s Brain
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="spitball-input-row">
          <textarea
            className="spitball-input"
            value={input}
            rows={3}
            maxLength={2000}
            placeholder="Type like you'd talk…"
            aria-label="Your thought"
            disabled={busy || saving || loading}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                void sendText(input)
              }
            }}
          />
          <button
            type="button"
            className="primary-action"
            disabled={busy || saving || loading || !input.trim()}
            onClick={() => void sendText(input)}
            aria-label="Send"
          >
            <Send size={15} aria-hidden="true" />
          </button>
        </div>
        <div className="spitball-footer">
          {messages.some((m) => m.role === 'user') && !draft ? (
            <button
              type="button"
              className="link-button"
              disabled={busy || saving}
              onClick={() => void sendText("Let's wrap up — please organize what we have so far.")}
            >
              Wrap it up &amp; organize
            </button>
          ) : null}
          <button
            type="button"
            className="link-button"
            disabled={busy || saving || loading}
            onClick={() => void startFresh()}
          >
            Start fresh
          </button>
          <button type="button" className="secondary-action" disabled={saving} onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
