import type { FeatureRequest } from './types'

export const views = ['today', 'profitability', 'scope', 'pricing', 'payroll', 'review', 'receivables'] as const
export type View = typeof views[number]
export function showMePath(item: Pick<FeatureRequest, 'status' | 'devNotes'>) {
  if (item.status !== 'shipped') return null
  return item.devNotes?.match(/^Show me (\/proposals|\/settings#proposals|\/practice-manager\?view=(?:today|profitability|scope|pricing|payroll|review(?:&check=(?:reconcile|questions|close))?|receivables))\r?$/m)?.[1] ?? null
}

type Month = { month: string; hours: number; estimate: number | null; revenue: number; cost: number; incomplete: boolean }
export type Account = {
  id: string; name: string; history: (Month | null)[]; observed: number; hours: number; revenue: number
  cost: number; incomplete: boolean; rate: number | null; margin: number | null
  above: number; grew: boolean; review: boolean; hold: string
  scope: { prior: number | null; current: number | null; added: string[] } | null
  proposal: { fee: number; proposed: number; delta: number; hours: number; estimate: number; rate: number } | null
}
type Week = { start: string; status: string; hours: number; flags: string[]; href: string }
type Person = { name: string; id: string; state: 'not_ready' | 'paid' | 'ready' | 'no_time'; hours: number; weeks: Week[] }
export type Practice = {
  today: string; months: string[]; clients: Account[]
  payroll: { start: string; end: string; people: Person[] }
  tasks: { title: string; client?: string; due: string; id: string }[]
  overdue: { name: string; period?: string; number: string; due: string; id: string }[]
  reviews: { name: string; clientId: string; year: number }[]
}
