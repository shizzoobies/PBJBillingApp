import { csvRecords, months, type Finding } from './ledgerReview'

export const checks = {
  reconcile: 'Reconciliation',
  questions: 'Ask My Accountant',
  close: 'Monthly close',
}
export type Check = keyof typeof checks
type Row = Finding['rows'][number] & { extra: string; bankType?: string }
const bankTypes = ['check','bill payment','deposit','expense','transfer','other']
export function yearMonths(month:string) {
  return Array.from({length:Number(month.slice(5))},(_,i)=>month.slice(0,5)+String(i+1).padStart(2,'0'))
}
export type ReviewRules = { limits:Map<string,number>; exceptions:Set<string> }
export function emptyRules():ReviewRules { return {limits:new Map(),exceptions:new Set()} }
export const checkKey = (account:string,payee:string)=>JSON.stringify([lower(account),lower(payee)])
export const limitKey = (kind:string,account:string)=>JSON.stringify([kind,lower(account)])
export type Item = Omit<Finding,'topic'> & { key: string }
export const dollars = (cents: number) => (cents / 100).toLocaleString('en-US',{ style:'currency', currency:'USD' })
const lower = (s: string) => s.trim().toLowerCase()
const validDate = (s: string) => /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0,10) === s
const header = 'Date,Payee,Account,Amount,Reference,'
export const endDate = (month: string) => {
  const end = new Date(month + '-01T00:00:00Z')
  end.setUTCMonth(end.getUTCMonth()+1,0)
  return end.toISOString().slice(0,10)
}

export function sample(check: Check, month: string) {
  const [now,last,older] = months(month)
  if (check === 'reconcile') return [header+'Cleared,Type',
    older+'-19,Orchard Supply,Checking,-420.50,1082,,check',
    last+'-25,Card settlement,Checking,685.70,D92,'+now+'-20,deposit',
    last+'-28,River Mill,Checking,-130,1083,,bill payment',
    now+'-07,Valley Print,Checking,-310,1094,,check',
    now+'-10,Online sales,Checking,1250,D94,,deposit',
    now+'-08,Telephone,Company card,-49.50,C15,,expense'].join('\n')
  if (check === 'questions') return [header+'Kind',
    older+'-12,Valley Print,Printing,75,A1,expense',
    last+'-10,Valley Print,Printing,95,A2,expense',
    last+'-07,Orchard Supply,Supplies,49,B1,expense',
    older+'-02,Orchard Supply,Equipment,460,B2,expense',
    now+'-01,Orchard Supply,Ask My Accountant,246.10,T1,question',
    now+'-04,Valley Print,Ask My Accountant,120,T2,question',
    now+'-08,Orchard Supply,Ask My Accountant,18.90,T3,question',
    now+'-11,River Mill,Ask My Accountant,68,T4,question'].join('\n')
  return [header+'Kind,Credit',
    older+'-03,Cedar Properties,Rent,1450,R03,expense,',
    last+'-03,Cedar Properties,Rent,1450,R04,expense,',
    last+'-06,Valley Print,Printing,225,P04,expense,',
    now+'-06,Valley Print,Printing,765,P05,expense,',
    last+'-07,West Electric,Utilities,220,E04,expense,',
    now+'-07,West Electric,Utilities,234,E05,expense,',
    endDate(last)+',,Checking,4800,B04,balance,',
    endDate(now)+',,Checking,3000,B05,balance,',
    endDate(last)+',,Insurance expense,175,Policy A,recurring,Prepaid insurance'].join('\n')
}

export function example(check:Check,month:string) {
  const basic = sample(check,month)
  if (check==='questions') return basic
  if (check==='reconcile') return [basic,
    month+'-05,Orchard Supply,Checking,-26,1099,,check',
    endDate(month)+',Online sales,Checking,600,D96,,transfer'].join('\n')
  return [basic,...yearMonths(month).flatMap((p,i)=>[
    p+'-02,Union Bank,Bank fees,'+(p===month?45:25)+',F'+i+',expense,',
    p+'-03,Oak Mutual,Insurance,'+(p===month?1400:800)+',I'+i+',expense,',
    p+'-04,Market Media,Advertising,'+(p===month?120:650)+',M'+i+',expense,',
    ...(p!==month && (Number(month.slice(5))-i-1)%3===0 ? [p+'-05,North Labs,Testing,375,Q'+i+',expense,'] : [])
  ])].join('\n')
}

