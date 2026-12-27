import { useEffect, useId, useRef, useState } from 'react'
import { fetchQboCustomers, saveQboCustomerMappings } from '../lib/api'
import { ApiError, type QboCustomerMapping, type QboCustomers } from '../lib/types'
import { qboError } from '../lib/qboView'

type Props = { disabled: boolean; realmId: string | null; onReloadConnection: () => void; onBusyChange: (busy: boolean) => void; onDirtyChange: (dirty: boolean) => void }
const signature = (rows: QboCustomerMapping[]) => JSON.stringify([...rows].sort((a, b) => a.clientId.localeCompare(b.clientId)))

export function QboCustomerMappings({ disabled, realmId, onReloadConnection, onBusyChange, onDirtyChange }: Props) {
  const [data, setData] = useState<QboCustomers | null>(null)
  const [mappings, setMappings] = useState<QboCustomerMapping[]>([])
  const [clientId, setClientId] = useState('')
  const [clientSearch, setClientSearch] = useState('')
  const [customerSearch, setCustomerSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [stale, setStale] = useState(false)
  const [previousChoices, setPreviousChoices] = useState<string[]>([])
  const lifecycle = useRef<AbortController | null>(null)
  const pending = useRef(false)
  const id = useId()
  const dirty = signature(mappings) !== signature(data?.mappings ?? [])
  useEffect(() => {
    const controller = new AbortController()
    lifecycle.current = controller
    return () => controller.abort()
  }, [])
  useEffect(() => { onDirtyChange(dirty) }, [dirty, onDirtyChange])
  useEffect(() => () => { onBusyChange(false); onDirtyChange(false) }, [onBusyChange, onDirtyChange])

  async function run(action: (signal: AbortSignal) => Promise<void>) {
    if (pending.current || disabled || !lifecycle.current) return
    const signal = lifecycle.current.signal
    pending.current = true
    setBusy(true)
    onBusyChange(true)
    setError('')
    setNotice('')
    try { await action(signal) }
    catch (err) {
      if (!signal.aborted) {
        setError(qboError(err, 'Could not update customer links. Your selections are still here. Try again.'))
        if (err instanceof ApiError && err.code === 'qbo_customer_mappings_changed') setStale(true)
      }
    }
    finally { if (!signal.aborted) { pending.current = false; setBusy(false); onBusyChange(false) } }
  }
  function load() {
    void run(async signal => {
      const next = await fetchQboCustomers(signal)
      if (signal.aborted) return
      if (stale && data) {
        const before = new Map(data.mappings.map(row => [row.clientId, row.qboCustomerId]))
        const draft = new Map(mappings.map(row => [row.clientId, row.qboCustomerId]))
        setPreviousChoices([...new Set([...before.keys(), ...draft.keys()])].filter(id => before.get(id) !== draft.get(id)).map(id => {
          const target = draft.get(id)
          return `${data.clients.find(row => row.clientId === id)?.name ?? 'Unavailable client'}: ${target ? data.customers.find(row => row.id === target)?.name ?? 'Unavailable customer' : 'Not linked'}`
        }))
      }
      setData(next)
      setMappings(next.mappings)
      setStale(false)
    })
  }
  const client = data?.clients.find(row => row.clientId === clientId)
  const value = mappings.find(row => row.clientId === clientId)?.qboCustomerId ?? ''
  const customer = data?.customers.find(row => row.id === value)
  const matchingClients = data?.clients.filter(row => row.name.toLowerCase().includes(clientSearch.trim().toLowerCase())) ?? []
  const visibleClients = matchingClients.slice(0, 100)
  const matchingCustomers = data?.customers.filter(row => row.name.toLowerCase().includes(customerSearch.trim().toLowerCase())) ?? []
  const visibleCustomers = matchingCustomers.slice(0, 100)
  const used = new Set(mappings.filter(row => row.clientId !== clientId).map(row => row.qboCustomerId))
  const duplicate = new Set(mappings.map(row => row.qboCustomerId)).size !== mappings.length
  const locked = busy || disabled
  const realmMismatch = Boolean(data && data.realmId !== realmId)
  function selectCustomer(target: string) {
    const next = mappings.filter(row => row.clientId !== clientId)
    if (target) next.push({ clientId, qboCustomerId: target })
    setMappings(next)
    setNotice('')
  }

  return <section className="qbo-mappings qbo-customer-mappings" aria-labelledby={`${id}-heading`}>
    <h3 id={`${id}-heading`}>Link clients to QuickBooks customers</h3>
    <p>Choose an existing customer or subcustomer for each PBJ client. Each customer can be linked once. Nothing is matched by name or created in QuickBooks. Save your choices, then preview payroll again.</p>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {busy && <p role="status">Updating customer links...</p>}
    {realmMismatch && <div className="qbo-mappings"><p role="alert">The customer list belongs to a different QuickBooks company. Reload the connection and review its links before making changes. Unsaved choices for the previous company will not be applied.</p><button className="ghost-action" disabled={locked} onClick={onReloadConnection}>Reload QuickBooks connection</button></div>}
    {stale && <div className="qbo-mappings">
      <p>Customer links changed in another session. Reload the latest links before saving. This replaces the selections below; your unsaved choices will stay visible as a reference to review and reapply.</p>
      <button className="ghost-action" disabled={locked} onClick={load}>Reload latest customer links</button>
    </div>}
    {previousChoices.length > 0 && <div><h4>Your choices before reloading</h4><p>These choices have not been reapplied. Compare them with the latest links below.</p><ul>{previousChoices.map((text, index) => <li key={index}>{text}</li>)}</ul></div>}
    {!data ? <button className="ghost-action" disabled={locked} onClick={load}>Load customer links</button> : <>
      <p>{mappings.length} client links. {dirty ? 'You have unsaved customer links.' : 'Customer links are saved.'}</p>
      <fieldset className="qbo-customer-editor" aria-label="Choose a client and customer" disabled={realmMismatch || locked}><div className="qbo-customer-fields">
        <label className="field"><span>Find a PBJ client</span><input className="input" type="search" value={clientSearch} disabled={locked} onChange={event => setClientSearch(event.target.value)} /></label>
        <label className="field"><span id={`${id}-client`}>PBJ client</span><select aria-labelledby={`${id}-client`} value={clientId} disabled={locked} onChange={event => { setClientId(event.target.value); setCustomerSearch('') }}>
          <option value="">Choose a client</option>
          {client && !visibleClients.some(row => row.clientId === clientId) && <option value={clientId}>{client.name}{client.active ? '' : ' (inactive)'}</option>}
          {visibleClients.map(row => <option key={row.clientId} value={row.clientId}>{row.name}{row.active ? '' : ' (inactive)'}</option>)}
        </select></label>
      </div>
      <p role="status">{matchingClients.length} matching clients{matchingClients.length > 100 ? '. Showing the first 100. Narrow the search to find another client.' : '.'}</p>
      {client && <div className="qbo-mappings">
        <h4>{client.name}</h4>
        <p>Current selection: {value ? customer?.name ?? 'Previously linked customer unavailable' : 'Not linked'}{customer && !customer.active ? ' (inactive)' : ''}.</p>
        {!client.active && <p>This client is inactive. You can remove its link, but cannot choose a new customer.</p>}
        <label className="field"><span>Find a QuickBooks customer or subcustomer</span><input className="input" type="search" value={customerSearch} disabled={locked} onChange={event => setCustomerSearch(event.target.value)} /></label>
        <label className="field"><span id={`${id}-customer`}>QuickBooks customer for {client.name}</span><select aria-labelledby={`${id}-customer`} value={value} disabled={locked} onChange={event => selectCustomer(event.target.value)}>
          <option value="">Not linked</option>
          {value && !visibleCustomers.some(row => row.id === value) && <option value={value} disabled={!customer?.active}>{customer?.name ?? 'Previously linked customer unavailable'}</option>}
          {visibleCustomers.map(row => <option key={row.id} value={row.id} disabled={!client.active || !row.active || used.has(row.id)}>{row.name}{!row.active ? ' (inactive)' : used.has(row.id) ? ' (linked to another client)' : ''}</option>)}
        </select></label>
        <p role="status">{matchingCustomers.length} matching customers{matchingCustomers.length > 100 ? '. Showing the first 100. Narrow the search to find another customer.' : '.'}</p>
      </div>}
      {mappings.filter(row => !data.clients.some(client => client.clientId === row.clientId)).map(row => <div className="qbo-actions" key={row.clientId}>
        <p>An unavailable PBJ client is linked to {data.customers.find(customer => customer.id === row.qboCustomerId)?.name ?? 'an unavailable QuickBooks customer'}.</p>
        <button className="ghost-action" disabled={locked} onClick={() => { setMappings(mappings.filter(mapping => mapping.clientId !== row.clientId)); setNotice('') }}>Remove unavailable client link</button>
      </div>)}
      </fieldset>{duplicate && <p role="alert">Choose a different QuickBooks customer for each client.</p>}
      <div className="qbo-actions">
        <button className="primary-action" disabled={locked || !dirty || duplicate || stale || realmMismatch} onClick={() => void run(async signal => {
          const saved = await saveQboCustomerMappings(mappings, data.mappings, data.realmId, signal)
          if (signal.aborted) return
          setMappings(saved.mappings)
          setData({ ...data, mappings: saved.mappings })
          setPreviousChoices([])
          setNotice('Customer links saved. Preview payroll again to check the matches.')
        })}>Save customer links</button>
        <button className="ghost-action" disabled={locked || dirty} onClick={load}>Refresh customer links</button>
      </div>
    </>}
  </section>
}
