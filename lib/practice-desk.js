import { dateOnlyInZone } from './firm-time.js'
import { isRealDate } from './payroll-week-checks.js'
import { hasActiveAutopayAttempt } from './stripe-autopay.js'
import { latestInvoiceReminder, reminderRefusalCode, REMINDER_REFUSAL_TIPS } from './invoice-reminder-rule.js'
import { unresolvedPaymentFailure } from './invoice-overdue.js'
import { isEmployeeReview } from './employee-review-time.js'

const day = value => {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return null
  return isRealDate(value) ? value : dateOnlyInZone(new Date(value))
}
const distance = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000)
const add = (date, n) => new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10)
const cents = n => Math.round(Number(n) * 100)
const reversal = i => i.emailLog?.some(e=>e?.event === 'credit-reversal')
const activeInvoice = i => ['overdue', 'sent'].includes(i.status) && cents(i.total) > 0
const monthOk = m => typeof m === 'string' && /^\d{4}-\d\d$/.test(m) && isRealDate(m + '-01')
const validText = (s, max) => typeof s === 'string' && s.trim() && s.length <= max && !/[\p{Cc}]/u.test(s.replace(/[\n\r\t]/g, ''))

export class DeskError extends Error {
  constructor(message, status = 400) { super(message); this.status = status }
}

export async function validateDecision(store, input) {
  if (!input || !['review','receivables'].includes(input.view)) throw new DeskError('Choose a review type.')
  const { view, subject, topic, status, previous, note = '', date = '', amount = 0, debit = '', credit = '' } = input
  const review = view === 'review'
  const states = review ? ['Reviewed','Ask staff','Needs adjustment','Dismissed','Reopened'] :
    ['Follow-up','Complete follow-up','Promise','Hold','Clear hold','Clear promise','Note']
  if (!validText(subject, 150) || !validText(topic, 120) || !states.includes(status) ||
      (previous !== '' && !(typeof previous === 'string' && /^[a-f0-9-]{36}$/.test(previous))) ||
      (note !== '' && !validText(note, 1000))) throw new DeskError('Check the record, status and note (up to 1,000 characters).')
  const due = ['Follow-up','Promise'].includes(status)
  const journal = status === 'Needs adjustment'
  if (due ? typeof date !== 'string' || !isRealDate(date) : date !== '') throw new DeskError('Choose a valid date.')
  if (journal || status === 'Promise') {
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 99999999999) throw new DeskError('Enter a positive amount with up to two decimals.')
  } else if (amount !== 0) throw new DeskError('This decision does not take an amount.')
  if (journal) {
    if (!validText(debit,100) || !validText(credit,100) || debit.trim().toLowerCase() === credit.trim().toLowerCase() || !note.trim())
      throw new DeskError('Enter distinct debit and credit accounts and explain the adjustment.')
  } else if (debit !== '' || credit !== '') throw new DeskError('Only an adjustment can specify accounts.')
  let label = ''
  if (status === 'Ask staff' && !note.trim()) throw new DeskError('Enter a draft question.')
  if (status === 'Note' && !note.trim()) throw new DeskError('Enter a note to save.')
  if (review) {
    if (input.label && ['Possible duplicate','Different account','Recurring expense missing','Unusual expense','Balance changed','Outstanding transaction','Ask My Accountant','Expense change','Balance movement','Possible missing expense','Recurring journal'].includes(input.label)) label = input.label
    if (!monthOk(topic.slice(0,7)) || !/^\d{4}-\d{2}:(packet|[a-f0-9]{64})$/.test(topic) || !(await store.getClientById(subject)))
      throw new DeskError('Choose a client and review month.')
  } else {
    const invoice = (await store.listInvoices()).find(i => i.id === subject)
    if (topic !== 'invoice' || !invoice || !activeInvoice(invoice) || input.balance !== cents(invoice.total))
      throw new DeskError('The invoice changed. Refresh before saving.',409)
    label = 'Invoice ' + String(invoice.number ?? invoice.period)
    if (amount > cents(invoice.total)) throw new DeskError('A promise cannot exceed the open balance.')
  }
  return { view, subject, topic, previous, status, label, date, note: note.trim(), amount, debit: debit.trim(), credit: credit.trim() }
}