export function parseReview(text: string, check: Check, month: string): Row[] {
  const [head,...body] = csvRecords(text.replace(/^\uFEFF/,''),7)
  const base = header + (check === 'reconcile' ? 'Cleared' : 'Kind')
  if (!head || ![base,...(check==='close' ? [base+',Credit'] : check==='reconcile' ? [base+',Type'] : [])].some(h =>
    h.split(',').length===head.length && lower(head.join(','))===lower(h))) {
    throw Error('Use the columns in the sample for '+checks[check]+', in order.')
  }
  const periods = months(month)
  const allowed = new Set([...periods,...yearMonths(month)])
  const seen = new Set<string>()
  const rows = body.map((cells,i)=>{
    const [date,payee,account,amount,ref,type,credit=''] = cells
    const kind = check==='reconcile' ? 'bank' : lower(type ?? '')
    const extra = kind==='bank' ? type : credit
    const fail = (reason: string): never => { throw Error('Row '+(i+2)+'. '+reason) }
    if (cells.length!==head.length || !validDate(date) || !account || account.length>100 ||
      !/^-?\d{1,9}(\.\d{1,2})?$/.test(amount) || cells.some(c=>/[\r\n\t]/.test(c))) {
      fail('Check the columns, date, account and amount. Use plain numbers with up to two decimals.')
    }
    const cents = Math.round(Number(amount)*100)
    const period = date.slice(0,7)
    if (check==='reconcile') {
      if (credit && !bankTypes.includes(lower(credit))) fail('Use check, bill payment, deposit, expense, transfer or other for Type.')
      if (!cents || !ref || (extra && (!validDate(extra) || extra<date))) fail('Use a reference, nonzero amount and valid clearing date on or after posting, or leave Cleared blank.')
    } else {
      if (!allowed.has(period)) fail('Use January through the review month or the three preceding months.')
      if (!(check==='questions' ? ['expense','question'] : ['expense','balance','recurring','journal']).includes(kind)) fail('Check Kind against the sample.')
      if (kind==='question' && period!==month) fail('Use the selected month for open questions.')
      if (kind!=='balance' && cents<=0) fail('Use a positive amount for expenses, questions and entries.')
      if (['journal','recurring'].includes(kind)) {
        if (!ref || !extra || extra.length>100 || lower(extra)===lower(account)) fail('Use a stable reference and distinct debit and credit accounts.')
      } else if (extra || (kind!=='balance' && !payee)) fail('Give each expense or question a payee. Only journal rows use Credit.')
    }
    const key = JSON.stringify(kind==='balance' ? ['balance',period,lower(account)] :
      ['journal','recurring'].includes(kind) ? ['entry',period,lower(ref)] :
      kind==='bank' ? ['bank',lower(account),lower(ref)] : [date,lower(payee),lower(account),cents,lower(ref),kind])
    if (seen.has(key)) fail('Duplicate record. Use unique references and one closing balance per account per month.')
    seen.add(key)
    return {date,payee,account,cents,ref,kind,extra,...(kind==='bank' && credit ? {bankType:lower(credit)} : {})}
  })
  if (!rows.length) throw Error('The file has no transactions.')
  if (check==='questions' && !rows.some(r=>r.kind==='question')) throw Error('Include at least one open question for '+month+'.')
  if (check==='close' && (!rows.some(r=>r.date.startsWith(month)) ||
      !rows.some(r=>r.date.slice(0,7)<month && (r.date.startsWith(periods[1]) || r.date.startsWith(month.slice(0,4))))))
    throw Error('Include '+month+' and an earlier month this year or the previous month.')
  return rows
}

