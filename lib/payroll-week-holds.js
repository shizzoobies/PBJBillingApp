/**
 * WHAT HOLDS "Approve week" (payroll approvals ship 3, featreq-2f5e9874; plan
 * docs/plans/payroll-week-approval-2026-11.md sections 3 and 10): ONE pure rule
 * that the Payroll review page and the server both call, like lib/time-entry.js.
 * The page greys the button and lists the holds in words; the server recomputes
 * them inside the approving transaction and refuses (409) when any is left.
 *
 * A week is held while:
 *  - an entry was SENT BACK to fix and the person has not changed it yet
 *    ("1 entry waiting on Lisa"; her answer 1: "no");
 *  - an entry was sent back, the person changed it, and she has not looked again
 *    ("Changed, look again");
 *  - a MANUAL entry has no current OK;
 *  - an entry that OVERLAPS another, or may be a DUPLICATE, has no current OK
 *    (an OK stops counting when the entry changes, or a new partner turns up).
 *
 * NOT holds (they stay visible on screen, and the confirm counts them): Long
 * entry, Long day, Hours typed not timed, Block parts differ from clock. A week
 * nobody submitted can be approved, and so can a week with no time at all.
 * `clock_edited` and `not_approved` are plain notes, never counted.
 *
 * Plain JS with a sibling .d.ts. No Node imports.
 */

import { buildSplitBlocks, clockMismatchNote, clockMismatchShortNote, clockSpansOf, howLogged } from './payroll-clock.js'
import { applyEntryMarks } from './payroll-week-approvals.js'
import { displayHours, duplicateFullSliceIds, sumDisplayHours } from './payroll-cost.js'
import { dayFlags, entryFlags, findLoggedTwice, findOverlaps } from './payroll-week-checks.js'

const firstNameOf = (name) => (typeof name === 'string' && name.trim() ? name.trim().split(/\s+/)[0] : '')

/** The flag kinds that hold a week until an OK (or a fix) covers them. */
export const HOLDING_FLAG_KINDS = ['manual', 'overlap', 'possible_duplicate', 'changed']

/** The look-tier kinds that stay visible but never hold. */
export const NON_HOLDING_LOOK_KINDS = ['typed_hours', 'block_parts', 'long_entry', 'long_day']

/**
 * WHICH other entries an overlap or a possible duplicate names right now, read
 * the way `entryFlags` reads them (a pair called a duplicate is not also an
 * overlap), so an OK covers those partners and no others.
 *
 * @param {Array<object>} pool - the entries overlaps are looked for among.
 * @returns {(entryId: string) => { overlap?: string[], possible_duplicate?: string[] }}
 */
