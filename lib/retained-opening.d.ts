import type { Checklist, ChecklistTemplate, RetainedOpening } from '../src/lib/types'
export function retainedOpening(template: ChecklistTemplate): RetainedOpening | null
export function retainedCaseId(opening: RetainedOpening): string
export function openingExists(opening: RetainedOpening, lists: (Checklist[] | undefined)[]): boolean
export function scheduleFloor(template: ChecklistTemplate): string
export function templateForCase(template: ChecklistTemplate, caseId: string, clientId: string): ChecklistTemplate
export function afterRetainedOpening(template: ChecklistTemplate, cycleDate: string): boolean
