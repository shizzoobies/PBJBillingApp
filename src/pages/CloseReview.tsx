import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { checks, dollars, endDate, parseReview, questions, reconcile, reviewTopic, sample, type Check, type Item } from '../lib/closeReview'
import { months, type Finding } from '../lib/ledgerReview'
import './CloseReview.css'

type Rows = ReturnType<typeof parseReview>
type Actions = { month:string; action:(flag:Finding)=>ReactNode }
type Props = Actions & { rows: Rows }

const formats = {
  reconcile:'Use signed amounts, a unique reference per account and a blank Cleared date for an open item. Include older outstanding transactions and later clearings. Use the same date format for posting and clearing.',
  questions:'Use question for each unresolved purchase in the selected month and expense for prior coding examples from up to three preceding months. Include the payee and a positive amount. Separate split purchases before importing.',
}

function Decision({item,month,action}:Actions & {item:Item}) {
  const [topic,setTopic] = useState('')
  const [error,setError] = useState(false)
  useEffect(()=>{
    let current = true
    reviewTopic(month,item.key).then(value=>{if(current)setTopic(value)}).catch(()=>{if(current)setError(true)})
    return ()=>{current=false}
  },[month,item.key])
  if (error) return <p role="alert">Could not identify this record. Reopen the secure app before saving.</p>
  if (!topic) return <small>Preparing decision...</small>
  return action({title:item.title,why:item.why,question:item.question,rows:item.rows,entry:item.entry,topic})
}

function More<T extends Item>({items,render}:{items:T[];render:(item:T)=>ReactNode}) {
  const [limit,setLimit] = useState(20)
  return <>{items.slice(0,limit).map(render)}
    {items.length>limit && <button className="ghost-action" onClick={()=>setLimit(limit+20)}>Show more ({items.length-limit} left)</button>}
  </>
}

function Reconciliation({rows,month,action}:Props) {
  const accounts = new Map(rows.map(r=>[r.account.toLowerCase(),r.account]))
  const [account,setAccount] = useState(rows[0].account.toLowerCase())
  const [day,setDay] = useState(endDate(month))
  const [prior,setPrior] = useState(endDate(months(month)[1]))
  const [days,setDays] = useState('30')
  const valid = day.startsWith(month) && !!prior && prior<day && /^\d{1,3}$/.test(days)
  const {items,posted,inflows,outflows} = reconcile(rows,account,day,prior,Number(days))
  return <>
    <div className="pd-fields">
      <label>Statement account<select value={account} onChange={e=>setAccount(e.target.value)}>
        {[...accounts].map(([a,name])=><option key={a} value={a}>{name}</option>)}</select></label>
      <label>Statement ending<input type="date" min={month+'-01'} max={endDate(month)} value={day} onChange={e=>setDay(e.target.value)}/></label>
      <label>Prior statement ending<input type="date" value={prior} onChange={e=>setPrior(e.target.value)}/></label>
      <label>Flag at age (days)<input type="number" min="0" max="999" value={days} onChange={e=>setDays(e.target.value)}/></label>
    </div>
    {!valid ? <p role="alert">Use a cutoff in {month}, an earlier prior date and 0 to 999 whole days.</p> : !posted ?
      <p role="status">No rows posted by this cutoff. Check dates and account.</p> : <>
      <div className="pd-totals" role="status">
        <div>Open at cutoff<strong>{items.length} of {posted}</strong></div>
        <div>Carried over<strong>{items.filter(r=>r.carried).length}</strong></div>
        <div>Deposits<strong>{dollars(inflows)}</strong></div>
        <div>Payments<strong>{dollars(outflows)}</strong></div>
      </div>
      <small>Oldest first. Check the original statement for missing rows and unrecorded clearings. This list cannot certify a reconciliation.</small>
      {!items.length && <p>No outstanding transactions in this export at the cutoff.</p>}
      <More items={items} render={item=>{
        const r = item.rows[0]
        return <details className="pd-record" key={item.key}>
          <summary>{r.payee || r.account} · {r.ref} · {dollars(r.cents)}
            {item.old && <b>At least {days} days</b>}{item.carried && <b>Carried over</b>}</summary>
          <p>{item.why}</p>
          <Decision month={month} item={item} action={action}/>
        </details>
      }}/>
    </>}
  </>
}

