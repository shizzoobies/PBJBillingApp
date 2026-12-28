// @vitest-environment node
import { expect, test } from 'vitest'
import { analyzeLedger, sampleLedger } from '../lib/ledgerReview'

const month = '2027-01'
const sample = sampleLedger(month)
test('five evidence checks across year end and deterministic topics when reordered', async()=>{
  const result = await analyzeLedger(sample,month)
  expect(result.findings).toHaveLength(5)
  expect(result.findings.find(f=>f.title==='Different account')?.entry).toEqual({ debit:'Printing',credit:'Supplies',amount:61000 })
  const [header,...rows] = sample.split('\n')
  const again = await analyzeLedger([header,...rows.reverse()].join('\r\n'),month)
  expect(result.findings.map(f=>f.topic).sort()).toEqual(again.findings.map(f=>f.topic).sort())
  expect(result.findings.every(f=>/^2027-01:[a-f0-9]{64}$/.test(f.topic))).toBe(true)
})
test('quoted fields parse, incomplete, invalid and ambiguous input fail closed',async()=>{
  expect((await analyzeLedger(sample.replaceAll('Example Print','"Print, ""Inc"""'),month)).findings).toHaveLength(5)
  for (const bad of ['wrong header',sample.replace('01-02','02-30'),sample.replace('610','61.234'),sample+'\n"',sample+'\n2027-01-01,,Checking,100,A,balance'])
    await expect(analyzeLedger(bad,month)).rejects.toThrow()
  await expect(analyzeLedger(sample,'2026-01')).rejects.toThrow(/No records/)
})
