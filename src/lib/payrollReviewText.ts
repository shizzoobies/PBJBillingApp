/** The Payroll review's own sentences (featreq-20b13da0), kept apart so tests and the page read the same words. */

export const REVIEW_ONLY_TEXT =
  'Actions are not available right now, so nothing here approves or changes time. Reload in a moment. If this stays, tell Alex.'
/** The notice once this tab can act (ships 2 and 3). */
export const REVIEW_ACTIONS_TEXT =
  "Review one person's week. On any entry you can OK it, send it back to be fixed, or deny and remove it (Undo is under Removed from payroll until the week is approved). When the Approve week button is not grey, press it. If it is grey, the note beside it says what to do first. That approves the week for payroll, tells the person, and stops anyone, you included, from changing its time until you reopen it with a reason. When both weeks of a pay period are approved and have ended, mark it paid under Paycheck totals. After that it can never be reopened."
/** Under the "Needs a look" key, once she can act. */
export const OK_KEY_TEXT =
  'OK, looked at: your note that you checked this entry. It does not approve the entry or the week, and it changes no hours.'
export const OK_COVERS_TEXT =
  'An OK covers the person, day, hours, client, clock times and shared block. If any of those change, your OK comes off and the line says what changed. If the entry is moved to another person or another week, the OK does not follow it. Changing the description or task does not remove it.'
export const CHANGED_KEY_TEXT =
  'Changed, look again: an entry you sent back has been changed by the person and is not approved yet.'
export const OK_ACTION_LABEL = 'OK, looked at'
export const UNDO_OK_LABEL = 'Remove my OK'
export const SEND_BACK_LABEL = 'Send back to fix'
export const DENY_LABEL = 'Deny and remove'
export const UNDO_LABEL = 'Undo'
/** The one-line helper under each choice in the Actions menu. */
export const OK_HELP_TEXT = 'Your note that you looked. Changes nothing.'
export function sendBackHelpText(person: string) {
  return `${person} fixes it. The time stays as it is until then.`
}
export function denyHelpText(person: string) {
  return `Takes this time off ${person}'s hours and off every report and invoice.`
}
export const NOTE_REQUIRED_TEXT = 'Write a reason first. The person reads it.'
/** The note box's label on Send back and Deny. */
export function reasonLabel(person: string) {
  return `Reason (${person} will read this)`
}
export const NOTICE_PREVIEW_LABEL = 'The notice, as it will be sent:'
export const REMOVED_HEADING = 'Removed from payroll'
/**
 * Beside the person's totals: the hours removed that are DATED in the week on
 * screen, and those of a removed block dated in another week.
 */
export function removedHoursText(hours: number, elsewhere = 0) {
  const fmt = (value: number) => `${(value === 0 ? 0 : value).toFixed(2)}h`
  return elsewhere > 0
    ? `${fmt(hours)} removed this week (plus ${fmt(elsewhere)} dated in another week; see Removed from payroll below). It is not in the totals.`
    : `${fmt(hours)} removed this week (see Removed from payroll below). It is not in the totals.`
}
/** What Send back to fix will do, in the sheet she confirms. */
export function sendBackConfirmText(person: string) {
  return `${person} is told your reason, and the entry shows as waiting on ${person} until it is changed. It still counts toward the week until then.`
}
/**
 * What Deny and remove will do. `taken`: "1.20h, $27.00 at cost, $120.00
 * billable" (no money while rates are not read).
 */
