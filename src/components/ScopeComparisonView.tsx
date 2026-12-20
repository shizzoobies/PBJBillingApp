import { useState } from 'react'
import { SALES_TAX_AMOUNT_KEY } from '../../lib/proposal-pricing.js'
import { SCOPE_FREQUENCIES } from '../../lib/proposal-scope.js'
import { compareServices, feeTotal, type ComparisonDraft } from '../lib/scopeComparisons'
import type { Client, ProposalPricing } from '../lib/types'
import { currency } from '../lib/utils'
import type { ScopeSide } from './ScopeEstimateFields'

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 })
const valueText = (value: number | undefined) => value == null ? 'Unknown' : number.format(value)
const inputValue = (k: string, n: number | undefined) => k === SALES_TAX_AMOUNT_KEY && n != null ? currency.format(n) : valueText(n)
const money = (n: number | null) => n === null ? 'Unpriced' : currency.format(n)
function difference(a: number | null | undefined, b: number | null | undefined, dollars = false) {
  if (a == null || b == null) return 'Unknown'
  const delta = dollars ? (Math.round(b * 100) - Math.round(a * 100)) / 100 : b - a
  if (delta === 0) return 'No change'
  return (delta > 0 ? '+' : '−') + (dollars ? money(Math.abs(delta)) : number.format(Math.abs(delta)))
}

const labels = {
  company: 'Company', contactName: 'Contact', title: 'Title', email: 'Email', phone: 'Phone', addressLine1: 'Address',
  addressLine2: 'Address line 2', city: 'City', state: 'State', postalCode: 'ZIP code', notes: 'Notes',
}

function FeeCell({ item, label }: { item?: ReturnType<typeof compareServices>[number]['old']; label: string }) {
  return <td data-label={label}>{item ? <>
    <strong>{item.name}</strong><span>{item.frequency} · {money(item.amount)}</span>
    {item.options && <small>{item.options}</small>}
  </> : 'None'}</td>
}

function Details({ original, current }: { original: ScopeSide; current: ScopeSide }) {
  const fields = (Object.keys(labels) as Array<keyof typeof labels>).filter(k => original.prospect[k] || current.prospect[k])
  if (!fields.length) return null
  return <details><summary>Client details and notes</summary>
    <table><thead><tr><th>Field</th><th>Original</th><th>Current</th></tr></thead>
      <tbody>{fields.map(k => <tr key={k}>
        <th scope="row">{labels[k]}</th>
        <td data-label="Original">{original.prospect[k] || 'Unknown'}</td>
        <td data-label="Current">{current.prospect[k] || 'Unknown'}</td>
      </tr>)}</tbody>
    </table>
  </details>
}

function billingToday(client: Client) {
  if (client.billingMode === 'annual') return client.annualRate == null ? 'Annual fee not set' : currency.format(client.annualRate) + ' annually'
  if (client.billingMode === 'subscription') return client.monthlyRate == null ? 'Monthly rate not set' : currency.format(client.monthlyRate) + ' monthly'
  return 'Hourly'
}

export function ScopeComparisonView({ client, draft: { original: a, current: b }, pricing }: {
  client: Client; draft: ComparisonDraft; pricing: ProposalPricing
}) {
  const [changedOnly, setChangedOnly] = useState(false)
  const oldCount = a.inputs.transactions
  const newCount = b.inputs.transactions
  const pct = oldCount > 0 && newCount != null && newCount !== oldCount
    ? new Intl.NumberFormat('en-US', { maximumFractionDigits: 1, style: 'percent', signDisplay: 'always' }).format((newCount - oldCount) / oldCount)
    : ''
  const services = compareServices(a, b)
  const changed = services.filter(s => s.status !== 'Unchanged')
  const other = [...new Set([...Object.keys(a.inputs), ...Object.keys(b.inputs)])].filter(k => k !== 'transactions')
  const frequencies = SCOPE_FREQUENCIES.filter(f => [...a.lines, ...b.lines].some(line => line.frequency === f))
  const names = new Map(pricing.inputs.map(i => [i.key, i.label]))
  return <div className="sc-results">
    <h4>Monthly transactions</h4>
    <dl className="sc-metrics">
      <div><dt>Original</dt><dd>{valueText(oldCount)}</dd></div>
      <div><dt>Current</dt><dd>{valueText(newCount)}</dd></div>
      <div><dt>Change</dt><dd>{difference(oldCount, newCount)} {pct && <small>{pct}</small>}</dd></div>
    </dl>
    {(oldCount == null || newCount == null) && <p className="muted-text">Both counts are needed to measure the change. Blank means unknown.</p>}
    {other.length > 0 && <table aria-label="Other counts and amounts">
      <thead><tr><th>Other inputs</th><th>Original</th><th>Current</th><th>Change</th></tr></thead>
      <tbody>{other.map(k => <tr key={k}><th scope="row">{names.get(k) || k}</th>
        <td data-label="Original">{inputValue(k, a.inputs[k])}</td>
        <td data-label="Current">{inputValue(k, b.inputs[k])}</td>
        <td data-label="Change">{difference(a.inputs[k], b.inputs[k], k === SALES_TAX_AMOUNT_KEY)}</td>
      </tr>)}</tbody>
    </table>}
    {frequencies.length > 0 && <>
      <h4>Fee comparison</h4>
      {(!a.lines.length || !b.lines.length) && <p className="muted-text">No services were entered for the {a.lines.length ? 'current' : 'original'} side. The difference in total fees is unknown.</p>}
      <table aria-label="Fees by frequency">
        <thead><tr><th>Fee type</th><th>Original</th><th>Estimate</th><th>Change</th></tr></thead>
        <tbody>{frequencies.map(f => {
          const old = a.lines.length ? feeTotal(a.lines, f) : null
          const next = b.lines.length ? feeTotal(b.lines, f) : null
          return <tr key={f}><th scope="row">{f}</th><td data-label="Original">{money(old)}</td>
            <td data-label="Estimate">{money(next)}</td><td data-label="Change">{difference(old, next, true)}</td></tr>
        })}</tbody>
      </table>
      <p><strong>Client billing setting today</strong> · {billingToday(client)}{client.billToClientId ? ' · Billed through another client' : ''}</p>
      <p className="muted-text">Estimates can reflect different rates as well as different work. Unpriced items leave their fee total unknown. Billing stays unchanged.</p>
    </>}
    <div className="sc-line">
      <h4>Services{services.length > 0 && ' · ' + changed.length + ' of ' + services.length + ' changed'}</h4>
      {changed.length < services.length && <label><input type="checkbox" checked={changedOnly}
        onChange={event => setChangedOnly(event.target.checked)} /> Changes only</label>}
    </div>
    {!services.length ? <p>No services recorded. This comparison covers the counts and details entered.</p>
      : changedOnly && !changed.length ? <p>No service changes.</p>
      : <table className="sc-service" aria-label="Service comparison">
        <thead><tr><th>Change</th><th>Original</th><th>Current</th></tr></thead>
        <tbody>{(changedOnly ? changed : services).map(({ id, status, old, next }) =>
          <tr key={id}><th scope="row"><span className={'sc-tag sc-' + status}>{status}</span></th>
            <FeeCell item={old} label="Original" /><FeeCell item={next} label="Current" /></tr>)}</tbody>
      </table>}
    <Details original={a} current={b} />
  </div>
}
