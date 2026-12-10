import type { AppData, Checklist, ChecklistTemplate, RetainedOpening } from './types'
import { isChecklistComplete } from './completedTasks'
import { makeId, resolveNodeDueDate } from './utils'
import { stepCarriesWork } from '../../lib/series-step-delete.js'
import { addDays, advanceChecklistFrequency, ensureTemplateStages, resolveSpecificMonthsStageDueDate, resolveStageDueDate } from './utils'
import { buildChecklistInstanceKeys, checklistInstanceKey, checklistMonthKey } from '../../lib/checklist-identity.js'
import { firstCycleOnOrAfter, flooredCycleStart, templateStartFloor } from '../../lib/checklist-start-floor.js'
import { firmToday } from '../../lib/firm-time.js'
import { inactiveClientIds } from '../../lib/recurring-gate.js'
import { afterRetainedOpening, openingExists, retainedOpening, retainedCaseId, scheduleFloor, templateForCase } from '../../lib/retained-opening.js'

export function openSetupTasks(data: AppData, setup: ChecklistTemplate) {
  return data.checklists.filter(c => c.templateId === setup.id && c.clientId === setup.clientId &&
    !c.deletedAt && !c.skippedAt && !c.pushedToChecklistId && !isChecklistComplete(c))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id))
}

/** The next opening, even when its activation is years outside the Board's display horizon. */
export function nextSetupOpening(data: AppData, setup: ChecklistTemplate, today: string): RetainedOpening | null {
  if (setup.isStandard || inactiveClientIds(data.clients).has(setup.clientId)) return null
  const lists = [data.checklists, data.recycledChecklists]
  const preserved = retainedOpening(setup)
  if (preserved && !openingExists(preserved, lists)) return preserved
  const normalized = ensureTemplateStages(setup)
  const first = normalized.stages[0]
  if (!setup.active || !first?.items.length) return null
  const { retainedOpening: _kept, ...source } = normalized
  void _kept
  const keys = buildChecklistInstanceKeys(...lists)
  const floor = templateStartFloor(setup)
  if (setup.frequency === 'specific-months') {
    const months = [...new Set(setup.scheduledMonths ?? [])].filter(m => m >= 1 && m <= 12).sort((a,b) => a-b)
    if (!months.length) return null
    const year = Math.max(Number(today.slice(0, 4)), Number(floor?.slice(0, 4) ?? 0))
    const firstYear = setup.repeatAnnually === false ? setup.scheduleYear ?? 0 : year
    if (firstYear < year) return null
    // Every unavailable year beyond the floor must be represented by a real or recycled row.
    const lastYear = setup.repeatAnnually === false ? firstYear : Math.max(year, Number(preserved?.cycleDate.slice(0,4) ?? 0)) + keys.monthKeys.size + 1
    for (let y = firstYear; y <= lastYear; y++) {
      for (const m of months) {
        const date = resolveSpecificMonthsStageDueDate(setup, first, y, m)
        const opensOn = date.slice(0, 7) + '-01'
        if (opensOn.slice(0, 7) < today.slice(0, 7) || (floor && date.slice(0,7) < floor.slice(0,7)) || !afterRetainedOpening(setup,date)) continue
        if (!keys.monthKeys.has(checklistMonthKey(setup.id,date)!)) return { source, dueDate: date, cycleDate: date, opensOn }
      }
    }
    return null
  }
  if (!setup.nextDueDate) return null
  let cycle = flooredCycleStart(setup.nextDueDate, setup.frequency, floor, advanceChecklistFrequency)
  const reviewedFloor = scheduleFloor(setup)
  if (reviewedFloor) cycle = firstCycleOnOrAfter(cycle,setup.frequency,reviewedFloor,advanceChecklistFrequency)
  if (preserved) cycle = firstCycleOnOrAfter(cycle, setup.frequency, addDays(preserved.resumeAfter && preserved.resumeAfter > preserved.cycleDate ? preserved.resumeAfter : preserved.cycleDate, 1), advanceChecklistFrequency)
  for (let n = 0; n <= keys.instanceKeys.size + 1; n++) {
    const dueDate = resolveStageDueDate(first, cycle)
    const dueTaken = keys.instanceKeys.has(checklistInstanceKey(setup.id,dueDate,0)!)
    if (!dueTaken && !keys.instanceKeys.has(checklistInstanceKey(setup.id,cycle,0)!)) {
      return { source, cycleDate: cycle, dueDate, opensOn: addDays(cycle, -Math.min(120, Math.max(0, Math.floor(setup.leadDays || 0)))) }
    }
    if (dueTaken && first.dueDate) break
    const next = advanceChecklistFrequency(cycle, setup.frequency)
    if (next <= cycle) break
    cycle = next
  }
  return null
}

