import { useEffect, useId, useState } from 'react'
import { cleanEngagementDetails, type EngagementDetails } from '../../lib/engagement-details.js'
import { eligibleExtras } from '../../lib/engagement-summary.js'
import type { ProposalPatchBuilder } from '../lib/proposals'
import type { Proposal, ProposalPricing } from '../lib/types'
import { EngagementTermsPreview } from './EngagementTermsPreview'
import './ProposalEngagementDetails.css'

type Props = {
  proposal: Proposal
  pricing: ProposalPricing
  busy: boolean
  saveError: string
  onSave: (build: ProposalPatchBuilder, confirmed: () => void) => void
  onDirtyChange: (dirty: boolean) => void
}

const counts = {
  checkingAccounts: 'Checking accounts',
  savingsAccounts: 'Savings accounts',
  creditCards: 'Credit cards',
  loanAccounts: 'Loan accounts',
  reconciliationLimit: 'Reconciliation limit',
}
const rates = {
  adHocBookkeeper: 'Bookkeeper',
  adHocAccountant: 'Accountant',
  adHocController: 'Controller',
}
const numbers = { ...counts, cleanupAccounts: 'Clean-up accounts', taxYear: 'Tax year', ...rates }
type NumberKey = keyof typeof numbers
type TextKey = Exclude<keyof EngagementDetails, 'additionalServiceIds'>
type Edits = Partial<Record<TextKey, string>> & { additionalServiceIds?: string[] }

// Preserve partial input while typing. A blank means unspecified, while 0 is a real count.
function editedDetails(saved: EngagementDetails, edits: Edits) {
  const raw: Record<string, unknown> = { ...saved, ...edits }
  let issue = ''
  if (edits.reports !== undefined) raw.reports = edits.reports.split('\n').map(name => name.trim()).filter(Boolean)
  for (const [key, label] of Object.entries(numbers)) {
    const input = edits[key as NumberKey]?.trim()
    if (input === undefined) continue
    raw[key] = input ? Number(input) : undefined
    if (!input) continue
    if (key in rates) {
      if (!/^(?:\d+\.?\d{0,2}|\.\d{1,2})$/.test(input) || Number(input) < 0.01 || Number(input) > 99999.99)
        issue ||= `Enter the ${label.toLowerCase()} rate from $0.01 to $99,999.99 with up to two decimal places.`
    } else if (key === 'taxYear') {
      if (!/^[1-9]\d{3}$/.test(input)) issue ||= 'Enter a four-digit tax year.'
    } else if (!/^\d{1,4}$/.test(input)) issue ||= `Enter a whole number from 0 to 9,999 for ${label.toLowerCase()}.`
  }
  const details = cleanEngagementDetails(raw)
  if (edits.cleanupStart && !details.cleanupStart || edits.cleanupEnd && !details.cleanupEnd)
    issue ||= 'Use a four-digit year and month for clean-up, such as 2025-01.'
  if (details.cleanupStart && details.cleanupEnd && details.cleanupStart > details.cleanupEnd)
    issue ||= 'Clean-up must end in or after its start month.'
  if (Array.isArray(raw.reports) && (details.reports?.length ?? 0) !== raw.reports.length)
    issue ||= 'Use up to 30 different report names, one per line, in plain text with up to 120 characters each.'
  if (Array.isArray(raw.additionalServiceIds) && (details.additionalServiceIds?.length ?? 0) !== raw.additionalServiceIds.length)
    issue ||= 'Select up to 100 valid additional services.'
  return { details, issue }
}

