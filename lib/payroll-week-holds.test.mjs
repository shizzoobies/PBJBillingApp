import { describe, expect, it } from 'vitest'
import { entrySignature } from './payroll-week-approvals.js'
import { approveWeekHolds, holdsSentence, markPartnersOf } from './payroll-week-holds.js'

/**
 * WHAT HOLDS "Approve week" (payroll approvals ship 3, featreq-2f5e9874): one rule,
 * run by the page (to grey the button) and by the server (to refuse). Times are
 * built in local time and never sliced to a UTC date; the week is fixed.
 */

const at = (hour, minute, second = 7, day = 10) => new Date(2026, 10, day, hour, minute, second).toISOString()
const timer = (over = {}) => {
  const startAt = over.startAt ?? at(9, 0)
  const endAt = over.endAt ?? at(10, 0)
  return {
    id: 'e1',
    employeeId: 'emp-1',
    clientId: 'c1',
    isAdministrative: false,
    date: '2026-11-10',
    minutes: 60,
    billable: true,
    description: 'Bank feed',
    entryMethod: 'timer',
    approvalStatus: 'approved',
    startAt,
    endAt,
    sessions: [{ startAt, endAt }],
    ...over,
  }
}
const manual = (over = {}) => timer({ id: 'm1', entryMethod: 'manual', approvalStatus: 'pending', ...over })
const ok = (entry, flags, over = {}) => ({
  kind: 'ok',
  by: 'emp-patrice',
  byName: 'Brittany',
  at: '2026-11-16T15:00:00.000Z',
  note: '',
  signature: entrySignature(entry),
  flags,
  ...over,
})
const holdsOf = (args) => approveWeekHolds({ personName: 'Lisa Reyes', ...args })