export type SetupEdit = { original: ChecklistTemplate; proposed: ChecklistTemplate; ownerId: string }
function reviewedStart(data: AppData, setup: ChecklistTemplate, today: string) {
  const original = data.checklistTemplates.find(t => t.id === setup.id)
  const due = setup.nextDueDate
  if (original?.active && setup.active && setup.frequency !== 'specific-months' && due && original.nextDueDate !== due &&
      due < today && advanceChecklistFrequency(due,setup.frequency) > today) return due
  return today
}

export function revisedOpening(data: AppData, setup: ChecklistTemplate, today: string) {
  const start = reviewedStart(data,setup,today)
  const held = retainedOpening(setup)
  const consumed = held && openingExists(held,[data.checklists,data.recycledChecklists]) ? held : null
  return nextSetupOpening(data,{ ...setup, retainedOpening: consumed ? { ...consumed,startOn:start } : {mode:'boundary',startOn:start} }, today)
}

export function reviewSignature(data: AppData, edit: SetupEdit, today: string): string {
  const live = data.checklistTemplates.find(t => t.id === edit.original.id)
  const rows = openSetupTasks(data, edit.original)
  const openIds = new Set(rows.map(row => row.id))
  return JSON.stringify([live, rows, nextSetupOpening(data,edit.original,today), revisedOpening(data, edit.proposed,today), data.timeEntries.filter(e => openIds.has(e.taskId ?? '')).map(e => [e.id,e.taskId,e.minutes])])
}
export const setupSignature = (setup: ChecklistTemplate | undefined) => JSON.stringify(setup)

type RecipeNode = { id: string; label?: string; title?: string; dueDate?: string; dueDayOfMonth?: number; assigneeId?: string; subItems?: RecipeNode[] }
type WorkNode = { id: string; label?: string; title?: string; dueDate?: string; done: boolean; assigneeId?: string; subItems?: WorkNode[] }
const nameOf = (node: RecipeNode | WorkNode) => node.label ?? node.title

function mergeNodes(oldNodes: RecipeNode[], newNodes: RecipeNode[], originals: WorkNode[], year: number, month: number, depth = 0): WorkNode[] {
  const textField = depth === 0 ? 'label' : 'title'
  const output = originals.map(node => {
    if (node.done || stepCarriesWork(node)) return node
    const name = nameOf(node)
    const matches = oldNodes.filter(candidate => nameOf(candidate) === name)
    if (matches.length !== 1 || originals.filter(candidate => nameOf(candidate) === name).length !== 1) return node
    const previous = matches[0]
    const edited = newNodes.find(candidate => candidate.id === previous.id)
    if (!edited) return node // Preserve existing task IDs, including notes referencing a removed setup item.
    const next = { ...node, [textField]: nameOf(edited) }
    if (previous.assigneeId !== edited.assigneeId && node.assigneeId === previous.assigneeId) next.assigneeId = edited.assigneeId
    const priorDue = resolveNodeDueDate(previous, year, month)
    if (node.dueDate === priorDue) next.dueDate = resolveNodeDueDate(edited, year, month)
    if (depth < 2 && (edited.subItems?.length || previous.subItems?.length)) {
      next.subItems = mergeNodes(previous.subItems ?? [], edited.subItems ?? [], node.subItems ?? [], year, month, depth + 1)
    }
    return next
  })
  for (const item of newNodes) {
    if (oldNodes.some(previous => previous.id === item.id) || originals.some(node => nameOf(node) === nameOf(item))) continue
    const added: WorkNode = { id: makeId(depth === 0 ? 'item' : depth === 1 ? 'subitem' : 'subsubitem'),
      [textField]: nameOf(item), dueDate: resolveNodeDueDate(item, year, month), done: false }
    if (item.assigneeId) added.assigneeId = item.assigneeId
    if (item.subItems?.length && depth < 2) added.subItems = mergeNodes([], item.subItems, [], year, month, depth + 1)
    output.push(added as typeof output[number])
  }
  return output
}

