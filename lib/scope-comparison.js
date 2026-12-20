import { validReviewDay } from './client-review-calendar.js'
import { ClientScopeReviewError } from './client-review-history.js'
import { cleanProposalInputs, cleanProposalProspect, cleanProposalSelections, normalizeScopeLine, SCOPE_LINE_ID } from './proposal-pricing.js'
import { scopeFrequency, SCOPE_FREQUENCIES } from './proposal-scope.js'

const UUID = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i
const uuid = value => typeof value === 'string' && UUID.test(value)
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const number = value => Number.isFinite(value) && value >= 0 && value <= 1e9
const money = value => number(value) && Math.abs(value * 100 - Math.round(value * 100)) < 0.00001
const validText = value => typeof value === 'string' && !value.includes('\0') && value.isWellFormed()

function requireValid(ok, message) {
  if (!ok) throw new ClientScopeReviewError(400, message)
}

function fields(value, allowed) {
  requireValid(isRecord(value) && Object.keys(value).every(key => allowed.includes(key)),
    'Unexpected comparison fields. Check your entries and try again.')
}

// A snapshot keeps discontinued inputs and services. Repricing at read or save
// time would silently substitute today's catalog for the recorded agreement.
function prospectOf(raw) {
  requireValid(isRecord(raw), 'Check the contact details.')
  const clean = cleanProposalProspect(raw)
  for (const [key, value] of Object.entries(raw)) {
    requireValid(validText(value) && Object.hasOwn(clean, key) && value.trim() === clean[key],
      'Check the length and format of the contact details.')
  }
  return clean
}

function inputsOf(raw) {
  requireValid(isRecord(raw) && Object.keys(raw).length <= 120, 'Check the number of scope inputs.')
  requireValid(Object.values(raw).every(number), 'Check numeric scope inputs.')
  const clean = cleanProposalInputs(raw)
  for (const [key, value] of Object.entries(raw)) {
    requireValid(number(value) && Object.hasOwn(clean, key) && !Object.hasOwn(Object.prototype, key),
      'Enter valid scope inputs between 0 and 1,000,000,000.')
    if (key === 'transactions') requireValid(Number.isInteger(value), 'Enter whole monthly transactions.')
  }
  return clean
}

function selectionOf(raw) {
  requireValid(isRecord(raw) && validText(raw.serviceId), 'Choose a valid service.')
  const { serviceId } = raw
  if (serviceId.startsWith('scope:')) {
    fields(raw, ['serviceId', 'scopeLine'])
    requireValid(SCOPE_LINE_ID.test(serviceId) || uuid(serviceId.slice(6)), 'Invalid custom service identifier.')
    const line = raw.scopeLine
    fields(line, ['name', 'group', 'tier', 'cadence', 'amount', 'flag', 'role', 'hours', 'count', 'catalogServiceId'])
    requireValid(money(line.amount) && ['hours', 'count'].every(key => line[key] == null || number(line[key])),
      'Check the numeric service details.')
    const clean = normalizeScopeLine(line)
    requireValid(clean && validText(line.name) && money(line.amount) &&
      (line.group === 'Annual and one-time' ? line.cadence != null : line.cadence == null) &&
      ['tier', 'role', 'flag', 'catalogServiceId'].every(key => (line[key] ?? null) === (clean[key] ?? null)) &&
      ['hours', 'count'].every(key => line[key] == null || number(line[key])), 'Check the custom service details.')
    return { serviceId, scopeLine: clean }
  }
  fields(raw, ['serviceId', 'quantity', 'flatAmount', 'override', 'payrollRun', 'includeBonus', 'includeReview'])
  requireValid(['quantity', 'flatAmount', 'override'].every(k => !Object.hasOwn(raw, k) || number(raw[k])),
    'Check numeric service fields.')
  const [clean] = cleanProposalSelections([raw])
  requireValid(clean && Object.keys(raw).every(key => Object.hasOwn(clean, key) && clean[key] === raw[key]) &&
    ['flatAmount', 'override'].every(key => !Object.hasOwn(raw, key) || money(raw[key])),
    'Check each service, count and fee. Use dollars and cents for fees.')
  return clean
}

function sideOf(side) {
  fields(side, ['date', 'prospect', 'inputs', 'selections', 'lines'])
  requireValid(side.date === '' || (validReviewDay(side.date) && side.date >= '0001-01-01'), 'Enter a valid date.')
  requireValid(Array.isArray(side.selections) && Array.isArray(side.lines) &&
    side.selections.length <= 200 && side.lines.length === side.selections.length,
    'Provide one fee entry for each service, up to 200 services.')
  const unmatched = new Map(side.selections.map(selectionOf).map(entry => [entry.serviceId, entry]))
  requireValid(unmatched.size === side.selections.length, 'Each service can only appear once.')
  // The editor pairs rows by index. Align both arrays even if a historical
  // proposal saved its selections in a different order than the priced lines.
  const selections = []
  const lines = side.lines.map(raw => {
    fields(raw, ['serviceId', 'name', 'frequency', 'amount'])
    const { serviceId, name, frequency, amount } = raw
    const selection = unmatched.get(serviceId)
    requireValid(selection && validText(name) && name.trim() && name.length <= 240 &&
      SCOPE_FREQUENCIES.includes(frequency) && (amount === null || money(amount)),
      'Check the service names, fee types and amounts.')
    unmatched.delete(serviceId)
    selections.push(selection)
    requireValid(selection.override == null || selection.override === amount,
      'Check the service fee and override. They must agree.')
    const custom = selection.scopeLine
    if (custom) {
      const named = custom.name === name.trim() || (custom.tier && name.trim() === custom.name + ' (' + custom.tier + ')')
      requireValid(named && scopeFrequency(custom) === frequency && custom.amount === (amount ?? 0),
        'The custom service and its fee details do not match.')
    }
    return { serviceId, name: name.trim(), frequency, amount: amount === null ? null : Math.round(amount * 100) / 100 }
  })
  return { date: side.date, prospect: prospectOf(side.prospect), inputs: inputsOf(side.inputs), selections, lines }
}

export function parseScopeComparison(input) {
  fields(input, ['id', 'previousId', 'sourceId', 'original', 'current', 'note'])
  const { id, previousId, sourceId, note } = input
  requireValid(uuid(id) && (previousId === null || uuid(previousId)), 'Invalid comparison identifier.')
  requireValid(sourceId === null || (validText(sourceId) && sourceId.trim() && sourceId.length <= 200), 'Invalid original record.')
  requireValid(validText(note) && note.length <= 2000, 'Use a note of up to 2,000 characters.')
  const original = sideOf(input.original)
  const current = sideOf(input.current)
  requireValid([original, current].some(side => side.lines.length || Object.keys(side.inputs).length),
    'Enter a count or service before saving.')
  return {
    id: id.toLowerCase(), previousId: previousId?.toLowerCase() ?? null, sourceId,
    original, current, note: note.trim(),
  }
}
