import { createHash, randomUUID } from 'node:crypto'
import { isPayrollTestEmployee } from '../lib/payroll-review-notices.js'
import { handOffSetup, openForHandoff } from '../lib/team-handoff.js'
import { rollUpItemDone } from '../lib/checklist-step-done.js'

// Read only the assignment fields. Confirmation takes short write locks in the
// same order as the workspace save to exclude newly created work during transfer.
export async function readHandoff(db, leaving, lock = false) {
  if (lock) {
    await db.query("set local lock_timeout = '3s'")
    await db.query('lock table clients, checklists, checklist_items, checklist_templates, checklist_template_stages, checklist_template_items in share row exclusive mode')
  }
  const users = (await db.query('select id, name, role from users where inactive_at is null order by id' + (lock ? ' for update' : ''))).rows
  const clients = (await db.query('select id, name, assigned_bookkeeper_ids as "assignedBookkeeperIds" from clients')).rows
  const checklists = (await db.query(`
    select c.id, c.title, c.client_id as "clientId", c.due_date::text as "dueDate", c.assignee_id as "assigneeId",
      (select jsonb_agg(jsonb_build_object('id', i.id, 'done', i.done, 'subItems', i.sub_items,
        'assigneeId', i.assignee_id, 'label', i.label) order by i.sort_order, i.id)
       from checklist_items i where i.checklist_id=c.id) as items
    from checklists c where c.deleted_at is null and c.skipped_at is null and c.pushed_to_checklist_id is null
      and (c.assignee_id=$1 or exists (select 1 from checklist_items i where i.checklist_id=c.id and i.assignee_id=$1))`, [leaving])).rows
  const checklistTemplates = (await db.query(`
    select t.id,t.title,t.client_id as "clientId",t.assignee_id as "assigneeId",t.frequency,t.active,
      t.next_due_date::text as "nextDueDate",t.retained_opening as "retainedOpening",
      (select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'assigneeId',s.assignee_id) order by s.id)
       from checklist_template_stages s where s.template_id=t.id) as stages,
      (select jsonb_agg(jsonb_build_object('id',i.id,'label',i.label,'assigneeId',i.assignee_id) order by i.id)
       from checklist_template_items i where i.template_id=t.id) as items
    from checklist_templates t where t.assignee_id=$1 or t.retained_opening is not null
      or exists (select 1 from checklist_template_stages s where s.template_id=t.id and s.assignee_id=$1)
      or exists (select 1 from checklist_template_items i where i.template_id=t.id and i.assignee_id=$1)`, [leaving])).rows
  return { users, clients, checklists, checklistTemplates }
}

