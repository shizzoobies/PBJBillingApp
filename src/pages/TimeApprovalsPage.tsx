import { Lock, LockOpen } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { useAppContext } from '../AppContext'
import { PayrollReviewSection } from '../components/PayrollReviewSection'
import { firmToday } from '../../lib/firm-time.js'
import { isPayrollTestEmployee, payrollReviewLink } from '../../lib/payroll-review-notices.js'
import { weeksToReview } from '../lib/payrollReviewQueue'
import type { Employee, PayrollWeekLock, TimeEntry, WeeklySubmission } from '../lib/types'
import { instantDayText } from '../../lib/payroll-week-approvals.js'
import { oldApprovalText } from '../lib/payrollReviewText'
import { APPROVAL_SECTION_ANCHORS, activeApprovalTab } from '../lib/approvalSections'
import {
  employeeName,
  formatHoursMinutes,
  getBillingPeriodLabel,
  getWeekLabel,
  weekRangeOf,
} from '../lib/utils'

/**
 * The tabs after Payroll review (payroll approvals ship 3). The Approval queue
 * is gone: entries are approved by approving the week on Payroll review. Weekly
 * submissions is a read-only record, and Timesheet locks (the month lock) is
 * unchanged.
 */
const APPROVAL_TABS: Array<{ key: 'weekly' | 'locks'; label: string }> = [
  { key: 'weekly', label: 'Weekly submissions' },
  { key: 'locks', label: 'Timesheet locks' },
]



/**
 * PAYROLL REVIEW, the FIRST tab (featreq-20b13da0): where weeks are reviewed,
 * approved (and locked), reopened and marked paid. The page OPENS on it. Owner
 * only, never while previewing someone else.
 */

