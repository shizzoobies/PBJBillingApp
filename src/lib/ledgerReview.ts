type Row = { date: string; payee: string; account: string; cents: number; ref: string; kind: string }
export type Finding = {
  topic: string; title: string; why: string; question: string; rows: Row[]
  entry?: { debit: string; credit: string; amount: number }
}

export function csvRecords(text: string, width: number) {
  if (text.length > 2_000_000) throw Error('Use a CSV under 2 MB.')
  const records: string[][] = []
  let row: string[] = [], field = '', quoted = false, closed = false
  for (let i = 0; i <= text.length; i++) {
    const c = text[i] ?? '\n'
    if (quoted) {
      if (c !== '"') field += c
      else if (text[i + 1] === '"') { field += '"'; i++ }
      else { quoted = false; closed = true }
    } else if (c === ',' || c === '\r' || c === '\n') {
      row.push(field.trim())
      if (row.length > width || field.length > 240) throw Error('Check column count and keep fields under 240 characters.')
      field = ''
      closed = false
      if (c !== ',') {
        if (row.length > 1 || row[0]) records.push(row)
        if (records.length > 5001) throw Error('Use up to 5,000 rows.')
        row = []
      }
    } else if (c === '"' && !field && !closed) quoted = true
    else if (c === '"' || closed) throw Error('Check quotes in the CSV.')
    else field += c
  }
  if (quoted) throw Error('Unclosed quotes in CSV.')
  return records
}

function parse(text: string) {
  const [header, ...body] = csvRecords(text, 6)
  if (header?.join(',').toLowerCase() !== 'date,payee,account,amount,reference,kind') throw Error('Use the six columns in the sample CSV, in the same order.')
  const balances = new Set<string>()
  return body.map((cols, i) => {
    const [date, payee, account, amount, ref, type] = cols
    const kind = type?.toLowerCase()
    const key = date.slice(0,7) + account?.toLowerCase()
    if (cols.length !== 6 || !/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0,10) !== date || !account || account.length > 100 ||
        !/^-?\d{1,9}(\.\d{1,2})?$/.test(amount) || !['expense','balance'].includes(kind) ||
        (kind === 'expense' ? !payee || Number(amount) <= 0 : balances.has(key))) {
      throw Error('Check record ' + (i+2) + '. Use positive expenses with payees and one closing balance per account per month.')
    }
    if (kind === 'balance') balances.add(key)
    return { date, payee, account, cents: Math.round(Number(amount)*100), ref, kind }
  })
}

export function months(month: string) {
  return [0,1,2,3].map(n => {
    const d = new Date(month + '-01T12:00:00Z')
    d.setUTCMonth(d.getUTCMonth() - n)
    return d.toISOString().slice(0,7)
  })
}
export function sampleLedger(month: string) {
  const [now, last, second, third] = months(month)
  return ['Date,Payee,Account,Amount,Reference,Kind',
    ...[third,second,last].flatMap(m => [
      m+'-01,Sample Rentals,Rent,1500,R1,expense', m+'-03,Example Print,Printing,120,P1,expense']),
    last+'-28,,Checking,4000,B1,balance',now+'-02,,Checking,-500,B2,balance',
    now+'-03,Example Print,Supplies,610,P2,expense',
    now+'-06,Sample Market,Meals,48.02,M1,expense',now+'-06,Sample Market,Meals,48.02,M2,expense'].join('\n')
}

export async function analyzeLedger(text: string, month: string) {
  const periods = months(month)
  const rows = parse(text.replace(/^\uFEFF/, '')).filter(r => periods.includes(r.date.slice(0,7)))
  const current = rows.filter(r=>r.date.startsWith(month))
  if (!current.length) throw Error('No records for ' + month + '. Check the selected month.')
  const flags: Omit<Finding,'topic'>[] = []
  const vendors = new Map<string, Row[]>(), duplicates = new Map<string, Row[]>()
  const priorBalances = new Map<string, Row>()
  function group(map: Map<string, Row[]>, key: string, r: Row) {
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(r)
  }
  for (const r of rows) {
    if (r.kind === 'expense') {
      group(vendors,r.payee.toLowerCase(),r)
      if (r.date.startsWith(month)) group(duplicates,JSON.stringify([r.date,r.payee.toLowerCase(),r.cents]),r)
    } else if (r.date.startsWith(periods[1])) priorBalances.set(r.account.toLowerCase(),r)
  }
  for (const group of duplicates.values()) if (group.length > 1) flags.push({
    title:'Possible duplicate', why:'Same payee, day and amount.', question:'Are these separate purchases? Check the receipts and bank activity.', rows:group })
  const hasExpenses = current.some(r=>r.kind === 'expense')
  for (const vendor of vendors.values()) {
    const recent = vendor.filter(r=>r.date.startsWith(month))
    const prior = vendor.filter(r=>!r.date.startsWith(month))
    const count = new Set(prior.map(r=>r.date.slice(0,7))).size
    if (!recent.length && count === 3 && hasExpenses) flags.push({
      title:'Recurring expense missing', why:'Present in all three prior months. This export may be incomplete.',
      question:'Has this expense stopped, or is the transaction still to come?',rows:prior })
    if (count < 2) continue
    const ordered = prior.map(r=>r.cents).sort((a,b)=>a-b)
    const median = (ordered[Math.floor(ordered.length/2)]+ordered[Math.floor((ordered.length-1)/2)])/2
    const account = prior[0].account
    const stable = prior.every(r=>r.account.toLowerCase() === account.toLowerCase())
    const changed = recent.filter(r=>r.account.toLowerCase() !== account.toLowerCase())
    if (stable && changed.length) flags.push({ title:'Different account', why:'Prior expenses used ' + account + '.',
      question:'Does the invoice support the new account?', rows:[...changed,...prior],
      entry:changed.length === 1 ? { debit:account, credit:changed[0].account, amount:changed[0].cents } : undefined })
    const high = recent.filter(r=>r.cents > median*2 && r.cents-median >= 10000)
    if (high.length) flags.push({ title:'Unusual expense', why:'More than twice the prior median and at least $100 higher.',
      question:'What explains the increase? Check the invoice and service period.', rows:[...high,...prior] })
  }
  for (const r of current) if (r.kind === 'balance') {
    const last = priorBalances.get(r.account.toLowerCase())
    if (last && Math.abs(last.cents-r.cents) >= Math.max(50000,Math.abs(last.cents)*0.5)) flags.push({
      title:'Balance changed', why:'Moved by at least $500 and 50% of the prior balance.',
      question:'Does the closing balance agree with the statement and reconciliation?',rows:[r,last] })
  }
  if (flags.length > 250) throw Error('More than 250 findings. Narrow the export by account before reviewing.')
  const findings = await Promise.all(flags.map(async f => {
    const key = JSON.stringify([f.title,f.rows.map(r=>JSON.stringify(r)).sort()])
    const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key))
    return { ...f, topic:month+':'+Array.from(new Uint8Array(hash), b=>b.toString(16).padStart(2,'0')).join('') }
  }))
  return { count:rows.length, current:current.length, findings }
}