describe('what holds a week', () => {
  it('an empty week and an ordinary timer week hold nothing', () => {
    expect(holdsOf({ entries: [] })).toMatchObject({ holds: [], held: false, otherMarks: 0 })
    expect(holdsOf({ entries: [timer()] })).toMatchObject({ holds: [], held: false })
  })

  it('a manual entry holds the week until it is OK\'d, and an OK stops counting when the entry changes', () => {
    const entry = manual()
    const held = holdsOf({ entries: [entry] })
    expect(held.held).toBe(true)
    expect(held.holds).toEqual([
      { kind: 'manual', count: 1, entryIds: ['m1'], sentence: '1 manual entry to OK' },
    ])
    expect(holdsOf({ entries: [entry], marks: { m1: ok(entry, ['manual']) } }).held).toBe(false)
    // Edited since the tick (the hours changed): held again.
    const edited = manual({ minutes: 90, endAt: at(10, 30) })
    expect(holdsOf({ entries: [edited], marks: { m1: ok(entry, ['manual']) } }).holds.map((hold) => hold.kind)).toEqual(['manual'])
  })

  it('an entry sent back to fix and not changed holds it, in words naming the person', () => {
    const sent = timer({ id: 'r1', approvalStatus: 'rejected', approvalNote: 'Which client?' })
    const result = holdsOf({ entries: [sent, timer({ id: 'r2', startAt: at(11, 0), endAt: at(12, 0) })] })
    expect(result.holds).toEqual([
      {
        kind: 'waiting',
        count: 1,
        entryIds: ['r1'],
        sentence: '1 entry you sent back is still waiting on Lisa to fix it (or remove it with Deny and remove)',
        person: 'Lisa',
      },
    ])
    // Nothing to OK here, so the closing instruction about Actions is not said.
    expect(holdsSentence(result.holds)).toBe(
      'To approve this week:\n- 1 entry you sent back is still waiting on Lisa to fix it (or remove it with Deny and remove).',
    )
  })

  it('a sent-back entry the person changed holds it until she looks again (Changed, look again)', () => {
    const before = timer({ id: 'c1', approvalStatus: 'rejected' })
    const changed = timer({ id: 'c1', approvalStatus: 'pending', minutes: 45, endAt: at(9, 45) })
    const mark = {
      kind: 'sent_back',
      by: 'emp-patrice',
      byName: 'Brittany',
      at: '2026-11-16T15:00:00.000Z',
      note: 'Too long',
      signature: entrySignature(before),
      flags: [],
    }
    const result = holdsOf({ entries: [changed], marks: { c1: mark } })
    expect(result.holds.map((hold) => hold.kind)).toEqual(['changed'])
    expect(result.holds[0].sentence).toBe('1 entry Lisa changed after you sent it back: look at it again and OK it')
    // Once the week is approved it is "approved" and nothing is held.
    expect(holdsOf({ entries: [{ ...changed, approvalStatus: 'approved' }], marks: { c1: mark } }).held).toBe(false)
  })

  it('an overlap holds both entries until each is OK\'d (and a new partner needs a look again)', () => {
    const a = timer({ id: 'a', startAt: at(9, 0), endAt: at(10, 0) })
    const b = timer({ id: 'b', startAt: at(9, 30, 11), endAt: at(10, 30, 11), minutes: 60 })
    const held = holdsOf({ entries: [a, b] })
    expect(held.holds).toEqual([
      { kind: 'overlap', count: 2, entryIds: ['a', 'b'], sentence: '2 overlapping entries to OK' },
    ])
    const partners = markPartnersOf([a, b])
    const marks = {
      a: ok(a, ['overlap'], { partners: partners('a') }),
      b: ok(b, ['overlap'], { partners: partners('b') }),
    }
    expect(holdsOf({ entries: [a, b], marks }).held).toBe(false)
    // A third entry that now overlaps `a` is a partner the tick never named.
    const c = timer({ id: 'c', startAt: at(9, 45, 3), endAt: at(10, 15, 3), minutes: 30 })
    expect(holdsOf({ entries: [a, b, c], marks }).holds.map((hold) => hold.kind)).toEqual(['overlap'])
  })

  it('a possible duplicate holds until it is OK\'d', () => {
    const a = timer({ id: 'a', startAt: at(9, 0, 5), endAt: at(10, 0, 5) })
    const b = timer({ id: 'b', startAt: at(9, 0, 5), endAt: at(10, 0, 5) })
    const result = holdsOf({ entries: [a, b] })
    expect(result.holds.map((hold) => hold.kind)).toEqual(['possible_duplicate'])
    // Flagged on BOTH entries, but it is one pair.
    expect(result.holds[0].count).toBe(1)
    expect(result.holds[0].sentence).toBe('1 pair of possible duplicates: OK both entries, or use Deny and remove on the repeat')
    expect(holdsSentence(result.holds)).toBe(
      'To approve this week:\n- 1 pair of possible duplicates: OK both entries, or use Deny and remove on the repeat.\nTo OK an entry, open Actions on it and choose OK, looked at. Tick Show only flagged to list just these.',
    )
    // Introduced as "Also, before then:" when the week has not ended either.
    expect(holdsSentence(result.holds, { also: true }).split('\n')[0]).toBe('Also, before then:')
  })

  it('Long entry, Long day, typed hours and block parts stay visible but never hold; the confirm counts them', () => {
    const long = timer({ id: 'l1', minutes: 200, startAt: at(8, 0), endAt: at(11, 20) })
    const typed = timer({ id: 't1', minutes: 30, startAt: at(13, 0), endAt: at(14, 0), description: 'Typed in' })
    const result = holdsOf({ entries: [long, typed] })
    expect(result.held).toBe(false)
    // Long entry (l1), typed hours (t1): two marks; the day is 3.83h, not a long day.
    expect(result.otherMarks).toBe(2)
    expect(result.otherMarkWords).toBe('Still flagged on screen, but these do not stop approval: 1 long entry, 1 entry with hours typed, not timed.')
    // A long DAY counts once for the day.
    const day = [
      timer({ id: 'd1', minutes: 180, startAt: at(8, 0), endAt: at(11, 0) }),
      timer({ id: 'd2', minutes: 180, startAt: at(12, 0), endAt: at(15, 0) }),
      timer({ id: 'd3', minutes: 150, startAt: at(15, 30), endAt: at(18, 0) }),
    ]
    const long8 = holdsOf({ entries: day })
    expect(long8.held).toBe(false)
    expect(long8.otherMarks).toBe(1)
    expect(long8.otherMarkWords).toBe('Still flagged on screen, but these do not stop approval: 1 long day.')
  })

  it('edited clock times and waiting for approval are plain notes: never a hold, never counted', () => {
    const edited = timer({ id: 'x1', startAt: at(9, 0, 0), endAt: at(10, 0, 0), approvalStatus: 'pending' })
    expect(holdsOf({ entries: [edited] })).toMatchObject({ held: false, otherMarks: 0 })
  })

  it('a block whose other parts sit in another week is still read as a block (blockEntries)', () => {
    const shared = { groupId: 'g1', groupAllocation: 'even', startAt: at(9, 0), endAt: at(9, 40), minutes: 20 }
    const mine = timer({ id: 'p1', clientId: 'c1', ...shared })
    const other = timer({ id: 'p2', clientId: 'c2', date: '2026-11-17', ...shared })
    // Parts total 40m, the clock 40m: nothing differs, nothing to say.
    expect(holdsOf({ entries: [mine], blockEntries: [mine, other] })).toMatchObject({ held: false, otherMarks: 0 })
    // Parts that do not add up to the clock are a non-holding mark, and only when the other part is known.
    const short = { ...mine, minutes: 10 }
    expect(holdsOf({ entries: [short], blockEntries: [short, other] }).otherMarks).toBe(1)
  })
})