function ClientQuestions({rows,month,action}:Props) {
  const groups = useMemo(()=>questions(rows,month),[rows,month])
  const [selected,setSelected] = useState<Rows>([])
  const [draft,setDraft] = useState<string>()
  const [message,setMessage] = useState('')
  const include = new Set(selected)
  const chosen = groups.map(g=>({...g,open:g.open.filter(r=>include.has(r))})).filter(g=>g.open.length)
  const when = (date:string) => new Date(date+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric'})
  const period = new Date(month+'-01T12:00:00').toLocaleDateString('en-US',{month:'long',year:'numeric'})
  const text = ['Could you help us finish the books for '+period+'?',
    ...chosen.map((g,i)=>{
      const details = g.open.map(r=>dollars(r.cents)+' on '+when(r.date)).join(', ')
      return (i+1)+'. '+g.payee+' ('+details+'). What was '+(g.open.length===1?'this purchase':'each purchase')+' for?'
    }),
    'Please share any receipts through our usual secure channel. Thank you!'].join('\n\n')
  const edited = draft!==undefined && draft!==text
  return <>
    <p>Check the receipts first. A suggestion needs the same account in at least two prior months. Select only purchases the client needs to explain.</p>
    <div className="pd-totals" role="status">
      <div>Open purchases<strong>{groups.reduce((n,g)=>n+g.open.length,0)}</strong></div>
      <div>Payees<strong>{groups.length}</strong></div>
      <div>Suggestions<strong>{groups.filter(g=>g.suggestion).length}</strong></div>
      <div>Questions<strong>{chosen.length}</strong></div>
    </div>
    <More items={groups} render={g=><div key={g.key} className="cr-vendor">
      <h3>{g.payee}</h3>
      {g.open.map((r,i)=><label className="cr-choice" key={i}><input type="checkbox" checked={include.has(r)}
        aria-label={'Ask about '+g.payee+' '+r.date+' '+dollars(r.cents)+' '+r.ref}
        onChange={e=>{
          if (edited && !window.confirm('Changing purchases will rebuild the list and replace your edits. Continue?')) return
          setSelected(e.target.checked ? [...selected,r] : selected.filter(k=>k!==r))
          setDraft(undefined)
          setMessage('')
        }}/>Ask client · {r.date} · {dollars(r.cents)} {r.ref}</label>)}
      <small>{g.why}</small>
      <details><summary>Check coding and record a decision</summary>
        <ul>{[...g.open,...g.prior].map((r,i)=><li key={i}>{r.date} · {r.account} · {dollars(r.cents)} · {r.ref}</li>)}</ul>
        <Decision month={month} item={g} action={action}/>
      </details>
    </div>}/>
    {chosen.length>0 ? <div className="pd-action">
      <label>Client questions (draft only)<textarea rows={8} value={draft??text} onChange={e=>{setDraft(e.target.value);setMessage('')}}/></label>
      <small>Check names, dates and amounts before sharing. The draft stays in this tab. Copy it before changing clients or months.</small>
      <button type="button" className="primary-action" disabled={!(draft??text).trim()} onClick={async()=>{
        try {await navigator.clipboard.writeText(draft??text);setMessage('Copied. No email sent.')}
        catch {setMessage('Select and copy the draft manually.')}
      }}>Copy questions</button>
      <span role="status">{message}</span>
    </div> : <small>Select a purchase to prepare your editable question list. Nothing will be sent.</small>}
  </>
}

export function CloseReview({check,client,month,action}:Actions & {check:Check;client:string}) {
  const [source,setSource] = useState<{rows:Rows;name:string}>()
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const csv = sample(check,month)
  async function read(file:File) {
    setBusy(true)
    setError('')
    try {
      if (file.size>2_000_000) throw Error('Use a CSV under 2 MB.')
      const rows = parseReview(await file.text(),check,month)
      setSource({rows,name:file.name})
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to read this file.') }
    finally {setBusy(false)}
  }
  const Panel = check==='reconcile' ? Reconciliation : ClientQuestions
  return <section className="pm-box cr-panel">
    <h2>{checks[check]}</h2>
    <p><strong>{client} · {month}</strong> · Check that your file belongs to this client. Rows stay in this tab. Only saved decisions and draft details enter owner history.</p>
    <details><summary>File format and sample CSV</summary>
      <p>Use YYYY-MM-DD dates and plain numbers. Up to 5,000 rows and 2 MB. {formats[check]}</p>
      <a download={check+'-sample.csv'} href={'data:text/csv;charset=utf-8,'+encodeURIComponent(csv)}>Download sample CSV</a>
    </details>
    {source ? <>
      <div className="pm-header"><strong>{source.name} · {source.rows.length} rows</strong>
        <button className="ghost-action" onClick={()=>{if(window.confirm('Clear these rows and unsaved edits? Saved decisions stay in history.'))setSource(undefined)}}>Clear file</button>
      </div>
      <Panel month={month} action={action} rows={source.rows}/>
    </> : <div className="pm-tools">
      {['localhost','127.0.0.1'].includes(location.hostname) && <button className="primary-action" disabled={busy}
        onClick={()=>read(new File([csv],'Fictional example.csv'))}>Try {checks[check].toLowerCase()} example</button>}
      <input type="file" aria-label={'Choose '+checks[check]+' CSV'} accept=".csv,text/csv" disabled={busy} onChange={e=>{
        const file=e.target.files?.[0]
        e.target.value=''
        if (file) void read(file)
      }}/>
    </div>}
    {busy && <p role="status">Reading file...</p>}
    {error && <p role="alert" className="pm-warn">{error}</p>}
  </section>
}