export function denyConfirmText(person: string, taken: string) {
  return `This takes ${taken} off ${person}'s time. The entry is deleted, so it also drops off client reports and invoices. A copy is kept. ${person} is told your reason and that their hours are lower by that much. To put it back, press Undo under "Removed from payroll" below ${person}'s name.`
}
export const DENY_SHARED_TEXT = 'This entry is part of a block shared between clients. The whole block is removed, every part:'
export const DENY_BUTTON_LABEL = 'Remove from payroll'
export function denyBlockButtonLabel(parts: number) {
  return `Remove the whole block (${parts} parts)`
}
/** A part of a block dated outside the week on screen, on its confirm line. */
export function otherWeekText(day: string) {
  return `dated ${day}, another week`
}
/** The status line at the top of the tab after a deny. */
export function deniedStatusText(hours: number, person: string) {
  return `Removed ${(hours === 0 ? 0 : hours).toFixed(2)}h from ${person}'s week. Undo is under Removed from payroll below.`
}
/** The one-line confirm before Undo, which sends a notice. */
export function undoConfirmText(person: string) {
  return `Put this back and tell ${person}?`
}
export const UNDO_CONFIRM_LABEL = 'Put back'
/** "Removed by Brittany Nov 20: <note>". */
export function removedByText(name: string, day: string, note: string) {
  return `Removed by ${name || 'an owner'}${day ? ` ${day}` : ''}: ${note}`
}
export const STAFF_REMOVED_NOTE =
  'The person does not see removed time on their Time page; the notice they are sent is how they know.'
/**
 * The invoice warning in the deny confirm, one per invoice that already bills
 * the time (featreq-0b4e42a1 review A). `client`: whose invoice it is (a
 * billing master's name when the time is a sub's); `month`: "October".
 */
export function invoiceWarningText(client: string, month: string, sent: boolean, carriedFrom?: string) {
  const on = `This time is on ${client}'s ${month} invoice${carriedFrom ? ` (carried from ${carriedFrom})` : ''}`
  return sent
    ? `${on}, which has been SENT. That invoice will not change. If the client should not be billed for it, fix the invoice separately.`
    : `${on}, which has not been sent. It will drop off when that invoice is generated again.`
}
export const DASH_MEANS_TEXT = 'A dash means there is no rate on file. It is not $0.'
export const TOTALS_COUNT_TEXT =
  'Day and week totals count every entry still in the time, approved or not, the same way the Hours report does. Entries you removed are not counted.'
export const OWNERS_LEFT_OUT_TEXT = "Owners' own time is not included. Pick an owner under Person to see it."
export const RATES_LOADING_TEXT = 'Reading rates...'
export const RATES_FAILED_TEXT = 'Rates could not be read, so pay figures are missing. Reload to try again.'
export const PAYCHECK_COUNTS_TEXT =
  'Counts every entry still in the time in these two weeks, approved or not. Entries you removed are not counted.'
export const PAYCHECK_FOOT_TEXT =
  'Pay is figured on the two weeks together, so it can differ by a cent from adding the two weekly figures. A block billed in full to each client, with parts in both weeks, has its hours counted once across the two weeks, so the weekly hours can add to more than the total.'

// ---------------------------------------------------------------------------
// Approve week, the lock, Reopen, Mark pay period paid (payroll approvals ship 3)
// ---------------------------------------------------------------------------

export const APPROVE_WEEK_LABEL = 'Approve week'
export const APPROVE_CONFIRM_LABEL = 'Approve and lock'
export const REOPEN_LABEL = 'Reopen'
export const REOPEN_CONFIRM_LABEL = 'Reopen week'
export function reopenReasonLabel(person: string) {
  return `Reason (${person} will read this)`
}
export function reopenHelpText(person: string) {
  return `Reopening lets ${person} and you change this week's time again. Approve it again when it's right.`
}
export const REOPEN_NEEDS_REASON_TEXT = 'Write why you are reopening this week first.'
export const PAYROLL_UPDATING_TEXT = 'Payroll review is updating. Try again in a moment.'
export const UNDO_ENDED_NOTE = 'Undo ended when this week was approved. Reopen the week to put time back.'
/** The same note on a PAID week, which cannot be reopened. */
export const UNDO_ENDED_PAID_NOTE =
  'Undo ended when this week was paid. A paid week cannot be changed; put a correction in a later week.'