function by<T>(rows:T[],key:(row:T)=>string) {
  const groups = new Map<string,T[]>()
  for (const row of rows) {
    const k = key(row)
    if (!groups.has(k)) groups.set(k,[])
    groups.get(k)!.push(row)
  }
  return groups
}
const sum = (rows:Row[]) => rows.reduce((total,r)=>total+r.cents,0)
function finding(title:string, rows:Row[], why:string, question:string, entry?:Finding['entry']):Item {
  return {title,rows,why,question,entry,key:JSON.stringify([title,rows.map(r=>JSON.stringify(r)).sort()])}
}

export async function reviewTopic(month:string,key:string) {
  const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key))
  return month+':'+Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
}

export function reconcile(rows:Row[],account:string,cutoff:string,prior:string,days:number,exceptions=new Set<string>()) {
  const posted = rows.filter(r=>lower(r.account)===lower(account) && r.date<=cutoff)
  const open = posted.filter(r=>!r.extra || r.extra>cutoff).sort((a,b)=>a.date.localeCompare(b.date))
  const items = open.map(r=>{
    const age = (Date.parse(cutoff)-Date.parse(r.date))/86400000
    const carried = r.date<=prior
    const type = r.bankType ?? 'other'
    const slow = type==='check' || type==='bill payment'
    const exception = type==='check' && exceptions.has(checkKey(account,r.payee))
    const reason = type==='other' ? (age>=days ? 'At least '+days+' days' : '') :
      slow ? (carried ? 'Review with client' : '') : (age>1 ? 'Over one day' : '')
    const item = finding('Outstanding transaction',[r],
      'Posted '+r.date+' · '+age+' days old. '+(r.extra ? 'Cleared later on '+r.extra+'.' : 'No clearing date in this file.'),
      'Can you verify '+r.ref+' against the statement and explain why it was open on '+cutoff+'?')
    return {...item,key:JSON.stringify([cutoff,item.key]),carried,old:age>=days,reason,exception,type}
  })
  return {items,posted:posted.length,inflows:sum(open.filter(r=>r.cents>0)),outflows:-sum(open.filter(r=>r.cents<0))}
}

export function questions(rows:Row[],month:string) {
  const history = by(rows.filter(r=>r.kind==='expense' && r.date.slice(0,7)<month),r=>lower(r.payee))
  return [...by(rows.filter(r=>r.kind==='question'),r=>lower(r.payee))].map(([vendor,open])=>{
    const prior = history.get(vendor) ?? []
    const accounts = new Set(prior.map(r=>lower(r.account)))
    const suggest = accounts.size===1 && new Set(prior.map(r=>r.date.slice(0,7))).size>=2 &&
      !/(?:ask my accountant|uncategorized|suspense)/i.test(prior[0].account) &&
      open.every(r=>!accounts.has(lower(r.account)))
    const why = suggest ? 'Suggested account: '+prior[0].account+'. Based on '+prior.length+' matching expenses across at least two prior months. Verify the receipts.' :
      accounts.size>1 ? 'Prior coding varies. Check the purpose before choosing an account.' : 'No consistent history across two prior months. Check the source documents.'
    const item = finding('Ask My Accountant',[...open,...prior],why,'What was each purchase for, and is there a receipt?')
    return {...item,open,prior,payee:open[0].payee,suggestion:suggest ? prior[0].account : ''}
  })
}

