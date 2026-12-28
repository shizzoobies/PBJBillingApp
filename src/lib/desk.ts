export type DeskView = 'review'
export type Decision = {
  view: DeskView; subject: string; topic: string; status: string; previous: string
  label?: string; date?: string; note?: string; debit?: string; credit?: string; amount?: number; balance?: number
}
export type HistoryItem = Decision & { id: string; at: string; actor: string }
type Named = { id: string; name: string }
type Shared = { today: string; month: string; events: HistoryItem[] }
export type Review = Shared & {
  view: 'review'; team: Named[]; clients: Named[]
  work: { id: string; checklist: string; client: string; staff: string; title: string; step: string; due: string; done: string | null; complete: boolean; waiting: boolean }[]
  time: { client: string; staff: string; date: string; minutes: number }[]
}
export type Desk = Review
