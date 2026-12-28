import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CalendarDays, ChevronRight, CircleDollarSign, Clock3, RefreshCw, ScanSearch, Sparkles } from 'lucide-react'
import { fetchPracticeManager } from '../lib/api'
import { views, type Account, type Practice, type View } from '../lib/practice'
import './PracticeManager.css'
import { PracticeDesk } from './PracticeDesk'

const names = { today: 'Today', profitability: 'Profitability', scope: 'Scope', pricing: 'Pricing', payroll: 'Payroll', review: 'Bookkeeping Review', receivables: 'Accounts Receivable' }
const prompts = {
  today: 'Give me my daily briefing. What are the three most important things to follow up on today and why?',
  profitability: 'Which clients need a closer look at their realized rate or labor margin? Show missing cost coverage separately.',
  scope: 'Which clients show sustained extra hours or documented scope changes? Separate evidence from anything I need to verify.',
  pricing: 'Compare the monthly fee scenarios. Explain the hours and assumptions behind the biggest opportunities.',
  payroll: 'Which weeks need my attention for the latest ended pay period? Separate missing submissions, approval holds and time flags.',
}
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0 })
const money = (n: number | null) => n == null ? 'Unknown' : usd.format(n)
const hours = (n: number) => n.toFixed(2) + ' h'
const date = (s: string) => new Date(s + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
const month = (s: string) => new Date(s + '-01T12:00:00').toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
const scopePath = (id: string) => '/clients/' + encodeURIComponent(id) + '?tab=scope#client-scope-comparison'
const payrollStates = { ready: 'Approved', paid: 'Paid', no_time: 'Check time', not_ready: 'Needs review' }
const url = (view: View) => '/practice-manager?view=' + view

function Briefing({ data }: { data: Practice }) {
  const { clients, tasks, reviews, overdue, payroll, today } = data
  const late = tasks.filter(t => t.due < today)
  const open = payroll.people.filter(p => p.state === 'not_ready')
  const checks = payroll.people.filter(p => p.state === 'no_time')
  const proposals = clients.flatMap(c => c.proposal ? [c.proposal] : [])
  const loss = clients.filter(c => c.margin != null && c.margin < 0)
  const incomplete = clients.filter(c => c.incomplete).length
  const scope = clients.filter(c => c.review)
  const focus = open.length ? 'Review payroll for ' + open.map(p => p.name).slice(0, 2).join(' and ') + (open.length > 2 ? ' and others' : '')
    : late.length ? 'Start with the oldest overdue checklist' : checks.length ? 'Verify weeks without time'
    : overdue.length ? 'Follow up on overdue invoices' : scope.length ? 'Check changes in client work' : 'Your daily briefing'
  const cards = [
    { view: 'payroll', label: 'Payroll', value: open.length, detail: 'People needing review', icon: Clock3 },
    { view: 'profitability', label: 'Profitability', value: loss.length, detail: 'Negative labor margin', icon: CircleDollarSign },
    { view: 'scope', label: 'Scope', value: scope.length, detail: 'Clients to review', icon: ScanSearch },
    { view: 'pricing', label: 'Pricing', value: money(proposals.reduce((s, p) => s + p.delta, 0)), detail: 'Possible monthly increase', icon: CalendarDays },
  ] as const
  return <>
    <section className="pm-lead">
      <h2>{focus}</h2>
      <p>{date(payroll.start)} to {date(payroll.end)} payroll · {checks.length} {checks.length === 1 ? 'person' : 'people'} without recorded time · {late.length} overdue {late.length === 1 ? 'checklist' : 'checklists'} · {overdue.length} past-due {overdue.length === 1 ? 'invoice' : 'invoices'}</p>
      <div className="pm-cards">{cards.map(({ view, label, value, detail, icon: Icon }) =>
        <Link key={view} to={url(view)}><span><Icon size={17} aria-hidden="true" /> {label}</span>
          <strong>{value}</strong><small>{detail}</small></Link>)}</div>
      <small>Client figures cover {month(data.months[0])} to {month(data.months[2])}. {incomplete} {incomplete === 1 ? 'client has' : 'clients have'} incomplete costs. Pricing is for review only.</small>
    </section>
    <div className="pm-split">
      <section className="pm-box"><h2>Deadlines this week</h2>
        <p>Overdue and due in the next seven days</p>
        {!tasks.length && <p>No open deadlines in this window.</p>}
        {tasks.map(t => <Link key={t.id} className="pm-line" to={'/checklists?focus=' + encodeURIComponent(t.id)}>
          <span><b>{t.title}</b><small>{t.client}</small></span>
          <span className={t.due < today ? 'pm-warn' : ''}>{t.due === today ? 'Today' : date(t.due)}</span>
        </Link>)}
      </section>
      <section className="pm-box"><h2>Follow up</h2>
        {[...open, ...checks].map(p => <Link key={p.id} className="pm-line" to={url('payroll')}>
          <span><b>{p.name}</b><small>{p.state === 'no_time' ? 'Check whether time is expected' : 'Review payroll weeks'}</small></span>
          <ChevronRight size={17} aria-hidden="true" /></Link>)}
        {overdue.map(i => <Link key={i.id} className="pm-line" to={i.period ? '/invoices?period=' + encodeURIComponent(i.period) : '/invoices'}>
          <span><b>{i.name}</b><small>Past due · {i.number}</small></span><span>{date(i.due)}</span></Link>)}
        {reviews.map(r => <Link key={r.clientId} className="pm-line" to={scopePath(r.clientId)}>
          <span><b>{r.name}</b><small>{r.year} annual review due</small></span><ChevronRight size={17} aria-hidden="true" /></Link>)}
        {!open.length && !checks.length && !overdue.length && !reviews.length && <p>No payroll, invoice or annual review follow-ups.</p>}
      </section>
    </div>
  </>
}

function Payroll({ data }: { data: Practice['payroll'] }) {
  return <section className="pm-box"><h2>Payroll readiness</h2>
    <p>Latest ended pay period · {data.start} to {data.end}. PBJ records only. Open a week to verify it. Time flags are prompts to check, even when a week is approved.</p>
    {!data.people.length && <p>No employee records for this period.</p>}
    {data.people.map(p => <article className="pm-weeks" key={p.id}>
      <div><strong>{p.name}</strong><small>{hours(p.hours)} · {payrollStates[p.state]}</small></div>
      {p.weeks.map(w => <Link key={w.start} to={w.href}>
        <span>{date(w.start)} · {hours(w.hours)}</span>
        <b className={['Needs approval', 'Missing submission', 'Awaiting resubmission'].includes(w.status) ? 'pm-warn' : ''}>{w.status}</b>
        {w.flags.length > 0 && <small>{w.flags.join(' · ')}</small>}
      </Link>)}
    </article>)}
    <small>People with no hours may be off or may not track time. Confirm before following up. Nothing is sent to QuickBooks.</small>
  </section>
}

function ClientDetails({ client: c, months, view }: { client: Account; months: string[]; view: View }) {
  const p = c.proposal
  const missing = !c.history.some(m => m && m.estimate != null && m.estimate > 0)
  const note = view === 'pricing' ? p ? money(p.fee) + ' to ' + money(p.proposed) + ' / month' : c.hold :
    view === 'scope' ? [missing ? 'No hours estimate' : c.above + ' months over estimate',
      c.scope?.added.length ? 'Added services' : '', c.grew ? 'Volume increased' : ''].filter(Boolean).join(' · ') :
    c.observed ? money(c.revenue) + ' revenue · ' + hours(c.hours) + ' · ' + money(c.rate) + '/h' : 'No recorded hours'
  return <details className="pm-client">
    <summary>
      <span><b>{c.name}</b><small>{note}</small></span>
      <strong className={c.margin != null && c.margin < 0 && view === 'profitability' ? 'pm-warn' : ''}>
        {view === 'pricing' ? p ? '+' + money(p.delta) : 'On hold' :
          view === 'scope' ? c.review ? 'Review' : 'Details' :
          c.incomplete ? 'Check costs' : c.margin == null ? 'No margin' : money(c.margin) + ' margin'}
      </strong>
    </summary>
    <div className="pm-detail">
      {view === 'pricing' && p && <p><b>{money(p.proposed)} per month</b> keeps the planned rate of {money(p.rate)}/h at {p.hours} average hours, compared with {p.estimate} estimated. This would add {money(p.delta * 12)} over 12 months if the new fee held.</p>}
      {view !== 'profitability' && (c.scope ? <>
        <p>Latest saved comparison · monthly transactions {c.scope.prior ?? 'unknown'} to {c.scope.current ?? 'unknown'}.</p>
        <p>{c.scope.added.length ? 'Services added since the original agreement include ' + c.scope.added.join(', ') + '.' : 'No added services in this comparison.'}</p>
      </> : <p>No saved comparison. Hours alone cannot establish a change to the agreement.</p>)}
      {c.incomplete && <p className="pm-warn">Missing cost rates. Known labor cost is {money(c.cost)}. Margin is withheld.</p>}
      <div className="pm-months">{months.map((m, i) => {
        const row = c.history[i]
        return <div key={m}><b>{month(m)}</b>{row ? <>
          <span>{hours(row.hours)} worked</span><span>{row.estimate == null ? 'No estimate' : hours(row.estimate) + ' estimated'}</span>
          <span>{money(row.revenue)} revenue</span><span>{money(row.cost)} {row.incomplete ? 'known cost' : 'labor cost'}</span>
        </> : <span>No time recorded</span>}</div>
      })}</div>
      <div className="pm-links">
        <Link to={scopePath(c.id)}>Review scope</Link>
        <Link to={'/client-recap?clientId=' + encodeURIComponent(c.id)}>Open Client Recap</Link>
      </div>
    </div>
  </details>
}

function Clients({ data, view }: { data: Practice; view: Exclude<View, 'payroll' | 'today' | 'review' | 'receivables'> }) {
  const [query, setQuery] = useState('')
  const [all, setAll] = useState(false)
  const isPricing = view === 'pricing'
  const isProfit = view === 'profitability'
  const shown = data.clients.filter(c => (all || (isPricing ? c.proposal : isProfit ? c.observed : c.review)) &&
    c.name.toLowerCase().includes(query.trim().toLowerCase()))
  if (isPricing) shown.sort((a,b) => (b.proposal?.delta ?? 0) - (a.proposal?.delta ?? 0))
  return <section className="pm-box">
    <h2>{isPricing ? 'Pricing recommendations' : isProfit ? 'Client profitability' : 'Scope changes'}</h2>
    <p>{month(data.months[0])} to {month(data.months[2])} · {isProfit
      ? 'Lowest realized rate first. Figures use Client Recap service revenue and labor cost for months with time. Margin excludes overhead.'
      : isPricing ? 'Scenarios only. A stable monthly fee divided by estimated hours gives the planned rate. We apply it to three months of average hours when at least two months and the average exceed plan. No billing changes.'
      : 'Two or more months above the current estimate, added services, or higher transaction counts in the latest saved comparison. Check the agreement before changing terms.'}</p>
    <div className="pm-tools">
      <input className="input" type="search" aria-label="Find a client" placeholder="Find a client" value={query} onChange={e => setQuery(e.target.value)} />
      <label><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} /> Include all active clients</label>
    </div>
    <small role="status">{shown.length} of {data.clients.length} clients</small>
    {shown.map(c => <ClientDetails key={c.id} view={view} client={c} months={data.months} />)}
    {!shown.length && <p>{query ? 'No matching clients. Clear your search or include all clients.' : 'No clients meet these criteria. Include all active clients to check the underlying details.'}</p>}
  </section>
}

