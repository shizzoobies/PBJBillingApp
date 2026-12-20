import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowLeft, Check, History, LockKeyhole } from 'lucide-react'
import { Link } from 'react-router-dom'
import { defaultProposalPricing } from '../../lib/proposal-pricing.js'
import { clientComparisons, fetchFirmSettings, type ClientScopeBaseline } from '../lib/api'
import { blankScope, originalSide, type ComparisonDraft, type SavedComparison } from '../lib/scopeComparisons'
import { ApiError, type Client, type Proposal, type ProposalPricing } from '../lib/types'
import { CLIENT_SCOPE_REVIEW_ANCHOR } from '../lib/clientSections'
import { firmToday } from '../../lib/firm-time.js'
import { ScopeEstimateFields, repriceScopeSide, type ScopeSide } from './ScopeEstimateFields'
import { ScopeComparisonView } from './ScopeComparisonView'
import './ScopeComparison.css'

type Props = {
  client: Client
  baseline: ClientScopeBaseline | null
  accepted?: Proposal
  onEditing?: (editing: boolean) => void
}
type ReviewData = { pricing: ProposalPricing; comparisons: SavedComparison[] }
const steps = ['Original', 'Current', 'Compare'] as const
type Step = typeof steps[number]
const stamp = (day: string) => day ? new Date(day.length === 10 ? day + 'T12:00:00Z' : day)
  .toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' }) : 'Undated'
const hasDetails = (side: ScopeSide) => side.lines.length > 0 || Object.keys(side.inputs).length > 0

export function AnnualReviewJump() {
  return <button className="link-button sc-jump" type="button" onClick={() => {
    const heading = document.getElementById(CLIENT_SCOPE_REVIEW_ANCHOR)
    heading?.focus({ preventScroll: true })
    heading?.scrollIntoView?.({ block: 'start' })
  }}>Annual review and history</button>
}

function currentFrom(original: ScopeSide, pricing: ProposalPricing) {
  const inputs = { ...original.inputs }
  delete inputs.transactions
  const active = new Set(pricing.services.filter(service => service.active).map(service => service.id))
  const selections = original.selections.map(service => {
    if (!active.has(service.serviceId) || service.override == null) return service
    const copy = { ...service }
    delete copy.override
    return copy
  })
  return repriceScopeSide({ ...original, selections, inputs, date: firmToday() }, pricing)
}

