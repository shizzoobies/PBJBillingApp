// Use the firm's calendar day, including for the December anniversary cutoff.
export function validReviewDay(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false
  const date = new Date(day + 'T12:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day
}

export function annualReviewDueYear(start, today, completedYear = 0) {
  if (!validReviewDay(start) || !validReviewDay(today) || start > today) return null
  const currentYear = Number(today.slice(0, 4))
  const year = today.slice(5, 7) === '12' ? currentYear : currentYear - 1
  const cutoff = year === currentYear ? today : year + '-12-31'
  const firstYear = Number(start.slice(0, 4)) + 1
  if (year < firstYear || year <= completedYear) return null
  if (year === firstYear && cutoff.slice(5) < start.slice(5)) return null
  return year
}
