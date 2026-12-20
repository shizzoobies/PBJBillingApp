import { Check, ChevronDown, ChevronRight, Lock, Pencil } from 'lucide-react'
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useSaveFlash, type SaveFlashState } from '../lib/useSaveFlash'
import { SectionScopeContext } from './sectionScope'

// Persist a section's lock / collapse state across refreshes. These are local
// UI preferences (not workspace data), so localStorage is the right home.
function readStoredBool(key: string, fallback: boolean): boolean {
  try {
    const value = window.localStorage.getItem(key)
    return value === null ? fallback : value === '1'
  } catch {
    return fallback
  }
}
function writeStoredBool(key: string, value: boolean) {
  try {
    window.localStorage.setItem(key, value ? '1' : '0')
  } catch {
    // localStorage may be unavailable (private mode / quota) — ignore.
  }
}

/* -------------------------------------------------------------------------- */
/* Per-field save confirmation                                                */
/* -------------------------------------------------------------------------- */

export function SaveBadge({ state }: { state: SaveFlashState }) {
  if (state === 'idle') return null
  if (state === 'saving') {
    return <span className="save-badge save-badge-saving">Saving…</span>
  }
  if (state === 'saved') {
    return (
      <span className="save-badge save-badge-saved">
        <Check size={11} /> Saved
      </span>
    )
  }
  return <span className="save-badge save-badge-error">Couldn’t save</span>
}

/* -------------------------------------------------------------------------- */
/* Collapsible + (optionally) lockable section                                */
/* -------------------------------------------------------------------------- */

/**
 * Wraps a settings panel with two conveniences:
 *  - Collapse: every section can be collapsed (expanded by default).
 *  - Lock: editable sections start UNLOCKED (open / editable). The owner can
 *    click "Lock" to protect a section from accidental edits, then "Edit" to
 *    unlock again. When locked, the body is rendered `inert` so every control
 *    inside is non-interactive without threading `disabled` everywhere.
 */
