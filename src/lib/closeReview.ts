import { csvRecords, months, type Finding } from './ledgerReview'

export const checks = {
  reconcile: 'Reconciliation',
}
export type Check = keyof typeof checks
type Row = Finding['rows'][number] & { extra: string }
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

export function sample(_check: Check, month: string) {
  const [now,last,older] = months(month)
  return [header+'Cleared',
    older+'-19,Orchard Supply,Checking,-420.50,1082,',
    last+'-25,Card settlement,Checking,685.70,D92,'+now+'-20',
    last+'-28,River Mill,Checking,-130,1083,',
    now+'-07,Valley Print,Checking,-310,1094,',
    now+'-10,Online sales,Checking,1250,D94,',
    now+'-08,Telephone,Company card,-49.50,C15,'].join('\n')
}

export function parseReview(text: string, check: Check, month: string): Row[] {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw Error('Choose a review month.')
  const [head,...body] = csvRecords(text.replace(/^\uFEFF/,''),7)
  const base = header + (check === 'reconcile' ? 'Cleared' : 'Kind')
  if (!head || ![base].some(h =>
    h.split(',').length===head.length && lower(head.join(','))===lower(h))) {
    throw Error('Use the columns in the sample for '+checks[check]+', in order.')
  }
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
    if (kind==='bank') {
      if (!cents || !ref || (extra && (!validDate(extra) || extra<date))) fail('Use a reference, nonzero amount and valid clearing date on or after posting, or leave Cleared blank.')
    }
    const key = JSON.stringify(kind==='bank' ? ['bank',lower(account),lower(ref)] : [date,lower(payee),lower(account),cents,lower(ref),kind])
    if (seen.has(key)) fail('Duplicate record. Use unique references.')
    seen.add(key)
    return {date,payee,account,cents,ref,kind,extra}
  })
  if (!rows.length) throw Error('The file has no transactions.')
  return rows
}

const sum = (rows:Row[]) => rows.reduce((total,r)=>total+r.cents,0)
function finding(title:string, rows:Row[], why:string, question:string, entry?:Finding['entry']):Item {
  return {title,rows,why,question,entry,key:JSON.stringify([title,rows.map(r=>JSON.stringify(r)).sort()])}
}

export async function reviewTopic(month:string,key:string) {
  const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key))
  return month+':'+Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
}

export function reconcile(rows:Row[],account:string,cutoff:string,prior:string,days:number) {
  const posted = rows.filter(r=>lower(r.account)===lower(account) && r.date<=cutoff)
  const open = posted.filter(r=>!r.extra || r.extra>cutoff).sort((a,b)=>a.date.localeCompare(b.date))
  const items = open.map(r=>{
    const age = (Date.parse(cutoff)-Date.parse(r.date))/86400000
    const carried = r.date<=prior
    const item = finding('Outstanding transaction',[r],
      'Posted '+r.date+' · '+age+' days old. '+(r.extra ? 'Cleared later on '+r.extra+'.' : 'No clearing date in this file.'),
      'Can you verify '+r.ref+' against the statement and explain why it was open on '+cutoff+'?')
    return {...item,key:JSON.stringify([cutoff,item.key]),carried,old:age>=days}
  })
  return {items,posted:posted.length,inflows:sum(open.filter(r=>r.cents>0)),outflows:-sum(open.filter(r=>r.cents<0))}
}