export function receivables(invoices, clients, attempts, events, today) {
  const byClient = new Map(clients.map(c => [c.id, c]))
  const histories = new Map()
  for (const i of invoices) {
    if (i.status !== 'paid' || reversal(i) || !isRealDate(i.dueDate) || !day(i.paidAt) || !(i.total > 0)) continue
    if (!histories.has(i.clientId)) histories.set(i.clientId, [])
    histories.get(i.clientId).push({ paid: day(i.paidAt), lag: distance(day(i.paidAt), i.dueDate) })
  }
  const records = new Map()
  for (const event of events) {
    if (event.view !== 'receivables') continue
    if (!records.has(event.subject)) records.set(event.subject, [])
    records.get(event.subject).push(event)
  }
  const rows = []
  let clearing = 0
  for (const i of invoices) {
    if (i.status === 'processing' && i.total > 0) clearing += cents(i.total)
    if (!activeInvoice(i)) continue
    const client = byClient.get(i.clientId)
    const due = isRealDate(i.dueDate) ? i.dueDate : null
    const days = due ? distance(today, due) : null
    const balance = cents(i.total)
    const history = records.get(i.id) ?? []
    const latest = (...states) => history.find(e => states.includes(e.status))
    const held = latest('Hold','Clear hold')?.status === 'Hold'
    const p = latest('Promise','Clear promise')
    const promise = p?.status === 'Promise' ? { date: p.date, amount: p.amount } : null
    const next = latest('Follow-up','Complete follow-up')?.date || null
    const failed = Boolean(unresolvedPaymentFailure(i))
    const code = reminderRefusalCode({ invoice:i, client, today, changedSinceSent:i.changedSinceSent,
      autopayActive: hasActiveAutopayAttempt(attempts.filter(a => a.invoiceId === i.id)) })
    const issue = !client ? 'Check client' : reversal(i) ? 'Review refund or dispute' : failed ? 'Payment failed' : !due ? 'Check due date' :
      i.changedSinceSent ? 'Changed since sent' : code === 'autopay_in_flight' ? 'Autopay in progress' : ''
    const missed = Boolean(promise && promise.date < today)
    const waiting = Boolean(promise && !missed)
    const follow = next && next <= today
    const reason = issue || (held ? 'On hold' : missed ? 'Promise missed' : follow ? 'Follow-up due' :
      waiting ? 'Promise open' : next ? 'Follow-up planned' : days > 0 ? 'Past due' : 'Current')
    const priority = issue ? 0 : held ? 6 : missed ? 1 : follow ? 2 : waiting || next ? 5 : days > 0 ? 3 : 4
    const block = issue || (held ? 'On hold' : waiting ? 'Payment promised' : next && !follow ? 'Follow-up planned' :
      code ? REMINDER_REFUSAL_TIPS[code] || 'Review contact settings' : days <= 0 ? 'Not past due' : '')
    const paid = (histories.get(i.clientId) ?? []).slice().sort((a,b)=>b.paid.localeCompare(a.paid)).slice(0,12)
    const lags = paid.map(x => x.lag).sort((a,b)=>a-b)
    const middle = Math.floor(lags.length / 2)
    const median = lags.length ? Math.round((lags[middle]+lags[Math.floor((lags.length-1)/2)])/2) : null
    const estimate = due && paid.length >= 3 ? add(due, median) : null
    const projected = held || issue || missed ? null : waiting ? promise.date : estimate
    const forecast = projected && projected >= today && projected <= add(today,29) ?
      Math.min(balance, promise?.amount ?? balance) : 0
    rows.push({ id:i.id, name:client?.name ?? 'Former client', number:String(i.number ?? i.period), period:i.period,
      balance, due, days, paid:paid.length, late:lags.filter(n=>n>0).length, median, reason, priority, block, held, next,
      promise, missed, forecast, projected, lastReminder:day(latestInvoiceReminder(i.emailLog)?.at) })
  }
  rows.sort((a,b)=>a.priority-b.priority || b.days-a.days || b.balance-a.balance || a.name.localeCompare(b.name))
  return { rows, clearing }
}

