import { expect, test } from 'vitest'
import { checkKey, parseReview, reconcile, sample } from '../lib/closeReview'
import { matchMessages, readMessages, sampleMessages } from '../lib/reviewMessages'

const month='2026-12'
test('statement exceptions preserve totals, age and carryover are distinct rules',()=>{
  const csv=['Date,Payee,Account,Amount,Reference,Cleared,Type',
    '2026-12-30,A,Bank,22,1,,deposit','2026-12-29,A,Bank,-6,2,,transfer',
    '2026-12-01,A,Bank,-300,3,,check','2026-11-30,B,Bank,-23,4,,bill payment',
    '2026-12-12,C,Bank,-4,5,,expense','2026-12-01,D,Bank,-4,6,,other'].join('\n')
  const bank=parseReview(csv,'reconcile',month)
  const result=reconcile(bank,'bank','2026-12-31','2026-11-30',30,new Set([checkKey('Bank','a')]))
  const byRef=(ref:string)=>result.items.find(r=>r.rows[0].ref===ref)
  expect(byRef('1')?.reason).toBe('')
  expect(byRef('2')?.reason).toBe('Over one day')
  expect(byRef('3')).toMatchObject({reason:'',exception:true})
  expect(byRef('4')?.reason).toBe('Review with client')
  expect(byRef('5')?.reason).toBe('Over one day')
  expect(byRef('6')?.reason).toBe('At least 30 days')
  expect(result.outflows).toBe(33700)
  expect(()=>parseReview(csv.replace('transfer','wire'),'reconcile',month)).toThrow()
  expect(parseReview('Date,Payee,Account,Amount,Reference,Cleared\n2026-12-01,A,Bank,-4,6,','reconcile',month)).toHaveLength(1)
})
test('messages require a unique purchase, respecting dates, reference and duplicate amounts',()=>{
  const csv=sample('questions',month)
  const purchases=parseReview(csv+'\n2026-12-01,Orchard Supply,Ask My Accountant,246.10,T5,question','questions',month)
  const messages=readMessages(sampleMessages(month),month)
  const result=matchMessages(purchases,messages)
  expect(result.hits.size).toBe(3)
  expect(result.hits.get(purchases.find(p=>p.ref==='T4')!)).toHaveLength(2)
  expect(matchMessages(purchases,['','T7'].map(ref=>({...messages[0],ref}))).unmatched).toBe(2)
  expect(matchMessages(purchases,[{...messages[0],cents:1}]).hits.size).toBe(0)
  expect(()=>readMessages(sampleMessages('2026-11'),month)).toThrow()
  expect(()=>readMessages(sampleMessages(month).replace('246.10','-0.10'),month)).toThrow()
})
