import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { RefreshCw, Sparkles } from 'lucide-react'
import { fetchPracticeDesk, savePracticeDecision } from '../lib/api'
import type { Bill, Desk, DeskView, HistoryItem, Receivables, Review } from '../lib/desk'
import { analyzeLedger, sampleLedger, type Finding } from '../lib/ledgerReview'
import { checks, emptyRules, type Check, type ReviewRules } from '../lib/closeReview'
import { CloseReview } from './CloseReview'
import './PracticeDesk.css'

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const money = (cents: number) => usd.format(cents / 100)
const date = (s?: string | null) => s ? new Date(s + 'T12:00:00').toLocaleDateString('en-US', { month:'short', day:'numeric', year:'numeric' }) : 'Unknown'
const message = (error: unknown) => error instanceof Error ? error.message : 'Please try again.'
type Refresh = () => void

function Ask({ label, prompt }: { label: string; prompt: string }) {
  return <button className="primary-action" onClick={() => window.dispatchEvent(new CustomEvent('pbj:practice-question', {
    detail: 'Use AI Practice Manager. ' + prompt,
  }))}><Sparkles aria-hidden="true" size={16}/>{label}</button>
}

function History({ events }: { events: HistoryItem[] }) {
  return <ol className="pd-history">{events.map(e => <li key={e.id}>
    <strong>{e.status}</strong> {e.amount ? money(e.amount) : ''} {e.date && date(e.date)}
    {e.debit && <p>Draft only · Debit {e.debit} {money(e.amount!)} · Credit {e.credit} {money(e.amount!)}</p>}
    {e.note && <p>{e.note}</p>}
    <small>{e.label && e.label + ' · '}Saved {new Date(e.at).toLocaleString('en-US')}</small>
  </li>)}</ol>
}

function RecordAction({ data, subject, topic, refresh, bill, flag }: {
  data: Desk; subject: string; topic: string; refresh: Refresh; bill?: Bill; flag?: Finding
}) {
  const history = data.events.filter(e=>e.subject === subject && e.topic === topic)
  const head = history[0]
  const actions = bill ? ['Note','Follow-up','Promise',bill.held ? 'Clear hold' : 'Hold',
    ...(bill.next ? ['Complete follow-up'] : []), ...(bill.promise ? ['Clear promise'] : [])] :
    ['Reviewed','Ask staff','Needs adjustment','Dismissed','Reopened']
  const recurring = flag?.title === 'Recurring journal'
  const [status,setStatus] = useState(recurring && !head ? 'Needs adjustment' : actions[0])
  const [draft,setDraft] = useState('')
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const journal = status === 'Needs adjustment'
  const promise = status === 'Promise'
  const entry = flag?.entry
  return <div className="pd-action">
    {head && <div role="status"><strong>{head.status}</strong> · Saved in owner history</div>}
    <form key={head?.id ?? 'first'} onSubmit={async e=>{
      e.preventDefault()
      if (busy) return
      const form = new FormData(e.currentTarget)
      const field = (key: string) => String(form.get(key) ?? '').trim()
      setBusy(true)
      setError('')
      try {
        await savePracticeDecision({ view:data.view, subject, topic, previous:head?.id ?? '', status, note:field('note'),
          ...(flag && {label:flag.title}), ...(bill && {balance:bill.balance}), ...((promise || status === 'Follow-up') && {date:field('date')}),
          ...((promise || journal) && {amount:Math.round(Number(field('amount'))*100)}),
          ...(journal && {debit:field('debit'),credit:field('credit')}) })
        setStatus(actions[0])
        setDraft('')
        refresh()
      } catch (err) { setError(message(err)) }
      finally { setBusy(false) }
    }}>
      <div className="pd-fields">
        <label>{bill ? 'Next action' : 'Review decision'}<select value={status} onChange={e=>{
            setStatus(e.target.value)
            setError('')
            if (e.target.value === 'Ask staff' && !draft && flag) setDraft(flag.question)
          }}>
          {actions.map(a=><option key={a}>{a}</option>)}</select></label>
        {(promise || status === 'Follow-up') && <label>{promise ? 'Promised date' : 'Follow-up date'}<input type="date" name="date" required/></label>}
        {journal && <><label>Debit account<input name="debit" maxLength={100} defaultValue={entry?.debit} required/></label>
          <label>Credit account<input name="credit" maxLength={100} defaultValue={entry?.credit} required/></label></>}
        {(journal || promise) && <label>{journal ? 'Each side ($)' : 'Promised ($)'}<input name="amount" type="number" required min=".01" step=".01"
          max={bill ? bill.balance/100 : 999999999.99} defaultValue={bill ? bill.balance/100 : entry && entry.amount/100}/></label>}
      </div>
      {journal && <small>{entry && (recurring ? 'Based on the prior entry. Verify both accounts and amount. ' : 'Suggested reclassification from prior coding. Verify both accounts. ')}The same amount goes on both sides. No entry will post.</small>}
      {status === 'Hold' && <small>This stops drafts here only. Existing invoice settings do not change.</small>}
      <label>{status === 'Ask staff' ? 'Question for staff (draft only)' : journal ? 'Reason and supporting reference' : 'Owner note'}
        <textarea name="note" value={draft} onChange={e=>setDraft(e.target.value)} rows={2}
          required={journal || status === 'Ask staff' || status === 'Note'} maxLength={1000} placeholder="Only include details you want saved in history."/>
      </label>
      {error && <p className="pm-warn" role="alert">{error}</p>}
      <button className="ghost-action" disabled={busy}>{busy ? 'Saving...' : journal ? 'Save draft entry' : 'Save to history'}</button>
    </form>
    {!!history.length && <details><summary>History ({history.length})</summary><History events={history}/></details>}
  </div>
}