export function CollapsibleSection({
  kicker,
  title,
  headerAction,
  headerNote,
  lockable = false,
  defaultCollapsed = false,
  defaultLocked = false,
  storageKey,
  bodyClassName,
  stickyHeader = false,
  id,
  forceExpand = false,
  children,
}: {
  kicker?: string
  title: string
  headerAction?: ReactNode
  headerNote?: ReactNode
  lockable?: boolean
  defaultCollapsed?: boolean
  defaultLocked?: boolean
  /**
   * Stable key used to remember lock / collapse state across refreshes.
   * Defaults to the title. Lock/collapse are remembered globally per key, so
   * e.g. locking "Billing" keeps it locked everywhere it appears.
   */
  storageKey?: string
  bodyClassName?: string
  /** When true, pins the section heading just under the topbar on scroll. */
  stickyHeader?: boolean
  /** Optional DOM id on the section root so in-page nav can jump to it. */
  id?: string
  /**
   * While true, the section expands even if the user previously collapsed it —
   * for deep links that jump straight to a section. Transient: it does not
   * overwrite the stored collapse preference; only explicit toggles persist.
   */
  forceExpand?: boolean
  children: ReactNode
}) {
  const scope = useContext(SectionScopeContext)
  const persistBase = `pbj.section.${scope}${storageKey ?? title}`
  const collapseKey = `${persistBase}.collapsed`
  const lockKey = `${persistBase}.locked`
  const [collapsed, setCollapsed] = useState(() =>
    forceExpand ? false : readStoredBool(collapseKey, defaultCollapsed),
  )
  const [locked, setLocked] = useState(() =>
    lockable ? readStoredBool(lockKey, defaultLocked) : defaultLocked,
  )

  // Render-time adjustment (not an effect): if forceExpand switches on while
  // mounted (e.g. the hash changes to target this section), expand right away.
  const [prevForceExpand, setPrevForceExpand] = useState(forceExpand)
  if (forceExpand !== prevForceExpand) {
    setPrevForceExpand(forceExpand)
    if (forceExpand && collapsed) {
      setCollapsed(false)
    }
  }

  const toggleCollapsed = () =>
    setCollapsed((value) => {
      const next = !value
      writeStoredBool(collapseKey, next)
      return next
    })
  const toggleLocked = () =>
    setLocked((value) => {
      const next = !value
      writeStoredBool(lockKey, next)
      return next
    })

  return (
    <section className={`panel client-section${collapsed ? ' collapsed' : ''}`} id={id}>
      <div
        className={`section-heading client-section-heading${
          stickyHeader ? ' client-section-heading--sticky' : ''
        }`}
      >
        <button
          type="button"
          className="section-collapse-btn"
          aria-expanded={!collapsed}
          aria-label={collapsed ? `Expand ${title}` : `Collapse ${title}`}
          title={collapsed ? 'Expand section' : 'Collapse section'}
          onClick={toggleCollapsed}
        >
          {collapsed ? <ChevronRight size={18} /> : <ChevronDown size={18} />}
        </button>
        <div className="client-section-title">
          {kicker ? <p className="section-kicker">{kicker}</p> : null}
          <h2>{title}</h2>
        </div>
        <div className="client-section-actions">
          {headerAction}
          {lockable ? (
            <button
              type="button"
              className={`section-lock-btn${locked ? '' : ' unlocked'}`}
              onClick={toggleLocked}
              title={locked ? 'Unlock to edit these fields' : 'Lock to prevent accidental edits'}
            >
              {locked ? (
                <>
                  <Pencil size={13} /> Edit
                </>
              ) : (
                <>
                  <Lock size={13} /> Lock
                </>
              )}
            </button>
          ) : null}
        </div>
      </div>
      {headerNote}
      {collapsed ? null : (
        <div
          className={`client-section-body${lockable && locked ? ' locked' : ''}${
            bodyClassName ? ` ${bodyClassName}` : ''
          }`}
          inert={lockable && locked ? true : undefined}
        >
          {lockable && locked ? (
            <p className="section-locked-hint">
              <Lock size={12} /> Locked — click <strong>Edit</strong> to make changes.
            </p>
          ) : null}
          {children}
        </div>
      )}
    </section>
  )
}

/* -------------------------------------------------------------------------- */
/* Low-level inputs: commit on debounce + Enter + blur, resync when idle        */
/* -------------------------------------------------------------------------- */

// Commit shortly after typing stops (in addition to blur + Enter) so a value
// reliably saves even if the field is left without an explicit blur (e.g. a
// quick refresh or navigation). Resyncs to the canonical value when it changes
// upstream AND the field isn't being actively edited.
const COMMIT_DEBOUNCE_MS = 700

