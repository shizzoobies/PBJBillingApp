import { useEffect, useId, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { connectQbo, disconnectQbo, fetchQboEmployees, fetchQboStatus, saveQboMappings } from '../lib/api'
import { ApiError, type QboEmployees, type QboMapping, type QboStatus } from '../lib/types'
import { qboError } from '../lib/qboView'
import './QuickBooks.css'
import { QboCustomerMappings } from './QboCustomerMappings'

export function QboSettings() {
  const [query] = useSearchParams()
  const [status, setStatus] = useState<QboStatus | null>(null)
  const [data, setData] = useState<QboEmployees | null>(null)
  const [mappings, setMappings] = useState<QboMapping[]>([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(true)
  const [reload, setReload] = useState(0)
  const [confirmDisconnect, setConfirmDisconnect] = useState(false)
  const [customerBusy, setCustomerBusy] = useState(false)
  const [customerDirty, setCustomerDirty] = useState(false)
  const [employeeStale, setEmployeeStale] = useState(false)
  const [previousEmployeeChoices, setPreviousEmployeeChoices] = useState<string[]>([])
  const lifecycle = useRef<AbortController | null>(null)
  const pending = useRef(false)
  const id = useId()

  useEffect(() => {
    const controller = new AbortController()
    lifecycle.current = controller
    pending.current = true
    fetchQboStatus(controller.signal).then(async (next) => {
      if (controller.signal.aborted) return
      setStatus(next)
      if (next.connected && !next.reconnectRequired) {
        let employees: QboEmployees
        try {
          employees = await fetchQboEmployees(controller.signal)
        } catch (err) {
          // A provider lookup can discover that a previously saved token was revoked.
          if (!controller.signal.aborted) {
            try {
              const latest = await fetchQboStatus(controller.signal)
              if (!controller.signal.aborted) setStatus(latest)
            } catch { /* Preserve the existing status and employee selections on a normal fetch failure. */ }
          }
          throw err
        }
        if (controller.signal.aborted) return
        setData(employees)
        setMappings(employees.mappings)
        setEmployeeStale(false)
      }
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setError(qboError(err, 'Could not load QuickBooks settings. Try again.'))
    }).finally(() => {
      if (!controller.signal.aborted) { pending.current = false; setBusy(false) }
    })
    return () => controller.abort()
  }, [reload])

  function refresh() {
    setBusy(true)
    setError('')
    setReload(value => value + 1)
  }
  function reloadEmployeeLinks() {
    if (data) {
      const before = new Map(data.mappings.map(row => [row.employeeId, row.qboEmployeeId]))
      const draft = new Map(mappings.map(row => [row.employeeId, row.qboEmployeeId]))
      setPreviousEmployeeChoices([...new Set([...before.keys(), ...draft.keys()])].filter(id => before.get(id) !== draft.get(id)).map(id => {
        const target = draft.get(id)
        return `${data.people.find(row => row.userId === id)?.name ?? 'Unavailable employee'}: ${target ? data.employees.find(row => row.id === target)?.name ?? 'Unavailable QuickBooks employee' : 'Not linked'}`
      }))
    }
    refresh()
  }

  async function perform(action: () => Promise<void>) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try { await action() }
    catch (err) {
      if (!lifecycle.current?.signal.aborted) {
        setError(qboError(err, 'Could not save QuickBooks settings. Your selections are still here.'))
        if (err instanceof ApiError && err.code === 'qbo_employee_mappings_changed') setEmployeeStale(true)
      }
    }
    finally { if (!lifecycle.current?.signal.aborted) { pending.current = false; setBusy(false) } }
  }

  const signal = () => lifecycle.current?.signal
  const callback = query.get('qbo')
  const selectedIds = mappings.map(row => row.qboEmployeeId).filter(Boolean)
  const duplicate = new Set(selectedIds).size !== selectedIds.length
  const dirty = JSON.stringify(mappings) !== JSON.stringify(data?.mappings ?? [])
  const employeeRealmMismatch = Boolean(data && data.realmId !== status?.realmId)

  return <section className="panel qbo-panel" aria-labelledby={`${id}-heading`} id="quickbooks">
    <h2 id={`${id}-heading`}>QuickBooks payroll hours</h2>
    {status?.environment !== 'sandbox'
      ? <p>Choose PB&amp;J Strategic Accounting, the firm’s own company. Check the company name before linking hourly employees and customers. You can preview hours in Payroll review. Sending is off.</p>
      : <p>Connect the company and link each hourly employee before sending approved hours from Payroll review.</p>}
    {callback === 'connected' && status?.connected && <p role="status">QuickBooks connection completed.</p>}
    {callback === 'cancelled' && <p role="status">QuickBooks was not connected.</p>}
    {(callback === 'error' || callback === 'reconnect') && <p role="alert">QuickBooks connection was not completed. Check the connection below and try again.</p>}
    {busy && <p role="status">Updating QuickBooks settings...</p>}
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {status && !status.configured && <p>QuickBooks is not configured for this app yet. Ask Alex to finish setup. Payroll hours cannot be sent yet.</p>}
    {status?.configured && <>
      <p><strong>{status.environment === 'sandbox' ? 'Sandbox company' : 'Production company'}</strong>: {status.companyName || (status.connected ? 'Connected company' : 'Not connected')}</p>
      {status.reconnectRequired && <p role="alert">Reconnect {status.companyName || 'the previously linked company'} in QuickBooks before hours can be previewed or sent. Authorize that same company when asked.</p>}
      {(!status.connected || status.reconnectRequired) && <button className="primary-action" disabled={busy} onClick={() => void perform(async () => {
        const result = await connectQbo(signal())
        if (signal()?.aborted) return
        const target = new URL(result.url)
        if (target.protocol !== 'https:' || target.hostname !== 'appcenter.intuit.com' || target.username || target.password) throw new Error('Unexpected connection destination.')
        window.location.assign(target.href)
      })}>{status.reconnectRequired ? 'Reconnect QuickBooks' : 'Connect QuickBooks'}</button>}
      {status.connected && <div className="qbo-actions">
        {!confirmDisconnect ? <button className="ghost-action" disabled={busy || customerBusy || customerDirty} onClick={() => setConfirmDisconnect(true)}>Disconnect QuickBooks</button> : <>
          <p>Disconnect this company? Existing QuickBooks time records will stay in QuickBooks.</p>
          <button className="ghost-action" disabled={busy} onClick={() => setConfirmDisconnect(false)}>Cancel disconnect</button>
          <button className="danger-action" disabled={busy || customerBusy || customerDirty} onClick={() => void perform(async () => {
            await disconnectQbo(signal())
            if (signal()?.aborted) return
            setConfirmDisconnect(false)
            setStatus(null)
            setData(null)
            setNotice('QuickBooks disconnected.')
            refresh()
          })}>Confirm disconnect</button>
        </>}
      </div>}
    </>}
    {data && status?.connected && !status.reconnectRequired && <div className="qbo-mappings">
      <h3>Link hourly employees</h3>
      <p>Link only people paid hourly. Linking a person includes their approved hours in QuickBooks previews. Leave salaried people unlinked. Choose the exact QuickBooks employee; names are not matched automatically. Each QuickBooks employee can be linked once.</p>
      {(employeeStale || employeeRealmMismatch) && <div className="qbo-mappings"><p role="alert">The company or employee links changed in another session. Reload before saving. Your unsaved choices will stay visible as a reference, but will not be reapplied automatically.</p><button className="ghost-action" disabled={busy || customerBusy || customerDirty} onClick={reloadEmployeeLinks}>Reload latest employee links</button>{customerDirty && <p>Resolve the unsaved customer links first so reloading does not discard them.</p>}</div>}
      {previousEmployeeChoices.length > 0 && <div><h4>Your employee choices before reloading</h4><p>Review these choices against the current company before reapplying them.</p><ul>{previousEmployeeChoices.map((text, index) => <li key={index}>{text}</li>)}</ul></div>}
      {!data.people.length && <p>No employees are available to link.</p>}
      {data.people.map(person => {
        const value = mappings.find(row => row.employeeId === person.userId)?.qboEmployeeId ?? ''
        const known = data.employees.find(employee => employee.id === value)
        return <label className="field" key={person.userId}>
          <span id={`${id}-person-${person.userId}`}>{person.name}{!person.active ? ' (inactive)' : ''}</span>
          <select aria-labelledby={`${id}-person-${person.userId}`} value={value} disabled={busy || employeeRealmMismatch} onChange={event => {
            const next = mappings.filter(row => row.employeeId !== person.userId)
            if (event.target.value) next.push({ employeeId: person.userId, qboEmployeeId: event.target.value })
            setMappings(next)
            setNotice('')
          }}>
            <option value="">Not linked</option>
            {value && !known && <option value={value} disabled>Linked employee unavailable</option>}
            {data.employees.map(employee => <option key={employee.id} value={employee.id} disabled={!person.active || !employee.active}>{employee.name}{employee.active ? '' : ' (inactive)'}</option>)}
          </select>
        </label>
      })}
      {mappings.filter(mapping => !data.people.some(person => person.userId === mapping.employeeId)).map(mapping => <div key={mapping.employeeId} className="qbo-actions">
        <p>An unavailable PBJ employee is linked to {data.employees.find(employee => employee.id === mapping.qboEmployeeId)?.name ?? 'an unavailable QuickBooks employee'}.</p>
        <button className="ghost-action" disabled={busy || employeeRealmMismatch} onClick={() => setMappings(rows => rows.filter(row => row.employeeId !== mapping.employeeId))}>Remove unavailable employee link</button>
      </div>)}
      {duplicate && <p role="alert">Choose a different QuickBooks employee for each person.</p>}
      <button className="primary-action" disabled={busy || !dirty || duplicate || employeeStale || employeeRealmMismatch} onClick={() => void perform(async () => {
        const saved = await saveQboMappings(mappings, data.mappings, data.realmId, signal())
        if (signal()?.aborted) return
        setData({ ...data, mappings: saved.mappings })
        setMappings(saved.mappings)
        setPreviousEmployeeChoices([])
        setNotice('Employee links saved. Preview the pay period in Payroll review.')
      })}>Save employee links</button>
    </div>}
    {status?.connected && !status.reconnectRequired && <QboCustomerMappings key={status.realmId} realmId={status.realmId} onReloadConnection={reloadEmployeeLinks} disabled={busy || confirmDisconnect} onBusyChange={setCustomerBusy} onDirtyChange={setCustomerDirty} />}
    <button className="ghost-action" disabled={busy || dirty || customerBusy || customerDirty} onClick={refresh}>Refresh QuickBooks status</button>
  </section>
}
