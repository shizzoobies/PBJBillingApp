import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { matchMessages, readMessages, sampleMessages, messageHeader, type Message } from '../lib/reviewMessages'
import { checkKey, emptyRules, limitKey, example, type ReviewRules, checks, closeMonth, dollars, endDate, parseReview, questions, reconcile, reviewTopic, sample, type Check, type Item } from '../lib/closeReview'
import { months, type Finding } from '../lib/ledgerReview'
import './CloseReview.css'

type Rows = ReturnType<typeof parseReview>
type Actions = { month:string; action:(flag:Finding)=>ReactNode }
type Settings = {rules:ReviewRules; change:(r:ReviewRules)=>void}
type Props = Actions & Settings & { rows: Rows; demo:boolean }

const formats = {
  reconcile:'Use signed amounts, a unique reference per account and a blank Cleared date for an open item. Include older outstanding transactions and later clearings. The optional Type column accepts check, bill payment, deposit, transfer, expense or other. Without a type the age limit applies.',
  questions:'Use question for each unresolved purchase in the selected month and expense for prior coding examples from January through the prior month or up to three months across year-end. Include the payee and a positive amount. Separate split purchases before importing.',
  close:'Include the current month and earlier months back to January, or the previous month. Use expense for positive purchases with a payee and balance for one signed closing balance per account per month. For adjustments add the Credit column, put the debit in Account and use journal or recurring with a positive amount. Repeat the same reference across months. Only recurring entries from the prior month can suggest a draft.',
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

function Reconciliation({rows,month,action,rules,change}:Props) {
  const accounts = new Map(rows.map(r=>[r.account.toLowerCase(),r.account]))
  const [account,setAccount] = useState(rows[0].account.toLowerCase())
  const [day,setDay] = useState(endDate(month))
  const [prior,setPrior] = useState(endDate(months(month)[1]))
  const [days,setDays] = useState('30')
  const valid = day.startsWith(month) && !!prior && prior<day && /^\d{1,3}$/.test(days)
  const {items,posted,inflows,outflows} = reconcile(rows,account,day,prior,Number(days),rules.exceptions)
  const [flagged,setFlagged] = useState(false)
  const attention = items.filter(r=>r.reason || r.exception)
  const payees = [...new Set(rows.filter(r=>r.account.toLowerCase()===account && r.bankType==='check' && r.payee).map(r=>r.payee.toLowerCase()))]
  return <>
    <div className="pd-fields">
      <label>Statement account<select value={account} onChange={e=>setAccount(e.target.value)}>
        {[...accounts].map(([a,name])=><option key={a} value={a}>{name}</option>)}</select></label>
      <label>Statement ending<input type="date" min={month+'-01'} max={endDate(month)} value={day} onChange={e=>setDay(e.target.value)}/></label>
      <label>Prior statement ending<input type="date" value={prior} onChange={e=>setPrior(e.target.value)}/></label>
      <label>Other types (days)<input type="number" min="0" max="999" value={days} onChange={e=>setDays(e.target.value)}/></label>
    </div>
    {!valid ? <p role="alert">Use a cutoff in {month}, an earlier prior date and 0 to 999 whole days.</p> : !posted ?
      <p role="status">No rows posted by this cutoff. Check dates and account.</p> : <>
      <div className="pd-totals" role="status">
        <div>Open at cutoff<strong>{items.length} of {posted}</strong></div>
        <div>Carried over<strong>{items.filter(r=>r.carried).length}</strong></div>
        <div>Deposits<strong>{dollars(inflows)}</strong></div>
        <div>Payments<strong>{dollars(outflows)}</strong></div>
      </div>
      <small>Review deposits, expenses and transfers after one day. Check with the client about checks and bill payments still open from the prior statement. Other types use the age limit above.</small>
      {payees.length>0 && <details><summary>Check exceptions for this account</summary>
        <p>Flag system-generated checks by payee for verification. Exceptions stay in totals. Rules last while this review screen is open.</p>
        {payees.map(payee=>{
          const id=checkKey(account,payee)
          return <label className="cr-choice" key={id}><input type="checkbox" checked={rules.exceptions.has(id)} onChange={e=>{
            const exceptions = new Set(rules.exceptions)
            if(e.target.checked) exceptions.add(id)
            else exceptions.delete(id)
            change({...rules,exceptions})
          }}/>Flag checks from {rows.find(r=>r.payee.toLowerCase()===payee)?.payee}</label>
        })}
      </details>}
      <label className="cr-choice"><input type="checkbox" checked={flagged} onChange={e=>setFlagged(e.target.checked)}/>Only items to review ({attention.length})</label>
      <small>Oldest first. Check the original statement for missing rows and unrecorded clearings. This list cannot certify a reconciliation.</small>
      {!items.length && <p>No outstanding transactions in this export at the cutoff.</p>}
      {flagged && !attention.length && !!items.length && <p>No items meet these rules. Clear the filter to see all open items.</p>}
      <More items={flagged?attention:items} render={item=>{
        const r = item.rows[0]
        return <details className="pd-record" key={item.key}>
          <summary>{r.payee || r.account} · {r.ref} · {dollars(r.cents)}
             · {item.type} {item.exception && <b>Verify system check</b>}{item.reason && <b>{item.reason}</b>}{item.carried && <b>Carried over</b>}</summary>
          <p>{item.why}</p>
          <Decision month={month} item={item} action={action}/>
        </details>
      }}/>
    </>}
  </>
}

function ClientQuestions({rows,month,action,demo}:Props) {
  const [messages,setMessages] = useState<Message[]>(()=>demo?readMessages(sampleMessages(month),month):[])
  const [loading,setLoading] = useState(false)
  const [error,setError] = useState('')
  const [resolved,setResolved] = useState(new Map<Rows[number],string>())
  const [reopened,setReopened] = useState(0)
  const {hits,unmatched} = useMemo(()=>matchMessages(rows,messages),[rows,messages])
  async function importNotes(file:File) {
    setLoading(true)
    setError('')
    try {
      if(file.size>2_000_000) throw Error('Use a CSV under 2 MB.')
      const notes = readMessages(await file.text(),month)
      const matched = matchMessages(rows,notes)
      const affected = [...resolved.keys()].filter(row=>matched.hits.has(row))
      if(affected.length) {
        if (!window.confirm('New notes match '+affected.length+' internal drafts. Clear those drafts and reopen the purchases for review?')) return
        const next = new Map(resolved)
        for(const row of affected) next.delete(row)
        setResolved(next)
      }
      setReopened(affected.length)
      setMessages(notes)
    } catch (err) {setError(err instanceof Error ? err.message : 'Cannot read notes.')}
    finally {setLoading(false)}
  }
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
    <p>Check receipts and correspondence before asking the client. Historical suggestions require consistent coding across two or more prior months.</p>
    {demo ? <small>Fictional messages are already loaded. No mailbox is connected.</small> :
      <details><summary>Check correspondence notes</summary>
        <p>Use a separate CSV of approved summaries for this client only. No mailbox access. Use the purchase date, exact payee and amount. Include the purchase reference if known. Source identifies the message. Account is optional.</p>
        <p>{messageHeader}</p>
        {messages.length ? <button className="ghost-action" onClick={()=>{
          if(resolved.size && !window.confirm('Clear notes and all internal coding drafts?')) return
          setMessages([])
          setReopened(0)
          setResolved(new Map())
        }}>Clear notes</button> :
          <input aria-label="Choose correspondence CSV" type="file" accept=".csv,text/csv" disabled={loading} onChange={e=>{
            const file=e.target.files?.[0]
            e.target.value=''
            if(file) void importNotes(file)
          }}/>}
        {loading && <p role="status">Checking messages...</p>}
        {error && <p role="alert">{error}</p>}
      </details>}
    {!!messages.length && <small role="status">{hits.size} purchases with messages. {unmatched} notes without a unique match. {reopened>0 && 'Purchases reopened at import: '+reopened+'.'} Verify each source. Notes and proposed changes stay in this tab.</small>}
    <div className="pd-totals" role="status">
      <div>To review<strong>{groups.reduce((n,g)=>n+g.open.length,0)-resolved.size-selected.length}</strong></div>
      <div>Payees<strong>{groups.length}</strong></div>
      <div>Internal drafts<strong>{resolved.size}</strong></div>
      <div>Client questions<strong>{chosen.length}</strong></div>
    </div>
    <More items={groups} render={g=><div key={g.key} className="cr-vendor">
      <h3>{g.payee}</h3>
      <small>{g.why}</small>
      {g.open.map((r,i)=>{
        const notes = hits.get(r)??[]
        const conflict = notes.length>1 || !!(notes[0]?.account && g.suggestion && notes[0].account.toLowerCase()!==g.suggestion.toLowerCase())
        const candidate = conflict ? '' : notes[0]?.account || g.suggestion
        const id = g.payee+' '+r.date+' '+dollars(r.cents)+' '+r.ref
        return <div className="cr-purchase" key={i}>
        <strong>{r.date} · {dollars(r.cents)} {r.ref}</strong>
        {notes.map((n,j)=><p key={j}><strong>{n.source}</strong> · {n.note}{n.account && ' · '+n.account}</p>)}
        {!!messages.length && !notes.length && <small>No matching message.</small>}
        {conflict && <small className="pm-warn">Multiple messages or conflicting coding. Verify the source and choose the account yourself.</small>}
        {resolved.has(r) ? <div className="pm-header"><strong>Internal draft · {r.account} to {resolved.get(r)}</strong>
          <button className="ghost-action" disabled={loading} onClick={()=>{
            const next=new Map(resolved)
            next.delete(r)
            setResolved(next)
          }}>Reopen</button></div> : <>
        {!include.has(r) && <details>
          <summary>Prepare an internal coding change</summary>
          <form className="pd-fields" key={JSON.stringify(notes)} onSubmit={e=>{
            e.preventDefault()
            const field = e.currentTarget.elements.namedItem('account') as HTMLInputElement
            const account = field.value.trim()
            if(!account || account.toLowerCase()===r.account.toLowerCase() || /ask my accountant|uncategorized|suspense/i.test(account)){
              field.setCustomValidity('Enter a different, specific account.')
              field.reportValidity()
              return
            }
            setResolved(new Map(resolved).set(r,account))
          }}>
            <label>Proposed account<input name="account" required defaultValue={candidate} maxLength={100} onInput={e=>e.currentTarget.setCustomValidity('')}/></label>
            <button className="ghost-action" disabled={loading}>Keep as internal draft</button>
          </form>
          <small>Verify the original first. This draft disappears when you clear the file, change clients or months, or leave review. Nothing posts.</small>
        </details>}
        <label className="cr-choice"><input type="checkbox" checked={include.has(r)}
        aria-label={'Ask about '+id}
        onChange={e=>{
          if (edited && !window.confirm('Changing purchases will rebuild the list and replace your edits. Continue?')) return
          setSelected(e.target.checked ? [...selected,r] : selected.filter(k=>k!==r))
          setDraft(undefined)
          setMessage('')
        }}/>Include in client questions</label></>}
        </div>
      })}
      <details><summary>Check coding history{!demo && ' and record a decision'}</summary>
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

function MonthlyClose({rows,month,action,rules,change}:Props) {
  const [basis,setBasis] = useState<'last'|'year'>('year')
  const [minimum,setMinimum] = useState('100')
  const [percent,setPercent] = useState('20')
  const valid = /^\d{1,9}(\.\d{1,2})?$/.test(minimum) && /^\d{1,4}$/.test(percent)
  const {items,comparisons,prior,current,missing} = closeMonth(rows,month,Math.round(Number(minimum)*100),Number(percent),rules.limits,basis)
  const previous = months(month)[1]
  const value = (n:number|null)=>n===null ? 'No data' : dollars(n)
  return <>
    <div className="pd-fields">
      <label>Compare with<select value={basis} onChange={e=>setBasis(e.target.value==='last'?'last':'year')}>
        <option value="year">Year to date</option><option value="last">Previous month</option>
      </select></label>
      <label>Minimum change ($)<input type="number" min="0" step="0.01" value={minimum} onChange={e=>setMinimum(e.target.value)}/></label>
      <label>Minimum change (%)<input type="number" min="0" max="9999" value={percent} onChange={e=>setPercent(e.target.value)}/></label>
    </div>
    <small>{basis==='last' || month.endsWith('-01') ? 'Using the previous month.' : 'Using the median of earlier months reported this year for each account.'} Both limits apply unless you set a dollar limit for an account. Flags are prompts to investigate.</small>
    <details><summary>Account limits ({comparisons.filter(r=>rules.limits.has(r.key)).length} set)</summary>
      <p>Replace both defaults with a dollar amount for this client. Rules last while this review screen is open.</p>
      <div className="cr-limits">
        {comparisons.map(r=><form key={r.key} onSubmit={e=>{
          e.preventDefault()
          const amount = String(new FormData(e.currentTarget).get('dollars'))
          if (!amount || !Number.isFinite(Number(amount))) return
          change({...rules,limits:new Map(rules.limits).set(r.key,Math.round(Number(amount)*100))})
        }}>
          <label>{r.account} ({r.kind}) $
            <input key={rules.limits.get(r.key)??'default'} type="number" name="dollars" required min="0" max="999999999.99" step="0.01" placeholder="Use defaults"
              defaultValue={rules.limits.has(r.key)?rules.limits.get(r.key)!/100:''}/>
          </label>
          <button className="ghost-action">Apply</button>
          {rules.limits.has(r.key) && <button type="button" className="ghost-action" onClick={()=>{
            const limits = new Map(rules.limits)
            limits.delete(r.key)
            change({...rules,limits})
          }}>Reset</button>}
        </form>)}
      </div>
    </details>
    {!valid ? <p role="alert">Enter a positive amount or zero and a whole percentage from 0 to 9999.</p> : <>
      <div className="pd-totals" role="status">
        <div>{previous} expenses<strong>{value(prior)}</strong></div>
        <div>{month} expenses<strong>{value(current)}</strong></div>
        <div>Items to check<strong>{items.length}</strong></div>
        <div>Draft suggestions<strong>{items.filter(r=>r.entry).length}</strong></div>
      </div>
      {!!missing.length && <p className="pm-warn">No expense or balance rows for {missing.join(', ')}. Check coverage before relying on comparisons.</p>}
      <section className="cr-trends">
        <h3>Account activity</h3>
        <small>Expand an account for monthly totals and changes from the prior month. Missing months are excluded.</small>
        {[...comparisons].sort((a,b)=>Number(b.flagged)-Number(a.flagged)).map(r=><details key={r.key} className="pd-record">
          <summary><span className="cr-line">
            <strong>{r.account} <small>{r.kind}</small></strong>
            <span>{value(r.b)}</span>
            <span>{r.delta===null ? 'No comparison' : r.delta===0 ? 'Unchanged' :
              dollars(Math.abs(r.delta))+(r.delta>0?' higher':' lower')}{r.flagged && <b>Review</b>}</span>
          </span></summary>
          <p>{r.label ? 'Compared with '+r.label+' ('+value(r.a)+').' : 'No earlier amount reported.'} {rules.limits.has(r.key) && 'Dollar limit '+dollars(rules.limits.get(r.key)!)+'.'}</p>
          <div className="cr-series">{r.series.map((s,i)=>{
            const before = r.series[i-1]?.value
            const move = before==null || s.value===null ? null : s.value-before
            return <div key={s.period}><small>{s.period}</small><strong>{value(s.value)}</strong>
              {move!==null && <small>{move===0?'Same as prior month':(move>0?'+':'')+dollars(move)+' vs prior month'}</small>}
            </div>
          })}</div>
        </details>)}
      </section>
      <small>Check that each export is complete. Missing rows do not establish a zero balance or justify an entry.</small>
      {!items.length && <p>No changes met these checks. Verify accounts with missing data.</p>}
      <More items={items} render={item=><details className="pd-record" key={item.key}>
        <summary>{item.title} · {item.entry ? item.rows[0].ref : item.title==='Possible missing expense' ? item.rows[0].payee : item.rows[0].account}
          {item.entry && <b>Review draft</b>}</summary>
        <p>{item.why}</p>
        <ul>{item.rows.map((r,i)=><li key={i}>{r.date} · {r.payee || r.account} · {dollars(r.cents)} {r.ref}</li>)}</ul>
        <Decision month={month} item={item} action={action}/>
      </details>}/>
    </>}
  </>
}

export function CloseReview({check,client,month,action,rules,change}:Actions & Settings & {check:Check;client:string}) {
  const [source,setSource] = useState<{rows:Rows;name:string;demo:boolean}>()
  const [fiction,setFiction] = useState(()=>{
    const f=emptyRules()
    f.exceptions.add(checkKey('Checking','Orchard Supply'))
    f.limits.set(limitKey('expense','Bank fees'),2000)
    f.limits.set(limitKey('expense','Insurance'),100000)
    return f
  })
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const csv = sample(check,month)
  async function read(file:File,demo=false) {
    setBusy(true)
    setError('')
    try {
      if (file.size>2_000_000) throw Error('Use a CSV under 2 MB.')
      const rows = parseReview(await file.text(),check,month)
      setSource({rows,name:file.name,demo})
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to read this file.') }
    finally {setBusy(false)}
  }
  const Panel = check==='reconcile' ? Reconciliation : check==='questions' ? ClientQuestions : MonthlyClose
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
      {source.demo && <small>Fictional example. Changes stay here and cannot enter client history.</small>}
      <Panel month={month} demo={source.demo} rules={source.demo?fiction:rules} change={source.demo?setFiction:change} action={source.demo?()=>null:action} rows={source.rows}/>
    </> : <div className="pm-tools">
      <button className="primary-action" disabled={busy}
        onClick={()=>read(new File([example(check,month)],'Fictional example.csv'),true)}>Try {checks[check].toLowerCase()} example</button>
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