export function SavingTextInput({
  canonical,
  onCommit,
  placeholder,
  type = 'text',
  className = 'input',
  ariaLabel,
  list,
  validate,
}: {
  canonical: string
  onCommit: (value: string) => void
  placeholder?: string
  type?: string
  className?: string
  ariaLabel?: string
  /** Optional id of a <datalist> to surface existing-value suggestions. */
  list?: string
  /**
   * A reason a CHANGED value is not acceptable, or null. While it holds, the reason is shown under
   * the field and the value is not committed; the value already stored is never judged, so an old
   * odd value does not get in the way of editing something else.
   */
  validate?: (value: string) => string | null
}) {
  const [draft, setDraft] = useState(canonical)
  const [prev, setPrev] = useState(canonical)
  const [focused, setFocused] = useState(false)
  const timerRef = useRef<number | null>(null)

  if (canonical !== prev) {
    setPrev(canonical)
    if (!focused) setDraft(canonical)
  }

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current)
    }
  }, [])

  const problemFor = (value: string) => (validate && value !== canonical ? validate(value) : null)
  const problem = problemFor(draft)

  const fire = (value: string) => {
    if (value !== canonical && !problemFor(value)) onCommit(value)
  }

  return (
    <>
      <input
        aria-label={ariaLabel}
        aria-invalid={problem ? true : undefined}
        className={className}
        type={type}
        list={list}
        placeholder={placeholder}
        value={draft}
        onFocus={() => setFocused(true)}
        onChange={(event) => {
          const next = event.target.value
          setDraft(next)
          if (timerRef.current) window.clearTimeout(timerRef.current)
          timerRef.current = window.setTimeout(() => fire(next), COMMIT_DEBOUNCE_MS)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
        onBlur={() => {
          setFocused(false)
          if (timerRef.current) window.clearTimeout(timerRef.current)
          fire(draft)
        }}
      />
      {problem ? (
        <span className="form-error" role="alert">
          {problem}
        </span>
      ) : null}
    </>
  )
}

export function SavingTextarea({
  canonical,
  onCommit,
  rows = 3,
  placeholder,
  ariaLabel,
  className = 'input',
  maxLength,
}: {
  canonical: string
  onCommit: (value: string) => void
  rows?: number
  maxLength?: number
  placeholder?: string
  ariaLabel?: string
  className?: string
}) {
  const [draft, setDraft] = useState(canonical)
  const [prev, setPrev] = useState(canonical)
  const [focused, setFocused] = useState(false)
  const timerRef = useRef<number | null>(null)

  if (canonical !== prev) {
    setPrev(canonical)
    if (!focused) setDraft(canonical)
  }

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current)
    }
  }, [])

  const fire = (value: string) => {
    if (value !== canonical) onCommit(value)
  }

  return (
    <textarea
      aria-label={ariaLabel}
      className={className}
      rows={rows}
      maxLength={maxLength}
      placeholder={placeholder}
      value={draft}
      onFocus={() => setFocused(true)}
      onChange={(event) => {
        const next = event.target.value
        setDraft(next)
        if (timerRef.current) window.clearTimeout(timerRef.current)
        timerRef.current = window.setTimeout(() => fire(next), COMMIT_DEBOUNCE_MS)
      }}
      onBlur={() => {
        setFocused(false)
        if (timerRef.current) window.clearTimeout(timerRef.current)
        fire(draft)
      }}
    />
  )
}

