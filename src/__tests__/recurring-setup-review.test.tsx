import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { RecurringSetupReview } from '../components/RecurringSetupReview'
import { createEmptyAppData } from '../lib/seed'
import { ensureRecurringChecklists } from '../lib/utils'
import { nextSetupOpening, openSetupTasks, revisedOpening, reviewSignature, saveSetupEdit } from '../lib/recurringSetupEdit'
import { projectUpcomingChecklists } from '../lib/projectRecurring'
import type { AppData, Checklist, ChecklistTemplate, TimeEntry } from '../lib/types'
import { retainedCaseId, retainedOpening } from '../../lib/retained-opening.js'
// @ts-expect-error The data store is JavaScript without type declarations.
import { AppDataStore, BULK_INSERT_SHAPES, checklistTemplateBulkRows, materializeRecurringChecklists } from '../../db/store.js'

const today = '2030-01-01'
const at = today + 'T16:00:00Z'
const stage = (id: string, label: string) => ({ id, name:id, assigneeId:'worker', viewerIds:[],editorIds:[],offsetDays:0,items:[{id:'recipe-' + id,label}] })
const recipe = (patch: Partial<ChecklistTemplate> = {}): ChecklistTemplate => ({
  id:'setup',clientId:'client',title:'Original',assigneeId:'worker',frequency:'monthly',active:true,
  nextDueDate:'2030-01-15',viewerIds:[],editorIds:[],stages:[stage('stage1','Gather'),stage('stage2','Check')],...patch,
})
const fixture = (s = recipe()): AppData => ({ ...createEmptyAppData(), checklistTemplates:[s] })
const task = (id: string, patch: Partial<Checklist> = {}): Checklist => ({
  id,templateId:'setup',title:'Original',clientId:'client',assigneeId:'worker',dueDate:'2029-12-15',
  stageId:'stage1',stageIndex:0,stageCount:2,caseId:'case-' + id,viewerIds:[],editorIds:[],items:[{id:'real-item',label:'Gather',done:false}],...patch,
})
function draft(data: AppData, patch: Partial<ChecklistTemplate>) {
  const original = data.checklistTemplates[0]
  return { original, proposed:{...original,...patch},ownerId:'owner' }
}
const keep = (data: AppData, patch: Partial<ChecklistTemplate> = {}) => {
  const edit = draft(data,patch)
  return saveSetupEdit(data,edit,nextSetupOpening(data,edit.original,today),[],at)
}
const materializers = [
  ['browser', (data: AppData, day: string): AppData => ensureRecurringChecklists(data,day).data],
  ['server', (data: AppData, day: string): AppData => materializeRecurringChecklists(data,{today:day}).data],
] as const

afterEach(() => { cleanup(); vi.useRealTimers() })