export function closeMonth(rows:Row[],month:string,minimum:number,percent:number,
  limits=new Map<string,number>(),basis:'year'|'last'='year') {
  const periods = yearMonths(month)
  const history = periods.length===1 || basis==='last' ? months(month).slice(0,2).reverse() : periods
  const covered = new Set(rows.filter(r=>['expense','balance'].includes(r.kind)).map(r=>r.date.slice(0,7)))
  const [,last,older] = months(month)
  const current = rows.filter(r=>r.date.startsWith(month))
  const prior = rows.filter(r=>r.date.startsWith(last))
  const items:Item[] = []
  const expenses = (set:Row[])=>set.filter(r=>r.kind==='expense')
  const comparisons = []
  for (const kind of ['expense','balance']) {
    const groups = by(rows.filter(r=>r.kind===kind && history.includes(r.date.slice(0,7))),r=>lower(r.account))
    for (const records of groups.values()) {
      const monthly = by(records,r=>r.date.slice(0,7))
      const series = history.map(period=>{
        const entries = monthly.get(period)
        return {period,value:entries ? sum(entries) : null}
      })
      const earlierAmounts = series.slice(0,-1).flatMap(s=>s.value===null ? [] : [s.value]).sort((a,b)=>a-b)
      const count = earlierAmounts.length
      const mid = Math.floor(count/2)
      const a = !count ? null : count%2 ? earlierAmounts[mid] : Math.round((earlierAmounts[mid-1]+earlierAmounts[mid])/2)
      const b = series[series.length-1].value
      const delta = a===null || b===null ? null : b-a
      const account = records[0].account
      const key = limitKey(kind,account)
      const override = limits.get(key)
      const flagged = delta!==null && delta!==0 && Math.abs(delta)>=(override??minimum) &&
        (override!==undefined || Math.abs(delta)*100>=Math.abs(a!)*percent)
      const label = count>1 ? 'median of '+count+' reported months' : series.find(s=>s.value!==null && s.period!==month)?.period
      comparisons.push({account,kind,a,b,delta,series,key,flagged,label})
      if (flagged) {
        items.push(finding(kind==='balance'?'Balance movement':'Expense change',records,
          account+' is '+dollars(Math.abs(delta))+(delta>0?' higher':' lower')+' than '+label+' ('+dollars(a!)+'). Current amount '+dollars(b!)+'.',
          'Does this change agree with the source documents and service dates?'))
      }
    }
  }
  const currentVendors = new Set(expenses(current).map(r=>lower(r.payee)))
  const earlier = by(expenses(rows).filter(r=>r.date.startsWith(older)),r=>lower(r.payee))
  for (const [vendor,entries] of by(expenses(prior),r=>lower(r.payee))) {
    if (!currentVendors.size || currentVendors.has(vendor)) continue
    const repeated = earlier.get(vendor)
    items.push(finding('Possible missing expense',[...entries,...(repeated??[])],
      (repeated ? 'Present in both preceding months.' : 'Present last month. Recurrence is unconfirmed.')+
      ' No expense for this payee appears this month. Check export coverage.',
      'Was this expense due this month? Verify the invoice before making an adjustment.'))
  }
  if (history.length>=7 && currentVendors.size) {
    const past = by(expenses(rows).filter(r=>history.includes(r.date.slice(0,7)) && !r.date.startsWith(month)),r=>lower(r.payee))
    for (const [vendor,records] of past) {
      const dates = new Set(records.map(r=>r.date.slice(0,7)))
      const scheduled = history.slice(0,-1).filter((_,i)=>(history.length-1-i)%3===0)
      if (currentVendors.has(vendor) || !scheduled.slice(-2).every(p=>dates.has(p)) ||
          [...dates].some(p=>!scheduled.includes(p))) continue
      items.push(finding('Possible missing expense',records,
        'Possible quarterly pattern. This payee appeared three and six months ago. Verify the schedule and export coverage.',
        'Was a quarterly payment due this month?'))
    }
  }
  const posted = new Set(current.filter(r=>['journal','recurring'].includes(r.kind)).map(r=>lower(r.ref)))
  for (const r of prior.filter(r=>r.kind==='recurring')) {
    if (posted.has(lower(r.ref))) continue
    items.push(finding('Recurring journal',[r],'No matching reference this month. Confirm the schedule and amount before saving.',
      'Does '+r.ref+' still apply this month?',{debit:r.account,credit:r.extra,amount:r.cents}))
  }
  return {items,comparisons,missing:history.filter(p=>!covered.has(p)),prior:expenses(prior).length ? sum(expenses(prior)) : null,current:expenses(current).length ? sum(expenses(current)) : null}
}