export function SavingNumberInput({
  canonical,
  min,
  step,
  placeholder,
  onCommit,
  className = 'input',
  ariaLabel,
  onDraft,
}: {
  canonical: number | null
  min?: string
  step?: string
  placeholder?: string
  onCommit: (value: number | null) => void
  className?: string
  ariaLabel?: string
  /** Every keystroke's parsed value (null when blank), before any save - for a live preview beside the field. */
  onDraft?: (value: number | null) => void
}) {
  const [draft, setDraft] = useState(canonical === null ? '' : String(canonical))
  const [prev, setPrev] = useState(canonical)
  const [focused, setFocused] = useState(false)
  const timerRef = useRef<number | null>(null)

  if (canonical !== prev) {
    setPrev(canonical)
    if (!focused) setDraft(canonical === null ? '' : String(canonical))
  }

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current)
    }
  }, [])

  const fire = (raw: string) => {
    const trimmed = raw.trim()
    if (trimmed === '') {
      if (canonical !== null) onCommit(null)
      return
    }
    const parsed = Number(trimmed)
    if (Number.isNaN(parsed)) return
    if (parsed !== canonical) onCommit(parsed)
  }

  return (
    <input
      aria-label={ariaLabel}
      className={className}
      min={min ?? '0'}
      step={step ?? '0.01'}
      type="number"
      placeholder={placeholder}
      value={draft}
      onFocus={() => setFocused(true)}
      onChange={(event) => {
        const next = event.target.value
        setDraft(next)
        if (onDraft) {
          const typed = next.trim()
          const parsed = typed === '' ? null : Number(typed)
          onDraft(parsed === null || Number.isNaN(parsed) ? null : parsed)
        }
        if (timerRef.current) window.clearTimeout(timerRef.current)
        timerRef.current = window.setTimeout(() => fire(next), COMMIT_DEBOUNCE_MS)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
      onBlur={() => {
        setFocused(false)
        if (timerRef.current) window.clearTimeout(timerRef.current)
        const trimmed = draft.trim()
        if (trimmed === '') {
          if (canonical !== null) onCommit(null)
          return
        }
        const parsed = Number(trimmed)
        if (Number.isNaN(parsed)) {
          setDraft(canonical === null ? '' : String(canonical))
          return
        }
        if (parsed !== canonical) onCommit(parsed)
      }}
    />
  )
}

/* -------------------------------------------------------------------------- */
/* Field wrappers (label + per-field Saved badge + control)                   */
/* -------------------------------------------------------------------------- */

export function SaveTextField({
  label,
  helper,
  onCommit,
  placeholder,
  type,
  value,
  fullRow,
}: {
  label: string
  helper?: string
  onCommit: (value: string) => void
  placeholder?: string
  type?: string
  value: string
  fullRow?: boolean
}) {
  const { state, flash } = useSaveFlash()
  return (
    <label className={`field${fullRow ? ' full-row' : ''}`}>
      <span className="field-label-row">
        {label}
        <SaveBadge state={state} />
      </span>
      <SavingTextInput
        canonical={value}
        onCommit={(next) => {
          onCommit(next)
          flash()
        }}
        placeholder={placeholder}
        type={type}
      />
      {helper ? <small className="field-helper">{helper}</small> : null}
    </label>
  )
}

export function SaveTextareaField({
  label,
  helper,
  onCommit,
  value,
  rows,
  maxLength,
}: {
  label: string
  helper?: string
  onCommit: (value: string) => void
  value: string
  rows?: number
  maxLength?: number
}) {
  const { state, flash } = useSaveFlash()
  return (
    <label className="field full-row">
      <span className="field-label-row">
        {label}
        <SaveBadge state={state} />
      </span>
      <SavingTextarea
        canonical={value}
        rows={rows}
        maxLength={maxLength}
        onCommit={(next) => {
          onCommit(next)
          flash()
        }}
      />
      {helper ? <small className="field-helper">{helper}</small> : null}
    </label>
  )
}

export function SaveNumberField({
  label,
  helper,
  min,
  step,
  value,
  onCommit,
  onDraft,
}: {
  label: string
  helper?: string
  min?: string
  step?: string
  // Accepts null so the field can be cleared (the input shows blank for a
  // null value).
  value: number | null
  // Receives null when the field is cleared — callers decide whether that
  // means 0, undefined, etc. for their specific field.
  onCommit: (value: number | null) => void
  // Each keystroke's value before it is saved (see SavingNumberInput).
  onDraft?: (value: number | null) => void
}) {
  const { state, flash } = useSaveFlash()
  return (
    <label className="field">
      <span className="field-label-row">
        {label}
        <SaveBadge state={state} />
      </span>
      <SavingNumberInput
        canonical={value}
        min={min}
        step={step}
        onDraft={onDraft}
        onCommit={(next) => {
          onCommit(next)
          flash()
        }}
      />
      {helper ? <small className="field-helper">{helper}</small> : null}
    </label>
  )
}

export function SaveSelectField({
  label,
  value,
  options,
  onCommit,
}: {
  label: string
  value: string
  options: Array<{ value: string; label: string }>
  onCommit: (value: string) => void
}) {
  const { state, flash } = useSaveFlash()
  return (
    <label className="field">
      <span className="field-label-row">
        {label}
        <SaveBadge state={state} />
      </span>
      <select
        className="input"
        value={value}
        onChange={(event) => {
          onCommit(event.target.value)
          flash()
        }}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

export function SaveToggleField({
  checked,
  description,
  label,
  onChange,
}: {
  checked: boolean
  description: string
  label: string
  onChange: (value: boolean) => void
}) {
  const { state, flash } = useSaveFlash()
  return (
    <label className="field toggle-field">
      <span className="toggle-label">
        <input
          checked={checked}
          onChange={(event) => {
            onChange(event.target.checked)
            flash()
          }}
          type="checkbox"
        />
        <strong>{label}</strong>
        <SaveBadge state={state} />
      </span>
      <small className="field-helper">{description}</small>
    </label>
  )
}
