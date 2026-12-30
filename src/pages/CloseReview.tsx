import { useEffect, useState, type ReactNode } from 'react'
import { checks, dollars, endDate, parseReview, reconcile, reviewTopic, sample, type Check, type Item } from '../lib/closeReview'
import { months, type Finding } from '../lib/ledgerReview'
import './CloseReview.css'

type Rows = ReturnType<typeof parseReview>
type Actions = { month:string; action:(flag:Finding)=>ReactNode }
type Props = Actions & { rows: Rows }

const formats = {
  reconcile:'Use signed amounts, a unique reference per account and a blank Cleared date for an open item. Include older outstanding transactions and later clearings. Use the same date format for posting and clearing.',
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
  const Panel = Reconciliation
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
