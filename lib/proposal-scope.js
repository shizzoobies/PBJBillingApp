import { ANNUAL_GROUP, CLEANUP_GROUP, SOFTWARE_GROUP, normalizeScopeLine } from './proposal-pricing.js'

export const SCOPE_FREQUENCIES = Object.freeze(['Monthly', 'Annual', 'One time', 'Cleanup', 'Software'])

export function scopeFrequency(line) {
  if (line.group === ANNUAL_GROUP) return line.cadence === 'one-time' ? 'One time' : 'Annual'
  if (line.group === CLEANUP_GROUP) return 'Cleanup'
  if (line.group === SOFTWARE_GROUP) return 'Software'
  return 'Monthly'
}

export function scopeFrequencyFields(frequency) {
  if (frequency === 'Annual' || frequency === 'One time') {
    return { group: ANNUAL_GROUP, cadence: frequency === 'Annual' ? 'annual' : 'one-time' }
  }
  return { group: frequency === 'Cleanup' ? CLEANUP_GROUP : frequency === 'Software' ? SOFTWARE_GROUP : 'Monthly', cadence: null }
}

export function originalScopeLines(lines) {
  if (!Array.isArray(lines) || !lines.length || lines.length > 200) return null
  const result = []
  for (const [index, raw] of lines.entries()) {
    const line = normalizeScopeLine({ ...raw, catalogServiceId: raw?.catalogServiceId ?? raw?.serviceId })
    if (!line) return null
    result.push({ ...line, serviceId: `scope:${index + 1}` })
  }
  return result
}

export function includedScopeServiceIds(original, selections, catalog) {
  const included = new Set(selections.filter(entry => entry.scopeLine).map(entry => entry.serviceId))
  const byId = new Map(catalog.map(service => [service.id, service]))
  const ids = new Set()
  const pickerRows = new Set()
  for (const line of original ?? []) {
    if (!included.has(line.serviceId) || !line.catalogServiceId) continue
    ids.add(line.catalogServiceId)
    const service = byId.get(line.catalogServiceId) ?? line
    pickerRows.add(`${service.group}::${service.name}`)
  }
  for (const service of catalog) {
    if (pickerRows.has(`${service.group}::${service.name}`)) ids.add(service.id)
  }
  return ids
}

export function scopeComparison(original, revised) {
  const remaining = new Map(revised.map(line => [line.serviceId, line]))
  const rows = original.map(before => {
    const after = remaining.get(before.serviceId)
    remaining.delete(before.serviceId)
    const same = after && before.name === after.name && before.tier === after.tier &&
      scopeFrequency(before) === scopeFrequency(after) && before.amount === after.amount && before.flag === after.flag && before.included === after.included
    return { before, after, status: after ? same ? 'Unchanged' : 'Changed' : 'Removed' }
  })
  return [...rows, ...[...remaining.values()].map(after => ({ before: undefined, after, status: 'Added' }))]
}