export function PracticeManagerPage() {
  const [search] = useSearchParams()
  const view = views.find(v => v === search.get('view')) ?? 'today'
  const [data, setData] = useState<Practice | null>(null)
  const [error, setError] = useState(false)
  const [reload, setReload] = useState(0)
  const desk = view === 'review' || view === 'receivables'
  useEffect(() => {
    if (desk) return
    const controller = new AbortController()
    fetchPracticeManager(controller.signal).then(result => {
      if (!controller.signal.aborted) setData(result)
    }).catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [reload, desk])
  function refresh() { setData(null); setError(false); setReload(n => n + 1) }
  return <div className="pm-page">
    <header className="pm-header"><div><h1>AI Practice Manager</h1><p>{!desk && data ? new Date(data.today + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : 'Owner overview'}</p></div>
      {!desk && <div className="pm-tools">
        <button className="ghost-action" onClick={refresh} disabled={!data && !error}><RefreshCw size={16} aria-hidden="true" /> Refresh</button>
        <button className="primary-action" disabled={!data} onClick={() => window.dispatchEvent(new CustomEvent('pbj:practice-question', {
          detail: 'Use AI Practice Manager. ' + prompts[view],
        }))}><Sparkles size={16} aria-hidden="true" /> Ask about {view === 'today' ? 'today' : names[view].toLowerCase()}</button>
      </div>}
    </header>
    <nav aria-label="Practice Manager views">{views.map(v =>
      <Link key={v} to={url(v)} aria-current={v === view ? 'page' : undefined}>{names[v]}</Link>)}</nav>
    {desk ? <PracticeDesk key={view} view={view} /> : error ? <p role="alert">Could not load Practice Manager. <button className="link-button" onClick={refresh}>Try again</button></p> :
      !data ? <p role="status">Preparing your review...</p> :
        view === 'today' ? <Briefing data={data} /> : view === 'payroll' ? <Payroll data={data.payroll} /> :
        <Clients key={view} view={view} data={data} />}
  </div>
}