/**
 * What Approve week will do, in the confirm, built from parts that are each said
 * only when true. `cost` / `billable` are the figures as the screen shows them
 * ('' while rates are not read; a dash, never $0.00, for unknown).
 */
export function approveConfirmText(args: {
  person: string
  weekRange: string
  hours: string
  cost: string
  billable: string
  /** "Pay at cost leaves out 1.00h with no cost rate on that day." and the like. */
  leavesOut: string[]
  /** "Still flagged on screen, but these do not stop approval: 1 long entry, 1 long day." ('' for none). */
  stillOnScreen: string
  notSubmitted: boolean
  noTime: boolean
  /** The person is told (not when it is the owner's own week, and not a former team member). */
  told: boolean
  /** A former team member: nobody is told. */
  former?: boolean
}) {
  // A dash alone says nothing: when the whole figure is missing (no rate on file at all), say so.
  const figure = (shown: string, label: string, noRate: string) => {
    const explained = shown === '—' && !args.leavesOut.some((note) => note.startsWith(label))
    return explained ? `${label}: ${noRate}` : `${label} ${shown || '—'}`
  }
  const money =
    (args.cost || args.billable) && !args.noTime
      ? ` · ${figure(args.cost, 'Pay at cost', 'no cost rate on file')} · ${figure(args.billable, 'Billable', 'no bill rate on file')}`
      : ''
  const parts = [`Approve ${args.person}'s week of ${args.weekRange} for payroll? Hours ${args.hours}${money}.`]
  parts.push(...args.leavesOut)
  if (args.stillOnScreen) parts.push(args.stillOnScreen)
  if (args.notSubmitted && args.noTime) {
    parts.push(`${args.person} has no time this week and has not submitted it. Approving it means no time can be added.`)
  } else if (args.notSubmitted) {
    parts.push(`${args.person} has not submitted this week. ${args.person} will not be asked to once it is approved.`)
  } else if (args.noTime) {
    parts.push(`${args.person} has no time this week. Approving it means no time can be added.`)
  }
  parts.push(
    `After this, nobody can add, change or delete time in this week, you included, until you reopen it. Billable and Ad hoc can still be changed from the invoice's Hours this period panel.${args.former ? ` Nobody is told: ${args.person} is no longer on the team.` : args.told ? ` ${args.person} is told this week is approved.` : ''}`,
  )
  return parts.join(' ')
}
/** The line after Approve week. */
export function approvedStatusText(person: string, weekRange: string, told: boolean, former = false) {
  if (former) return `Approved ${person}'s week of ${weekRange}. Nobody was told: ${person} is no longer on the team.`
  return `Approved ${person}'s week of ${weekRange}.${told ? ` ${person} has been told.` : ''}`
}
/** The line after Reopen: who was told, and what happens next. */
export function reopenedStatusText(person: string, weekRange: string, told: boolean, former = false) {
  const next = 'Approve the week again when it is right.'
  if (former) return `Reopened ${person}'s week of ${weekRange}. Nobody was told: ${person} is no longer on the team. ${next}`
  if (told) return `Reopened ${person}'s week of ${weekRange}. ${person} has been told and can change its time again. ${next}`
  return `Reopened ${person}'s week of ${weekRange}. Its time can be changed again. ${next}`
}

