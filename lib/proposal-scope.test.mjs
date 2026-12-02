import { describe, expect, it } from 'vitest'
import { originalScopeLines, includedScopeServiceIds, scopeComparison } from './proposal-scope.js'

describe('original proposal line identity', () => {
  const source = [
    { serviceId: 'weekly-basic', name: 'Books', group: 'Monthly', tier: 'Basic', amount: 100 },
    { name: 'Books', group: 'Annual and one-time', cadence: 'annual', amount: 900 },
    { name: 'Archived work', group: 'Monthly', amount: 50 },
  ]
  const original = originalScopeLines(source)

  it('compares duplicate names, renames, removals, additions and unchanged services by ID', () => {
    const changed = { ...original[0], name: 'Weekly books', amount: 110 }
    const added = { ...original[0], serviceId: 'new-service', amount: 200 }
    const revised = [added, changed, original[1]]
    const rows = scopeComparison(original, revised)
    expect(rows.map(row => row.status)).toEqual(['Changed', 'Unchanged', 'Removed', 'Added'])
    expect(rows[0].before.amount).toBe(100)
    expect(rows[0].after.name).toBe('Weekly books')
    expect(original[0].name).toBe('Books')
  })

  it('reserves all tiers of included catalog services and keeps separately entered same-name lines independent', () => {
    const catalog = [
      { id: 'weekly-basic', name: 'New catalog name', group: 'Monthly' },
      { id: 'weekly-advance', name: 'New catalog name', group: 'Monthly' },
      { id: 'annual-books', name: 'Books', group: 'Annual and one-time' },
    ]
    const selections = original.map(line => ({ serviceId: line.serviceId, scopeLine: line }))
    expect([...includedScopeServiceIds(original, selections, catalog)]).toEqual(['weekly-basic', 'weekly-advance'])
    expect([...includedScopeServiceIds(original, selections.slice(1), catalog)]).toEqual([])
  })
})