function ExportReview({ data, client, refresh }: { data: Review; client: string; refresh: Refresh }) {
  const [result,setResult] = useState<Awaited<ReturnType<typeof analyzeLedger>>>()
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [fileName,setFileName] = useState('')
  const sample = sampleLedger(data.month)
  const clientName = data.clients.find(c=>c.id === client)?.name
  const past = data.events.filter(e=>e.subject===client && e.topic.startsWith(data.month + ':') && !e.topic.endsWith(':packet'))
  async function load(file: File) {
    setResult(undefined)
    setError('')
    setBusy(true)
    try {
      if (file.size > 2_000_000) throw Error('Use a CSV under 2 MB.')
      setFileName(file.name)
      setResult(await analyzeLedger(await file.text(),data.month))
    } catch (err) { setError(message(err)) }
    finally { setBusy(false) }
  }
  return <section className="pm-box">
    <h2>Check a ledger export</h2>
    <p>Choose a file for {clientName}. The file stays in this tab. Only decisions and draft details you save go into history.</p>
    <details><summary>CSV format and sample</summary>
      <p>Use the selected month and up to three preceding months. Use YYYY-MM-DD, a positive expense amount with a payee, or one signed closing balance per account per month. Use plain numbers without currency symbols. Kind must be expense or balance. Keep the six sample columns in order, up to 5,000 rows and 2 MB.</p>
      <a download="sample-ledger.csv" href={'data:text/csv;charset=utf-8,'+encodeURIComponent(sample)}>Download sample CSV</a>
    </details>
    <div className="pm-tools">
      <input type="file" aria-label="Choose ledger CSV" accept=".csv,text/csv" disabled={busy} onChange={e=>{
        const file = e.target.files?.[0]
        e.target.value = ''
        if (file) void load(file)
      }}/>
      {['localhost','127.0.0.1'].includes(location.hostname) && <button className="ghost-action" disabled={busy}
        onClick={()=>load(new File([sample],'sample.csv'))}>Try sample data</button>}
      {result && <button className="ghost-action" onClick={()=>setResult(undefined)}>Clear export</button>}
    </div>
    {busy && <p role="status">Checking rows...</p>}
    {error && <p role="alert" className="pm-warn">{error}</p>}
    {result && <>
      <p role="status"><strong>{fileName}</strong> · {result.findings.length} items to check · {result.current} rows this month · {result.count - result.current} prior rows. Verify coverage and original documents before making changes.</p>
      {result.findings.map(flag => <details key={flag.topic} className="pd-record">
        <summary>{flag.title} · {flag.rows[0].payee || flag.rows[0].account} <span>{data.events.find(e=>e.subject===client && e.topic===flag.topic)?.status}</span></summary>
        <p>{flag.why} {flag.question}</p>
        <ul>{flag.rows.map((r,i)=><li key={i}>{date(r.date)} · {r.payee} {r.account} · {money(r.cents)} {r.ref && ' · '+r.ref}</li>)}</ul>
        <RecordAction data={data} subject={client} topic={flag.topic} flag={flag} refresh={refresh}/>
      </details>)}
      {!!result.findings.length && <Ask label="Draft review questions" prompt={'Bookkeeping review for '+clientName+' in '+data.month+'. Suggest questions for staff based on these check types only. No ledger details are available. '+[...new Set(result.findings.map(f=>f.title))].join(', ')+'. Draft only.'}/>}
    </>}
    {!!past.length && <details><summary>Saved finding decisions this month ({past.length})</summary><History events={past}/></details>}
  </section>
}

