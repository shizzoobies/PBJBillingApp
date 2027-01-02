/**
 * The engagement letter's placeholders (featreq-5e195707).
 *
 * The owner writes one email and one letter with `{{placeholder}}` tokens; this
 * module is the whole contract between those tokens and a client record. Pure on
 * purpose - no store, no env, no node built-ins - so the Letters page can import
 * the placeholder list and the server can fill the very same text with the very
 * same code, and what she previews is what leaves.
 *
 * Syntax: `{{name}}`, inner spaces allowed, case-insensitive, `[a-z0-9_]+`.
 * A SignWell field tag such as `{{initial:1:y}}` is not a placeholder (`isEsignTag`).
 *
 *  - A REQUIRED placeholder that resolves to blank is reported in `missing` and
 *    the text keeps it blank: a client is never shown a raw `{{fee}}`.
 *  - An UNKNOWN placeholder (a typo such as `{{clientname}}`) is reported in
 *    `unknown` and left in the text as typed, so the preview shows the typo.
 *    Send refuses a template that has one.
 *  - A RETIRED placeholder (one the app used to fill in and no longer can, such as
 *    `{{hourly_rate}}`) is reported in `retired`, not `unknown`, so the message can say
 *    why; it is left in the text as typed and Send refuses it the same way. It is
 *    recognized ONLY so that message can name it - it is not in the placeholder list,
 *    has no chip and is never filled in.
 */

import { firmToday } from './firm-time.js'
import { currency } from './invoice-lines.js'
import { mailingAddressLines } from './mailing-address.js'

/**
 * Every placeholder the app fills in, in the order the page lists them.
 * `required`: a blank value stops the letter going to that client.
 * `scope`: where it can be used - every entry here is `'both'` (Letters and
 * engagement letters); the engagement-only keys are `engagementPlaceholders` below.
 *
 * @type {ReadonlyArray<{key: string, label: string, description: string, required: boolean, scope: 'both'}>}
 */
export const letterPlaceholders = Object.freeze(
  [
    { key: 'client_name', label: 'Client name', description: "The client's name.", required: true },
    {
      key: 'contact_first_name',
      label: 'Contact first name',
      description: "The first name of the client's primary contact.",
      required: true,
    },
    {
      key: 'contact_name',
      label: 'Contact name',
      description: "The full name of the client's primary contact.",
      required: true,
    },
    {
      key: 'fee',
      label: 'Fee',
      description:
        "The client's fee by how they are billed: a monthly rate or an annual fee, with its unit. Blank for an hourly client, who has no single fee.",
      required: true,
    },
    {
      key: 'monthly_fee',
      label: 'Monthly fee',
      description: "The monthly rate, for a client billed monthly. Blank for any other client.",
      required: true,
    },
    {
      key: 'annual_fee',
      label: 'Annual fee',
      description: "The yearly fee, for a client billed annually. Blank for any other client.",
      required: true,
    },
    {
      key: 'client_address',
      label: 'Client address',
      description: "The client's mailing address, one line per row.",
      required: false,
    },
    { key: 'year', label: 'Year', description: 'The current year.', required: false },
    { key: 'next_year', label: 'Next year', description: 'The coming year.', required: false },
    { key: 'today', label: 'Today', description: "Today's date.", required: false },
    { key: 'firm_name', label: 'Firm name', description: "The firm's name.", required: false },
    { key: 'firm_email', label: 'Firm email', description: "The firm's email address.", required: false },
    { key: 'firm_phone', label: 'Firm phone', description: "The firm's phone number.", required: false },
    {
      key: 'sender_name',
      label: 'Your name',
      description: 'The name of the person sending the letter.',
      required: false,
    },
  ].map((entry) => Object.freeze({ ...entry, scope: 'both' })),
)

/**
 * The placeholders only an ENGAGEMENT letter fills in (docs/plans/engagements-2026-10.md):
 * figures from the Won proposal's priced snapshot and the engagement's own fields,
 * filled by `engagementValues` in lib/engagement-values.js (which re-exports this list as
 * ENGAGEMENT_PLACEHOLDERS). A Letters template that names one reads it as unknown, as
 * before. The list lives here, not there, so `placeholdersFor` needs no circular import.
 *
 * `required` keys are the ones a section the proposal triggers cannot read well without
 * (the clean-up fee in the Clean-up section); a key used only where it may be blank
 * (the retainer sentence) is optional.
 */
