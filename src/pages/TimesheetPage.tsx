import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { lockedLabel } from '../../lib/payroll-week-lock.js'
import { useAppContext } from '../AppContext'
import { ListSearch } from '../components/ListSearch'
import { ReportPeriodControl } from '../components/ReportPeriodControl'
import { SubmitTimesheetModal } from '../components/SubmitTimesheetModal'
import {
  isInReportPeriod,
  isSingleWeek,
  presetRange,
  type ReportPeriod,
} from '../lib/reportPeriod'
// A timesheet row's duration is BILLED time (`entry.minutes`), never the length
// of its clock span — see `src/lib/timesheetDays.ts` for why those differ.
import { timesheetDays } from '../lib/timesheetDays'
import { buildTimesheetSubmitPlan, submitTimesheetButtonState } from '../lib/timesheetSubmitPlan'
import type { TimeEntry, WeeklySubmission } from '../lib/types'
import {
  clientName,
  employeeName,
  formatHoursMinutes,
  getWeekLabel,
  localDateOnly,
  shiftWeek,
  weekRangeOf,
} from '../lib/utils'

const TIME_FMT = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: '2-digit',
})

function formatClock(iso?: string) {
  if (!iso) return '—'
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '—' : TIME_FMT.format(date)
}

function formatDayLabel(date: string) {
  const parsed = new Date(`${date}T12:00:00`)
  if (Number.isNaN(parsed.getTime())) return date
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(parsed)
  return `${weekday} ${parsed.getMonth() + 1}/${parsed.getDate()}`
}

/** A custom one-week (Sun–Sat) report period anchored on `weekStartIso`. */
function weekReportPeriod(weekStartIso: string): ReportPeriod {
  const { start, end } = weekRangeOf(weekStartIso)
  return { preset: 'custom', from: start, to: end }
}

