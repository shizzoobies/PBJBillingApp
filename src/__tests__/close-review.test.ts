import { expect, test } from 'vitest'
import { endDate, parseReview, questions, reconcile, reviewTopic, sample, type Check } from '../lib/closeReview'
import { showMePath } from '../lib/practice'

const month='2026-01'
const load=(check:Check, csv=sample(check,month))=>parseReview(csv,check,month)
test('statement dates include later clearings and exclude exact-day clearings and future posts',()=>{
  const rows=load('reconcile')
  const at=(day:string)=>reconcile(rows,'checking',day,'2025-12-31',30)
  expect(at('2026-01-09')).toMatchObject({posted:4,inflows:68570,outflows:86050})
  expect(at('2026-01-19').items.filter(i=>i.carried)).toHaveLength(3)
  expect(at('2026-01-20').items.filter(i=>i.carried)).toHaveLength(2)
  expect(at('2026-01-20').items[0].old).toBe(true)
  expect(at('2026-01-20').inflows).toBe(125000)
  expect(at('2026-01-20').items.at(-1)?.rows[0].date).toBe('2026-01-10')
  expect(reconcile(rows,'company card','2026-01-31','2025-12-31',24).items[0].old).toBe(false)
  expect(endDate('2024-02')).toBe('2024-02-29')
})

test('findings follow the same evidence across reordered files and distinguish cutoffs',async()=>{
  const rows=load('reconcile')
  const id=(date:string)=>reviewTopic(month,reconcile(rows,'checking',date,'2025-12-31',30).items[0].key)
  const first=await id('2026-01-31')
  expect(first).toMatch(/^2026-01:[a-f0-9]{64}$/)
  rows.reverse()
  expect(await id('2026-01-31')).toBe(first)
  expect(await id('2026-01-29')).not.toBe(first)
})

test('payee grouping requires two consistent prior months and excludes current coding',()=>{
  const list=questions(load('questions'),month)
  expect(list.map(g=>g.suggestion)).toEqual(['','Printing',''])
  expect(list[0].open).toHaveLength(2)
  const same=sample('questions',month).replace('2025-11-12','2025-12-12')
  expect(questions(load('questions',same),month)[1].suggestion).toBe('')
  expect(questions(load('questions',same.replace('2025-12-12','2026-01-12')),month)[1].suggestion).toBe('')
})

test('invalid dates, duplicate keys, incomplete periods and unbalanced instructions are rejected',()=>{
  const bank=sample('reconcile',month)
  expect(()=>load('reconcile',bank.replace('2026-01-20','2025-12-24'))).toThrow()
  expect(()=>load('reconcile',bank.replace('2026-01-20','2026-02-30'))).toThrow()
  expect(()=>load('reconcile',bank.replace('1083','1082'))).toThrow()
  expect(()=>load('questions',bank)).toThrow()
  expect(()=>load('questions','x'.repeat(2_000_001))).toThrow()
})
test('only shipped review links with a known tool are offered',()=>{
  for (const key of ["reconcile","questions"]) {
    const path='/practice-manager?view=review&check='+key
    const devNotes='Instructions\nShow me '+path
    expect(showMePath({status:'shipped',devNotes})).toBe(path)
    expect(showMePath({status:'in_progress',devNotes})).toBeNull()
    expect(showMePath({status:'shipped',devNotes:devNotes+'&return=evil'})).toBeNull()
  }
})