export const engagementPlaceholders = Object.freeze(
  [
    {
      key: 'services_monthly',
      label: 'Monthly services',
      description: 'The monthly services from the proposal, one "- Name" line each.',
      required: true,
    },
    {
      key: 'services_annual',
      label: 'Annual and one-time services',
      description: 'The annual and one-time services from the proposal, one line each with its fee.',
      required: true,
    },
    {
      key: 'one_time_fee',
      label: 'One-time fees',
      description: 'The total of the one-time services. Blank when there are none.',
      required: false,
    },
    {
      key: 'cleanup_fee',
      label: 'Clean-up fee',
      description: 'The clean-up total from the proposal.',
      required: true,
    },
    {
      key: 'cleanup_months',
      label: 'Clean-up months',
      description: 'How many months of past records the clean-up covers, e.g. "6 months". Blank when the proposal does not say.',
      required: false,
    },
    {
      key: 'cleanup_months_phrase',
      label: 'Clean-up months phrase',
      description: 'The clean-up period as a phrase to follow "up to date", e.g. " for the past 6 months". Blank when the proposal does not say.',
      required: false,
    },
    {
      key: 'fee_sentence',
      label: 'Fee sentence',
      description: 'The recurring sentence from Settings > Proposals > Fee wording. Blank when there is no monthly or yearly fee.',
      required: false,
    },
    {
      key: 'other_fees_sentence',
      label: 'Other fees sentence',
      description: 'A sentence pointing to the annual, one-time and clean-up fees in the sections above. Blank when the proposal has none.',
      required: false,
    },
    {
      key: 'contact_title',
      label: 'Contact title',
      description: 'The contact\'s title from the proposal, e.g. "Owner"; a line to write on when there is none.',
      required: false,
    },
    {
      key: 'software_fee',
      label: 'Software fee',
      description: 'The software billed at cost each month. Blank when there is none.',
      required: false,
    },
    {
      key: 'software_sentence',
      label: 'Software sentence',
      description: 'A sentence saying software is billed at cost each month, with the amount. Blank when there is none.',
      required: false,
    },
    {
      key: 'sales_tax_states',
      label: 'Sales tax states',
      description: 'How many states the sales tax filings cover, e.g. "2 states".',
      required: true,
    },
    {
      key: 'payment_terms',
      label: 'Payment terms',
      description: 'The payment terms, e.g. "Due on receipt".',
      required: false,
    },
    {
      key: 'retainer_amount',
      label: 'Retainer amount',
      description: 'The retainer due at signing. Blank when there is none.',
      required: false,
    },
    {
      key: 'retainer_sentence',
      label: 'Retainer sentence',
      description: 'A sentence saying the retainer is due when the letter is signed. Blank when there is none.',
      required: false,
    },
    {
      key: 'start_month',
      label: 'Start month',
      description: 'The month the engagement begins, e.g. "November 2026".',
      required: true,
    },
    {
      key: 'hours_bookkeeper',
      label: 'Bookkeeper hours',
      description: 'Estimated bookkeeper hours per month. Blank when none.',
      required: false,
    },
    {
      key: 'hours_accountant',
      label: 'Accountant hours',
      description: 'Estimated accountant hours per month. Blank when none.',
      required: false,
    },
    {
      key: 'hours_cfo',
      label: 'Controller / CFO hours',
      description: 'Estimated Controller / CFO hours per month. Blank when none.',
      required: false,
    },
    { key: 'bookkeeping_scope', label: 'Bookkeeping scope', description: 'Proposal schedule, tracking, accounts, reconciliation and reports.', required: true },
    { key: 'transaction_frequency', label: 'Transaction schedule', description: 'How often transactions are entered.', required: true },
    { key: 'account_list', label: 'Accounts monitored', description: 'Account counts by type.', required: true },
    { key: 'tracking_method', label: 'Tracking method', description: 'Class, location, both or none.', required: true },
    { key: 'reconciliation_limit', label: 'Reconciliation limit', description: 'Maximum number of accounts.', required: true },
    { key: 'report_list', label: 'Management reports', description: 'Names of the reports to provide.', required: true },
    { key: 'cleanup_scope', label: 'Clean-up scope', description: 'Period, reconciliation and tax preparation work selected.', required: true },
    { key: 'cleanup_range', label: 'Clean-up dates', description: 'First and last months, including both endpoints.', required: true },
    { key: 'tax_year', label: 'Tax year', description: 'Proposal tax year, independent of the end month.', required: true },
    { key: 'payroll_scope', label: 'Payroll scope', description: 'Only the setup and processing work selected.', required: true },
    { key: 'payroll_frequency', label: 'Payroll schedule', description: 'How often payroll is run.', required: true },
    { key: 'additional_services', label: 'Additional services', description: 'Optional work chosen on the proposal. Omitted when used alone and none selected.', required: true },
    { key: 'fee_breakdown', label: 'Itemized fees', description: 'Itemized wording from Settings > Proposals > Fee wording. Includes the draft retainer and complete ad-hoc rates when provided.', required: true },
    { key: 'software_items', label: 'Software details', description: 'Selected plans and their monthly costs.', required: true },
    { key: 'monthly_total', label: 'Monthly service total', description: 'Total including payroll, consulting and sales tax work. Excludes software.', required: true },
    { key: 'bookkeeping_fee', label: 'Other monthly work', description: 'Monthly services excluding payroll, consulting and sales tax work.', required: true },
    { key: 'consulting_fee', label: 'Consulting', description: 'Monthly client calls. Already in the monthly total.', required: true },
    { key: 'payroll_fee', label: 'Payroll processing', description: 'Already in the monthly total.', required: true },
    { key: 'payroll_setup_fee', label: 'Payroll setup', description: 'One-time setup amount.', required: true },
    { key: 'sales_tax_fee', label: 'Sales tax filing', description: 'Monthly price regardless of filing schedule. Already in the monthly total.', required: true },
    { key: 'tax_fee', label: 'Tax returns', description: 'Annual price for selected tax returns.', required: true },
    { key: 'ad_hoc_rates', label: 'Ad-hoc minimums', description: 'All three hourly minimums entered on the proposal.', required: true },
    { key: 'ad_hoc_bookkeeper', label: 'Bookkeeper minimum', description: 'Client-facing hourly minimum.', required: true },
    { key: 'ad_hoc_accountant', label: 'Accountant minimum', description: 'Client-facing hourly minimum.', required: true },
    { key: 'ad_hoc_controller', label: 'Controller / CFO minimum', description: 'Client-facing hourly minimum.', required: true },
  ].map((entry) => Object.freeze({ ...entry, scope: 'engagement' })),
)