export function markPartnersOf(pool) {
  const overlapHits = findOverlaps(pool)
  const twiceHits = findLoggedTwice(pool)
  return (entryId) => {
    const doubled = [...new Set((twiceHits.get(entryId) ?? []).map((hit) => hit.otherId))]
    const overlap = [
      ...new Set((overlapHits.get(entryId) ?? []).map((hit) => hit.otherId).filter((id) => !doubled.includes(id))),
    ]
    return {
      ...(overlap.length > 0 ? { overlap: overlap.sort() } : {}),
      ...(doubled.length > 0 ? { possible_duplicate: doubled.sort() } : {}),
    }
  }
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

/**
 * What holds one person's week, in words.
 *
 * @param {object} args
 * @param {Array<object>} args.entries - the person's entries dated in the week.
 * @param {Array<object>} [args.neighbors] - the same person's entries the day
 *   before and the day after (an overlap across midnight), never listed as rows.
 * @param {Array<object>} [args.blockEntries] - every entry that shares a group id
 *   with an entry of the week (a split block's other parts may sit in another
 *   week): split blocks are read off EVERY part. The page passes all its entries.
 * @param {Record<string, object>} [args.marks] - the week row's `entryMarks`.
 * @param {string} [args.personName] - for "waiting on Lisa".
 * @param {(id: string) => string} [args.clientName]
 * @param {(id: string) => string} [args.personNameOf]
 * @returns {{ holds: Array<{ kind: string, count: number, entryIds: string[], sentence: string }>,
 *   held: boolean, otherMarks: number, otherMarkWords: string }}
 */
export function approveWeekHolds({
  entries = [],
  neighbors = [],
  blockEntries = [],
  marks = {},
  personName = '',
  clientName,
  personNameOf,
} = {}) {
  const everyEntry = []
  const seen = new Set()
  for (const entry of [...entries, ...neighbors, ...blockEntries]) {
    if (!entry || seen.has(entry.id)) continue
    seen.add(entry.id)
    everyEntry.push(entry)
  }
  const splitBlocks = buildSplitBlocks(everyEntry)
  const pool = [...entries, ...neighbors]
  const partnersOf = markPartnersOf(pool)
  const flags = entryFlags(entries, {
    factsOf: (entry) => {
      const clock = clockSpansOf(entry)
      return {
        logged: howLogged(entry, clock),
        mismatchNote: clockMismatchNote(entry, splitBlocks, clock),
        typedHours: clockMismatchShortNote(entry, splitBlocks, clock) !== '',
      }
    },
    others: pool,
  })

  const byKind = new Map()
  let otherMarks = 0
  const otherByKind = new Map()
  const countOther = (kind) => {
    otherMarks += 1
    otherByKind.set(kind, (otherByKind.get(kind) ?? 0) + 1)
  }
  const add = (kind, entryId) => byKind.set(kind, [...(byKind.get(kind) ?? []), entryId])
  const waiting = entries.filter((entry) => entry.approvalStatus === 'rejected').map((entry) => entry.id)
  for (const id of waiting) add('waiting', id)

  for (const entry of entries) {
    if (entry.approvalStatus === 'rejected') continue
    const applied = applyEntryMarks(flags.get(entry.id) ?? [], {
      entry,
      mark: marks?.[entry.id] ?? null,
      personName,
      partners: partnersOf(entry.id),
      clientName,
      personNameOf,
    })
    const looking = applied.flags.filter((flag) => flag.tier === 'look')
    for (const flag of looking) {
      if (HOLDING_FLAG_KINDS.includes(flag.kind)) add(flag.kind, entry.id)
      else if (NON_HOLDING_LOOK_KINDS.includes(flag.kind)) countOther(flag.kind)
    }
  }

  // A long day is a day, not an entry: one mark per day over the line, counted like the rest.
  const repeats = duplicateFullSliceIds(entries)
  const byDay = new Map()
  for (const entry of entries) {
    if (repeats.has(entry.id)) continue
    byDay.set(entry.date, [...(byDay.get(entry.date) ?? []), displayHours(Number(entry.minutes) || 0)])
  }
  for (const hours of byDay.values()) {
    if (dayFlags(sumDisplayHours(hours)).length > 0) countOther('long_day')
  }

  const first = firstNameOf(personName) || 'the person'
  // A possible duplicate is flagged on BOTH entries: count PAIRS, not entries.
  const pairCount = () => {
    const partners = markPartnersOf(pool)
    const held = new Set(byKind.get('possible_duplicate') ?? [])
    const pairs = new Set()
    for (const id of held) {
      for (const other of partners(id).possible_duplicate ?? []) pairs.add([id, other].sort().join('|'))
    }
    return Math.max(pairs.size, held.size > 0 ? 1 : 0)
  }
  const sentences = {
    waiting: (n) =>
      `${plural(n, 'entry you sent back is', 'entries you sent back are')} still waiting on ${first} to fix ${n === 1 ? 'it' : 'them'} (or remove ${n === 1 ? 'it' : 'them'} with Deny and remove)`,
    changed: (n) =>
      `${plural(n, 'entry', 'entries')} ${first} changed after you sent ${n === 1 ? 'it' : 'them'} back: look at ${n === 1 ? 'it' : 'them'} again and OK ${n === 1 ? 'it' : 'them'}`,
    manual: (n) => `${plural(n, 'manual entry', 'manual entries')} to OK`,
    overlap: (n) => `${plural(n, 'overlapping entry', 'overlapping entries')} to OK`,
    possible_duplicate: (n) => `${plural(n, 'pair', 'pairs')} of possible duplicates: OK both entries, or use Deny and remove on the repeat`,
  }
  const order = ['waiting', 'changed', 'manual', 'overlap', 'possible_duplicate']
  const holds = order
    .filter((kind) => byKind.has(kind))
    .map((kind) => {
      const entryIds = byKind.get(kind)
      const count = kind === 'possible_duplicate' ? pairCount() : entryIds.length
      return { kind, count, entryIds, sentence: sentences[kind](count), ...(kind === 'waiting' ? { person: first } : {}) }
    })
  const otherLabels = {
    long_entry: ['long entry', 'long entries'],
    long_day: ['long day', 'long days'],
    typed_hours: ['entry with hours typed, not timed', 'entries with hours typed, not timed'],
    block_parts: ['block whose parts differ from the clock', 'blocks whose parts differ from the clock'],
  }
  const otherList = ['long_entry', 'long_day', 'typed_hours', 'block_parts']
    .filter((kind) => otherByKind.has(kind))
    .map((kind) => `${otherByKind.get(kind)} ${otherByKind.get(kind) === 1 ? otherLabels[kind][0] : otherLabels[kind][1]}`)
  return {
    holds,
    held: holds.length > 0,
    otherMarks,
    otherMarkWords: otherList.length > 0 ? `Still flagged on screen, but these do not stop approval: ${otherList.join(', ')}.` : '',
  }
}

/**
 * What to do before the week can be approved, in words: one line per cause, then
 * one footer (only when something can be OK'd). The page shows it beside the grey
 * button and the server refuses with the same words. `also`: the week has not
 * ended either, so the list is introduced as "Also, before then:".
 */
export function holdsSentence(holds, { also = false } = {}) {
  const list = Array.isArray(holds) ? holds : []
  if (list.length === 0) return ''
  const waiting = list.find((hold) => hold.kind === 'waiting')
  const needsOk = list.some((hold) => hold.kind !== 'waiting')
  const lines = [also ? 'Also, before then:' : 'To approve this week:', ...list.map((hold) => `- ${hold.sentence}.`)]
  if (needsOk) {
    lines.push(
      `To OK an entry${waiting?.person ? ` (not the entry waiting on ${waiting.person})` : ''}, open Actions on it and choose OK, looked at. Tick Show only flagged to list just these.`,
    )
  }
  return lines.join('\n')
}