export function ScopeComparison(props: Props) {
  const { client } = props
  const [version, setVersion] = useState(0)
  const [data, setData] = useState<ReviewData | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    Promise.all([clientComparisons(client.id), fetchFirmSettings()]).then(([comparisons, firm]) => {
      if (active) setData({ comparisons, pricing: firm.proposalPricing ?? defaultProposalPricing() })
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [client.id, version])
  if (!data) return failed ? <div className="panel">
    <p role="alert">Could not load the saved comparisons or service catalog. Your records are unchanged.</p>
    <button type="button" className="secondary-action" onClick={() => { setFailed(false); setVersion(v => v + 1) }}>Retry comparison</button>
  </div> : <p role="status">Loading comparisons…</p>
  return <Workspace {...props} {...data} onSaved={comparisons => setData({ ...data, comparisons })} />
}

function Workspace({ client, accepted, baseline, pricing, comparisons, onEditing, onSaved }:
  Props & ReviewData & { onSaved: (history: SavedComparison[]) => void }) {
  const [draft, setDraft] = useState<ComparisonDraft | null>(null)
  const [step, setStep] = useState<Step>('Original')
  const [selected, setSelected] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [conflict, setConflict] = useState(false)
  const [saved, setSaved] = useState(false)
  const [copied, setCopied] = useState(false)
  const latest = comparisons[0]
  const record = comparisons.find(s => s.id === selected) ?? latest
  const pending = useRef(false)
  const attempt = useRef<{ key: string; id: string } | null>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const started = useRef(false)
  const editing = draft !== null

  useEffect(() => {
    if (started.current) {
      title.current?.focus({ preventScroll: true })
      title.current?.scrollIntoView?.({ block: 'start', behavior: 'instant' })
    }
  }, [editing, step, selected])

  const source = baseline ? 'Earlier original' : accepted ? 'Accepted proposal' : 'Manual entry'
  const imported = originalSide(client, baseline, accepted, pricing.services)
  function begin(manual = false) {
    started.current = true
    const original = manual ? blankScope(client) : latest?.original ?? imported
    const sourceId = manual ? null : latest ? latest.sourceId : baseline?.id ?? accepted?.id ?? null
    setDraft({ original, sourceId, current: latest ? repriceScopeSide({ ...latest.current, date: firmToday() }, pricing) : blankScope(client), note: '' })
    setCopied(Boolean(latest))
    setStep(latest ? 'Current' : 'Original')
    setSaved(false)
    setProblem('')
    setConflict(false)
    onEditing?.(true)
  }
  function finish() {
    setDraft(null)
    setSelected('')
    setProblem('')
    attempt.current = null
    onEditing?.(false)
  }
  function changeStep(next: Step) {
    if (!draft || busy || !form.current?.reportValidity()) return
    if (step === 'Original' && next === 'Current' && !copied) {
      setDraft({ ...draft, current: currentFrom(draft.original, pricing) })
      setCopied(true)
    }
    setProblem('')
    setStep(next)
  }
  async function save() {
    if (!draft || pending.current || conflict || step !== 'Compare') return
    const fields = { ...draft, previousId: latest?.id ?? null }
    const key = JSON.stringify(fields)
    if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() }
    const id = attempt.current.id
    pending.current = true
    setBusy(true)
    setProblem('')
    try {
      const next = await clientComparisons(client.id, { ...fields, id })
      if (!next.some(c => c.id === id)) throw new Error('Unconfirmed save')
      onSaved(next)
      finish()
      setSelected(id)
      setSaved(true)
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setConflict(true)
        setProblem('This comparison could not be saved. Check for a newer version or a change to the original.')
      } else {
        setProblem(error instanceof ApiError ? error.message : 'Save could not be confirmed. Your edits are still here. Try again.')
      }
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return <section className="panel sc-work" aria-label="Scope comparison">
    <div className="sc-line">
      <h3 tabIndex={-1} ref={title}>{draft ? ['Original scope', 'Current work', 'Review changes'][steps.indexOf(step)]
        : record ? 'Scope comparison' : 'Compare scope'}</h3>
      <span className="sc-owner"><LockKeyhole size={14} aria-hidden="true" /> {draft ? 'Unsaved comparison · ' : ''}Owners only</span>
    </div>
    {draft ? <>
      <ol className="sc-steps" aria-label="Comparison steps">{steps.map((s, i) => <li key={s}
        aria-current={s === step ? 'step' : undefined}><span>{i + 1}</span> {s}</li>)}</ol>
      <form ref={form} onSubmit={event => {
        event.preventDefault()
        if (step === 'Compare') void save()
        else changeStep(step === 'Original' ? 'Current' : 'Compare')
      }} onInvalidCapture={event => {
        const details = (event.target as HTMLElement).closest('details')
        if (details) details.open = true
      }}>
        <fieldset disabled={busy}>
          {step === 'Compare' ? <>
            <p className="muted-text">{stamp(draft.original.date)} to {stamp(draft.current.date)} · Saving keeps a private copy. No proposal or letter is created.</p>
            <ScopeComparisonView client={client} draft={draft} pricing={pricing} />
            <label className="field"><span>Reason for the change or pricing decision (optional)</span>
              <textarea rows={3} maxLength={2000} className="input" value={draft.note}
                onChange={e => setDraft({ ...draft, note: e.target.value })} /></label>
          </> : <>
            {step === 'Original' ? <p className="muted-text">
              {draft.sourceId ? 'Check the imported values and fill in missing details. The source stays intact.' : 'Enter what you quoted at the time. Leave unknown values blank.'}
              {copied && ' Edits here leave the current side as entered.'}</p>
              : <div className="sc-line">
                <p className="muted-text">{latest ? 'Confirm the prior transaction count and services against today’s work. Catalog estimates refresh at today’s rates. Overrides stay in place.' : 'Enter the monthly transaction count manually. Check the copied services and counts. Historical overrides stay on the original.'}</p>
                <button type="button" className="link-button" onClick={() => {
                  if (!window.confirm('Replace the current entries with the original details and clear the current transaction count?')) return
                  setDraft({ ...draft, current: currentFrom(draft.original, pricing) })
                  form.current?.querySelector<HTMLInputElement>('input[type=number]')?.focus()
                }}>Reset from original</button>
              </div>}
            <ScopeEstimateFields key={step} side={step} pricing={pricing}
              value={step === 'Original' ? draft.original : draft.current}
              onChange={next => setDraft({ ...draft, [step === 'Original' ? 'original' : 'current']: next })} />
          </>}
          {problem && <p role="alert" className="auth-error">{problem}</p>}
          {conflict && <p role="alert">Keep this tab open to copy your work and <a
            href={'/clients/' + encodeURIComponent(client.id) + '?tab=scope'} target="_blank" rel="noreferrer">open the latest version</a> in a new tab.</p>}
          <div className="sc-actions">
            {step !== 'Original' && <button type="button" className="secondary-action"
              onClick={() => changeStep(step === 'Compare' ? 'Current' : 'Original')}><ArrowLeft size={15} aria-hidden="true" /> Back</button>}
            <button type="button" className="ghost-action" onClick={() => {
              if (window.confirm('Discard this unsaved comparison? Saved versions will stay on this client.')) finish()
            }}>Cancel</button>
            <button className="primary-action" type="submit" disabled={step === 'Compare' && (conflict ||
              (!hasDetails(draft.original) && !hasDetails(draft.current)))}>
              {step === 'Original' ? 'Enter current work' : step === 'Current' ? 'Compare changes' : busy ? 'Saving…' : 'Save comparison'}
              {step !== 'Compare' && <ArrowRight size={16} aria-hidden="true" />}
            </button>
          </div>
          {step === 'Compare' && !hasDetails(draft.original) && !hasDetails(draft.current) &&
            <p role="status">Enter a count or service before saving.</p>}
        </fieldset>
      </form>
    </> : record ? <>
      {saved && <div className="sc-line">
        <p role="status" className="sc-saved"><Check size={18} aria-hidden="true" /> Comparison saved. {record === latest ? 'Annual completion is separate.' : 'A newer version also exists. See Saved versions.'}</p>
        <AnnualReviewJump />
      </div>}
      <div className="sc-line">
        <label className="sc-versions"><History size={16} aria-hidden="true" /> Saved versions
          <select className="input" value={record.id} onChange={e => { started.current = true; setSaved(false); setSelected(e.target.value) }}>
            {comparisons.map((v, i) => <option value={v.id} key={v.id}>{stamp(v.createdAt)} · v{comparisons.length - i}{i === 0 ? ' (latest)' : ''}</option>)}
          </select>
        </label>
        {record === latest && <button type="button" className="secondary-action" onClick={() => begin()}>Update comparison</button>}
      </div>
      <p className="muted-text">Original {stamp(record.original.date)} · Current work {stamp(record.current.date)}</p>
      <ScopeComparisonView client={client} key={record.id} draft={record} pricing={pricing} />
      {record.note && <div className="sc-note"><h4>Pricing decision</h4><p>{record.note}</p></div>}
      <div className="sc-line sc-next">
        <div><h4>Ready to write a price increase letter?</h4>
          <p className="muted-text">Use the changes above as a reference. Enter the new terms in Letters and review them before sending.</p></div>
        <Link to="/letters">Open Letters</Link>
      </div>
    </> : <>
      <p>Compare the original agreement with today’s work and prices. The review stays here on {client.name}.</p>
      <div className="sc-source">
        <div><h4>{source}{imported.date && ' · ' + stamp(imported.date)}</h4>
          <p className="muted-text">{baseline || accepted
            ? [imported.inputs.transactions == null ? 'Monthly count unknown' : imported.inputs.transactions.toLocaleString('en-US') + ' transactions per month',
              imported.lines.length + (imported.lines.length === 1 ? ' service' : ' services')].join(' · ')
            : 'Bring the original counts and services. You can leave missing figures blank.'}</p>
        </div>
        <button type="button" className="primary-action" onClick={() => begin()}>Start comparison <ArrowRight size={16} aria-hidden="true" /></button>
      </div>
      <div className="sc-line">
        <small>No new proposal, billing change or email.</small>
        {accepted && !baseline && <button type="button" className="link-button" onClick={() => begin(true)}>Enter an earlier original</button>}
      </div>
    </>}
  </section>
}