export function handoffPreview(data, leaving) {
  const active = data.users.filter(u => !u.inactiveAt)
  const target = active.find(u => u.id === leaving)
  if (!target || target.role === 'owner') return null
  const successors = active.filter(u => u.id !== leaving && !isPayrollTestEmployee(u.id)).sort((a,b) => a.id.localeCompare(b.id))
  const people = successors.map(({ id, name }) => ({ id, name }))
  const clients = new Map(data.clients.map(c => [c.id, c]))
  const rows = []
  const add = (task, recurring) => {
    if (!recurring && !openForHandoff(task)) return
    const steps = []
    const assignments = []
    let primary = false
    function visit(row, reserved = false) {
      if (!row) return
      if (row.assigneeId === leaving) {
        if (!reserved) primary = true
        assignments.push(row.id)
        if (row !== task) steps.push((reserved ? 'Reserved: ' : 'Stage: ') + (row.name || row.title || 'Next cycle'))
      }
      for (const item of row.items ?? []) {
        if (item.assigneeId !== leaving || (!recurring && rollUpItemDone(item))) continue
        assignments.push(item.id)
        steps.push(item.label || 'Assigned step')
      }
      for (const stage of row.stages ?? []) visit(stage, reserved)
      visit(row.retainedOpening, true)
      visit(row.source, true)
      for (const prior of row.priorCases ?? []) visit(prior, true)
    }
    visit(task)
    if (!assignments.length) return
    const client = clients.get(task.clientId)
    // A step by itself never grants operational access. Do not grant invoice access.
    const allowed = successors.filter(u => primary || u.role === 'owner' || u.id === task.assigneeId ||
      client?.assignedBookkeeperIds?.includes(u.id) || task.stages?.some(s => s.assigneeId === u.id)).map(u => u.id)
    const detail = recurring
      ? [task.frequency, task.active ? task.nextDueDate : 'Paused', task.retainedOpening?.source ? 'Reserved cycle' : ''].filter(Boolean).join(' · ')
      : task.dueDate ? 'Due ' + task.dueDate : 'Open'
    rows.push({ key: (recurring ? 'setup:' : 'task:') + task.id, clientId: task.clientId ?? '',
      client: client?.name || 'Shared setups', title: task.title, recurring, detail, steps, allowed,
      assignments, parent: task.assigneeId, held: task.retainedOpening?.revision })
  }
  for (const task of data.checklists ?? []) add(task, false)
  for (const setup of data.checklistTemplates ?? []) add(setup, true)
  rows.sort((a,b) => a.client.localeCompare(b.client) || Number(a.recurring)-Number(b.recurring) || a.title.localeCompare(b.title) || a.key.localeCompare(b.key))
  const revision = createHash('sha256').update(JSON.stringify([leaving, target.name, people, rows])).digest('hex')
  return { revision, people, rows: rows.map(({ key,clientId,client,title,recurring,detail,steps,allowed }) =>
    ({ key,clientId,client,title,recurring,detail,steps,allowed })) }
}

export function approvedTransfers(preview, plan) {
  if (!preview || plan?.revision !== preview.revision || !Array.isArray(plan.transfers) ||
      plan.transfers.length !== preview.rows.length) return null
  const choices = new Map(plan.transfers.map(row => [row?.key, row?.to]))
  if (!preview.rows.every(row => row.allowed.includes(choices.get(row.key)))) return null
  return choices
}

export async function applyTransfers(db, data, leaving, choices) {
  const ids = [], people = [], items = [], itemPeople = []
  for (const task of data.checklists) {
    const to = choices.get('task:' + task.id)
    if (!to) continue
    ids.push(task.id)
    people.push(to)
    for (const step of task.items ?? []) {
      if (step.assigneeId === leaving && !rollUpItemDone(step)) {
        items.push(step.id)
        itemPeople.push(to)
      }
    }
  }
  await db.query(`update checklists c set assignee_id=v.person from unnest($1::text[], $2::text[]) v(id, person)
    where c.id=v.id and c.assignee_id=$3`, [ids, people, leaving])
  await db.query(`update checklist_items i set assignee_id=v.person from unnest($1::text[], $2::text[]) v(id, person)
    where i.id=v.id and i.assignee_id=$3`, [items, itemPeople, leaving])
  const setups = [], recipients = []
  for (const setup of data.checklistTemplates) {
    const to = choices.get('setup:' + setup.id)
    if (to) {
      setups.push(setup.id)
      recipients.push(to)
    }
    if (!setup.retainedOpening) continue
    const next = handOffSetup(setup.retainedOpening, leaving, to)
    if (JSON.stringify(next) !== JSON.stringify(setup.retainedOpening)) {
      next.revision = randomUUID()
      await db.query('update checklist_templates set retained_opening=$1 where id=$2', [JSON.stringify(next), setup.id])
    }
  }
  const params = [setups, recipients, leaving]
  await db.query(`update checklist_templates t set assignee_id=v.person from unnest($1::text[], $2::text[]) v(id, person)
    where t.id=v.id and t.assignee_id=$3`, params)
  await db.query(`update checklist_template_stages s set assignee_id=v.person from unnest($1::text[], $2::text[]) v(id, person)
    where s.template_id=v.id and s.assignee_id=$3`, params)
  await db.query(`update checklist_template_items i set assignee_id=v.person from unnest($1::text[], $2::text[]) v(id, person)
    where i.template_id=v.id and i.assignee_id=$3`, params)
}
