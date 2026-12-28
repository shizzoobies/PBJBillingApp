import { expect, test, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { AppDataStore } from '../db/store.js'
import { validateDecision, workPacket, deskBrief, readDesk } from './practice-desk.js'

const today = '2026-12-10'
const client = { id:'a', name:'Example' }
const store = { getClientById:async id=>id==='a' && client }
const review = { view:'review', subject:'a', topic:'2026-12:packet', previous:'', status:'Reviewed' }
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
})

test('validate only known fields, one balanced amount and review access',async()=>{
  const entry={...review,status:'Needs adjustment',amount:100,debit:' Cash ',credit:'Supplies',note:'check',raw:'private'}
  const saved=await validateDecision(store,entry)
  expect(saved).toMatchObject({debit:'Cash',amount:100})
  expect(saved).not.toHaveProperty('raw')
  for(const bad of [{...entry,credit:'cash'},{...entry,amount:1.2},{...entry,note:''},{...review,topic:'2026-13:packet'},
    {...review,subject:'missing'},{...review,status:'Ask staff'},
    {...review,view:'receivables'},{...review,note:5}]) await expect(validateDecision(store,bad)).rejects.toThrow()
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