function previousPeriod(period: string): string {
  const [year, month] = period.split('-').map(Number)
  const date = new Date(year, month - 2, 1)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

/* `taskTitleFor` now lives in src/lib/utils.ts — the hours panel beside an
   invoice reads the same rule, and the approver and the owner must not see one
   entry's task named two ways. */

export function TimeApprovalsPage() {
  const { data, sessionUser, ownerMode, previewMode, applyPayrollEntryChange, lockTimesheet, unlockTimesheet } =
    useAppContext()

  // Month-end's period lives HERE, not inside MonthEndSection, so its tab count
  // describes the month actually shown in its table. A count that disagreed
  // with the list under it would just be noise (the same trap the Checklists
  // tabs fell into).
  const [lockPeriod, setLockPeriod] = useState(() =>
    previousPeriod(firmToday().slice(0, 7)),
  )

  // ---- Which section is open ---------------------------------------------
  // DERIVED from the URL, not stored in state, so a deep link always wins.
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()

  const today = firmToday()
  const employees = useMemo(
    () => data.employees.filter((member) => !isPayrollTestEmployee(member.id)),
    [data.employees],
  )
  const inactiveEmployees = useMemo(
    () => (data.inactiveEmployees ?? []).filter((member) => !isPayrollTestEmployee(member.id)),
    [data.inactiveEmployees],
  )
  const submissions = useMemo(
    () => (data.weeklySubmissions ?? []).filter((submission) => !isPayrollTestEmployee(submission.userId)),
    [data.weeklySubmissions],
  )
  const reviewWeeks = useMemo(() => weeksToReview({
    employees: [...employees, ...inactiveEmployees],
    entries: data.timeEntries,
    submissions,
    locks: data.payrollWeekLocks ?? [],
    today,
  }), [employees, inactiveEmployees, data.timeEntries, submissions, data.payrollWeekLocks, today])

  const unlockedPeople = lockPeriod < today.slice(0, 7)
    ? employees.filter((employee) =>
        !(data.timesheetLocks ?? []).some(
          (lock) => lock.userId === employee.id && lock.period === lockPeriod,
        ),
      ).length
    : 0

  const activeTab = activeApprovalTab(searchParams.get('section'), location.hash)

  // Always WRITE the param, even for the first tab, so a link that arrives later
  // never moves the owner off the tab they just picked.
  const setSection = (next: 'payroll' | 'weekly' | 'locks') => {
    const params = new URLSearchParams(searchParams)
    params.set('section', next)
    setSearchParams(params, { replace: true })
  }

  if (!ownerMode) {
    return null
  }

  // Owner only, and never while previewing: a preview shows what the
  // previewed person sees, and pay data is not theirs.
  const showPayrollReview = !previewMode
  const payrollActive = showPayrollReview && activeTab === 'payroll'
  const activeSection = activeTab === 'payroll' ? 'weekly' : activeTab

  const requestedWeek = searchParams.get('week') ?? undefined
  const requestedPerson = searchParams.get('person') ?? undefined
  const requestedEntry = searchParams.get('entry') ?? undefined

  return (
    <section
      className={payrollActive ? 'content-grid is-payroll-review' : 'content-grid'}
      id="time-approvals"
    >
      <header className="productivity-header">
        <div>
          <h1>Time Approvals</h1>
          <p className="productivity-subtitle">
            Start with Weeks to review. Approve each person’s week on Payroll review, then mark the pay period paid once payroll is complete.
          </p>
        </div>

        {/* Payroll review / Weekly submissions / Timesheet locks. */}
        <div className="task-area-tabs" role="tablist" aria-label="Approval sections">
          {showPayrollReview ? (
            <button
              type="button"
              role="tab"
              aria-selected={payrollActive}
              className={payrollActive ? 'task-area-tab is-active' : 'task-area-tab'}
              onClick={() => setSection('payroll')}
            >
              Payroll review
              <span className="task-area-tab-count" aria-label={`${reviewWeeks.length} weeks to review`}>{reviewWeeks.length}</span>
            </button>
          ) : null}
          {APPROVAL_TABS.map((tab) => {
            const isActive = !payrollActive && tab.key === activeSection
            const count = tab.key === 'locks' ? unlockedPeople : 0
            const classes = ['task-area-tab', isActive ? 'is-active' : '', tab.key === 'locks' && count === 0 ? 'is-empty' : '']
              .filter(Boolean)
              .join(' ')
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={classes}
                onClick={() => setSection(tab.key)}
              >
                {tab.label}
                {tab.key === 'weekly' ? null : <span className="task-area-tab-count">{count}</span>}
              </button>
            )
          })}
        </div>
      </header>

      {payrollActive ? (
        <>
          <section className="panel payroll-review-inbox no-print" aria-label="Weeks to review">
            <h2>Weeks to review</h2>
            {reviewWeeks.length === 0 ? (
              <p>No completed weeks are waiting for review.</p>
            ) : (
              <ul>
                {reviewWeeks.map(({ employee, weekStart, pendingEntries, submitted, reopened }) => {
                  const reasons = [
                    reopened ? 'Reopened' : '',
                    submitted ? 'Timesheet submitted' : '',
                    pendingEntries > 0
                      ? `${pendingEntries} pending ${pendingEntries === 1 ? 'entry' : 'entries'}`
                      : '',
                  ].filter(Boolean)
                  return (
                    <li key={employee.id + '/' + weekStart}>
                      <Link to={payrollReviewLink(weekStart, employee.id)}>
                        <strong>{employee.name}</strong> <span>{getWeekLabel(weekStart)}</span>
                      </Link>
                      <small>{reasons.join(' · ')}</small>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
          <PayrollReviewSection
            key={location.key}
            employees={employees}
            inactiveEmployees={inactiveEmployees}
            clients={data.clients}
            checklists={data.checklists}
            entries={data.timeEntries}
            submissions={submissions}
            onEntryChange={applyPayrollEntryChange}
            ownerId={sessionUser?.id ?? ''}
            initialWeek={requestedWeek}
            initialPerson={requestedPerson}
            initialEntry={requestedEntry}
            ownerName={employees.find((member) => member.id === sessionUser?.id)?.name ?? sessionUser?.name ?? ''}
          />
        </>
      ) : null}

      {!payrollActive && activeSection === 'weekly' ? (
        <WeeklySubmissionsRecord
          submissions={submissions}
          employees={[...employees, ...inactiveEmployees]}
          entries={data.timeEntries}
          payrollLocks={data.payrollWeekLocks ?? []}
          onOpenPayrollReview={() => setSection('payroll')}
        />
      ) : null}

      {!payrollActive && activeSection === 'locks' ? (
        <MonthEndSection
          employees={employees}
          entries={data.timeEntries}
          locks={data.timesheetLocks ?? []}
          period={lockPeriod}
          onPeriodChange={setLockPeriod}
          onLock={lockTimesheet}
          onUnlock={unlockTimesheet}
        />
      ) : null}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Weekly submissions: a record (payroll approvals ship 3)
// ---------------------------------------------------------------------------

/**
 * Who submitted which week, and when. Read only: weeks are approved, sent back
 * and reopened on the Payroll review tab now (an old approve, send back or
 * reopen answers "Weeks are approved on the Payroll review tab now."). Staff
 * still SUBMIT their week exactly as before.
 */
function WeeklySubmissionsRecord({
  submissions,
  employees,
  entries,
  payrollLocks,
  onOpenPayrollReview,
}: {
  submissions: WeeklySubmission[]
  employees: Employee[]
  entries: TimeEntry[]
  payrollLocks: PayrollWeekLock[]
  onOpenPayrollReview: () => void
}) {
  const rows = useMemo(
    () =>
      submissions
        .slice()
        .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
        .slice(0, 60),
    [submissions],
  )
  const statusOf = (submission: WeeklySubmission) => {
    const lock = payrollLocks.find((item) => item.userId === submission.userId && item.weekStart === submission.weekStart)
    if (lock?.status === 'reopened') {
      const day = instantDayText(lock.reopenedAt ?? undefined)
      return `reopened${day ? ` ${day}` : ''}, waiting to be approved again`
    }
    if (lock) return lock.status === 'paid' ? 'paid' : 'approved for payroll'
    if (submission.status === 'pending') return 'waiting on Payroll review'
    if (submission.status === 'rejected') return 'sent back to be fixed and resubmitted'
    return oldApprovalText()
  }
  return (
    <section className="panel" id={APPROVAL_SECTION_ANCHORS.weekly} aria-label="Weekly submissions">
      <div className="section-heading">
        <div>
          <h2 style={{ margin: 0 }}>Weekly submissions</h2>
          <p className="productivity-subtitle" style={{ margin: '4px 0 0 0' }}>
            A record of who submitted which week. Weeks are approved and reopened on Payroll review; to send something back, send back the entry there. To move an entry to another person, edit it on the Time page (reopen the week first if it is approved). In an approved week, Billable and Ad hoc can still be changed in the invoice's Hours this period panel.
          </p>
        </div>
        <button type="button" className="secondary-action" onClick={onOpenPayrollReview}>
          Open Payroll review
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="checklist-empty-hint">No weeks submitted yet.</p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}>
          {rows.map((submission) => {
            const { start, end } = weekRangeOf(submission.weekStart)
            const minutes = entries
              .filter((entry) => entry.employeeId === submission.userId && entry.date >= start && entry.date <= end)
              .reduce((sum, entry) => sum + entry.minutes, 0)
            return (
              <li key={submission.id} style={{ padding: '10px 12px', borderTop: '1px solid var(--border-subtle, #eee)' }}>
                <strong>{employeeName(employees, submission.userId)}</strong>
                <span className="checklist-meta-line">
                  {getWeekLabel(submission.weekStart)} · {formatHoursMinutes(minutes)} logged · submitted{' '}
                  {new Date(submission.submittedAt).toLocaleString()} · {statusOf(submission)} ·{' '}
                  <Link to={payrollReviewLink(submission.weekStart, submission.userId)}>Open this week on Payroll review</Link>
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Month-end lock section
// ---------------------------------------------------------------------------

function MonthEndSection({
  employees,
  entries,
  locks,
  period,
  onPeriodChange,
  onLock,
  onUnlock,
}: {
  employees: Employee[]
  entries: TimeEntry[]
  locks: { userId: string; period: string; lockedBy: string; lockedAt: string }[]
  /** Owned by the page so the "Timesheet locks" tab count matches this table. */
  period: string
  onPeriodChange: (period: string) => void
  onLock: (userId: string, period: string) => Promise<void>
  onUnlock: (userId: string, period: string) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)

  const rows = useMemo(() => {
    return employees.map((employee) => {
      const periodEntries = entries.filter(
        (entry) => entry.employeeId === employee.id && entry.date.slice(0, 7) === period,
      )
      const minutes = periodEntries.reduce((sum, entry) => sum + entry.minutes, 0)
      const pendingCount = periodEntries.filter(
        (entry) => entry.approvalStatus === 'pending',
      ).length
      const lock = locks.find(
        (item) => item.userId === employee.id && item.period === period,
      )
      return { employee, minutes, pendingCount, lock }
    })
  }, [employees, entries, locks, period])

  const unlockedRows = rows.filter((row) => !row.lock)
  // Month-end sign-off is only for a month that has ALREADY ENDED. Locking the
  // current (in-progress) or a future month would block everyone from tracking
  // time in it — so locking is disabled for those (unlocking always works).
  const currentMonth = firmToday().slice(0, 7)
  const canLockPeriod = period < currentMonth

  return (
    <section className="panel report-section" id={APPROVAL_SECTION_ANCHORS.locks}>
      <div className="section-heading">
        <div>
          <p className="section-kicker">Month-end</p>
          <h2>Timesheet locks</h2>
        </div>
        <div className="page-actions">
          <label className="productivity-control">
            <span>Month</span>
            <input
              type="month"
              value={period}
              onChange={(event) => onPeriodChange(event.target.value)}
            />
          </label>
          {unlockedRows.length > 0 && canLockPeriod ? (
            <button
              type="button"
              className="ghost-action"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  for (const row of unlockedRows) {
                    await onLock(row.employee.id, period)
                  }
                } finally {
                  setBusy(false)
                }
              }}
            >
              <Lock size={14} />
              Lock all
            </button>
          ) : null}
        </div>
      </div>
      <p className="report-caption">
        {canLockPeriod ? (
          <>
            Locking {getBillingPeriodLabel(period)} signs off that month — pending entries are
            auto-approved and the employee can no longer change them.
          </>
        ) : (
          <>
            {getBillingPeriodLabel(period)} hasn’t ended yet, so it can’t be locked — locking a
            current or future month would stop everyone from tracking time in it. You can still
            unlock any month here.
          </>
        )}
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Employee</th>
              <th>Total hours</th>
              <th>Pending</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <MonthEndRow
                key={row.employee.id}
                employeeName={row.employee.name}
                minutes={row.minutes}
                pendingCount={row.pendingCount}
                lock={row.lock}
                canLock={canLockPeriod}
                onLock={() => onLock(row.employee.id, period)}
                onUnlock={() => onUnlock(row.employee.id, period)}
              />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function MonthEndRow({
  employeeName,
  minutes,
  pendingCount,
  lock,
  canLock,
  onLock,
  onUnlock,
}: {
  employeeName: string
  minutes: number
  pendingCount: number
  lock: { lockedBy: string; lockedAt: string } | undefined
  /** Whether this month may be locked yet (false for the current/future month). */
  canLock: boolean
  onLock: () => Promise<void>
  onUnlock: () => Promise<void>
}) {
  const [busy, setBusy] = useState(false)

  return (
    <tr>
      <td>
        <strong>{employeeName}</strong>
      </td>
      <td>{formatHoursMinutes(minutes)}</td>
      <td>{pendingCount}</td>
      <td>
        {lock ? (
          <span className="time-status-pill time-status-approved">
            Locked {lock.lockedAt.slice(0, 10)}
          </span>
        ) : (
          <span className="time-status-pill time-status-pending">Open</span>
        )}
      </td>
      <td>
        {lock ? (
          <button
            type="button"
            className="ghost-action"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await onUnlock()
              } finally {
                setBusy(false)
              }
            }}
          >
            <LockOpen size={14} />
            Unlock
          </button>
        ) : canLock ? (
          <button
            type="button"
            className="ghost-action"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await onLock()
              } finally {
                setBusy(false)
              }
            }}
          >
            <Lock size={14} />
            Lock month
          </button>
        ) : (
          <span className="muted-text">—</span>
        )}
      </td>
    </tr>
  )
}