type RuleBook = Map<string,ReviewRules>
function Packet({ data, refresh, changeMonth, book, update }: { book:RuleBook; update:(book:RuleBook)=>void; data: Review; refresh: Refresh; changeMonth: (s: string)=>void }) {
  const [search] = useSearchParams()
  const options = Object.keys(checks) as Check[]
  const check = options.find(k=>k===search.get('check'))
  const [staff,setStaff] = useState('')
  const [selected,setSelected] = useState('')
  const matches = (w: {staff: string}) => !staff || w.staff === staff
  const active = new Set([...data.work,...data.time].filter(matches).map(w=>w.client))
  const clients = data.clients.filter(c=>!staff || active.has(c.id))
  const decisions = new Map<string,string>()
  for (const e of data.events) if (e.topic === data.month+':packet' && !decisions.has(e.subject)) decisions.set(e.subject,e.status)
  const queue = clients.filter(c=>active.has(c.id))
  const pending = queue.filter(c=>!['Reviewed','Dismissed'].includes(decisions.get(c.id) ?? ''))
  const client = clients.find(c=>c.id===selected) ?? queue[0] ?? clients[0]
  const work = data.work.filter(w=>w.client===client?.id && matches(w))
  const time = data.time.filter(w=>w.client===client?.id && matches(w))
  const name = (id: string) => data.team.find(t=>t.id===id)?.name ?? 'Unassigned'
  const open = work.filter(w=>!w.complete)
  return <>
    <section className="pm-box">
      <h2>Bookkeeping Review</h2>
      <div className="pd-fields">
        <label>Review month<input type="month" value={data.month} onChange={e=>{if (e.target.value && e.target.value!==data.month) changeMonth(e.target.value)}}/></label>
        <label>Assigned staff<select value={staff} onChange={e=>{setStaff(e.target.value);setSelected('')}}>
          <option value="">All staff</option>{data.team.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
        <label>Client<select value={client?.id ?? ''} disabled={!client} onChange={e=>setSelected(e.target.value)}>
          {clients.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      </div>
      {!!queue.length && <details><summary>{pending.length} of {queue.length} clients with work still need review</summary>
        <div className="pd-queue">{[...pending,...queue.filter(c=>!pending.includes(c))].map(c=>
          <button key={c.id} aria-pressed={client?.id===c.id} onClick={()=>setSelected(c.id)}>{c.name} · {decisions.get(c.id) ?? 'Open'}</button>)}</div>
      </details>}
      <small>Staff filters the work shown. Decisions cover the client month. Changing the client or month clears the export.</small>
    </section>
    {!client ? <p role="status">No work found. Choose another month or all staff.</p> : <>
      <nav className="cr-switch" aria-label="Bookkeeping tools">
        <Link to="?view=review" aria-current={!check ? 'page' : undefined}>Work &amp; ledger</Link>
        {options.map(k=><Link key={k} to={'?view=review&check='+k} aria-current={check===k ? 'page' : undefined}>{checks[k]}</Link>)}
      </nav>
      {options.map(k=><div key={k} hidden={check!==k}>
        <CloseReview key={JSON.stringify([client.id,data.month])} check={k}
          rules={book.get(client.id)??emptyRules()} change={rules=>update(new Map(book).set(client.id,rules))} month={data.month} client={client.name}
          action={flag=><RecordAction key={flag.topic} data={data} subject={client.id} topic={flag.topic} flag={flag} refresh={refresh}/>}/>
      </div>)}
      <div hidden={!!check}><div className="pd">
      <section className="pm-lead">
        <h2>{client.name}</h2>
        <p>{work.length-open.length} of {work.length} steps done · {open.filter(w=>w.waiting).length} waiting · {(time.reduce((n,w)=>n+w.minutes,0)/60).toFixed(2)} hours recorded</p>
        <small>Check supporting documents before signing off. Assignments alone do not confirm who completed a step.</small>
      </section>
      <div className="pm-split" key={client.id}>
        <section className="pm-box"><h2>Work to review</h2>
          <small>By completion date when recorded, otherwise by due date. Hours cover all client work except employee reviews.</small>
          {!work.length && <p>No assigned steps for this selection.</p>}
          {work.map(w=><Link key={w.checklist+w.id} className="pm-line" to={'/checklists?focus='+encodeURIComponent(w.checklist)}>
            <span><strong>{w.step || w.title}</strong><small>{name(w.staff)}{w.step && w.step !== w.title && ' · '+w.title}</small></span>
            <span>{w.complete ? 'Done' + (w.done ? ' '+date(w.done) : '') : (w.waiting ? 'Waiting' : 'Open') + ' · Due '+date(w.due)}</span>
          </Link>)}
          {!!time.length && <details><summary>Time entries ({time.length})</summary><ul>{time.map((t,i)=><li key={i}>{date(t.date)} · {name(t.staff)} · {t.minutes} min</li>)}</ul></details>}
          <div className="pm-tools"><Ask label="Ask for a review summary" prompt={'Bookkeeping review for '+client.name+' in '+data.month+(staff ? ' assigned to '+name(staff) : '')+'. Summarize checklist gaps and draft questions for staff. Do not send anything.'}/></div>
        </section>
        <section className="pm-box"><h2>Client decision</h2>
          <small>Private owner history. Questions and entries stay here.</small>
          <RecordAction data={data} subject={client.id} topic={data.month+':packet'} refresh={refresh}/>
        </section>
      </div>
      <ExportReview key={'ledger-'+client.id} data={data} client={client.id} refresh={refresh}/>
      </div></div>
    </>}
  </>
}

const buckets = ['All open','Current','1 to 30 days','31 to 60 days','61 to 90 days','Over 90 days','No due date']
const age = (days: number | null) => days === null ? 6 : days <= 0 ? 1 : days <= 30 ? 2 : days <= 60 ? 3 : days <= 90 ? 4 : 5
const total = (rows: Bill[], key: 'balance'|'forecast' = 'balance') => money(rows.reduce((n,r)=>n+r[key],0))

function Reminder({ bill }: { bill: Bill }) {
  const [status,setStatus] = useState('')
  const draft = useRef<HTMLTextAreaElement>(null)
  return <details className="pd-record"><summary>Draft a reminder</summary>
    <label>Review before copying<textarea ref={draft} rows={6} onChange={()=>setStatus('')}
      defaultValue={'Hello,\n\nCould you confirm the payment status of invoice '+bill.number+' for '+money(bill.balance)+', due '+date(bill.due)+'? If payment is already on its way, please let us know. Thank you!\n\nPB&J Strategic Accounting'}/></label>
    <div className="pm-tools">
      <button className="ghost-action" onClick={async ()=>{
        try { await navigator.clipboard.writeText(draft.current!.value);setStatus('Copied. Nothing was sent.') }
        catch { draft.current?.select();setStatus('Select and copy the text manually.') }
      }}>Copy draft</button>
      <Ask label="Ask for another draft" prompt={'For accounts receivable, check '+bill.name+' invoice '+bill.number+'. If eligible, draft a friendly reminder only. Do not send.'}/>
    </div><small role="status">{status}</small>
  </details>
}

function Collections({ data, refresh }: { data: Receivables; refresh: Refresh }) {
  const [bucket,setBucket] = useState(0)
  const [search,setSearch] = useState('')
  const rows = data.rows
  const filtered = rows.filter(r=>(!bucket || age(r.days) === bucket) && (r.name+' '+r.number).toLowerCase().includes(search.trim().toLowerCase()))
  const past = rows.filter(r=>(r.days ?? 0)>0)
  const archived = data.events.filter(e=>!rows.some(r=>r.id===e.subject))
  return <>
    <section className="pm-lead">
      <h2>Accounts Receivable</h2>
      <p>PB&amp;J invoices · {date(data.today)} · Whole firm</p>
      <div className="pd-totals">{[['Open',total(rows)],['Past due',total(past)],['Clearing separately',money(data.clearing)],['Next 30 days',total(rows,'forecast')]].map(([label,value])=>
        <div key={label}>{label}<strong>{value}</strong></div>)}</div>
      <small>Estimate uses active promises or the median payment delay from 3 to 12 paid invoices. Excludes holds, exceptions, missed promises and dates outside the next 30 days.</small>
    </section>
    <section className="pm-box">
      <div className="pm-header"><h2>Weekly follow-up</h2>
        <Ask label="Ask for a weekly briefing" prompt="For accounts receivable, summarize this week's priorities, missed promises and 30-day forecast. Respect holds and reminder restrictions. Draft only."/></div>
      <p>{rows.filter(r=>r.priority===0).length} to verify · {rows.filter(r=>r.missed).length} missed promises · {rows.filter(r=>r.next && r.next<=data.today).length} follow-ups due. No emails are sent or scheduled here. Existing invoice automation is separate.</p>
      <div className="pd-ages" role="group" aria-label="Filter by days past due">{buckets.map((label,i)=>{
        const group = rows.filter(r=>!i || age(r.days)===i)
        if (i===6 && !group.length && bucket!==6) return null
        return <button key={label} aria-pressed={bucket===i} onClick={()=>setBucket(i)}>{label}<strong>{total(group)}</strong></button>
      })}</div>
      <div className="pm-tools"><input className="input" aria-label="Find client or invoice" type="search" value={search} placeholder="Find client or invoice" onChange={e=>setSearch(e.target.value)}/>
        <small role="status">{filtered.length} of {rows.length} invoices · {total(filtered)} · Priority order</small></div>
      {!filtered.length && <p>{rows.length ? 'No matches. Clear the search and select All open.' : 'No open invoices.'}</p>}
      {filtered.map(r=><details key={r.id} className="pd-record">
        <summary><span>{r.name} · #{r.number}</span> <span>{money(r.balance)} · {r.reason}</span>
          <small>Due {date(r.due)} {r.days !== null && r.days>0 ? ' · '+r.days+' days overdue' : ''}{r.next && ' · Follow up '+date(r.next)}
            {r.promise && ' · Promised '+money(r.promise.amount)+' by '+date(r.promise.date)}</small>
        </summary>
        <div className="pm-split">
          <div className="pm-detail">
            <h3>Payment pattern</h3>
            <p>{r.paid ? r.late+' of '+r.paid+' payments late. Median payment '+(r.median ? Math.abs(r.median)+' days '+(r.median>0?'late':'early') : 'on the due date')+'.' : 'No paid invoice history.'}</p>
            <p>{r.forecast ? money(r.forecast)+' estimated by '+date(r.projected)+(r.promise?' from promise.':' from history.') : 'Excluded from the 30-day estimate.'}</p>
            <small>{r.lastReminder ? 'Last reminder '+date(r.lastReminder) : 'No reminder recorded'}</small>
            <Link to={'/invoices?period='+encodeURIComponent(r.period)}>Open invoice month</Link>
            {r.block ? <p>Draft unavailable. {r.block}</p> : <Reminder key={[r.number,r.due,r.balance,r.name].join('|')} bill={r}/>}
          </div>
          <RecordAction data={data} subject={r.id} topic="invoice" bill={r} refresh={refresh}/>
        </div>
      </details>)}
      {!!archived.length && <details><summary>History outside the open list</summary><History events={archived}/></details>}
    </section>
  </>
}

export function PracticeDesk({ view }: { view: DeskView }) {
  const [month,setMonth] = useState('')
  const [data,setData] = useState<Desk>()
  const [error,setError] = useState('')
  const [book,update] = useState<RuleBook>(()=>new Map())
  const [revision,setRevision] = useState(0)
  const refresh = () => { setError(''); setRevision(n=>n+1) }
  useEffect(()=>{
    const controller = new AbortController()
    fetchPracticeDesk(view,month,controller.signal).then(result=>{
      if (!controller.signal.aborted) setData(result)
    }).catch(err=>{ if (!controller.signal.aborted) setError(message(err)) })
    return ()=>controller.abort()
  },[view,month,revision])
  return <div className="pd">
    <div className="pm-header"><small>Owner only · No QuickBooks posting or email delivery</small>
      <button className="ghost-action" onClick={refresh}><RefreshCw size={15} aria-hidden="true"/> Refresh</button></div>
    {error && <p role="alert">{error} <button className="link-button" onClick={()=>{setMonth('');refresh()}}>Retry current month</button></p>}
    {!data && !error && <p role="status">Loading owner records...</p>}
    {data?.view === 'review' && <Packet book={book} update={update} data={data} refresh={refresh} changeMonth={m=>{setData(undefined);setMonth(m);setError('')}}/>}
    {data?.view === 'receivables' && <Collections data={data} refresh={refresh}/>}
  </div>
}
