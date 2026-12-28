export type DeskView = 'review' | 'receivables'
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
export type Bill = Named & {
  number: string; period: string; balance: number; due: string | null; days: number | null
  paid: number; late: number; median: number | null; reason: string; priority: number; block: string
  held: boolean; next: string | null; promise: { date: string; amount: number } | null; missed: boolean
  forecast: number; projected: string | null; lastReminder: string | null
}
export type Receivables = Shared & { view: 'receivables'; rows: Bill[]; clearing: number }
export type Desk = Review | Receivables