export function TimesheetPage() {
  const { data, role, visibleEntries, activeEmployeeId, reportPeriod, setReportPeriod, previewMode } =
    useAppContext()
  const employees = data.employees
  const clients = data.clients
  const checklists = data.checklists

  const [selectedEmployeeId, setSelectedEmployeeId] = useState(activeEmployeeId)
  const [selectedClientId, setSelectedClientId] = useState('')
  const [clientQuery, setClientQuery] = useState('')

  // Owners pick whose timesheet to view; everyone else sees their own.
  const viewedEmployeeId = role === 'owner' ? selectedEmployeeId : activeEmployeeId

  const today = localDateOnly()
  // Single-week mode keeps the full weekly submit/lock workflow; a wider range
  // is a read-only multi-week view.
  const singleWeek = isSingleWeek(reportPeriod, today)
  // The Sun–Sat week the weekly workflow operates on (derived from the range).
  const weekStart = reportPeriod.from
  const nextSubmitTarget = !singleWeek && role !== 'owner' && !previewMode
    ? buildTimesheetSubmitPlan({
      employeeId: activeEmployeeId,
      entries: data.timeEntries ?? [],
      submissions: data.weeklySubmissions ?? [],
      locks: data.timesheetLocks,
      payrollWeeks: data.payrollWeekLocks,
    }).target
    : null

  const employeeEntries = useMemo(
    () => visibleEntries.filter((entry) => entry.employeeId === viewedEmployeeId),
    [visibleEntries, viewedEmployeeId],
  )
  // Keep historical clients available when the report period changes.
  const clientOptions = useMemo(() => {
    const clientIds = new Set(
      employeeEntries.filter((entry) => !entry.isAdministrative).map((entry) => entry.clientId),
    )
    return clients
      .filter((client) => clientIds.has(client.id))
      .sort((left, right) => left.name.localeCompare(right.name))
  }, [clients, employeeEntries])
  const selectedClient = clientOptions.find((client) => client.id === selectedClientId)
  const query = clientQuery.trim().toLowerCase()
  const matchingClients = clientOptions.filter((client) => client.name.toLowerCase().includes(query))

  const periodEntries = useMemo(
    () => employeeEntries.filter((entry) => isInReportPeriod(entry.date, reportPeriod)),
    [employeeEntries, reportPeriod],
  )
  const days = useMemo(
    () => timesheetDays(selectedClient
      ? periodEntries.filter((entry) => !entry.isAdministrative && entry.clientId === selectedClient.id)
      : periodEntries),
    [periodEntries, selectedClient],
  )

  const rangeTotal = days.reduce((sum, day) => sum + day.total, 0)
  const weekMinutes = selectedClient
    ? periodEntries.reduce((sum, entry) => sum + entry.minutes, 0)
    : rangeTotal

  const taskTitle = (entry: TimeEntry) => {
    if (entry.isAdministrative) return 'Administrative'
    if (!entry.taskId) return null
    return checklists.find((checklist) => checklist.id === entry.taskId)?.title ?? null
  }

  return (
    <section className="content-grid" id="timesheet">
      <header className="page-header time-page-header">
        <div>
          <p className="section-kicker">Time tracking</p>
          <h1>Timesheet</h1>
          <p className="productivity-subtitle">
            What {role === 'owner' ? 'each person' : 'you'} worked on, day by day.
          </p>
        </div>
      </header>

      <section className="panel">
        <div className="timesheet-toolbar">
          <div className="timesheet-toolbar-left">
            <ReportPeriodControl value={reportPeriod} onChange={setReportPeriod} />
            {singleWeek ? (
              <div className="timesheet-weeknav">
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Previous week"
                  onClick={() => setReportPeriod(weekReportPeriod(shiftWeek(weekStart, -1)))}
                >
                  <ChevronLeft size={16} />
                </button>
                <span className="timesheet-weeklabel">{getWeekLabel(weekStart)}</span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Next week"
                  onClick={() => setReportPeriod(weekReportPeriod(shiftWeek(weekStart, 1)))}
                >
                  <ChevronRight size={16} />
                </button>
                <button
                  type="button"
                  className="ghost-action"
                  onClick={() => {
                    const { from, to } = presetRange('week', today)
                    setReportPeriod({ preset: 'week', from, to })
                  }}
                >
                  This week
                </button>
              </div>
            ) : null}
          </div>

          <div className="timesheet-toolbar-right">
            {role === 'owner' ? (
              <label className="field timesheet-employee">
                <span>Team member</span>
                <select
                  className="input"
                  value={selectedEmployeeId}
                  onChange={(event) => {
                    setSelectedEmployeeId(event.target.value)
                    setSelectedClientId('')
                    setClientQuery('')
                  }}
                >
                  {employees.map((employee) => (
                    <option key={employee.id} value={employee.id}>
                      {employee.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {clientOptions.length > 0 ? (
              <div className="timesheet-client-filter">
                <ListSearch
                  value={clientQuery}
                  onChange={setClientQuery}
                  placeholder="Search clients"
                  resultCount={matchingClients.length}
                  total={clientOptions.length}
                />
                <label className="field timesheet-client-select">
                  <span>Client</span>
                  <select
                    className="input"
                    value={selectedClient?.id ?? ''}
                    onChange={(event) => {
                      setSelectedClientId(event.target.value)
                      setClientQuery('')
                    }}
                  >
                    <option value="">All clients</option>
                    {selectedClient && !matchingClients.includes(selectedClient) ? (
                      <option value={selectedClient.id}>{selectedClient.name}</option>
                    ) : null}
                    {matchingClients.map((client) => (
                      <option key={client.id} value={client.id}>
                        {client.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            ) : null}
            <div className="timesheet-weektotal" role="status">
              <span>{selectedClient ? 'Client total' : singleWeek ? 'Week total' : 'Total'}</span>
              <strong>{formatHoursMinutes(rangeTotal)}</strong>
            </div>
          </div>
        </div>

        {singleWeek ? (
          <WeeklyTimesheetControls
            weekStart={weekStart}
            viewedEmployeeId={viewedEmployeeId}
            weekMinutes={weekMinutes}
            clientFiltered={Boolean(selectedClient)}
          />
        ) : (
          <p className="timesheet-multiweek-hint">
            Showing a multi-week range (read-only). Select a single week to submit or lock a timesheet.
            {nextSubmitTarget ? (
              <>
                {' '}
                <button
                  className="link-action"
                  type="button"
                  onClick={() => setReportPeriod(weekReportPeriod(nextSubmitTarget.weekStart))}
                >
                  Open week to submit ({getWeekLabel(nextSubmitTarget.weekStart)})
                </button>
              </>
            ) : (
              <> {' '}
                <button
                  className="link-action"
                  type="button"
                  onClick={() => setReportPeriod({ preset: 'week', ...presetRange('week', today) })}
                >
                  Open this week
                </button>
              </>
            )}
          </p>
        )}

        {days.length === 0 ? (
          <p className="empty-state">
            No time logged for {employeeName(employees, viewedEmployeeId)}
            {selectedClient ? ` on ${selectedClient.name}` : ''} in this period.
          </p>
        ) : (
          <div className="timesheet-days">
            {days.map((day) => (
              <div className="timesheet-day" key={day.date}>
                <div className="timesheet-day-head">
                  <strong>{formatDayLabel(day.date)}</strong>
                  <span className="timesheet-day-total">{formatHoursMinutes(day.total)}</span>
                </div>
                <div className="timesheet-rows">
                  {day.segments.map((segment, index) => {
                    const title = taskTitle(segment.entry)
                    const client = segment.entry.isAdministrative
                      ? 'Administrative'
                      : clientName(clients, segment.entry.clientId)
                    return (
                      <div className="timesheet-row" key={`${segment.entry.id}-${index}`}>
                        <div className="timesheet-row-what">
                          <span className="timesheet-client">{client}</span>
                          {title && title !== client ? (
                            <span className="timesheet-task">{title}</span>
                          ) : null}
                          {segment.entry.description ? (
                            <span className="timesheet-desc">{segment.entry.description}</span>
                          ) : null}
                        </div>
                        <span className="timesheet-clock">
                          <span className="timesheet-time">{formatClock(segment.startAt)}</span>
                          <span className="timesheet-arrow">→</span>
                          <span className="timesheet-time">{formatClock(segment.endAt)}</span>
                        </span>
                        <span className="timesheet-dur">{formatHoursMinutes(segment.minutes)}</span>
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </section>
  )
}

/**
 * The weekly submit / lock / submission-status controls for a single Sun–Sat
 * week, derived from the report period's `weekStart`. Shown only in single-week
 * mode so the weekly workflow stays intact (a bookkeeper submits their week for
 * owner review; the owner locks it). Owners don't submit — they review — so the
 * submit button is shown only to staff for their own week.
 *
 * The button submits through the guided flow (`SubmitTimesheetModal`), not the
 * week on screen: oldest outstanding past week first, current week only after
 * an explicit "yes, I'm finished." The status pills below still describe the
 * VIEWED week.
 */
function WeeklyTimesheetControls({
  weekStart,
  viewedEmployeeId,
  weekMinutes,
  clientFiltered,
}: {
  weekStart: string
  viewedEmployeeId: string
  weekMinutes: number
  clientFiltered: boolean
}) {
  const { data, role, activeEmployeeId, previewMode, submitWeeklyTimesheet } = useAppContext()
  const employees = data.employees
  // Memoized, not just defaulted: a fresh `[]` on every render would re-run the
  // submit-button memo below on every render too.
  const submissions: WeeklySubmission[] = useMemo(
    () => data.weeklySubmissions ?? [],
    [data.weeklySubmissions],
  )
  const locks = useMemo(() => data.timesheetLocks ?? [], [data.timesheetLocks])

  const [flowOpen, setFlowOpen] = useState(false)

  // The submitting/owned timesheet is the viewed employee's; a staff member can
  // only submit their OWN week.
  const isOwnWeek = viewedEmployeeId === activeEmployeeId
  const submission = submissions.find(
    (entry) => entry.userId === viewedEmployeeId && entry.weekStart === weekStart,
  )
  const monthLocked = locks.some(
    (lock) => lock.userId === viewedEmployeeId && lock.period === weekStart.slice(0, 7),
  )
  // A week an owner approved for payroll (or marked paid) is locked: its time cannot be changed.
  const payrollLock = (data.payrollWeekLocks ?? []).find(
    (lock) => lock.userId === viewedEmployeeId && lock.weekStart === weekStart,
  )

  const reviewer =
    submission?.reviewedBy && submission.status !== 'pending'
      ? employees.find((employee) => employee.id === submission.reviewedBy)?.name
      : null

  // Individual entries can be sent back while the WEEK stays "pending", so the
  // week status alone never reveals that something needs redoing.
  const { start: weekFrom, end: weekTo } = weekRangeOf(weekStart)
  const sentBack = (data.timeEntries ?? []).filter(
    (entry) =>
      entry.employeeId === viewedEmployeeId &&
      entry.date >= weekFrom &&
      entry.date <= weekTo &&
      entry.approvalStatus === 'rejected',
  ).length

  // Gray the button out when this click has nothing to send — an already
  // submitted or approved week used to leave it bright and clickable.
  const approverFirst = payrollLock?.approvedByName?.split(' ')[0] || 'the owner who approved it'
  const submitButton = useMemo(
    () =>
      submitTimesheetButtonState({
        employeeId: activeEmployeeId,
        entries: data.timeEntries ?? [],
        submissions,
        locks,
        payrollWeeks: data.payrollWeekLocks,
        viewedWeekStart: weekStart,
        previewMode,
      }),
    [activeEmployeeId, data.timeEntries, submissions, locks, data.payrollWeekLocks, weekStart, previewMode],
  )

  return (
    <div className="timesheet-week-controls">
      <div className="timesheet-week-status">
        <span className="status-pill">
          {formatHoursMinutes(weekMinutes)} logged{clientFiltered ? ' across the full week' : ''}
        </span>
        {submission?.status === 'pending' ? (
          <span className="status-pill">Pending review</span>
        ) : null}
        {submission?.status === 'approved' ? (
          <span className="status-pill">Approved{reviewer ? ` by ${reviewer}` : ''}</span>
        ) : null}
        {submission?.status === 'rejected' ? (
          <span className="status-pill">Rejected{reviewer ? ` by ${reviewer}` : ''}</span>
        ) : null}
        {sentBack > 0 ? (
          <span
            className="status-pill status-pill--sent-back"
            title="Some entries in this week were sent back — edit and resubmit them on the Time page."
          >
            {sentBack} sent back
          </span>
        ) : null}
        {monthLocked ? <span className="status-pill">Month locked</span> : null}
        {payrollLock ? (
          <span
            className="status-pill"
            data-payroll-lock={payrollLock.status}
            title={
              payrollLock.status === 'reopened'
                ? 'This week was reopened, so its time can be changed again. It will be approved again when it is right.'
                : payrollLock.status === 'paid'
                  ? `This week has been paid, so its time can't be changed. If something is wrong, tell ${approverFirst} so the time can go in a later week.`
                  : `This week was approved for payroll, so its time can't be changed. If something is wrong, tell ${approverFirst}; the week can be reopened.`
            }
          >
            {payrollLock.status === 'reopened'
              ? `Reopened${payrollLock.reopenedByName ? ` by ${payrollLock.reopenedByName.split(' ')[0]}` : ''}`
              : lockedLabel(payrollLock.status)}
          </span>
        ) : null}
      </div>

      {role !== 'owner' && isOwnWeek ? (
        <button
          type="button"
          className="primary-action"
          disabled={submitButton.disabled}
          onClick={() => setFlowOpen(true)}
          title={submitButton.title}
        >
          Submit timesheet
        </button>
      ) : null}

      {submission?.status === 'rejected' && submission.reviewNote ? (
        <p className="auth-error" style={{ margin: 0 }}>
          <strong>Rejection note:</strong> {submission.reviewNote}
        </p>
      ) : null}

      {flowOpen ? (
        <SubmitTimesheetModal
          employeeId={activeEmployeeId}
          entries={data.timeEntries ?? []}
          submissions={submissions}
          locks={locks}
          payrollWeeks={data.payrollWeekLocks}
          previewMode={previewMode}
          onSubmit={submitWeeklyTimesheet}
          onClose={() => setFlowOpen(false)}
        />
      ) : null}
    </div>
  )
}