export function workPacket(data, month) {
  const stalled = step => !step.done && Boolean(step.waiting || step.waitingOn || step.waitingOns?.length || step.subItems?.some(stalled))
  const people = [...data.employees, ...(data.inactiveEmployees ?? [])]
  const team = people.map(p => ({ id:p.id, name:p.name }))
  const clients = data.clients.filter(c=>!c.deletedAt && !c.isBillingMaster).map(c=>({id:c.id,name:c.name}))
    .sort((a,b)=>a.name.localeCompare(b.name))
  const work = []
  for (const c of data.checklists) {
    if (c.deletedAt || c.skippedAt) continue
    for (const step of c.items ?? []) {
      const due = step.dueDate || c.dueDate
      const done = step.done ? day(step.completedAt) : null
      if ((done || due)?.slice(0,7) !== month) continue
      work.push({ id:step.id, checklist:c.id, client:c.clientId, staff:step.assigneeId || c.assigneeId,
        title:c.title, step:step.label ?? step.title, due, done, complete:Boolean(step.done), waiting:stalled(step) })
    }
  }
  const time = data.timeEntries.filter(e=>e.clientId && !isEmployeeReview(e) && e.date.slice(0,7) === month)
    .map(e=>({ client:e.clientId, staff:e.employeeId, date:e.date, minutes:Number(e.minutes) }))
  return { team, clients, work, time }
}

export async function readDesk(store, view, month, today) {
  if (!['review','receivables'].includes(view) || !monthOk(month)) throw new DeskError('Choose a valid view and month.')
  const [{data}, events] = await Promise.all([store._readWorkspace({ afterWriteBack:true }),store.listPracticeEvents(view)])
  if (view === 'review') return { view, today, month, events:events.filter(e=>e.topic.startsWith(month+':')), ...workPacket(data, month) }
  const [invoices, attempts] = await Promise.all([store.listInvoices(), store.listAutopayAttempts()])
  const checked = await store.withChangedSinceSent(invoices.filter(activeInvoice))
  return { view, today, month, events, ...receivables([...checked,...invoices.filter(i=>!activeInvoice(i))],data.clients,attempts,events,today) }
}

export function deskBrief(desk, input) {
  const match = (name,s) => typeof s !== 'string' || name.toLowerCase().includes(s.trim().toLowerCase().slice(0,160))
  const base = { focus:desk.view, today:desk.today }
  if (desk.view === 'receivables') {
    const rows = desk.rows.filter(r=>match(r.name,input.client))
    const sum = key => rows.reduce((s,r)=>s+r[key],0)/100
    return { ...base, source:'PBJ invoices only', openUSD:sum('balance'), forecast30DaysUSD:sum('forecast'),
      count:rows.length, missedPromises:rows.filter(r=>r.missed).length,
      followUpsDue:rows.filter(r=>r.next && r.next<=desk.today).length,
      pastDueUSD:rows.reduce((sum,r)=>sum+(r.days>0 ? r.balance : 0),0)/100,
      items:rows.slice(0,20).map(r=>({ client:r.name, invoice:r.number, daysPastDue:r.days,
        amountUSD:r.balance/100, reason:r.reason, draftBlocked:r.block, next:r.next, promisedDate:r.promise?.date, promisedUSD:r.promise ? r.promise.amount/100 : null })) }
  }
  const team = new Map(desk.team.map(p=>[p.id,p.name]))
  const clients = new Map(desk.clients.map(c=>[c.id,c.name]))
  const work = desk.work.filter(w=>match(clients.get(w.client)??'',input.client) && match(team.get(w.staff)??'',input.staff))
  return { ...base, month:desk.month, source:'PBJ checklist assignments only. No access to imported transactions.',
    steps:work.length, open:work.filter(w=>!w.complete).length, items:work.slice(0,25).map(w=>({
      client:clients.get(w.client), assignee:team.get(w.staff), task:w.title?.slice(0,100), step:w.step?.slice(0,100), completed:w.done, done:w.complete, due:w.due })) }
}
