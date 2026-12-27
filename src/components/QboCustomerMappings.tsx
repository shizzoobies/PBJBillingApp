import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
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
  const picker = useRef<HTMLDialogElement>(null)
  const customerInput = useRef<HTMLInputElement>(null)
  const attempted = useRef(false)
  const clientList = useRef<HTMLUListElement>(null)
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
    return () => {
      controller.abort()
      pending.current = false
      attempted.current = false
    }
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
        setError(qboError(err, data ? 'Could not update customer links. Your selections are still here. Try again.' : 'Could not load the client and customer lists. Try again.'))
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
  // Wait until the employee directory releases the shared company lock.
  // Later employee saves must never reload over a customer's unsaved choices.
  const initialLoad = useEffectEvent(load)
  useEffect(() => {
    if (!disabled && !attempted.current) {
      attempted.current = true
      initialLoad()
    }
  }, [disabled])

  useEffect(() => {
    if (!clientId) return
    picker.current?.showModal()
    customerInput.current?.focus()
  }, [clientId])

  const client = data?.clients.find(row => row.clientId === clientId)
  const value = mappings.find(row => row.clientId === clientId)?.qboCustomerId ?? ''
  const customer = data?.customers.find(row => row.id === value)
  const matchingClients = data?.clients.filter(row => row.name.toLowerCase().includes(clientSearch.trim().toLowerCase())) ?? []
  const visibleClients = matchingClients.sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name))
  const selected = new Map(mappings.map(row => [row.clientId, row.qboCustomerId]))
  const saved = new Map(data?.mappings.map(row => [row.clientId, row.qboCustomerId]))
  const byId = new Map(data?.customers.map(row => [row.id, row]))
  const matchingCustomers = data?.customers.filter(row => row.name.toLowerCase().includes(customerSearch.trim().toLowerCase())) ?? []
  const visibleCustomers = matchingCustomers.sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name))
  const used = new Set(mappings.filter(row => row.clientId !== clientId).map(row => row.qboCustomerId))
  const duplicate = new Set(mappings.map(row => row.qboCustomerId)).size !== mappings.length
  const locked = busy || disabled
  const realmMismatch = Boolean(data && data.realmId !== realmId)
  function selectCustomer(target: string) {
    if (locked || realmMismatch || !client || (target && (!client.active || !byId.get(target)?.active || used.has(target)))) return
    const next = mappings.filter(row => row.clientId !== clientId)
    if (target) next.push({ clientId, qboCustomerId: target })
    setMappings(next)
    setNotice('')
    picker.current?.close()
  }

  return <section className="qbo-mappings qbo-customer-mappings" aria-labelledby={`${id}-heading`}>
    <h3 id={`${id}-heading`}>Link clients to QuickBooks customers</h3>
    <p>Find a PBJ client, choose the matching QuickBooks customer or subcustomer, then save your links. Each customer can be linked once. This does not create customers or send hours.</p>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {busy && <p role="status">{data ? 'Updating customer links...' : 'Loading PBJ clients and QuickBooks customers...'}</p>}
    {realmMismatch && <div className="qbo-mappings"><p role="alert">The customer list belongs to a different QuickBooks company. Reload the connection and review its links before making changes. Unsaved choices for the previous company will not be applied.</p><button className="ghost-action" disabled={locked} onClick={onReloadConnection}>Reload QuickBooks connection</button></div>}
    {stale && <div className="qbo-mappings">
      <p>Customer links changed in another session. Reload the latest links before saving. This replaces the selections below; your unsaved choices will stay visible as a reference to review and reapply.</p>
      <button className="ghost-action" disabled={locked} onClick={load}>Reload latest customer links</button>
    </div>}
    {previousChoices.length > 0 && <div><h4>Your choices before reloading</h4><p>These choices have not been reapplied. Compare them with the latest links below.</p><ul>{previousChoices.map((text, index) => <li key={index}>{text}</li>)}</ul></div>}
    {!data ? error && <button type="button" className="ghost-action" disabled={locked} onClick={load}>Try loading again</button> : <>
      <fieldset className="qbo-customer-editor" aria-label="Choose a client and customer" disabled={realmMismatch || locked}>
        <label className="field"><span>Find a PBJ client</span>
          <input className="input" type="search" value={clientSearch} placeholder="Search by client name" onChange={event => {
            setClientSearch(event.target.value)
            if (clientList.current) clientList.current.scrollTop = 0
          }} />
        </label>
        <p className="qbo-link-count" role="status">{visibleClients.length} of {data.clients.length} PBJ clients · {mappings.length} linked</p>
        {!data.clients.length ? <p>No PBJ clients were returned. Refresh customer links or contact Alex if the list stays empty.</p>
          : !visibleClients.length ? <p>No PBJ clients match. <button type="button" className="ghost-action" onClick={() => setClientSearch('')}>Clear search</button></p> : null}
        {!data.customers.length && <p>No customers were returned by QuickBooks. Check the connected company and refresh customer links.</p>}
        {visibleClients.length > 0 && <ul className="qbo-directory" ref={clientList} aria-label="PBJ clients and QuickBooks links">
          {visibleClients.map(row => {
            const target = selected.get(row.clientId)
            const match = target ? byId.get(target) : undefined
            const changed = saved.get(row.clientId) !== target
            return <li key={row.clientId}>
              <div><strong>{row.name}{!row.active && ' (inactive)'}</strong>
                <span className={match?.active ? 'qbo-linked' : ''}>{target
                  ? 'QuickBooks: ' + (match ? match.name + (match.active ? '' : ' (inactive)') : 'Customer unavailable')
                  : 'Not linked'}{changed && ' · Unsaved'}</span>
              </div>
              <button type="button" className="ghost-action" disabled={!target && (!row.active || !data.customers.length)}
                aria-label={(target ? 'Change customer for ' : 'Choose customer for ') + row.name}
                aria-haspopup="dialog" onClick={() => {
                  setClientId(row.clientId)
                  setCustomerSearch('')
                }}>{target ? 'Change' : 'Choose customer'}</button>
            </li>
          })}
        </ul>}
        <dialog className="qbo-picker" ref={picker} aria-labelledby={id + '-picker'} onClose={() => setClientId('')}>
          {client && <div className="qbo-picker-content">
            <h4 id={id + '-picker'}>QuickBooks customer for {client?.name}</h4>
            {value && <p>Current choice: {customer?.name ?? 'Customer unavailable'}{customer && !customer.active ? ' (inactive)' : ''}</p>}
            {client?.active ? <>
              <label className="field"><span>Find a QuickBooks customer or subcustomer</span>
                <input className="input" type="search" ref={customerInput} value={customerSearch} onChange={event => setCustomerSearch(event.target.value)} />
              </label>
              <p className="qbo-link-count" role="status">{visibleCustomers.length ? visibleCustomers.length + ' of ' + data.customers.length + ' QuickBooks customers' : 'No QuickBooks customers match. Try another name.'}</p>
              {visibleCustomers.length > 0 && <ul key={customerSearch} className="qbo-choices" aria-label="QuickBooks customers">
                {visibleCustomers.map(row => <li key={row.id}>
                  <button type="button" disabled={!row.active || used.has(row.id) || row.id === value} onClick={() => selectCustomer(row.id)}>
                    {row.name}{!row.active ? ' (inactive)' : used.has(row.id) ? ' (linked to another client)' : row.id === value ? ' (current choice)' : ''}
                  </button>
                </li>)}
              </ul>}
            </> : <p>This PBJ client is inactive. You can remove its link.</p>}
            <div className="qbo-actions">
              <button type="button" className="ghost-action" onClick={() => picker.current?.close()}>Cancel</button>
              {value && <button type="button" className="ghost-action" onClick={() => selectCustomer('')}>Remove link</button>}
            </div>
          </div>}
        </dialog>
      {mappings.filter(row => !data.clients.some(client => client.clientId === row.clientId)).map(row => <div className="qbo-actions" key={row.clientId}>
        <p>An unavailable PBJ client is linked to {data.customers.find(customer => customer.id === row.qboCustomerId)?.name ?? 'an unavailable QuickBooks customer'}.</p>
        <button className="ghost-action" disabled={locked} onClick={() => { setMappings(mappings.filter(mapping => mapping.clientId !== row.clientId)); setNotice('') }}>Remove unavailable client link</button>
      </div>)}
      </fieldset>{duplicate && <p role="alert">Choose a different QuickBooks customer for each client.</p>}
      {dirty && <p role="status">You have unsaved customer links.</p>}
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
