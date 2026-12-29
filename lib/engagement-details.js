// Owner-entered letter facts travel with a proposal, separately from its priced inputs.
// Missing means unknown. In particular, zero accounts and no tracking are explicit choices.
const counts = ['checkingAccounts', 'savingsAccounts', 'creditCards', 'loanAccounts', 'reconciliationLimit', 'cleanupAccounts']
const rates = ['adHocBookkeeper', 'adHocAccountant', 'adHocController']

// Report and catalog labels are plain text even in a template that supports formatting.
function label(value) {
  if (typeof value !== 'string' || !value.isWellFormed()) return ''
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}{}[\]<>*\x60]|__/u.test(value)) return ''
  const text = value.trim()
  return text.length <= 120 ? text : ''
}

export function cleanEngagementDetails(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const out = {}
  if (['daily', 'weekly', 'monthly'].includes(value.transactionFrequency)) out.transactionFrequency = value.transactionFrequency
  if (['none', 'class', 'location', 'both'].includes(value.tracking)) out.tracking = value.tracking
  for (const key of counts) {
    const n = value[key]
    if (Number.isInteger(n) && n >= 0 && n <= 9999) out[key] = n
  }
  for (const key of rates) {
    const n = value[key]
    if (Number.isFinite(n) && n > 0 && n < 100000 && Math.round(n * 100) / 100 === n) out[key] = n
  }
  for (const key of ['cleanupStart', 'cleanupEnd']) {
    if (typeof value[key] === 'string' && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value[key])) out[key] = value[key]
  }
  if (Number.isInteger(value.taxYear) && value.taxYear >= 1000 && value.taxYear <= 9999) out.taxYear = value.taxYear
  if (Array.isArray(value.reports)) {
    out.reports = [...new Set(value.reports.map(label).filter(Boolean))].slice(0, 30)
  }
  if (Array.isArray(value.additionalServiceIds)) {
    const ids = value.additionalServiceIds.filter(id => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(id))
    out.additionalServiceIds = [...new Set(ids)].slice(0, 100)
  }
  return out
}

// Freeze only the labels she selected from the active catalog. Never take names, prices
// or terms from a browser-supplied description of an optional service.
export function snapshotAdditionalServices(ids, services) {
  const catalog = new Map((Array.isArray(services) ? services : []).map(row => [row.id, row]))
  const result = []
  for (const serviceId of ids) {
    const row = catalog.get(serviceId)
    if (row?.active !== true) continue
    const name = label(row.name)
    const group = label(row.group)
    if (name && group) result.push({ serviceId, name, group })
  }
  return result
}
