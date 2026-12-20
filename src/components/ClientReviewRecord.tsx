import { useEffect, useId, useRef, useState } from 'react'
import { getClientScopeReview, saveClientScopeReview } from '../lib/api'
import { CLIENT_SCOPE_REVIEW_ANCHOR } from '../lib/clientSections'
import { ApiError, type ClientScopeReview, type ClientScopeReviewAction } from '../lib/types'
import './ClientReviewRecord.css'

const noteLimit = 2000
type ActionKind = ClientScopeReviewAction['kind']
type Notice = { kind: ActionKind; message: string; inDialog: boolean }
type StartDraft = { value: string; previousStart: string | null }

function dateLabel(value: string) {
  const date = new Date(value.length === 10 ? value + 'T12:00:00Z' : value)
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleDateString('en-US', {
    dateStyle: 'medium',
    timeZone: 'America/New_York',
  })
}

export function ClientReviewRecord({ clientId, focusHeading = false, comparisonPending, onEditing }: { clientId: string; focusHeading?: boolean; comparisonPending?: boolean; onEditing?: (value: boolean) => void }) {
  const [review, setReview] = useState<ClientScopeReview | null>(null)
  const [loadError, setLoadError] = useState('')
  const [reload, setReload] = useState(0)
  const [startDraft, setStartDraft] = useState<StartDraft | null>(null)
  const [note, setNote] = useState('')
  const [completionNote, setCompletionNote] = useState('')
  const [completionYear, setCompletionYear] = useState<number | null>(null)
  const [saving, setSaving] = useState<ActionKind | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [saved, setSaved] = useState('')
  const [stale, setStale] = useState(false)
  const actionPending = useRef(false)
  const attempts = useRef<Partial<Record<ActionKind, { signature: string; id: string }>>>({})
  const completion = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const noteLabelId = useId()
  const dialogId = useId()

  useEffect(() => {
    if (focusHeading) heading.current?.focus()
  }, [focusHeading])

  useEffect(() => {
    const controller = new AbortController()
    getClientScopeReview(clientId, controller.signal).then(
      (next) => {
        if (controller.signal.aborted) return
        setReview(next)
        setStale(false)
        setLoadError('')
      },
      () => {
        if (!controller.signal.aborted) setLoadError('Could not load the private scope review.')
      },
    )
    return () => controller.abort()
  }, [clientId, reload])

  async function save(action: ClientScopeReviewAction, inDialog = false) {
    if (actionPending.current || stale) return
    actionPending.current = true
    setSaving(action.kind)
    setNotice(null)
    setSaved('')
    const signature = JSON.stringify(action)
    const lastAttempt = attempts.current[action.kind]
    const id = lastAttempt?.signature === signature ? lastAttempt.id : crypto.randomUUID()
    attempts.current[action.kind] = { signature, id }

    try {
      const next = await saveClientScopeReview(clientId, { ...action, id })
      delete attempts.current[action.kind]
      setReview(next)
      if (action.kind === 'start') {
        setStartDraft(null)
        setSaved(next.serviceStart === action.serviceStart
          ? 'Service start saved.'
          : 'Your change was recorded. The service start has since changed.')
      } else if (action.kind === 'note') {
        setNote('')
        setSaved('Private review note saved.')
      } else {
        setCompletionNote('')
        completion.current?.close()
        heading.current?.focus()
        setSaved(`Annual review for ${action.year} completed.`)
      }
    } catch (error) {
      let message = error instanceof ApiError ? error.message : 'Could not save. Your changes are still here. Try again.'
      if (error instanceof ApiError && error.status === 409) {
        try {
          const next = await getClientScopeReview(clientId)
          setReview(next)
          if (action.kind === 'start') {
            setStartDraft({ value: action.serviceStart, previousStart: next.serviceStart })
          }
          message += ' The record has been refreshed. Your draft is still here.'
        } catch {
          setStale(true)
          setLoadError('Could not refresh the record. Reload it before saving again.')
        }
      }
      setNotice({ kind: action.kind, message, inDialog })
    } finally {
      actionPending.current = false
      setSaving(null)
    }
  }

  const reloadRecord = () => {
    setLoadError('')
    setReload((count) => count + 1)
  }
  const busy = saving !== null
  const disabled = busy || stale
  const start = startDraft?.value ?? review?.serviceStart ?? ''
  const startIsExplicit = review?.history.some((entry) => entry.kind === 'start')
  const dueYear = review?.dueYear ?? null
  const cycleChanged = completionYear !== dueYear
  const changedStart = startDraft !== null && start !== (review?.serviceStart ?? '')
  const completionBlocked = changedStart || comparisonPending || Boolean(note.trim())
  useEffect(() => {
    onEditing?.(Boolean(changedStart || note.trim() || (completionYear === dueYear && completionNote.trim())))
  }, [changedStart, note, completionNote, completionYear, dueYear, onEditing])

  function openCompletion(year: number) {
    if (completionYear !== year) setCompletionNote('')
    setCompletionYear(year)
    setNotice(null)
    completion.current?.showModal()
  }

  return (
    <section className="panel client-scope-panel client-review-record" aria-labelledby={CLIENT_SCOPE_REVIEW_ANCHOR}>
      <h3 id={CLIENT_SCOPE_REVIEW_ANCHOR} ref={heading} tabIndex={-1}>Private scope review</h3>
      <p className="muted-text">Owners only. Notes stay on this client record.</p>
      {!review && !loadError ? <p role="status">Loading review record…</p> : null}
      {loadError ? (
        <div>
          <p role="alert" className="auth-error">{loadError}</p>
          <button type="button" className="secondary-action" onClick={reloadRecord}>Reload review record</button>
        </div>
      ) : null}
      {review ? (
        <>
          <div className="client-review-section">
            <h4>Service start and annual review</h4>
            <p>{review.serviceStart ? (
              <>Service started <time dateTime={review.serviceStart}>{dateLabel(review.serviceStart)}</time>.{' '}
                <span className="muted-text">{startIsExplicit ? 'Set by an owner.' : 'From the signed engagement.'}</span>
              </>
            ) : review.suggestedStart ? (
              <>First recorded work or expense: <time dateTime={review.suggestedStart}>{dateLabel(review.suggestedStart)}</time>. Enter the engagement signing date below.</>
            ) : 'No service start date is on file. Set one to track annual reviews.'}</p>
            {startIsExplicit && review.recordedStart && review.recordedStart !== review.serviceStart ? (
              <p className="muted-text">First engagement signed{' '}
                <time dateTime={review.recordedStart}>{dateLabel(review.recordedStart)}</time>.
              </p>
            ) : null}
            <form className="client-review-form" onSubmit={(event) => {
              event.preventDefault()
              if (start) {
                void save({ kind: 'start', serviceStart: start,
                  previousStart: startDraft ? startDraft.previousStart : review.serviceStart })
              }
            }}>
              <label className="field">
                <span>Service start date</span>
                <input type="date" required className="input" value={start} disabled={busy}
                  onChange={(event) => {
                    const value = event.target.value
                    setStartDraft((draft) => ({
                      value, previousStart: draft ? draft.previousStart : review.serviceStart,
                    }))
                  }} />
              </label>
              <button type="submit" className="secondary-action" disabled={disabled || !start || (startIsExplicit && start === review.serviceStart)}>
                {saving === 'start' ? 'Saving…' : 'Save service start'}
              </button>
            </form>
            {notice?.kind === 'complete' && !notice.inDialog ? <p role="alert" className="auth-error">{notice.message}</p> : null}
            {notice?.kind === 'start' ? <p role="alert" className="auth-error">{notice.message}</p> : null}
            {dueYear !== null ? (
              <div className="client-review-form">
                <p>Annual review for {dueYear} is due.</p>
                {completionYear === dueYear && completionNote.trim() && <p>Review with a note has a draft. Reopen it to finish or clear your note.</p>}
                {completionBlocked && <p role="status">Before marking reviewed, {comparisonPending
                  ? 'save or cancel the comparison.' : changedStart
                    ? 'save the new service start date or restore the previous date.' : 'save or clear the private note.'}</p>}
                <button type="button" className="primary-action" disabled={disabled || completionBlocked || Boolean(completionYear === dueYear && completionNote.trim())} onClick={() => void save({ kind: 'complete', year: dueYear })}>
                  Reviewed
                </button>
                <button type="button" className="secondary-action" disabled={disabled || completionBlocked} onClick={() => openCompletion(dueYear)}>
                  Review with a note
                </button>
              </div>
            ) : review.serviceStart ? <p>No annual review is due.</p> : null}
          </div>
          <form className="client-review-section" onSubmit={(event) => {
            event.preventDefault()
            if (note.trim()) void save({ kind: 'note', note: note.trim() })
          }}>
            <label className="field">
              <span id={noteLabelId}>Private review note</span>
              <textarea className="input" rows={3} maxLength={noteLimit} value={note} disabled={busy}
                aria-labelledby={noteLabelId}
                onChange={(event) => setNote(event.target.value)} />
            </label>
            {notice?.kind === 'note' ? <p role="alert" className="auth-error">{notice.message}</p> : null}
            <button type="submit" className="secondary-action" disabled={disabled || !note.trim()}>
              {saving === 'note' ? 'Saving…' : 'Save private note'}
            </button>
          </form>
          <div className="client-review-section">
            <h4>Review history</h4>
            {review.history.length ? (
              <ul className="client-review-history">
                {review.history.map((entry) => (
                  <li key={entry.id}>
                    <strong>{entry.kind === 'complete' ? `Annual review for ${entry.year} completed`
                      : entry.kind === 'start' && entry.serviceStart ? `Service start set to ${dateLabel(entry.serviceStart)}`
                        : 'Review note'}</strong>
                    <time className="muted-text" dateTime={entry.createdAt}>{dateLabel(entry.createdAt)}</time>
                    {entry.note ? <p>{entry.note}</p> : null}
                  </li>
                ))}
              </ul>
            ) : <p className="muted-text">No review history yet.</p>}
          </div>
          <dialog ref={completion} aria-labelledby={dialogId} className="panel client-review-dialog"
            onCancel={(event) => { if (busy) event.preventDefault() }}>
            <form className="client-review-section" onSubmit={(event) => {
              event.preventDefault()
              if (completionYear !== null && !cycleChanged) {
                const text = completionNote.trim()
                void save({ kind: 'complete', year: completionYear, ...(text ? { note: text } : {}) }, true)
              }
            }}>
              <h4 id={dialogId}>Complete annual review for {completionYear}?</h4>
              <p>This records the completion date. You can add a private note about the review.</p>
              <label className="field">
                <span id={`${dialogId}-note-label`}>Completion note (optional)</span>
                <textarea className="input" rows={3} maxLength={noteLimit} value={completionNote} disabled={busy}
                  aria-labelledby={`${dialogId}-note-label`}
                  onChange={(event) => setCompletionNote(event.target.value)} />
              </label>
              {notice?.kind === 'complete' && notice.inDialog ? <p role="alert" className="auth-error">{notice.message}</p> : null}
              {cycleChanged ? <p role="status">This review is no longer due. Close this dialog to see the updated record.</p> : null}
              {stale && loadError ? (
                <button type="button" className="secondary-action" onClick={reloadRecord}>Reload review record</button>
              ) : null}
              <div className="client-review-form">
                <button type="button" className="secondary-action" disabled={busy} onClick={() => completion.current?.close()}>Cancel</button>
                <button type="submit" className="primary-action" disabled={disabled || cycleChanged}>
                  {saving === 'complete' ? 'Saving…' : 'Mark review complete'}
                </button>
              </div>
            </form>
          </dialog>
        </>
      ) : null}
      <p className="muted-text" role="status">{saved}</p>
    </section>
  )
}
