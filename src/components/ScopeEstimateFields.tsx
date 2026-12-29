import { useId, useRef, useState } from 'react'
import { Plus, Search } from 'lucide-react'
import {
  formatProposalMoney, isNoChargeLine, priceProposal, SALES_TAX_AMOUNT_KEY,
} from '../../lib/proposal-pricing.js'
import {
  scopeFrequency, scopeFrequencyFields, SCOPE_FREQUENCIES, type ScopeFrequency,
} from '../../lib/proposal-scope.js'
import { pickerGroups, selectService, updateSelection, withInput, type PickerRow } from '../lib/proposals'
import type { ProposalPricing, ProposalProspect, ProposalSelection, ProposalService } from '../lib/types'
import './ScopeEstimateFields.css'

export type ScopeFee = { serviceId: string; name: string; frequency: ScopeFrequency | ''; amount: number | null }
export type ScopeSide = {
  prospect: ProposalProspect
  inputs: Record<string, number>
  selections: ProposalSelection[]
  date: string
  lines: ScopeFee[]
}

type Props = {
  value: ScopeSide
  onChange: (next: ScopeSide) => void
  pricing: ProposalPricing
  side: 'Original' | 'Current'
}

const contactFields: [Exclude<keyof ProposalProspect, 'notes' | 'engagementDetails'>, string, number][] = [
  ['company', 'Company', 200], ['contactName', 'Contact', 200], ['title', 'Title', 200],
  ['email', 'Email', 320], ['phone', 'Phone', 60], ['addressLine1', 'Address', 200],
  ['addressLine2', 'Address line 2', 200], ['city', 'City', 200], ['state', 'State', 60],
  ['postalCode', 'ZIP code', 20],
]
const countInputs: Record<string, string> = {
  'per-report': 'reportsNeeded', 'per-cleanup-month': 'cleanupMonths', 'per-form': 'forms',
}

function serviceName(service: ProposalService) {
  return service.tier ? `${service.name} (${service.tier})` : service.name
}

// Never implicitly price a missing count as zero. For example, the proposal calculator
// includes the payroll tax fee even when an employee count has not been entered yet.
function requiredInputs(service: ProposalService, selection: ProposalSelection) {
  const keys: string[] = []
  if (service.pricing === 'sales-tax') keys.push(SALES_TAX_AMOUNT_KEY)
  if (service.inputKey && service.pricing !== 'flat' && service.pricing !== 'software') keys.push(service.inputKey)
  if (selection.quantity == null) {
    if (service.pricing === 'software' && service.unit === 'employee') keys.push('employees')
    if (countInputs[service.multiplier]) keys.push(countInputs[service.multiplier])
  }
  return keys
}

// Prices are sorted by the catalog. Compare by ID and return the editor's own order.
// Manual and retired services keep their entered fees, including zero and unknown.
// eslint-disable-next-line react-refresh/only-export-components
export function repriceScopeSide(value: ScopeSide, pricing: ProposalPricing): ScopeSide {
  const selections = value.selections.filter(entry => !entry.scopeLine)
  const { lines } = priceProposal({ catalog: pricing, rates: pricing.rates, inputs: value.inputs, selections })
  const prices = new Map(lines.map(line => [line.serviceId, line]))
  const catalog = new Map(pricing.services.map(service => [service.id, service]))
  const existing = new Map(value.lines.map(line => [line.serviceId, line]))
  return { ...value, lines: value.selections.map(selection => {
    const { serviceId } = selection
    const service = catalog.get(serviceId)
    const price = prices.get(serviceId)
    if (!service?.active || !price || selection.scopeLine) {
      const manual = selection.scopeLine
      return existing.get(serviceId) ?? {
        serviceId, name: manual?.name ?? serviceId, frequency: manual ? scopeFrequency(manual) : 'Monthly',
        amount: manual?.amount ?? null,
      }
    }
    const unknown = price.flag || requiredInputs(service, selection).some(key => value.inputs[key] == null)
    const explicitZero = selection.flatAmount === 0 || isNoChargeLine(price)
    const amount = selection.override ?? (!unknown && (price.amount > 0 || explicitZero) ? price.amount : null)
    return { serviceId, name: serviceName(service), frequency: scopeFrequency(service), amount }
  }) }
}

function AmountField({ label, name, value, change, step = '0.01', placeholder }: {
  label: string
  name?: string
  value?: number | null
  change: (value: number | null) => void
  step?: string
  placeholder?: string
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input type="number" className="input" min="0" max="1000000000" step={step}
        aria-label={name} value={value ?? ''} placeholder={placeholder}
        onChange={event => change(event.target.value === '' ? null : event.target.valueAsNumber)} />
    </label>
  )
}

