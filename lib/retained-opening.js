import { buildChecklistInstanceKeys, checklistInstanceKey, checklistMonthKey } from './checklist-identity.js'

// A retained opening is one specific first task, never a second repeating setup.
// Both materializers and the upcoming projection use the same reservation.
export function retainedOpening(template) {
  const opening = template.retainedOpening
  if (!opening || template.isStandard || opening.mode === 'boundary' || opening.source?.id !== template.id || opening.source.clientId !== template.clientId ||
      !opening.source.stages?.[0]?.items?.length ||
      ![opening.opensOn, opening.dueDate, opening.cycleDate].every(day => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day))) return null
  return opening
}

export const retainedCaseId = opening => `case-kept-${opening.source.id}-${opening.dueDate}`

export function openingExists(opening, lists) {
  if (lists.some(rows => rows?.some(row => row?.caseId === retainedCaseId(opening) && row.templateId === opening.source.id && row.clientId === opening.source.clientId))) return true
  const keys = buildChecklistInstanceKeys(...lists)
  return opening.source.frequency === 'specific-months'
    ? keys.monthKeys.has(checklistMonthKey(opening.source.id, opening.dueDate))
    : keys.instanceKeys.has(checklistInstanceKey(opening.source.id, opening.dueDate, 0))
}

export function scheduleFloor(template) {
  const date = template.retainedOpening?.startOn
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : ''
}

export function templateForCase(template, caseId, clientId) {
  const state = template.retainedOpening
  const prior = Array.isArray(state?.priorCases) && state.priorCases.find(c => c.caseId === caseId && c.source?.id === template.id && c.source?.clientId === clientId && Array.isArray(c.source.stages))
  if (prior) return prior.source
  const held = retainedOpening(template)
  return held && retainedCaseId(held) === caseId && held.source.clientId === clientId ? held.source : template
}

export function afterRetainedOpening(template, cycleDate) {
  const start = scheduleFloor(template)
  if (start && (template.frequency === 'specific-months' ? cycleDate.slice(0,7) < start.slice(0,7) : cycleDate < start)) return false
  const kept = retainedOpening(template)
  if (!kept) return true
  const cutoff = kept.resumeAfter > kept.cycleDate ? kept.resumeAfter : kept.cycleDate
  return template.frequency === 'specific-months'
    ? cycleDate.slice(0, 7) > cutoff.slice(0, 7)
    : cycleDate > cutoff
}