describe('recurring setup review', () => {
  it('sees distant annual openings and identifies only this setup and client’s open materialized work', () => {
    const data = fixture(recipe({frequency:'specific-months',scheduledMonths:[2],repeatAnnually:false,scheduleYear:2043,dueDayOfMonth:17}))
    data.checklists = [task('open'), task('other',{clientId:'wrong'}), task('elsewhere',{templateId:'elsewhere'}),task('done',{items:[{id:'x',label:'X',done:true}]}),task('skipped',{skippedAt:at}),task('pushed',{pushedToChecklistId:'live'}),task('deleted',{deletedAt:at})]
    expect(openSetupTasks(data,data.checklistTemplates[0]).map(t => t.id)).toEqual(['open'])
    expect(nextSetupOpening(data,data.checklistTemplates[0],today)).toMatchObject({opensOn:'2043-02-01',dueDate:'2043-02-17'})
  })
  it('retains the chosen open task IDs, leaves time intact and refuses to touch excluded records', () => {
    const data = fixture()
    data.checklists = [task('keep'), task('bin'), task('done',{items:[{id:'x',label:'X',done:true}]})]
    data.timeEntries = [{id:'time',taskId:'bin',minutes:45}] as TimeEntry[]
    const edit = draft(data,{active:false})
    const closed = saveSetupEdit(data,edit,null,['bin','done','wrong'],at)
    expect(closed.checklists.map(t=>t.id)).toEqual(['keep','done'])
    expect(closed.recycledChecklists).toEqual([{...data.checklists[1],deletedAt:at}])
    expect(closed.timeEntries).toBe(data.timeEntries)
    expect(ensureRecurringChecklists(closed,'2030-12-15').data.checklists).toHaveLength(2)
    expect(reviewSignature(data,edit,today)).not.toEqual(reviewSignature({...data,timeEntries:[]},edit,today))
  })
  it('changes only selected unambiguous work and keeps custom steps, waits, removed items, due dates and time', () => {
    const setup = recipe()
    setup.stages[0].items.push({id:'w',label:'Wait'}, {id:'r',label:'Removed'})
    const data = fixture(setup)
    const active = task('open')
    active.items.push({id:'wait',label:'Wait',done:false,waiting:true},{id:'removed',label:'Removed',done:false})
    data.checklists = [active,task('unchanged')]
    const revised = {...setup.stages[0],assigneeId:'other',items:[{id:'recipe-stage1',label:'Collect'},{id:'w',label:'Reworded'},{id:'new',label:'Archive'}]}
    const edit = draft(data,{title:'Updated',stages:[revised,setup.stages[1]]})
    const result = saveSetupEdit(data,edit,null,['open'],at)
    expect(result.checklists[0]).toMatchObject({id:'open',dueDate:active.dueDate,title:'Updated',assigneeId:'other'})
    expect(result.checklists[0].items.map(i=>i.label)).toEqual(['Collect','Wait','Removed','Archive'])
    expect(result.checklists[0].items[0].id).toBe('real-item')
    expect(result.checklists[1]).toBe(data.checklists[1])
  })
  it.each(materializers)('%s opens a held task once from its original setup even when off or recycled', (_, run) => {
    const data = keep(fixture(),{active:false,title:'Revised',stages:[stage('revised','Different')]})
    expect(run(data,'2030-01-10').checklists).toHaveLength(0)
    const opened = run(data,'2030-01-15')
    expect(opened.checklists).toHaveLength(1)
    const held = opened.checklists[0]
    expect(held).toMatchObject({title:'Original',dueDate:'2030-01-15',stageCount:2,items:[{label:'Gather'}]})
    expect(run({...opened,checklists:[],recycledChecklists:[{...held,deletedAt:at}]},'2032-01-15').checklists).toHaveLength(0)
  })
  it.each(materializers)('%s replaces the revised opening within a month and resumes future cadence', (_, run) => {
    const kept = keep(fixture(),{title:'Updated',nextDueDate:'2030-01-20'})
    const jan = run(kept,'2030-01-21')
    expect(jan.checklists.map(c=>[c.title,c.dueDate])).toEqual([['Original','2030-01-15']])
    const feb = run(jan,'2030-02-20')
    expect(feb.checklists.map(c=>[c.title,c.dueDate])).toContainEqual(['Updated','2030-02-20'])
    const ghosts = projectUpcomingChecklists(kept,{fromDateOnly:today,horizonEndDateOnly:'2030-02-28'})
    expect(ghosts.map(c=>[c.title,c.dueDate])).toEqual([['Original','2030-01-15'],['Updated','2030-02-20']])
  })
  it('can instead apply an earlier new date immediately without a held occurrence', () => {
    const data = fixture()
    const edit = draft(data,{nextDueDate:'2030-01-09',title:'Revised'})
    expect(revisedOpening(data,edit.proposed,today)?.dueDate).toBe('2030-01-09')
    const changed = saveSetupEdit(data,edit,null,[],at)
    expect(materializeRecurringChecklists(changed,{today:'2030-01-10'}).data.checklists).toMatchObject([{title:'Revised',dueDate:'2030-01-09'}])
  })
  it.each([{}, {next:true},{dueDate:'2030-01-15'}])('starts the retained opening through each manual action %j and follows the same case steps', async options => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(at))
    const data = keep(fixture(),{active:false,title:'Revised',stages:[stage('changed','Different')]})
    const store = Object.create(AppDataStore.prototype)
    store.read = async () => data
    store.attachPendingClientNotes = async () => {}
    store.createChecklist = async (value: Checklist) => value
    const {checklist} = await store.generateChecklistFromTemplateResult('setup',options)
    expect(checklist).toMatchObject({caseId:retainedCaseId(retainedOpening(data.checklistTemplates[0])!),title:'Original',items:[{label:'Gather'}]})
    checklist.items[0].done = true
    data.checklists = [checklist]
    const next = await store.maybeSpawnNextStage(data,checklist,{fileMode:true})
    expect(next.spawned).toMatchObject({caseId:checklist.caseId,stageId:'stage2',items:[{label:'Check'}]})
  })
  it('keeps an ordinary open case advancing through its original stages when the setup stages are replaced', async () => {
    const data = fixture()
    const first = task('old')
    data.checklists = [first]
    const edit = draft(data,{stages:[stage('replacement','New task')]})
    const changed = saveSetupEdit(data,edit,null,[],at)
    const store = Object.create(AppDataStore.prototype)
    const completed = {...first,items:first.items.map(i => ({...i,done:true}))}
    const result = await store.maybeSpawnNextStage(changed,completed,{fileMode:true})
    expect(result.spawned).toMatchObject({caseId:first.caseId,stageId:'stage2',items:[{label:'Check'}]})
  })
  it.each(materializers)('%s cannot backfill previous months just because an owner switched a setup on', (_,run) => {
    const data = fixture(recipe({active:false,frequency:'specific-months',scheduledMonths:[1,4,7,12],dueDayOfMonth:15}))
    const date = '2030-12-10'
    const edit = draft(data,{active:true})
    expect(revisedOpening(data,edit.proposed,date)).toMatchObject({dueDate:'2030-12-15'})
    const changed = saveSetupEdit(data,edit,null,[],date+'T18:00:00Z')
    expect(run(changed,date).checklists.map(c => c.dueDate)).toEqual(['2030-12-15'])
  })
  it.each(materializers)('%s preserves one explicitly backdated cycle on a currently active setup', (_,run) => {
    const date = '2030-12-10'
    const data = fixture(recipe({createdAt:'2030-12-05T17:00:00Z',nextDueDate:'2031-01-01'}))
    const edit = draft(data,{nextDueDate:'2030-12-01'})
    expect(revisedOpening(data,edit.proposed,date)?.dueDate).toBe('2030-12-01')
    const changed = saveSetupEdit(data,edit,null,[],date+'T17:00:00Z')
    expect(run(changed,date).checklists.map(c => c.dueDate)).toEqual(['2030-12-01'])
  })
  it('rejects confirmation if live work changes while the dialog is open', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(at))
    const data = fixture()
    const edit = draft(data,{active:false})
    const props = {edit,onApply:vi.fn(),onDismiss:vi.fn(),onDiscard:vi.fn()}
    const view = render(<RecurringSetupReview {...props} data={data} />)
    view.rerender(<RecurringSetupReview {...props} data={{...data,checklists:[task('new')]}} />)
    expect(screen.getByRole('alert').textContent).toContain('changed while you were editing')
    expect(screen.queryByRole('button',{name:'Save reviewed changes'})).toBeNull()
  })
  it('returns only the requested case and keeps private prior-case recipes off the case response', async () => {
    const data = fixture()
    const old = task('old')
    data.checklists = [old]
    const changed = saveSetupEdit(data,draft(data,{stages:[stage('new','New')] }),null,[],at)
    const store = Object.create(AppDataStore.prototype)
    store.pool = { query:async () => ({rows:[]}) }
    store.read = async () => changed
    const detail = await store.getCase(old.caseId)
    expect(detail.template.stages.map((s: {id:string})=>s.id)).toEqual(['stage1','stage2'])
    expect(detail.template).not.toHaveProperty('retainedOpening')
  })
  it('refuses stale scheduled generation after cancellation while permitting the deliberate dated owner action', async () => {
    const data = fixture()
    const changed = saveSetupEdit(data,draft(data,{active:false}),null,[],at)
    const store = Object.create(AppDataStore.prototype)
    store.read = async () => changed
    store.createChecklist = vi.fn(async (value:Checklist) => value)
    store.attachPendingClientNotes = async () => {}
    for (const options of [{},{next:true}]) await expect(store.generateChecklistFromTemplateResult('setup',options)).rejects.toThrow('turned off')
    expect(store.createChecklist).not.toHaveBeenCalled()
    const override = await store.generateChecklistFromTemplateResult('setup',{dueDate:'2030-01-09'})
    expect(override.checklist.dueDate).toBe('2030-01-09')
  })
  it('checks the reviewed revision under the Postgres write locks before inserting', async () => {
    const store = Object.create(AppDataStore.prototype)
    store._refuseBillingMasterWrite = async () => {}
    const calls: string[] = []
    store.pool = {connect:async () => ({release:() => {},query:async (sql:string) => {
      calls.push(sql)
      return {rows:sql.includes('for share') ? [{active:true,retained_opening:{revision:'new'}}] : []}
    }})}
    await expect(store.createChecklist(task('stale'),{generationGuard:{active:true,revision:'old'}})).rejects.toThrow('setup changed')
    expect(calls.slice(1,4)).toEqual(['lock table clients in row share mode','lock table checklists in row exclusive mode','select active, retained_opening from checklist_templates where id = $1 for share'])
    expect(calls).not.toContainEqual(expect.stringContaining('insert into checklists'))
  })
  it('writes the snapshot to the correct PostgreSQL bulk column', () => {
    const [setup] = keep(fixture(),{active:false}).checklistTemplates
    const built = checklistTemplateBulkRows(setup,new Map()).template
    const index = BULK_INSERT_SHAPES.checklist_templates.columns.indexOf('retained_opening')
    expect(index).toBeGreaterThan(-1)
    expect(JSON.parse(built[index])).toEqual(JSON.parse(JSON.stringify(setup.retainedOpening)))
  })
  it('requires separate owner choices and identifies logged time before recycling', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(at))
    const data = fixture()
    data.checklists = [task('live')]
    data.timeEntries = [{id:'time',taskId:'live',minutes:45}] as TimeEntry[]
    const onApply = vi.fn()
    render(<RecurringSetupReview data={data} edit={draft(data,{active:false})} onApply={onApply} onDismiss={vi.fn()} onDiscard={vi.fn()} />)
    const save = screen.getByRole('button',{name:'Save reviewed changes'}) as HTMLButtonElement
    expect(save.disabled).toBe(true)
    fireEvent.click(screen.getByLabelText(/Keep the next opening/))
    expect(save.disabled).toBe(true)
    fireEvent.click(screen.getByLabelText(/Move selected open/))
    expect(save.disabled).toBe(true)
    fireEvent.click(screen.getByLabelText(/has logged time/))
    fireEvent.click(save)
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({dueDate:'2030-01-15'}),['live'],expect.any(String))
  })
})
