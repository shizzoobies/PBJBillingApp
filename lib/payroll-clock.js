/**
 * The pure readers behind what the payroll report says about WHEN an entry's
 * time was worked (featreq-2da633de), moved out of src/lib/payrollClock.ts into
 * lib/ (payroll approvals ship 3, featreq-2f5e9874) so the SERVER can run the
 * same rules the page does: Approve week recomputes what holds a week with
 * `howLogged` and `clockMismatchNote`, and a server cannot load TypeScript.
 *
 * src/lib/payrollClock.ts re-exports everything here, so no importer changes.
 * The rules and the sentences are the ones that file always carried; read its
 * header for the long reasoning (typed hours, shares of a split block, what
 * "Clock times edited" can and cannot say).
 *
 * Plain JS with a sibling .d.ts. No Node imports.
 */

/** Seconds-precise whole-session minutes (the browser's `sessionMinutes`, src/lib/utils.ts). */
function sessionMinutes(session) {
  const startMs = new Date(session.startAt).getTime()
  const endMs = new Date(session.endAt).getTime()
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) return 0
  return Math.round((endMs - startMs) / 1000) / 60
}

/** The `sessions`, or the start/stop pair when there are none (the browser's `effectiveSessions`). */
function effectiveSessions(entry) {
  if (entry.sessions && entry.sessions.length > 0) return entry.sessions
  if (entry.startAt && entry.endAt) return [{ startAt: entry.startAt, endAt: entry.endAt }]
  return []
}

/** "1h 20m", "45m", "2h": the browser's `formatHoursMinutes` (src/lib/utils.ts), seconds-aware under a minute. */
export function formatHoursMinutes(minutes) {
  const totalSeconds = Math.max(0, Math.round(minutes * 60))
  const h = Math.floor(totalSeconds / 3600)
  const m = Math.floor((totalSeconds % 3600) / 60)
  const s = totalSeconds % 60
  if (h === 0 && m === 0) return `${s}s`
  const parts = []
  if (h > 0) parts.push(`${h}h`)
  if (m > 0) parts.push(`${m}m`)
  if (h === 0 && s > 0) parts.push(`${s}s`)
  return parts.join(' ')
}

export function clockSpansOf(entry) {
  const spans = effectiveSessions(entry)
    .filter((span) => {
      const start = new Date(span.startAt).getTime()
      const end = new Date(span.endAt).getTime()
      return !Number.isNaN(start) && !Number.isNaN(end) && end > start
    })
    .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime())
  if (spans.length === 0) return { spans, clockMinutes: 0 }
  const lastStopMs = Math.max(...spans.map((span) => new Date(span.endAt).getTime()))
  return {
    spans,
    firstStart: spans[0].startAt,
    lastStop: new Date(lastStopMs).toISOString(),
    clockMinutes: spans.reduce((sum, span) => sum + sessionMinutes(span), 0),
  }
}

const MODES = new Set(['even', 'custom', 'full'])

export function buildSplitBlocks(entries) {
  const groups = new Map()
  for (const entry of entries) {
    if (!entry.groupId) continue
    groups.set(entry.groupId, [...(groups.get(entry.groupId) ?? []), entry])
  }
  const blocks = new Map()
  for (const [groupId, shares] of groups) {
    const mode = shares[0].groupAllocation
    if (!mode || !MODES.has(mode) || shares.some((share) => share.groupAllocation !== mode)) continue
    const minutes = shares.map((share) => share.minutes)
    blocks.set(groupId, {
      mode,
      shares: shares.length,
      clients: new Set(shares.map((share) => share.clientId).filter(Boolean)).size,
      minutes: minutes.reduce((sum, value) => sum + value, 0),
      uniform: Math.max(...minutes) - Math.min(...minutes) < 1 / 60,
    })
  }
  return blocks
}

/** How far the time on the rows may sit from the clock time before the page says so (stamps and durations round a little). */
export const CLOCK_TOLERANCE_MINUTES = 1

function mismatchKind(entry, blocks, clock) {
  if (clock.spans.length === 0) return { kind: '', block: undefined }
  const block = entry.groupId ? blocks.get(entry.groupId) : undefined
  if (entry.groupId && !block) return { kind: '', block: undefined }
  const carved = block !== undefined && block.mode !== 'full'
  const onTheRows = carved ? block.minutes : entry.minutes
  if (Math.abs(onTheRows - clock.clockMinutes) <= CLOCK_TOLERANCE_MINUTES) return { kind: '', block: undefined }
  return { kind: carved ? 'parts' : 'typed', block }
}

export function clockMismatchNote(entry, blocks, clock) {
  const { kind, block } = mismatchKind(entry, blocks, clock)
  if (!kind) return ''
  const clockTime = formatHoursMinutes(clock.clockMinutes)
  if (kind === 'typed') return `Hours typed in. This entry's stretches add up to ${clockTime} on the clock.`
  if (block && block.shares === 1) {
    return `This part's ${formatHoursMinutes(entry.minutes)} is not the whole time on the clock (${clockTime}).`
  }
  const whose = block && block.clients > 1 && block.clients === block.shares ? "The clients' parts" : 'The parts'
  return `${whose} of this block do not add up to the time on the clock (${clockTime}).`
}

export function clockMismatchShortNote(entry, blocks, clock) {
  return mismatchKind(entry, blocks, clock).kind === 'typed' ? 'Hours typed in for this entry' : ''
}

const onTheMinute = (iso) => {
  const date = new Date(iso)
  return date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0
}

/**
 * The first moment whose stretches can be read for edits (see the long note in
 * src/lib/payrollClock.ts): the start of a day (Eastern) twelve days after the
 * edit form stopped rewriting clock times on every save.
 */
export const CLOCK_EDITS_READABLE_FROM = '2026-08-17T04:00:00.000Z'
export const CLOCK_EDITS_READABLE_FROM_TEXT = 'Aug 17, 2026'
const READABLE_FROM_MS = Date.parse(CLOCK_EDITS_READABLE_FROM)

export function howLogged(entry, clock) {
  if (entry.entryMethod === 'manual') return 'manual'
  if (clock.spans.length === 0) return 'no_clock'
  const typed = (span) => onTheMinute(span.startAt) && onTheMinute(span.endAt)
  const readable = (span) => new Date(span.startAt).getTime() >= READABLE_FROM_MS
  if (clock.spans.some((span) => readable(span) && typed(span))) return 'timer_edited'
  if (clock.spans.some((span) => !readable(span) && typed(span))) return 'timer_unread'
  return 'timer'
}