function OptionalServices({ choices, selected, onChange }: {
  choices: ReturnType<typeof eligibleExtras>
  selected: string[]
  onChange: (selected: string[]) => void
}) {
  const [search, setSearch] = useState('')
  const matches = choices.filter(item => `${item.group} ${item.name}`.toLowerCase().includes(search.trim().toLowerCase()))
  const groups = [...new Set(matches.map(item => item.group))]
  const available = selected.filter(id => choices.some(item => item.serviceId === id))
  return (
    <details>
      <summary>Additional services ({available.length} selected)</summary>
      <p>Choose optional work to mention separately. These choices leave the scope and price unchanged.</p>
      {available.length < selected.length && (
        <div className="proposal-blockers">
          Some choices are now in the estimate or unavailable.
          <button type="button" onClick={() => onChange(available)}>Remove unavailable choices</button>
        </div>
      )}
      <div className="engagement-fields-tools">
        <input className="input" type="search" aria-label="Search additional services" placeholder="Search additional services" value={search} onChange={event => setSearch(event.target.value)} />
        <button type="button" className="ghost-action" disabled={!selected.length} onClick={() => onChange([])}>Clear all choices</button>
      </div>
      {!groups.length && <p>{search ? 'No services match this search.' : 'No other services available.'}</p>}
      {groups.map(group => (
        <fieldset key={group}>
          <legend>{group}</legend>
          <div className="engagement-fields-grid">
            {matches.filter(item => item.group === group).map(({ serviceId, name }) => (
              <label className="engagement-choice" key={serviceId}>
                <input type="checkbox" checked={selected.includes(serviceId)}
                  onChange={event => onChange(event.target.checked ? [...selected, serviceId] : selected.filter(id => id !== serviceId))} />
                {name}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
    </details>
  )
}

export function ProposalEngagementDetails({ proposal, pricing, busy, saveError, onSave, onDirtyChange }: Props) {
  const bodyId = useId()
  const [open, setOpen] = useState(false)
  const [edits, setEdits] = useState<Edits>({})
  const [submitted, setSubmitted] = useState(false)
  const [savedOnce, setSavedOnce] = useState(false)
  const dirty = Object.keys(edits).length > 0
  const editable = proposal.status === 'draft'
  const saved = proposal.prospect.engagementDetails ?? {}
  const { details, issue } = editedDetails(saved, edits)
  const lines = proposal.pricingSnapshot?.lines ?? []
  const choices = open && editable ? eligibleExtras(lines, pricing.services) : []
  const selected = edits.additionalServiceIds ?? saved.additionalServiceIds ?? []
  const unavailable = selected.some(id => !choices.some(item => item.serviceId === id))
  const error = issue || (unavailable ? 'Remove unavailable choices under Additional services before saving.' : '')

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  function original(key: TextKey) {
    return key === 'reports' ? saved.reports?.join('\n') ?? '' : String(saved[key] ?? '')
  }

  function change(next: Edits) {
    setSubmitted(false)
    setSavedOnce(false)
    setEdits(next)
    onDirtyChange(Object.keys(next).length > 0)
  }

  function field(key: TextKey) {
    return {
      value: edits[key] ?? original(key),
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
        const next = { ...edits, [key]: event.target.value }
        if (event.target.value === original(key)) delete next[key]
        change(next)
      },
    }
  }

  function numberField(key: NumberKey) {
    return (
      <label key={key} className="field">
        <span>{numbers[key]}</span>
        <input className="input" inputMode={key in rates ? 'decimal' : 'numeric'} {...field(key)} />
      </label>
    )
  }

  function save() {
    setSubmitted(true)
    if (error || !editable || !dirty || busy) return
    onSave(() => ({ prospect: { engagementDetails: details } }), () => {
      change({})
      setSavedOnce(true)
    })
  }

  return (
    <section className="engagement-fields">
      <button type="button" className="engagement-fields-toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}>
        <strong>Engagement details</strong>
        <span role="status">{dirty ? 'Unsaved changes' : savedOnce ? 'Details saved' : editable ? 'Review letter terms' : 'View letter terms'}</span>
      </button>
      <div id={bodyId} hidden={!open}>
        {open && (
          <>
            {editable && (
              <form onSubmit={event => { event.preventDefault(); save() }}>
                <p>Fill in details for the engagement letter before accepting. The estimate sets the price.</p>
                <fieldset disabled={busy} aria-label="Letter details">
                  <details open={lines.some(line => ['Monthly', 'Reconciliations', 'Reports', 'Additional reports'].includes(line.group ?? ''))}>
                    <summary>Bookkeeping</summary>
                    <div className="engagement-fields-grid">
                      <label className="field">
                        <span>Transaction frequency</span>
                        <select className="input" {...field('transactionFrequency')}>
                          <option value="">Use estimate</option>
                          <option value="daily">Daily</option>
                          <option value="weekly">Weekly</option>
                          <option value="monthly">Monthly</option>
                        </select>
                      </label>
                      <label className="field">
                        <span>Tracking</span>
                        <select className="input" {...field('tracking')}>
                          <option value="">Use estimate</option>
                          <option value="none">None</option>
                          <option value="class">Class</option>
                          <option value="location">Location</option>
                          <option value="both">Class and location</option>
                        </select>
                      </label>
                    </div>
                    <p>Enter 0 for an account type the client does not have. Leave unknown counts blank.</p>
                    <div className="engagement-fields-grid">
                      {(Object.keys(counts) as NumberKey[]).map(numberField)}
                    </div>
                    <label className="field">
                      <span>Report names (one per line)</span>
                      <textarea className="input" rows={3} {...field('reports')} />
                    </label>
                  </details>
                  <details open={lines.some(line => line.group === 'Clean-up')}>
                    <summary>Clean-up</summary>
                    <p>Both months count. Enter the tax year separately.</p>
                    <div className="engagement-fields-grid">
                      <label className="field">
                        <span>Start month</span>
                        <input className="input" type="month" placeholder="YYYY-MM" {...field('cleanupStart')} />
                      </label>
                      <label className="field">
                        <span>End month</span>
                        <input className="input" type="month" placeholder="YYYY-MM" {...field('cleanupEnd')} />
                      </label>
                      {numberField('taxYear')}
                      {numberField('cleanupAccounts')}
                    </div>
                  </details>
                  <details>
                    <summary>Ad hoc rates</summary>
                    <p>Enter all three client-facing hourly minimums in dollars to include this clause.</p>
                    <div className="engagement-fields-grid">
                      {(Object.keys(rates) as NumberKey[]).map(numberField)}
                    </div>
                  </details>
                  <OptionalServices choices={choices} selected={selected} onChange={ids => {
                    const next: Edits = { ...edits, additionalServiceIds: ids }
                    if (ids.join() === (saved.additionalServiceIds ?? []).join()) delete next.additionalServiceIds
                    change(next)
                  }} />
                </fieldset>
                {submitted && !busy && (error || saveError) && <p role="alert" className="form-error">{error || saveError}</p>}
                <div className="engagement-fields-tools">
                  <button className="primary-action" type="submit" disabled={busy || !dirty}>Save engagement details</button>
                  <button className="ghost-action" type="button" disabled={busy || !dirty} onClick={() => change({})}>Discard edits</button>
                  <span role="status">{dirty ? 'Save or discard before sending or accepting.' : savedOnce ? 'Details saved' : ''}</span>
                </div>
              </form>
            )}
            <EngagementTermsPreview proposal={proposal} pricing={pricing} details={details} />
          </>
        )}
      </div>
    </section>
  )
}