const LETTER_SCOPE = letterPlaceholders
const ENGAGEMENT_SCOPE = Object.freeze([...letterPlaceholders, ...engagementPlaceholders])

/**
 * The placeholders a page can offer: `'letter'` = the Letters page (the `'both'`
 * keys only), `'engagement'` = an engagement letter (both + engagement-only).
 * Anything else reads as `'letter'`.
 *
 * @param {'letter'|'engagement'} scope
 */
export function placeholdersFor(scope) {
  return scope === 'engagement' ? ENGAGEMENT_SCOPE : LETTER_SCOPE
}

const KNOWN = new Map(letterPlaceholders.map((entry) => [entry.key, entry]))
const knownByList = new WeakMap([[letterPlaceholders, KNOWN]])

/**
 * The key -> entry map for a placeholder list (the Letters list unless one is given).
 * Only a FROZEN list is cached (the lists this module hands out are): a caller's own
 * array could change after the first fill and must be read afresh each time.
 */
function knownFor(placeholders) {
  if (!Array.isArray(placeholders)) return KNOWN
  const cached = knownByList.get(placeholders)
  if (cached) return cached
  const known = new Map(
    placeholders.filter((entry) => entry && typeof entry.key === 'string').map((entry) => [entry.key, entry]),
  )
  if (Object.isFrozen(placeholders)) knownByList.set(placeholders, known)
  return known
}

