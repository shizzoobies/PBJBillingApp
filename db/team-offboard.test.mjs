import { describe, expect, it } from 'vitest'
import { AppDataStore } from './store.js'
import { approvedTransfers, handoffPreview } from './team-offboard.js'
import { handOffSetup, handOffTask } from '../lib/team-handoff.js'

const people = [
  { id: 'left', role: 'bookkeeper', name: 'Leaving' },
  { id: 'owner', role: 'owner', name: 'Owner' },
  { id: 'other', role: 'bookkeeper', name: 'Teammate' },
  { id: 'old', role: 'bookkeeper', name: 'Former', inactiveAt: '2026-11-01' },
]
const task = { id: 'id', title: 'Payroll', clientId: 'c', assigneeId: 'left',
  items: [{ id: 'open', label: 'Review', assigneeId: 'left', done: true, subItems: [{ done: false }] },
    { id: 'closed', assigneeId: 'left', done: false, subItems: [{ done: true }] }] }
const setup = { ...task, frequency: 'weekly', active: true, stages: [{ id: 'a', assigneeId: 'left' }],
  retainedOpening: { source: { assigneeId: 'left' }, priorCases: [{ source: { stages: [{ assigneeId: 'left' }] } }] } }
const data = { clients: [{ id: 'c', name: 'Sample' }], users: people, checklists: [task], checklistTemplates: [setup] }
const preview = handoffPreview(data, 'left')
const plan = { revision: preview.revision, transfers: [{ key: 'task:id', to: 'other' }, { key: 'setup:id', to: 'owner' }] }

describe('offboarding safeguards', () => {
  it('separates a current task from its repeating setup, including kept stages', () => {
    expect([...approvedTransfers(preview, plan)]).toEqual([['task:id','other'], ['setup:id','owner']])
    expect(handOffTask(task, 'left', 'other').items.map(i => i.assigneeId)).toEqual(['other', 'left'])
    const moved = handOffSetup(setup, 'left', 'owner')
    expect(moved.stages[0].assigneeId).toBe('owner')
    expect(moved.retainedOpening.source.assigneeId).toBe('owner')
    expect(moved.retainedOpening.priorCases[0].source.stages[0].assigneeId).toBe('owner')
  })
  it('requires every assignment exactly once and refuses stale or inactive replacements', () => {
    for (const to of ['left', 'old', 'unknown', null]) {
      expect(approvedTransfers(preview, { ...plan, transfers: [plan.transfers[0], { key: 'setup:id', to }] })).toBeNull()
    }
    expect(approvedTransfers(preview, { ...plan, transfers: [plan.transfers[0], plan.transfers[0]] })).toBeNull()
    expect(approvedTransfers(preview, { ...plan, revision: 'stale' })).toBeNull()
    expect(approvedTransfers(handoffPreview({ ...data, checklists: [] }, 'left'), plan)).toBeNull()
    expect(handoffPreview(data, 'owner')).toBeNull()
    expect(handoffPreview(data, 'old')).toBeNull()
  })
  it('does not grant invoice access or let an inaccessible step be handed off', () => {
    const work = { ...data, checklists: [{ ...task, assigneeId: 'owner' }] }
    const step = handoffPreview(work, 'left').rows[0]
    expect(step.allowed).toEqual(['owner'])
    expect(step.steps).toEqual(['Review'])
    const member = handoffPreview({ ...work, clients: [{ id: 'c', assignedBookkeeperIds: ['other'] }] }, 'left')
    expect(member.rows[0].allowed).toContain('other')
  })
  it('refuses a stage prepared before its step assignee left', async () => {
    const store = Object.create(AppDataStore.prototype)
    store._refuseBillingMasterWrite = async () => {}
    const log = []
    const client = {
      query: async (text, values) => {
        log.push(text)
        if (text.includes('for share')) return { rows: [{ active: true, retained_opening: null }] }
        if (text.includes('from users where id=any')) {
          expect(values[0]).toContain('left')
          return { rowCount: 1, rows: [{ id: 'left' }] }
        }
        return { rowCount: 0, rows: [] }
      },
      release() {},
    }
    store.pool = { connect: async () => client }
    await expect(store.createChecklist({ ...task, assigneeId: 'owner', stageIndex: 1, templateId: 'setup' },
      { generationGuard: { active: true, revision: null } })).rejects.toThrow(/Staff assignments changed/)
    expect(log.at(-1)).toBe('rollback')
    expect(log.some(sql => sql.includes('insert into checklists'))).toBe(false)
  })

  it('does not reassign skipped, pushed, finished or recycled tasks', () => {
    for (const change of [{ skippedAt: 'then' }, { pushedToChecklistId: 'copy' }, { deletedAt: 'then' }, { items: [task.items[1]] }]) {
      const old = { ...task, ...change }
      expect(handOffTask(old, 'left', 'other').assigneeId).toBe('left')
      expect(handoffPreview({ ...data, checklists: [old] }, 'left').rows).toHaveLength(1)
    }
  })
})