/** "Approved and locked by Brittany, Nov 16, 4:12 PM · 38.42 hours". */
export function approvedLineText(by: string, stamp: string, hours: string, person: string) {
  return `Approved and locked by ${by || 'an owner'}${stamp ? `, ${stamp}` : ''} · ${hours} hours. ${person} cannot change this time.`
}
/** "Paid Nov 20 · 38.42 hours". */
export function paidLineText(day: string, hours: string) {
  return `Paid${day ? ` ${day}` : ''}${hours ? ` · ${hours} hours` : ''}. This week can no longer be reopened or changed.`
}
/** "Reopened by Brittany on Nov 18: <reason>. It was approved on Nov 16 at 38.42 hours. Lisa can change its time again. Approve the week again to lock it." */
export function reopenedLineText(args: { by: string; day: string; reason: string; approvedDay: string; hours: string; person: string }) {
  const trimmed = args.reason.replace(/[.\s]+$/, '')
  const reason = /[?!]$/.test(trimmed) ? trimmed : `${trimmed}.`
  const before = args.approvedDay ? ` It was approved on ${args.approvedDay}${args.hours ? ` at ${args.hours} hours` : ''}.` : ''
  return `Reopened by ${args.by || 'an owner'}${args.day ? ` on ${args.day}` : ''}: ${reason}${before} ${args.person} can change its time again. Approve the week again to lock it.`
}
export function removedAfterApprovalText(count: number, paid = false) {
  const what = `${count === 1 ? '1 entry that was approved for payroll is' : `${count} entries that were approved for payroll are`} no longer in this week`
  return paid ? `${what}, which has been paid. Tell Alex.` : `${what}. Look at it before the week is paid.`
}
export const CHANGED_AFTER_APPROVAL_LABEL = 'Changed after approval'
export const CHANGED_AFTER_APPROVAL_SENTENCE =
  'This entry no longer matches what was approved for payroll. Reopen the week to look at it, or tell Alex.'

// Paycheck totals: status and Mark paid
export const MARK_PAID_LABEL = 'Mark paid'
export const MARK_ALL_PAID_LABEL = 'Mark everyone approved as paid'
export const markPersonPaidLabel = (name: string) => `Mark ${name} paid`
export const MARK_PAID_CONFIRM_LABEL = 'Mark as paid'
export function paidConfirmText(person: string, periodRange: string, hours: string) {
  return `Mark ${periodRange} as paid for ${person} (${hours} hours)? After this nobody can reopen or change these two weeks. This cannot be undone. A correction goes in a later week.`
}
export function paidAllConfirmText(names: string[], periodRange: string, leftOut: string[]) {
  const list = names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  const left = leftOut.length > 0 ? ` Left out: ${leftOut.join('; ')}.` : ''
  return `Mark ${periodRange} as paid for ${list}? After this nobody can reopen or change these two weeks. This cannot be undone. A correction goes in a later week.${left}`
}
export const PAID_STATUS_NOT_READY = 'not all approved'
/** A week approved on the old tab (before the lock existed): the one phrase both places use. */
export function oldApprovalText(day?: string) {
  return `approved${day ? ` ${day}` : ''} on the old tab; never locked, so it can still be changed`
}
/** Paycheck totals when the week statuses could not be read (silent dashes and grey buttons said nothing). */
export const PAYCHECK_STATUS_UNREADABLE_TEXT = "Could not read where each person's weeks stand. Reload to try again."
/** The period has ended and nobody can be marked paid: who is not ready and why. */
export function nobodyReadyText(reasons: string[]) {
  return `Nobody is ready: ${reasons.join('; ')}.`
}
/** After pressing Mark paid: anyone the server did not mark. */
export function notMarkedText(reasons: string[]) {
  return `Not marked: ${reasons.join('; ')}.`
}
export const PAYCHECK_STATUS_TEXT =
  'Mark paid becomes available for a person when both weeks of the pay period have ended and every week they worked is approved. A paid week can never be reopened or changed.'
/** One earlier week in that line: "week of Nov 1 (Lisa: 2 entries)". */
export function earlierWaitingWeekText(weekDay: string, people: Array<{ name: string; count: number }>) {
  return `week of ${weekDay} (${people.map((item) => `${item.name}: ${item.count} ${item.count === 1 ? 'entry' : 'entries'}`).join(', ')})`
}
/** Earlier weeks with entries still waiting for approval (what the old queue showed). */
export function earlierWaitingText(total: number) {
  return `${total} ${total === 1 ? 'entry' : 'entries'} in earlier weeks ${total === 1 ? 'is' : 'are'} still waiting for approval:`
}
export const OWNERS_NOT_INCLUDED_PAY_TEXT = "Owners' own time is not included."