/**
 * Placeholders the app no longer fills in, with the reason a letter that still names one is
 * told. An hourly client is billed at each team member's own rate, so there is no single
 * hourly rate to print (the stored `hourlyRate` is only the legacy firm default).
 */
export const retiredPlaceholders = Object.freeze({
  hourly_rate: 'hourly clients have no single rate',
})

/** "{{hourly_rate}} is no longer filled in - hourly clients have no single rate; take it out" */
export function retiredSentence(keys) {
  return keys
    .map((key) => `{{${key}}} is no longer filled in - ${retiredPlaceholders[key] ?? 'it has no value to print'}; take it out`)
    .join('. ')
}

/** `{{ name }}` - anything between the braces, so a malformed token is caught, not skipped. */
const TOKEN = /\{\{([^{}]*)\}\}/g
const KEY_SHAPE = /^[a-z0-9_]+$/

/*
 * SignWell field tags (task 17): `{{type:signer:required[:label:prefill:...]}}`, the field
 * types in lib/signwell.js's verified facts. They are NOT placeholders: the letter keeps them
 * as typed, the PDF prints them invisibly (lib/letter-pdf.js) and SignWell turns each into a
 * field when the letter is sent for signature. Signer 1 only - the app sends to one signer.
 * No whitespace anywhere inside the braces: SignWell reads a tag on one line, and a space
 * would let it wrap. At most 8 parts (type, signer, required, label, prefill, API id, width,
 * height). Any letter case in; the type and required flag go to the PDF in lower case.
 */
const ESIGN_TYPES = 'signature|s|initial|i|date|d|text|check|c'
const ESIGN_MAX_PARTS = 8
const ESIGN_INNER = new RegExp(
  `^(?:${ESIGN_TYPES}):1(?::[yn](?::[^{}\\s:]*){0,${ESIGN_MAX_PARTS - 3}})?$`,
  'i',
)
/** A key that reads as an attempt at a tag: a field type, then a colon. */
const ESIGN_ATTEMPT = new RegExp(`^\\s*(${ESIGN_TYPES})\\s*:\\s*(\\d+)?`, 'i')

/** A tag as the PDF writes it: the type and the required flag in lower case, the rest as typed. */
export function esignTagText(token) {
  const text = String(token ?? '')
  if (!isEsignTag(text)) return text
  const parts = text.slice(2, -2).split(':')
  parts[0] = parts[0].toLowerCase()
  if (parts.length > 2) parts[2] = parts[2].toLowerCase()
  return `{{${parts.join(':')}}}`
}

/** Said of a good tag outside the letter body (the subject or the email). */
export const ESIGN_OUTSIDE_LETTER = 'E-sign fields belong in the letter, not the email'

/** True for one whole SignWell field tag the app sends, e.g. `{{initial:1:y}}`. */
export function isEsignTag(token) {
  const match = /^\{\{([^{}]*)\}\}$/.exec(String(token ?? ''))
  return Boolean(match && ESIGN_INNER.test(match[1]))
}

/**
 * Why an unknown key that reads as a field tag cannot be sent, or null for an ordinary unknown
 * key. `key` is as `fillTemplate` reports it: lower case, and for a tag-shaped key its spaces
 * kept, so a good tag (only ever unknown in the subject or the email) is told apart from a
 * spaced one in the letter.
 */
export function esignTagProblem(key) {
  const text = String(key ?? '')
  const match = ESIGN_ATTEMPT.exec(text)
  if (!match) return null
  const example = `{{${match[1].toLowerCase()}:1:y}}`
  if (match[2] !== undefined && match[2] !== '1') {
    return `{{${text}}} names signer ${Number(match[2])}, but a letter goes to one signer - use signer 1, as in ${example}`
  }
  if (/\s/.test(text)) return `An e-sign field cannot contain spaces: {{${text}}}`
  if (ESIGN_INNER.test(text)) return ESIGN_OUTSIDE_LETTER
  if (text.split(':').length > ESIGN_MAX_PARTS) {
    return `{{${text}}} has more than ${ESIGN_MAX_PARTS} parts - an e-sign field takes at most ${ESIGN_MAX_PARTS}`
  }
  return `{{${text}}} is not an e-sign field the app can send - write it as ${example}`
}

