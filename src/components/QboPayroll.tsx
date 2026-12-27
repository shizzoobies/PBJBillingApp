import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchQboStatus, previewQboHours, sendQboHours } from '../lib/api'
import type { QboPreview, QboSendResult, QboStatus } from '../lib/types'
import { qboError } from '../lib/qboView'
import './QuickBooks.css'

const actionLabels = { create: 'New', update: 'Changed', delete: 'Remove previously sent time', unchanged: 'Already matches', held: 'Blocked' }
const hoursLabel = (minutes: number) => `${Math.floor(minutes / 60)}h ${minutes % 60}m`

/** Key by pay period so changing weeks cannot leave an earlier preview sendable. */
export function QboPayroll({ periodStart }: { periodStart: string }) {
  return <QboPeriod key={periodStart} periodStart={periodStart} />
}

function QboPeriod({ periodStart }: { periodStart: string }) {
  const [status, setStatus] = useState<QboStatus | null>(null)
  const [preview, setPreview] = useState<QboPreview | null>(null)
  const [outcome, setOutcome] = useState<QboSendResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<'status' | 'preview' | 'send' | null>('status')
  const [reload, setReload] = useState(0)
  const lifecycle = useRef<AbortController | null>(null)
  const pending = useRef(false)
  const id = useId()

  useEffect(() => {
    const controller = new AbortController()
    lifecycle.current = controller
    fetchQboStatus(controller.signal).then(next => {
      if (!controller.signal.aborted) { setStatus(next); setError('') }
    }).catch(err => {
      if (!controller.signal.aborted) setError(qboError(err, 'Could not check QuickBooks. Try again.'))
    }).finally(() => { if (!controller.signal.aborted) setBusy(null) })
    return () => controller.abort()
  }, [reload])

  async function loadPreview() {
    if (pending.current || busy) return
    pending.current = true
    setBusy('preview')
    setError('')
    setPreview(null)
    setOutcome(null)
    const signal = lifecycle.current?.signal
    try {
      const next = await previewQboHours(periodStart, signal)
      if (!signal?.aborted) {
        if (next.periodStart !== periodStart) throw new Error('The preview returned another pay period.')
        setPreview(next)
      }
    } catch (err) {
      if (!signal?.aborted) setError(qboError(err, 'Could not preview this pay period. Try again.'))
    } finally {
      if (!signal?.aborted) { pending.current = false; setBusy(null) }
    }
  }

  async function send() {
    if (pending.current || busy || !preview?.ready || !preview.previewToken) return
    pending.current = true
    setBusy('send')
    setError('')
    const signal = lifecycle.current?.signal
    const token = preview.previewToken
    setPreview({ ...preview, previewToken: null })
    try {
      const result = await sendQboHours(periodStart, token, signal)
      if (!signal?.aborted) setOutcome(result)
    } catch (err) {
      if (!signal?.aborted) setError(`${qboError(err, 'The send could not be confirmed.')} Preview again to check what reached QuickBooks before sending any remaining changes.`)
    } finally {
      if (!signal?.aborted) { pending.current = false; setBusy(null) }
    }
  }

  if ((!status && !error) || status?.configured === false) return null
  const canSend = status?.environment === 'sandbox'
  const connected = status?.connected && !status.reconnectRequired
  const people = new Map<string, { name: string; minutes: number; appHours: number }>()
  for (const row of preview?.rows ?? []) {
    const person = people.get(row.employeeId) ?? { name: row.name, minutes: 0, appHours: 0 }
    person.minutes += row.minutes
    person.appHours += row.appHours
    people.set(row.employeeId, person)
  }

  return <section className="qbo-panel qbo-payroll no-print" aria-labelledby={`${id}-heading`}>
    <h3 id={`${id}-heading`}>QuickBooks hours for this pay period</h3>
    {status && <p>{status.environment === 'sandbox' ? 'Sandbox' : 'Production'} company: {status.companyName || 'Not connected'}</p>}
    {!canSend && status && <p><strong>Preview only.</strong> Sending is off. Keep entering time in QuickBooks as usual.</p>}
    <p>This uses the full two-week pay period for all eligible hourly employees, regardless of the Person filter above. The preview groups client hours by QuickBooks customer. Administrative hours have no customer.</p>
    {error && <p role="alert">{error}</p>}
    {!status && <button className="ghost-action" disabled={Boolean(busy)} onClick={() => { setBusy('status'); setReload(value => value + 1) }}>Retry QuickBooks status</button>}
    {status && !connected && <p>Connect or reconnect QuickBooks and link hourly employees in <Link to="/settings#quickbooks">Settings</Link>.</p>}
    {connected && <button className="ghost-action" disabled={Boolean(busy)} onClick={() => void loadPreview()}>{busy === 'preview' ? 'Loading QuickBooks preview...' : 'Preview QuickBooks hours'}</button>}
    {preview && <>
      <h4>{preview.periodStart} through {preview.periodEnd}</h4>
      <p>Daily totals are rounded to whole minutes. Check each employee’s client hours, internal hours and total. Review blocked rows with the issues listed below.</p>
      {preview.issues.length > 0 && <div><h4>Skipped or needs attention</h4><ul>{preview.issues.map((issue, index) => <li key={`${issue.code}-${index}`}>{issue.clientName && <strong>{issue.clientName}: </strong>}{issue.message}</li>)}</ul><Link to="/settings#quickbooks">Review employee and customer links</Link></div>}
      {(preview.skipped ?? []).length > 0 && <div><h4>Not included</h4><ul>{preview.skipped.map(person => <li key={person.employeeId}><strong>{person.name}</strong>: {person.appHours.toFixed(4)} app hours. {person.reason}</li>)}</ul><p>Only explicitly linked hourly employees are included. Review any omissions against your payroll records.</p><Link to="/settings#quickbooks">Review employee links</Link></div>}
      {people.size > 0 && <ul aria-label="Employee totals">{[...people].map(([employeeId, person]) => <li key={employeeId}><strong>{person.name}</strong>: {person.appHours.toFixed(4)} app hours; {person.minutes} QuickBooks minutes ({hoursLabel(person.minutes)}). Rounding difference: {(person.minutes - person.appHours * 60).toFixed(2)} minutes.</li>)}</ul>}
      {preview.rows.some(row => row.action === 'held') && <p>Employee totals include the blocked rows below. These totals do not mean the hours have been sent.</p>}
      {preview.rows.length ? <><p className="qbo-scroll-hint">Scroll the table horizontally to see all client details and changes.</p><div className="qbo-table-wrap" role="region" aria-label="Daily QuickBooks hours" tabIndex={0}><table className="qbo-table">
        <caption>Daily time records and proposed changes</caption>
        <thead><tr><th scope="col">Person</th><th scope="col">Day</th><th scope="col">Client</th><th scope="col">App hours</th><th scope="col">QuickBooks minutes</th><th scope="col">Change</th></tr></thead>
        <tbody>{preview.rows.map((row, index) => <tr key={`${row.employeeId}-${row.date}-${row.clientId}-${row.reason}-${index}`}><th scope="row">{row.name}</th><td className="qbo-date">{row.date}</td><td>{row.clientName || (row.clientId ? 'Unavailable client' : 'Unassigned or legacy hours')}{row.clientId && !row.qboCustomerId && <span className="qbo-row-detail">Customer not linked</span>}{row.reason === 'full_multi_client' && <span className="qbo-row-detail">Full-mode shared time needs a payroll allocation by client.</span>}{row.reason === 'unassigned' && <span className="qbo-row-detail">Assign these hours to a client before sending.</span>}</td><td>{row.appHours.toFixed(4)}</td><td>{row.minutes}</td><td>{actionLabels[row.action]}{!row.qboEmployeeId ? ' (employee not linked)' : ''}</td></tr>)}</tbody>
      </table></div></> : <p>No daily time records to send for this pay period.</p>}
      {canSend && !outcome && <p role="status">{preview.ready && preview.previewToken ? 'Ready to send the changes shown above.' : preview.issues.length ? 'Resolve the issues and preview again. Nothing can be sent from this preview.' : preview.ready ? 'Preview again before another send.' : preview.rows.length ? 'No changes to send. QuickBooks already matches this preview.' : 'No eligible hours to send.'}</p>}
      {canSend && <button className="primary-action" disabled={Boolean(busy) || !preview.ready || !preview.previewToken || !connected} onClick={() => void send()}>{busy === 'send' ? 'Sending hours to QuickBooks...' : 'Send hours to QuickBooks'}</button>}
    </>}
    {outcome && <p role="status">QuickBooks send completed: {outcome.created} created, {outcome.updated} updated, {outcome.deleted} removed, {outcome.unchanged} already matched. No payroll payments were made.</p>}
  </section>
}