function applyToOpenTask(task: Checklist, original: ChecklistTemplate, proposed: ChecklistTemplate): Checklist {
  const oldStages = original.stages ?? []
  const previous = task.stageId ? oldStages.find(stage => stage.id === task.stageId) : oldStages[task.stageIndex ?? 0]
  const revised = previous && proposed.stages.find(stage => stage.id === previous.id)
  const result = { ...task }
  if (task.title === original.title) result.title = proposed.title
  if (!previous || !revised) return result
  const oldAssignee = previous.assigneeId || original.assigneeId
  if (task.assigneeId === oldAssignee) result.assigneeId = revised.assigneeId || proposed.assigneeId
  if ((task.categoryId ?? null) === (previous.categoryId || original.categoryId || null)) result.categoryId = revised.categoryId || proposed.categoryId || null
  const [year, month] = task.dueDate.split('-').map(Number)
  result.items = mergeNodes(previous.items, revised.items, task.items, year, month) as Checklist['items']
  return result
}

/** Switching off moves only the owner's explicitly selected active records. Their IDs, time links and items survive. */
export function saveSetupEdit(data: AppData, edit: SetupEdit, opening: RetainedOpening | null, selectedIds: string[], at: string): AppData {
  const {original, proposed} = edit
  const eligible = new Set(openSetupTasks(data, original).map(c => c.id))
  const selected = new Set(selectedIds.filter(id => eligible.has(id)))
  const recycle = new Set(!proposed.active ? selected : [])
  const moved: Checklist[] = []
  const checklists = data.checklists.filter(c => {
    if (!recycle.has(c.id)) return true
    moved.push({ ...c, deletedAt: at })
    return false
  }).map(task => selected.has(task.id) ? applyToOpenTask(task,original,proposed) : task)
  const held = retainedOpening(original)
  const rows = [data.checklists,data.recycledChecklists]
  const consumed = held && openingExists(held,rows) ? held : null
  const today = firmToday(new Date(at))
  const startOn = reviewedStart(data,proposed,today)
  const caseRecipes = new Map((original.retainedOpening?.priorCases ?? []).map(c => [c.caseId,c.source]))
  if (consumed && consumed.source.stages.length > 1) caseRecipes.set(retainedCaseId(consumed),consumed.source)
  for (const active of openSetupTasks(data,original)) {
    const caseId = active.caseId || active.id
    if ((active.stageCount ?? 1) <= 1) continue
    // Existing cases keep their original stage sequence even when updated details
    // are requested for a materialized step. Its successor must never be skipped.
    const {retainedOpening: _state,...source} = templateForCase(original,caseId,active.clientId)
    void _state
    caseRecipes.set(caseId,source)
  }
  const priorCases = [...caseRecipes].filter(([caseId]) => rows.some(list => list?.some(row => (row.caseId || row.id) === caseId))).map(([caseId,source]) => ({caseId,source}))
  const reserved = original.clientId === proposed.clientId ? opening ?? consumed : null
  const updatedNext = opening ? revisedOpening(data,proposed,today) : null
  const revision = makeId('review')
  const reservation: ChecklistTemplate['retainedOpening'] = reserved
    ? { ...reserved, revision, startOn, resumeAfter: opening && updatedNext && updatedNext.cycleDate > opening.cycleDate ? updatedNext.cycleDate : reserved.resumeAfter ?? reserved.cycleDate, priorCases }
    : { mode:'boundary',revision,startOn,priorCases }
  return { ...data, checklists, recycledChecklists: [...(data.recycledChecklists ?? []), ...moved],
    checklistTemplates: data.checklistTemplates.map(t => t.id === original.id ? { ...proposed, retainedOpening: reservation } : t),
  }
}
