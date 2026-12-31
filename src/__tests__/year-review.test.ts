import { expect, test } from 'vitest'
import { checkKey, closeMonth, example, limitKey, parseReview, reconcile, sample } from '../lib/closeReview'
import { matchMessages, readMessages, sampleMessages } from '../lib/reviewMessages'

const month='2026-12'
const close=(csv:string)=>parseReview(csv,'close',month)
const rows=close(example('close',month))
const limits=new Map([[limitKey('expense','BANK FEES'),2000],[limitKey('expense','Insurance'),100000]])
test('use only prior observations, honor inclusive account thresholds and flag quarterly gaps',()=>{
  const report=closeMonth(rows,month,10000,20,limits)
  const find=(a:string)=>report.comparisons.find(v=>v.account===a)
  expect(find('Bank fees')).toMatchObject({a:2500,b:4500,flagged:true})
  expect(find('Insurance')).toMatchObject({delta:60000,flagged:false})
  expect(find('Advertising')).toMatchObject({a:65000,b:12000,flagged:true})
  expect(find('Advertising')?.series).toHaveLength(12)
  expect(find('Rent')?.b).toBeNull()
  expect(report.items.some(i=>i.why.includes('quarterly'))).toBe(true)
  const last=closeMonth(rows,month,10000,20,new Map(),'last')
  expect(last.comparisons.find(c=>c.account==='Bank fees')?.flagged).toBe(false)
  expect(last.items.some(i=>i.why.includes('quarterly'))).toBe(false)
  expect(last.comparisons[0].series).toHaveLength(2)
  expect(closeMonth(close(example('close',month)+'\n2026-12-02,North Labs,Testing,120,Q4,expense,'),month,0,0).items.some(i=>i.why.includes('quarterly'))).toBe(false)
})
test('prior gaps are unknown, zero is measured, current never enters the baseline',()=>{
  const csv=['Date,Payee,Account,Amount,Reference,Kind','2026-01-31,,Bank,0,a,balance',
    '2026-03-31,,Bank,400,b,balance','2026-12-31,,Bank,-200,c,balance'].join('\n')
  const result=closeMonth(close(csv),month,0,0)
  expect(result.comparisons[0]).toMatchObject({a:20000,b:-20000,delta:-40000})
  expect(result.missing).toHaveLength(9)
  expect(result.comparisons[0].series[1].value).toBeNull()
  expect(()=>close(csv.replace('2026-03','2027-03'))).toThrow()
  expect(()=>close(csv.replace(',balance',',bank'))).toThrow()
})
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
