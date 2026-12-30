import { expect, test, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { AppDataStore } from '../db/store.js'
import { validateDecision, receivables, workPacket, deskBrief, readDesk } from './practice-desk.js'

const today = '2026-12-10'
const invoice = { id:'bill', number:'123', clientId:'a', total:145.65, status:'sent', dueDate:'2026-12-05' }
const client = { id:'a', name:'Example' }
const store = { getClientById:async id=>id==='a' && client, listInvoices:async ()=>[invoice] }
const review = { view:'review', subject:'a', topic:'2026-12:packet', previous:'', status:'Reviewed' }
const ar = { view:'receivables', subject:'bill', topic:'invoice', previous:'', status:'Promise', date:today, amount:10000, balance:14565 }
const get = (events=[], more={}, c=client) => receivables([{...invoice,...more}],[c],[],events.map(e=>({...ar,...e})),today).rows[0]

test('review history keeps known tool labels only and requires balanced draft instructions',async()=>{
  for (const label of ['Outstanding transaction','Ask My Accountant','Expense change','Balance movement','Possible missing expense','Recurring journal']) {
    expect((await validateDecision(store,{...review,label})).label).toBe(label)
  }
  expect((await validateDecision(store,{...review,label:'arbitrary row data'})).label).toBe('')
  const journal={...review,status:'Needs adjustment',amount:11250,credit:'Prepaid',debit:'Insurance',note:'Reviewed schedule'}
  expect((await validateDecision(store,journal)).amount).toBe(11250)
  await expect(validateDecision(store,{...journal,credit:'insurance'})).rejects.toThrow()
})

test('only open sent balances count, payments clearing are separate and unknown dates block drafts',()=>{
  const other = ['processing','draft','void','paid','reviewed'].map(status=>({...invoice,status}))
  const r = receivables([invoice,...other],[client],[],[],today)
  expect(r.rows).toHaveLength(1)
  expect(r.clearing).toBe(14565)
  expect(r.rows[0]).toMatchObject({ balance:14565, days:5, forecast:0, block:'' })
  expect(get([],{dueDate:'bad'}).block).toBeTruthy()
  expect(get([],{changedSinceSent:true}).block).toBeTruthy()
  expect(get([],{emailLog:[{event:'credit-reversal'}]}).block).toBeTruthy()
  expect(get([],{}, {...client,invoiceNoEmail:true}).block).toBeTruthy()
})

test('active promises, missed promises and independent holds override estimates and reminders',()=>{
  expect(get([{}])).toMatchObject({ forecast:10000,block:'Payment promised' })
  expect(get([{date:'2026-12-09'}])).toMatchObject({ missed:true,forecast:0,priority:1 })
  expect(get([{status:'Hold'},{}])).toMatchObject({ held:true,forecast:0 })
  expect(get([{status:'Clear hold'},{status:'Hold'},{}]).forecast).toBe(10000)
  expect(get([{status:'Clear promise'},{}]).promise).toBeNull()
  expect(get([{status:'Follow-up'}]).reason).toBe('Follow-up due')
  expect(get([{status:'Complete follow-up',date:''},{status:'Follow-up'}]).next).toBeNull()
  expect(get([{date:'2027-01-09'}]).forecast).toBe(0)
})

test('forecast requires three payment dates and uses median lag, not an outlier',()=>{
  const past = [2,3,25].map(n=>({...invoice,status:'paid',dueDate:'2026-11-01',paidAt:'2026-11-'+String(n+1).padStart(2,'0')}))
  const rows = n=>receivables([{...invoice,dueDate:'2026-12-09'},...past.slice(0,n)],[client],[],[],today).rows[0]
  expect(rows(2).forecast).toBe(0)
  expect(rows(3)).toMatchObject({ forecast:14565, projected:'2026-12-12',late:3 })
})

test('work uses assigned steps by completion or due date, omits review time, keeps private details out of AI',()=>{
  const packet = workPacket({clients:[client],employees:[{id:'l',name:'Lisa'}], timeEntries:[
    {clientId:'a',date:today,minutes:12,category:'employee-work-review'},
    {clientId:'a',date:today,minutes:15,description:'private',employeeId:'l'}],
    checklists:[{id:'c',title:'Close',clientId:'a',assigneeId:'l',dueDate:'2026-11-20',items:[
      {id:'1',done:true,completedAt:today},{id:'2',done:false},{id:'3',dueDate:today,subItems:[{waiting:true}]}]}]},'2026-12')
  expect(packet.time).toHaveLength(1)
  expect(packet.work.map(w=>w.id)).toEqual(['1','3'])
  expect(packet.work[1].waiting).toBe(true)
  const brief=deskBrief({...packet,view:'review',events:[{note:'private'}]}, {staff:'lis'})
  expect(brief.steps).toBe(2)
  expect(JSON.stringify(brief)).not.toContain('private')
  expect(deskBrief({view:'receivables',rows:[get()]},{}).openUSD).toBe(145.65)
})

test('validate only known fields, one balanced amount and current balances',async()=>{
  const entry={...review,status:'Needs adjustment',amount:100,debit:' Cash ',credit:'Supplies',note:'check',raw:'private'}
  const saved=await validateDecision(store,entry)
  expect(saved).toMatchObject({debit:'Cash',amount:100})
  expect(saved).not.toHaveProperty('raw')
  for(const bad of [{...entry,credit:'cash'},{...entry,amount:1.2},{...entry,note:''},{...review,topic:'2026-13:packet'},
    {...review,subject:'missing'},{...review,status:'Ask staff'},{...ar,balance:14566},{...ar,date:'2026-02-30'},
    {...ar,amount:14566},{...ar,view:'review'},{...ar,note:5}]) await expect(validateDecision(store,bad)).rejects.toThrow()
  expect((await validateDecision(store,ar)).label).toBe('Invoice 123')
})

test('private Postgres writes guard stale heads and use only parameterized owner events',async()=>{
  const db=Object.create(AppDataStore.prototype)
  const query=vi.fn().mockResolvedValueOnce({rows:[{id:'ok'}]}).mockResolvedValueOnce({rows:[]}).mockResolvedValueOnce({rows:[]})
  db.pool={query}
  const saved=await db.appendPracticeEvent({...review,note:'technical sample'},'owner1')
  expect(saved.actor).toBe('owner1')
  expect(await db.appendPracticeEvent(review,'owner2')).toBeNull()
  expect(await db.listPracticeEvents('review')).toEqual([])
  expect(query.mock.calls[0][0]).toMatch(/practice_owner_events[\s\S]+on conflict do nothing/)
  expect(query.mock.calls[0][0]).not.toContain('technical sample')
  expect(query.mock.calls[0][1][5]).toContain('technical sample')
  expect(query.mock.calls[2][1]).toEqual(['review'])
})

test('owner access checks before reads and saves, no workspace write-back',async()=>{
  const source=readFileSync('server.js','utf8')
  const route=source.slice(source.indexOf("if (normalizedPath === '/api/assistant/practice-desk')"),source.indexOf("if (normalizedPath === '/api/assistant/practice-manager')"))
  expect(route).toMatch(/requireSession[\s\S]*role !== 'owner' \|\| !practiceAllowed[\s\S]*readDesk[\s\S]*validateDecision[\s\S]*appendPracticeEvent/)
  const db={_readWorkspace:vi.fn(async()=>({data:{clients:[],timeEntries:[],employees:[],checklists:[]}})),listPracticeEvents:async()=>[]}
  await readDesk(db,'review','2026-12',today)
  expect(db._readWorkspace).toHaveBeenCalledWith({afterWriteBack:true})
})
