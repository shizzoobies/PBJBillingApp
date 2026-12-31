import { csvRecords } from './ledgerReview'
import type { parseReview } from './closeReview'

type Purchase = ReturnType<typeof parseReview>[number]
export type Message = { date:string; payee:string; cents:number; ref:string; source:string; note:string; account:string }
export const messageHeader = 'Date,Payee,Amount,Reference,Source,Note,Account'
export function sampleMessages(month:string) {
  return [messageHeader,
    month+'-01,Orchard Supply,246.10,T1,Sample message 12,Replacement shelving for the supply room,Supplies',
    month+'-04,Valley Print,120,T2,Sample message 15,Flyers for the open house,Advertising',
    month+'-11,River Mill,68,T4,Sample message 18,Possibly a delivery charge,Delivery',
    month+'-11,River Mill,68,T4,Sample message 19,May be materials,Supplies'].join('\n')
}
const normalize = (s:string)=>s.trim().toLowerCase()
const matchKey = (r:Pick<Message,'date'|'payee'|'cents'>)=>JSON.stringify([r.date,normalize(r.payee),r.cents])
export function readMessages(csv:string,month:string) {
  const [head,...records] = csvRecords(csv.replace(/^\uFEFF/,''),7)
  if (head?.length!==7 || normalize(head.join(','))!==normalize(messageHeader) || !records.length)
    throw Error('Use the seven message columns and at least one note.')
  return records.map(([date,payee,amount,ref,source,note,account],i):Message=>{
    if (account===undefined || !date.startsWith(month+'-') || !/^\d{4}-\d\d-\d\d$/.test(date) ||
      !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date ||
      !payee || !source || !note || account.length>100 || !/^\d{1,9}(\.\d{1,2})?$/.test(amount) || !Number(amount) ||
      [payee,ref,source,note,account].some(v=>/[\r\n\t]/.test(v)))
      throw Error('Check message row '+(i+2)+'. Use the purchase date in '+month+', payee, positive amount, source and note.')
    return {date,payee,cents:Math.round(Number(amount)*100),ref,source,note,account}
  })
}

export function matchMessages(rows:Purchase[],messages:Message[]) {
  const index = new Map<string,Purchase[]>()
  const hits = new Map<Purchase,Message[]>()
  for (const r of rows) {
    if (r.kind!=='question') continue
    const key = matchKey(r)
    if (!index.has(key)) index.set(key,[])
    index.get(key)!.push(r)
  }
  let unmatched=0
  for (const m of messages) {
    const group = index.get(matchKey(m)) ?? []
    const purchases = m.ref ? group.filter(r=>normalize(r.ref)===normalize(m.ref)) : group
    if (purchases.length!==1) { unmatched++; continue }
    const r = purchases[0]
    if (!hits.has(r)) hits.set(r,[])
    hits.get(r)!.push(m)
  }
  return {hits,unmatched}
}