const clean = (value) => String(value ?? '').trim()

/** "2026-10-08" -> "October 8, 2026". The same wording as `longDate` in lib/invoice-email.js, which this module cannot import (it reads process.env). */
function longDateOf(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return ''
  return new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric' }).format(
    new Date(`${iso}T12:00:00`),
  )
}

/** A positive rate formatted as dollars, or '' (a $0 or missing rate is "not set", not "free"). */
function money(amount) {
  const value = Number(amount)
  return Number.isFinite(value) && value > 0 ? currency.format(value) : ''
}

/** The letters' money format, shared so an engagement letter prints figures the same way. */
export const letterMoney = money

/**
 * The primary contact: the FIRST active linked contact with a name (the rule in
 * lib/primary-contact.js), else the name typed on the client record.
 */
function primaryContactName(client, contacts) {
  const byId = new Map((Array.isArray(contacts) ? contacts : []).map((contact) => [contact?.id, contact]))
  for (const contactId of Array.isArray(client?.contactIds) ? client.contactIds : []) {
    const contact = byId.get(contactId)
    if (!contact || contact.archivedAt) continue
    const name = clean(contact.name)
    if (name) return name
  }
  return clean(client?.contactName) || clean(client?.contact)
}

/**
 * Every placeholder's value for one client. Always a string; blank means "no value".
 *
 * @param {object} args
 * @param {object} args.client
 * @param {object[]} [args.contacts]      every contact (the client's are found by `contactIds`)
 * @param {object|null} [args.firmSettings]
 * @param {Date} [args.now]               injectable for tests
 * @param {string} [args.senderName]      the session user's name
 * @returns {Record<string, string>}
 */
export function letterValues({ client, contacts = [], firmSettings = null, now = new Date(), senderName = '' }) {
  const mode = client?.billingMode
  const monthly = mode === 'subscription' ? money(client?.monthlyRate) : ''
  // An hourly client has no fee of its own: it is billed at each team member's bill
  // rate, and `client.hourlyRate` is only the legacy firm default kept for back-compat
  // (most hourly clients still carry the old default). Quoting it would tell a client
  // a figure nobody set for them, so for an hourly client `fee` and `monthly_fee`
  // stay blank and the client is skipped by the missing-value rule.
  const annual = mode === 'annual' ? money(client?.annualRate) : ''
  let fee = ''
  if (monthly) fee = `${monthly} per month`
  else if (annual) fee = `${annual} per year`

  const day = firmToday(now)
  const contactName = primaryContactName(client, contacts)
  return {
    client_name: clean(client?.name),
    contact_first_name: contactName.split(/\s+/)[0] ?? '',
    contact_name: contactName,
    fee,
    monthly_fee: monthly,
    annual_fee: annual,
    client_address: mailingAddressLines(client).join('\n'),
    year: day.slice(0, 4),
    next_year: String(Number(day.slice(0, 4)) + 1),
    today: longDateOf(day),
    firm_name: clean(firmSettings?.name),
    firm_email: clean(firmSettings?.email),
    firm_phone: clean(firmSettings?.phone),
    sender_name: clean(senderName),
  }
}

/**
 * Fill a text with a client's values.
 *
 * @param {string} text
 * @param {Record<string, string>} values  from `letterValues`
 * @param {ReadonlyArray<{key: string, required: boolean}>} [placeholders]  the keys this
 *   text may use: the Letters list unless given (an engagement letter passes
 *   `placeholdersFor('engagement')`)
 * @returns {{text: string, missing: string[], unknown: string[], retired: string[], esignTags: string[]}}
 *   `missing`: required keys that were blank where the text used them; `unknown`:
 *   tokens the app does not fill in. Both are in order of first use, no repeats.
 *   `esignTags`: the SignWell field tags (`isEsignTag`), left in the text as typed and
 *   listed as typed, every one in order (repeats too: each is a field).
 * @param {{esignTags?: boolean}} [options]  `esignTags: false` for the subject and the email: a
 *   tag there is unknown (it belongs in the letter body), reported untrimmed - see `esignTagProblem`
 */