function ServiceOptions({ service, selection, edit }: {
  service: ProposalService
  selection: ProposalSelection
  edit: (patch: Partial<Record<keyof ProposalSelection, unknown>>) => void
}) {
  const label = service.group + ' ' + serviceName(service)
  const quantityLabel = service.pricing === 'software'
    ? service.unit === 'employee' ? 'Employees' : service.unit === 'contractor' ? 'Contractors' : null
    : service.multiplier === 'per-count' || countInputs[service.multiplier] ? 'Count' : null
  return (
    <>
      {quantityLabel && (
        <AmountField label={quantityLabel} name={`${quantityLabel} for ${label}`} step="any"
          value={selection.quantity} change={quantity => edit({ quantity })}
          placeholder={service.multiplier === 'per-count' ? 'Enter count'
            : service.unit === 'contractor' ? 'Base price' : 'Use client count'} />
      )}
      {service.pricing === 'flat' && (
        <AmountField label="Unit price ($)" name={`Unit price for ${label}`}
          value={selection.flatAmount} change={flatAmount => edit({ flatAmount })} />
      )}
      {service.pricing === 'payroll' && (
        <>
          <label className="field">
            <span>Payroll run</span>
            <select className="input" value={selection.payrollRun ?? 'monthly'}
              onChange={event => edit({ payrollRun: event.target.value })}>
              <option value="weekly">Weekly</option>
              <option value="biweekly">Biweekly</option>
              <option value="monthly">Monthly</option>
            </select>
          </label>
          <label className="check-row"><input type="checkbox" checked={!!selection.includeBonus}
            onChange={event => edit({ includeBonus: event.target.checked })} />Include bonus</label>
        </>
      )}
      {service.pricing === 'sales-tax' && (
        <label className="check-row"><input type="checkbox" checked={!!selection.includeReview}
          onChange={event => edit({ includeReview: event.target.checked })} />Include the review</label>
      )}
    </>
  )
}

