import { useState } from 'react'
import {
  APPROVE_CONFIRM_LABEL,
  APPROVE_WEEK_LABEL,
  REOPEN_CONFIRM_LABEL,
  REOPEN_LABEL,
  REOPEN_NEEDS_REASON_TEXT,
  reopenHelpText,
  reopenReasonLabel,
} from '../lib/payrollReviewText'

/**
 * Approve week and what an approved week reads as, for ONE person's week
 * (payroll approvals ship 3, featreq-2f5e9874). The page builds the view from
 * the same rule the server runs (`approveWeekHolds`), so the button is held
 * for exactly the reasons the server would refuse for.
 */
export type WeekApprovalView = {
  state: 'open' | 'approved' | 'paid'
  /** False on a server that does not offer Approve week yet: no button is shown. */
  available: boolean
  /** What to do before the week can be approved, in words ('' when nothing holds it). */
  heldText: string
  /** The person's first name (for the Reopen box). */
  person: string
  /** "This week ends Saturday, Nov 28. You can approve it from Sunday, Nov 29." ('' when it has ended). */
  notEndedText: string
  /** The confirm sentence: exactly what Approve week will do. */
  confirmText: string
  /** "Approved and locked by Brittany, Nov 16, 4:12 PM · 38.42 hours", the paid line, or the reopened line. */
  line: string
  /** More plain lines (entries approved that are no longer here). */
  extraLines: string[]
  busy: boolean
  error: string
  onApprove: () => void
  onReopen: (reason: string) => void
}

export function ApproveWeekBar({ view, where }: { view: WeekApprovalView; where: 'top' | 'bottom' }) {
  const [confirming, setConfirming] = useState(false)
  const [reopening, setReopening] = useState(false)
  const [reason, setReason] = useState('')
  const [tried, setTried] = useState(false)
  const held = view.heldText !== ''
  const notEnded = view.notEndedText !== ''
  const submitReopen = () => {
    setTried(true)
    if (!reason.trim()) return
    view.onReopen(reason.trim())
  }
  return (
    <div className="payroll-review-approval" data-approval={view.state} data-where={where}>
      {view.line ? <p className="payroll-review-approval-line">{view.line}</p> : null}
      {view.extraLines.map((line) => (
        <p key={line} className="payroll-review-approval-line is-warning" role="status">
          {line}
        </p>
      ))}
      {view.state === 'approved' && view.available ? (
        <div className="no-print">
          {reopening ? (
            <div className="payroll-review-sheet-body" role="group" aria-label={REOPEN_LABEL}>
              <label>
                <span>{reopenReasonLabel(view.person)}</span>
                <textarea value={reason} rows={2} maxLength={1000} onChange={(event) => setReason(event.target.value)} />
              </label>
              {tried && !reason.trim() ? <p className="payroll-review-action-error">{REOPEN_NEEDS_REASON_TEXT}</p> : null}
              <div className="payroll-review-sheet-buttons">
                <button type="button" className="primary-action" disabled={view.busy} onClick={submitReopen}>
                  {REOPEN_CONFIRM_LABEL}
                </button>
                <button type="button" className="ghost-action" disabled={view.busy} onClick={() => setReopening(false)}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <>
              <button type="button" className="ghost-action" disabled={view.busy} onClick={() => setReopening(true)}>
                {REOPEN_LABEL}
              </button>
              <p className="muted-text">{reopenHelpText(view.person)}</p>
            </>
          )}
        </div>
      ) : null}
      {view.state === 'open' && view.available ? (
        <div className="no-print">
          <button
            type="button"
            className="primary-action"
            disabled={held || notEnded || view.busy}
            aria-disabled={held || notEnded || view.busy}
            onClick={() => setConfirming(true)}
          >
            {APPROVE_WEEK_LABEL}
          </button>
          {notEnded ? <p className="payroll-review-approval-held">{view.notEndedText}</p> : null}
          {held ? (
            <p className="payroll-review-approval-held" style={{ whiteSpace: 'pre-line' }}>
              {view.heldText}
            </p>
          ) : null}
          {confirming && !held && !notEnded ? (
            <div className="payroll-review-sheet-body" role="group" aria-label={APPROVE_WEEK_LABEL}>
              <p>{view.confirmText}</p>
              <div className="payroll-review-sheet-buttons">
                <button
                  type="button"
                  className="primary-action"
                  disabled={view.busy}
                  onClick={() => {
                    setConfirming(false)
                    view.onApprove()
                  }}
                >
                  {APPROVE_CONFIRM_LABEL}
                </button>
                <button type="button" className="ghost-action" disabled={view.busy} onClick={() => setConfirming(false)}>
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
      {view.error ? (
        <p className="payroll-review-action-error" role="alert" style={{ whiteSpace: 'pre-line' }}>
          {view.error}
        </p>
      ) : null}
    </div>
  )
}