export function fillTemplate(text, values, placeholders = letterPlaceholders, { esignTags: tagsAllowed = true } = {}) {
  const known = knownFor(placeholders)
  const missing = []
  const unknown = []
  const retired = []
  const esignTags = []
  const filled = String(text ?? '').replace(TOKEN, (token, inner) => {
    if (tagsAllowed && ESIGN_INNER.test(inner)) {
      esignTags.push(token)
      return token
    }
    // A tag-shaped key is kept as typed (spaces, case), so its message shows what she wrote.
    const key = ESIGN_ATTEMPT.test(inner) ? String(inner) : clean(inner).toLowerCase()
    const entry = KEY_SHAPE.test(key) ? known.get(key) : undefined
    if (!entry) {
      const list = Object.hasOwn(retiredPlaceholders, key) ? retired : unknown
      if (!list.includes(key)) list.push(key)
      return token
    }
    const value = String(values?.[key] ?? '')
    if (entry.required && !value.trim() && !missing.includes(key)) missing.push(key)
    return value
  })
  return { text: filled, missing, unknown, retired, esignTags }
}

/**
 * Warnings for a template as typed: the unknown and the retired placeholders, across
 * all three boxes. Warns on save and preview; Send refuses either. `esignTags` is no
 * warning: the field tags in the letter body, as `fillTemplate` lists them (one in the subject
 * or the email is unknown: it belongs in the letter).
 *
 * @param {{subject?: string, emailBody?: string, letterBody?: string}} template
 * @param {ReadonlyArray<{key: string, required: boolean}>} [placeholders]  as for `fillTemplate`
 * @returns {{unknown: string[], retired: string[], esignTags: string[]}}
 */
export function templateWarnings(template, placeholders = letterPlaceholders) {
  const unknown = []
  const retired = []
  const esignTags = []
  const boxes = [
    [template?.subject, false],
    [template?.emailBody, false],
    [template?.letterBody, true],
  ]
  for (const [text, tagsAllowed] of boxes) {
    const found = fillTemplate(text, {}, placeholders, { esignTags: tagsAllowed })
    for (const key of found.unknown) if (!unknown.includes(key)) unknown.push(key)
    for (const key of found.retired) if (!retired.includes(key)) retired.push(key)
    esignTags.push(...found.esignTags)
  }
  return { unknown, retired, esignTags }
}

/* ---- the snapshot key ---------------------------------------------------- */

// SHA-256 in plain JS rather than node:crypto: this module is imported by the
// browser bundle, where a node built-in is a build error. The test pins it
// against node's own.
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

function sha256Hex(message) {
  const bytes = new TextEncoder().encode(message)
  const padded = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6)
  padded.set(bytes)
  padded[bytes.length] = 0x80
  const view = new DataView(padded.buffer)
  view.setUint32(padded.length - 8, Math.floor((bytes.length * 8) / 0x100000000))
  view.setUint32(padded.length - 4, (bytes.length * 8) >>> 0)

  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ])
  const w = new Uint32Array(64)
  const rotr = (x, n) => (x >>> n) | (x << (32 - n))
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4)
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }
    let [a, b, c, d, e, f, g, hh] = h
    for (let i = 0; i < 64; i += 1) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0
      hh = g
      g = f
      f = e
      e = (d + t1) >>> 0
      d = c
      c = b
      b = a
      a = (t1 + t2) >>> 0
    }
    h[0] += a
    h[1] += b
    h[2] += c
    h[3] += d
    h[4] += e
    h[5] += f
    h[6] += g
    h[7] += hh
  }
  return [...h].map((word) => word.toString(16).padStart(8, '0')).join('')
}

/**
 * The snapshot key of a template: sha256 of `[subject, emailBody, letterBody]`.
 * The Send route compares the page's hash with the stored template's, so a letter
 * edited in another tab is never sent from a stale screen.
 *
 * @param {{subject?: string, emailBody?: string, letterBody?: string}} template
 * @returns {string} 64 hex characters
 */
export function letterTemplateHash(template) {
  return sha256Hex(
    JSON.stringify([
      String(template?.subject ?? ''),
      String(template?.emailBody ?? ''),
      String(template?.letterBody ?? ''),
    ]),
  )
}
