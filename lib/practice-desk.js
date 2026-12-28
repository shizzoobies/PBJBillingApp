import { dateOnlyInZone } from './firm-time.js'
import { isRealDate } from './payroll-week-checks.js'
import { isEmployeeReview } from './employee-review-time.js'

const day = value => {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return null
  return isRealDate(value) ? value : dateOnlyInZone(new Date(value))
}
const monthOk = m => typeof m === 'string' && /^\d{4}-\d\d$/.test(m) && isRealDate(m + '-01')
const validText = (s, max) => typeof s === 'string' && s.trim() && s.length <= max && !/[\p{Cc}]/u.test(s.replace(/[\n\r\t]/g, ''))

export class DeskError extends Error {
  constructor(message, status = 400) { super(message); this.status = status }
}

export async function validateDecision(store, input) {
  if (!input || input.view !== 'review') throw new DeskError('Choose a review type.')
  const { view, subject, topic, status, previous, note = '', date = '', amount = 0, debit = '', credit = '' } = input
  const states = ['Reviewed','Ask staff','Needs adjustment','Dismissed','Reopened']
  if (!validText(subject, 150) || !validText(topic, 120) || !states.includes(status) ||
      (previous !== '' && !(typeof previous === 'string' && /^[a-f0-9-]{36}$/.test(previous))) ||
      (note !== '' && !validText(note, 1000))) throw new DeskError('Check the record, status and note (up to 1,000 characters).')
  const journal = status === 'Needs adjustment'
  if (date !== '') throw new DeskError('Choose a valid date.')
  if (journal) {
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 99999999999) throw new DeskError('Enter a positive amount with up to two decimals.')
  } else if (amount !== 0) throw new DeskError('This decision does not take an amount.')
  if (journal) {
    if (!validText(debit,100) || !validText(credit,100) || debit.trim().toLowerCase() === credit.trim().toLowerCase() || !note.trim())
      throw new DeskError('Enter distinct debit and credit accounts and explain the adjustment.')
  } else if (debit !== '' || credit !== '') throw new DeskError('Only an adjustment can specify accounts.')
  let label = ''
  if (status === 'Ask staff' && !note.trim()) throw new DeskError('Enter a draft question.')
  if (input.label && ['Possible duplicate','Different account','Recurring expense missing','Unusual expense','Balance changed'].includes(input.label)) label = input.label
  if (!monthOk(topic.slice(0,7)) || !/^\d{4}-\d{2}:(packet|[a-f0-9]{64})$/.test(topic) || !(await store.getClientById(subject)))
    throw new DeskError('Choose a client and review month.')
  return { view, subject, topic, previous, status, label, date, note: note.trim(), amount, debit: debit.trim(), credit: credit.trim() }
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
  if (view !== 'review' || !monthOk(month)) throw new DeskError('Choose a valid view and month.')
  const [{data}, events] = await Promise.all([store._readWorkspace({ afterWriteBack:true }),store.listPracticeEvents(view)])
  return { view, today, month, events:events.filter(e=>e.topic.startsWith(month+':')), ...workPacket(data, month) }
}

export function deskBrief(desk, input) {
  const match = (name,s) => typeof s !== 'string' || name.toLowerCase().includes(s.trim().toLowerCase().slice(0,160))
  const base = { focus:desk.view, today:desk.today }
  const team = new Map(desk.team.map(p=>[p.id,p.name]))
  const clients = new Map(desk.clients.map(c=>[c.id,c.name]))
  const work = desk.work.filter(w=>match(clients.get(w.client)??'',input.client) && match(team.get(w.staff)??'',input.staff))
  return { ...base, month:desk.month, source:'PBJ checklist assignments only. No access to imported transactions.',
    steps:work.length, open:work.filter(w=>!w.complete).length, items:work.slice(0,25).map(w=>({
      client:clients.get(w.client), assignee:team.get(w.staff), task:w.title?.slice(0,100), step:w.step?.slice(0,100), completed:w.done, done:w.complete, due:w.due })) }
}
