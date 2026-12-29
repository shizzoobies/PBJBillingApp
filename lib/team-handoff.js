import { rollUpItemDone } from './checklist-step-done.js'

export function openForHandoff(task) {
  return !task.deletedAt && !task.skippedAt && !task.pushedToChecklistId &&
    (!task.items?.length || !task.items.every(rollUpItemDone))
}

// One destination for all of the departing person's work on a task or setup.
// A step with no explicit assignee continues to inherit its parent's owner.
export function handOffSetup(template, leaving, recipient) {
  const strip = ids => ids.filter(id => id !== leaving)
  function transfer(row) {
    if (!row) return row
    const next = { ...row }
    if (next.assigneeId === leaving) next.assigneeId = recipient
    if (next.viewerIds) next.viewerIds = strip(next.viewerIds)
    if (next.editorIds) next.editorIds = strip(next.editorIds)
    if (next.items) next.items = next.items.map(item =>
      item?.assigneeId === leaving ? { ...item, assigneeId: recipient } : item)
    if (next.stages) next.stages = next.stages.map(transfer)
    if (next.retainedOpening) next.retainedOpening = transfer(next.retainedOpening)
    if (next.source) next.source = transfer(next.source)
    if (next.priorCases) next.priorCases = next.priorCases.map(transfer)
    return next
  }
  return transfer(template)
}

export function handOffTask(task, leaving, recipient) {
  const open = openForHandoff(task)
  return {
    ...task,
    viewerIds: (task.viewerIds ?? []).filter(id => id !== leaving),
    editorIds: (task.editorIds ?? []).filter(id => id !== leaving),
    assigneeId: open && task.assigneeId === leaving ? recipient : task.assigneeId,
    items: task.items?.map(step => open && step.assigneeId === leaving && !rollUpItemDone(step)
      ? { ...step, assigneeId: recipient } : step) ?? [],
  }
}