function CatalogPicker({ groups, pick }: {
  groups: ReturnType<typeof pickerGroups>
  pick: (row: PickerRow, serviceId: string) => void
}) {
  const [query, setQuery] = useState('')
  const disclosure = useRef<HTMLDetailsElement>(null)
  const needle = query.trim().toLowerCase()
  const matches = groups.map(({ group, rows }) => ({
    group, rows: rows.filter(row => row.options.some(option =>
      option.active && (group + ' ' + serviceName(option)).toLowerCase().includes(needle))),
  })).filter(group => group.rows.length > 0)
  return (
    <details ref={disclosure} className="scope-estimate-catalog">
      <summary>Add from service catalog</summary>
      <label className="scope-estimate-search">
        <Search size={16} aria-hidden="true" />
        <input type="search" className="input" aria-label="Search services" placeholder="Search services or groups"
          value={query} onChange={event => setQuery(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }} />
      </label>
      <div className="scope-estimate-options">
        {!matches.length && <p role="status">No more matching services. Try another search or add a custom service.</p>}
        {matches.map(({ group, rows }) => (
          <fieldset key={group}>
            <legend>{group}</legend>
            {rows.map(row => (
              <div key={row.key}>
                <span>{row.name}</span>
                <div className="button-row">
                  {row.options.filter(option => option.active).map(option => (
                    <button key={option.id} type="button" className="secondary-action"
                      aria-label={`Add ${group} service ${serviceName(option)}`}
                      onClick={() => {
                        pick(row, option.id)
                        setQuery('')
                        if (disclosure.current) disclosure.current.open = false
                      }}>
                      <Plus size={14} aria-hidden="true" />{option.tier ?? 'Add'}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </fieldset>
        ))}
      </div>
    </details>
  )
}

export function ScopeEstimateFields({ value, onChange, pricing, side }: Props) {
  const original = side === 'Original'
  const groups = pickerGroups(pricing.services, value.selections)
  const selected = new Set(value.selections.map(entry => entry.serviceId))
  const available = groups.map(({ group, rows }) => ({
    group, rows: rows.filter(row => row.options.every(option => !selected.has(option.id))),
  }))
  const catalog = new Map(pricing.services.map(service => [service.id, service]))
  const picker = new Map(groups.flatMap(group => group.rows.flatMap(row =>
    row.options.map(option => [option.id, row] as const))))
  const inputLabels = new Map(pricing.inputs.map(input => [input.key, input.label]))
  const otherInputs = [...inputLabels].filter(([key]) => key !== 'transactions')
  const used = new Set(value.selections.flatMap(selection => {
    const service = catalog.get(selection.serviceId)
    return service?.active ? requiredInputs(service, selection) : []
  }))
  const more = otherInputs.filter(([key]) => !used.has(key))
  const entryId = useId()
  const pendingFocus = useRef<string | null>(null)
  const addButton = useRef<HTMLButtonElement>(null)

  function update(next: ScopeSide) {
    onChange(original ? next : repriceScopeSide(next, pricing))
  }
  function addService(row: PickerRow, serviceId: string) {
    const service = catalog.get(serviceId)!
    const selections = selectService(value.selections, row.options, serviceId)
    if (original) selections[selections.length - 1] = { serviceId }
    const line = { serviceId, name: serviceName(service), frequency: scopeFrequency(service), amount: null }
    pendingFocus.current = serviceId
    update({ ...value, selections, lines: [...value.lines, line] })
  }
  function changeTier(index: number, serviceId: string) {
    const service = catalog.get(serviceId)!
    const lines = [...value.lines]
    const selections = [...value.selections]
    lines[index] = { ...lines[index], serviceId, name: serviceName(service), frequency: scopeFrequency(service) }
    selections[index] = { ...selections[index], serviceId }
    pendingFocus.current = serviceId
    update({ ...value, selections, lines })
  }
  function remove(index: number) {
    const lines = value.lines.filter((_, i) => i !== index)
    const selections = value.selections.filter((_, i) => i !== index)
    if (lines.length) pendingFocus.current = (lines[index] ?? lines[index - 1]).serviceId
    else addButton.current?.focus()
    onChange({ ...value, lines, selections })
  }
  function addCustom() {
    const serviceId = 'scope:' + crypto.randomUUID()
    const selection = { serviceId, scopeLine: {
      name: '', amount: 0, ...scopeFrequencyFields('Monthly'), tier: null, flag: null,
    } }
    pendingFocus.current = serviceId
    onChange({ ...value, selections: [...value.selections, selection],
      lines: [...value.lines, { serviceId, name: '', frequency: 'Monthly', amount: null }] })
  }
  function input(key: string, label: string) {
    return <AmountField key={key} label={label} value={value.inputs[key]}
      step={key === 'transactions' ? '1' : key === SALES_TAX_AMOUNT_KEY ? '0.01' : 'any'} placeholder="Unknown"
      change={next => update({ ...value, inputs: withInput(value.inputs, key, next) })} />
  }
  return (
    <div className="scope-estimate">
      <div className="scope-estimate-lead">
        {input('transactions', `${side} monthly transactions`)}
        <label className="field">
          <span>{original ? 'Original proposal date' : 'Review date'}</span>
          <input type="date" className="input" min="0001-01-01" max="9999-12-31"
            value={value.date} onChange={event => onChange({ ...value, date: event.target.value })} />
        </label>
        <p className="muted-text">Enter the count for a typical month. Leave it blank if unknown. Zero means no transactions.</p>
      </div>
      {otherInputs.some(([key]) => used.has(key)) && (
        <div className="scope-estimate-grid">{otherInputs.filter(([key]) => used.has(key)).map(([key, label]) => input(key, label))}</div>
      )}
      {more.length > 0 && (
        <details>
          <summary>Other counts and amounts ({more.filter(([key]) => value.inputs[key] != null).length} of {more.length} entered)</summary>
          <div className="scope-estimate-grid">{more.map(([key, label]) => input(key, label))}</div>
        </details>
      )}
      <div>
        <h4>{side} services ({value.lines.length})</h4>
        <p className="muted-text">{original
          ? 'Enter the agreed fees from the original. Changes to counts leave those fees in place.'
          : "Catalog estimates use today's rates. Enter a fee to override an estimate, or clear the override to recalculate."}</p>
      </div>
      {value.lines.map((line, index) => {
        const { serviceId, name, frequency, amount } = line
        const service = catalog.get(serviceId)
        const selection = value.selections[index]
        const manual = selection.scopeLine
        const row = picker.get(serviceId)
        const edit = (patch: Partial<Record<keyof ProposalSelection, unknown>>) =>
          update({ ...value, selections: updateSelection(value.selections, serviceId, patch) })
        const setLine = (patch: Partial<ScopeFee>) => {
          const next = { ...line, ...patch }
          const lines = value.lines.map(entry => entry === line ? next : entry)
          const selections = manual ? updateSelection(value.selections, serviceId, {
            scopeLine: {
              ...manual, name: next.name, amount: next.amount ?? 0,
              ...(patch.frequency ? scopeFrequencyFields(patch.frequency) : {}),
            },
          }) : patch.amount !== undefined ? updateSelection(value.selections, serviceId, { override: null }) : value.selections
          onChange({ ...value, lines, selections })
        }
        const estimate = !original && service?.active && !manual
        const feeLabel = service ? service.group + ' ' + name : name || 'service ' + (index + 1)
        const missing = estimate && amount == null ? requiredInputs(service, selection)
          .filter(key => value.inputs[key] == null).map(key => inputLabels.get(key) ?? key) : []
        const heading = entryId + '-' + serviceId
        return (
          <section className="scope-estimate-line" key={serviceId} aria-labelledby={heading}
            tabIndex={-1} ref={node => {
              if (node && pendingFocus.current === serviceId) {
                pendingFocus.current = null
                if (manual) node.querySelector('input')?.focus()
                else node.focus()
              }
            }}>
            <div className="scope-estimate-heading">
              <strong id={heading}>{manual ? 'Custom service ' + (index + 1) : name}</strong>
              {!manual && <span className="muted-text">{frequency || 'Confirm fee type'}{!service?.active ? ' (retired)' : ''}</span>}
              <button type="button" className="ghost-action" aria-label={`Remove ${feeLabel}`}
                onClick={() => remove(index)}>Remove</button>
            </div>
            <div className="scope-estimate-grid">
              {manual && (
                <>
                  <label className="field"><span>Service name</span>
                    <input className="input" required maxLength={240} pattern=".*\S.*" value={name}
                      onChange={event => setLine({ name: event.target.value })} />
                  </label>
                </>
              )}
              {(original || manual || !service?.active) && (
                <label className="field"><span>Fee type</span>
                  <select className="input" required value={frequency}
                    onChange={event => setLine({ frequency: event.target.value as ScopeFrequency })}>
                    {!frequency && <option value="">Choose the agreed frequency</option>}
                    {SCOPE_FREQUENCIES.map(choice => <option key={choice}>{choice}</option>)}
                  </select>
                </label>
              )}
              {row && row.options.length > 1 && (
                <label className="field"><span>Tier</span>
                  <select className="input" aria-label={`Tier for ${row.group} ${row.name}`} value={serviceId}
                    onChange={event => changeTier(index, event.target.value)}>
                    {row.options.map(option => (
                      <option key={option.id} value={option.id} disabled={!option.active || (option.id !== serviceId && selected.has(option.id))}>{option.tier ?? option.name}</option>
                    ))}
                  </select>
                </label>
              )}
              {service?.active && <ServiceOptions service={service} selection={selection} edit={edit} />}
              {estimate ? (
                <>
                  <AmountField label="Override ($)" name={`Override for ${feeLabel}`} value={selection.override}
                    change={override => edit({ override })} placeholder="Use estimate" />
                  <div className="scope-estimate-price">
                    <span>{selection.override != null ? 'Your fee' : "Today's estimate"}</span>
                    <strong>{amount == null ? 'Not yet priced' : formatProposalMoney(amount)}</strong>
                    {amount == null && <small>{missing.length
                      ? `Enter ${missing.join(', ')} above.`
                      : 'Check the counts and rates or enter a fee.'}</small>}
                  </div>
                </>
              ) : (
                <AmountField label={original ? 'Agreed fee ($)' : 'Fee ($)'} name={`${side} fee for ${feeLabel}`}
                  value={amount} change={fee => setLine({ amount: fee })} placeholder="Unknown" />
              )}
            </div>
          </section>
        )
      })}
      {value.lines.length >= 200 ? <p role="status">You have reached the limit of 200 services.</p> : (
        <div className="scope-estimate-actions">
          <CatalogPicker groups={available} pick={addService} />
          <button ref={addButton} type="button" className="secondary-action" onClick={addCustom}><Plus size={16} aria-hidden="true" />Add custom service</button>
        </div>
      )}
      <details>
        <summary>Client details and notes</summary>
        <p className="muted-text">These details stay with this review. Editing them leaves the client profile unchanged.</p>
        <div className="scope-estimate-grid">
          {contactFields.map(([key, label, max]) => (
            <label className="field" key={key}><span>{label}</span>
              <input className="input" maxLength={max} value={value.prospect[key] ?? ''}
                onChange={event => onChange({ ...value, prospect: { ...value.prospect, [key]: event.target.value } })} />
            </label>
          ))}
          <label className="field full-span"><span>Notes</span>
            <textarea className="input" rows={3} maxLength={4000} value={value.prospect.notes ?? ''}
              onChange={event => onChange({ ...value, prospect: { ...value.prospect, notes: event.target.value } })} />
          </label>
        </div>
      </details>
    </div>
  )
}
