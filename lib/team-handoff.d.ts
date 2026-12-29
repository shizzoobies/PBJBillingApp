import type { AppData, ChecklistTemplate } from '../src/lib/types'

export type WorkTransfer = { key: string; to: string }
export type HandoffPlan = { revision: string; transfers: WorkTransfer[] }
export type HandoffPreview = {
  revision: string
  people: { id: string; name: string }[]
  rows: {
    key: string
    clientId: string
    client: string
    title: string
    detail: string
    steps: string[]
    allowed: string[]
    recurring: boolean
  }[]
}
type Task = AppData['checklists'][number]
export function openForHandoff(task: Task): boolean
export function handOffTask(task: Task, leaving: string, recipient: string): Task
export function handOffSetup(template: ChecklistTemplate, leaving: string, recipient: string): ChecklistTemplate
