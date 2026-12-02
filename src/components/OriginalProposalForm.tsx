import { useState } from 'react'
import { SCOPE_FREQUENCIES, scopeFrequencyFields, type ScopeFrequency } from '../../lib/proposal-scope.js'
import { saveClientScopeBaselineRequest, type ClientScopeBaseline } from '../lib/api'

type Entry = { key: number; name: string; frequency: ScopeFrequency; amount: string }
const newLine = (key: number): Entry => ({ key, name: '', frequency: 'Monthly', amount: '' })

export function OriginalProposalForm({ clientId, saved, cancel }: {
  clientId: string; saved: (baseline: ClientScopeBaseline) => void; cancel: () => void
}) {
  const [lines, setLines] = useState<Entry[]>([newLine(1)])
  const [date, setDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  function edit(key: number, patch: Partial<Entry>) {
    setLines(current => current.map(line => line.key === key ? { ...line, ...patch } : line))
  }
  return (
    <form className="client-scope-panel" onSubmit={async event => {
      event.preventDefault()
      if (busy) return
      setBusy(true)
      setError('')
      try {
        saved(await saveClientScopeBaselineRequest(clientId, {
          proposalDate: date || null,
          lines: lines.map(line => ({ name: line.name.trim(), ...scopeFrequencyFields(line.frequency), amount: Number(line.amount) })),
        }))
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'Could not save the original proposal.')
        setBusy(false)
      }
    }}>
      <h4>Enter the original proposal</h4>
      <p>Copy the fees from the original agreement. Saving locks the original lines. Each requote starts with an editable copy.</p>
      <fieldset className="proposal-fieldset" disabled={busy}>
        <label className="field">Original proposal date (optional)<input type="date" className="input" value={date} onChange={event => setDate(event.target.value)} /></label>
        {lines.map((line, index) => (
          <fieldset className="client-scope-entry" key={line.key}>
            <legend>Service {index + 1}</legend>
            <label className="field">Service name<input className="input" maxLength={240} required pattern=".*\S.*" value={line.name} onChange={event => edit(line.key, { name: event.target.value })} /></label>
            <label className="field">Fee type<select className="input" value={line.frequency} onChange={event => edit(line.key, { frequency: event.target.value as ScopeFrequency })}>{SCOPE_FREQUENCIES.map(option => <option key={option}>{option}</option>)}</select></label>
            <label className="field">Fee amount<input className="input" type="number" min="0" max="1000000000" step="0.01" required value={line.amount} onChange={event => edit(line.key, { amount: event.target.value })} /></label>
            {lines.length > 1 && <button type="button" className="ghost-action" onClick={() => setLines(current => current.filter(entry => entry.key !== line.key))}>Remove service {index + 1}</button>}
          </fieldset>
        ))}
        <div className="row-actions">
          {lines.length < 200 && <button type="button" className="secondary-action" onClick={() => setLines(current => [...current, newLine(current[current.length - 1].key + 1)])}>Add service</button>}
          <button type="submit" className="primary-action">{busy ? 'Saving…' : 'Save original proposal'}</button>
          <button type="button" className="ghost-action" onClick={cancel}>Cancel</button>
        </div>
      </fieldset>
      {error && <p role="alert" className="auth-error">{error}</p>}
    </form>
  )
}

