import { describe, expect, it } from 'vitest'
import { annualReviewDueYear, validReviewDay } from './client-review-calendar.js'

describe('annual client scope reviews on the firm calendar', () => {
  it('opens in December only after one full year of service', () => {
    expect(annualReviewDueYear('2025-08-14', '2026-11-30')).toBeNull()
    expect(annualReviewDueYear('2025-08-14', '2026-12-01')).toBe(2026)
    expect(annualReviewDueYear('2025-12-15', '2026-12-14')).toBeNull()
    expect(annualReviewDueYear('2025-12-15', '2026-12-15')).toBe(2026)
    expect(annualReviewDueYear('2024-02-29', '2025-12-01')).toBe(2025)
  })
  it('keeps the outstanding cycle past December and opens again the next year', () => {
    expect(annualReviewDueYear('2022-01-01', '2027-01-01')).toBe(2026)
    expect(annualReviewDueYear('2022-01-01', '2027-11-30', 2026)).toBeNull()
    expect(annualReviewDueYear('2022-01-01', '2027-12-01', 2026)).toBe(2027)
  })
  it('does not guess a missing, future or invalid service date', () => {
    expect(validReviewDay('2025-02-29')).toBe(false)
    for (const start of [null, '', '2027-12-01', '2024-13-02']) {
      expect(annualReviewDueYear(start, '2026-12-01')).toBeNull()
    }
  })
})
