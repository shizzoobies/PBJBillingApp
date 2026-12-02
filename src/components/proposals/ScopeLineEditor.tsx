import { useState } from 'react'
import { SCOPE_FREQUENCIES, scopeFrequency, scopeFrequencyFields, type ScopeFrequency, type ScopeLine } from '../../../lib/proposal-scope.js'

export function ScopeLineEditor({ line, save, remove }: {
  line: ScopeLine
  save: (line: ScopeLine, expected: ScopeLine, confirmed: () => void) => void
  remove: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [initial, setInitial] = useState(line)
  const [name, setName] = useState(line.name)
  const [amount, setAmount] = useState(String(line.amount))
  const [frequency, setFrequency] = useState<ScopeFrequency>(scopeFrequency(line))
  if (!editing) return (
    <div className="row-actions">
      <button type="button" className="secondary-action" onClick={() => {
        setInitial(line)
        setName(line.name)
        setAmount(String(line.amount))
        setFrequency(scopeFrequency(line))
        setEditing(true)
      }}>Edit {line.name}</button>
      <button type="button" className="ghost-action" onClick={remove}>Remove {line.name}</button>
    </div>
  )

  return (
    <form className="form-grid" onSubmit={event => {
      event.preventDefault()
      if (!name.trim()) return
      save({ ...initial, name: name.trim(), amount: Number(amount),
        ...(frequency !== scopeFrequency(initial) ? { ...scopeFrequencyFields(frequency),
          tier: null, role: null, hours: null, count: null } : {}),
        ...(Number(amount) !== initial.amount || frequency !== scopeFrequency(initial) ? { flag: null } : {}) },
      initial, () => setEditing(false))
    }}>
      <label className="field">Service name<input autoFocus className="input" required maxLength={240} pattern=".*\S.*" value={name} onChange={e => setName(e.target.value)} /></label>
      <label className="field">Fee type<select className="input" value={frequency} onChange={e => setFrequency(e.target.value as ScopeFrequency)}>
        {SCOPE_FREQUENCIES.map(option => <option key={option}>{option}</option>)}
      </select></label>
      <label className="field">Fee amount<input className="input" required type="number" min="0" max="1000000000" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} /></label>
      <div className="row-actions">
        <button type="submit" className="secondary-action">Save line</button>
        <button type="button" className="ghost-action" onClick={() => setEditing(false)}>Cancel</button>
      </div>
    </form>
  )
}

