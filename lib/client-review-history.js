import { annualReviewDueYear, validReviewDay } from './client-review-calendar.js'

const OPERATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export class ClientScopeReviewError extends Error {
  constructor(statusCode, message) {
    super(message)
    this.name = 'ClientScopeReviewError'
    this.statusCode = statusCode
  }
}

export function parseClientScopeReviewAction(input, today) {
  if (!input || typeof input.id !== 'string' || !OPERATION_ID.test(input.id)) {
    throw new ClientScopeReviewError(400, 'A valid request identifier is required.')
  }
  const { kind, previousStart } = input
  if (!['start', 'note', 'complete'].includes(kind)) {
    throw new ClientScopeReviewError(400, 'Choose a review action.')
  }
  if (input.note !== undefined && (typeof input.note !== 'string' || input.note.length > 2000 || input.note.includes('\0'))) {
    throw new ClientScopeReviewError(400, 'Use a note of up to 2,000 characters.')
  }
  const note = input.note?.trim() || ''
  if (kind === 'note' && !note) throw new ClientScopeReviewError(400, 'Enter a note.')
  if (kind === 'start') {
    if (!validReviewDay(input.serviceStart) || input.serviceStart < '0001-01-01' || input.serviceStart > today) {
      throw new ClientScopeReviewError(400, 'Enter a valid service start date on or before today.')
    }
    if (previousStart !== null && !validReviewDay(previousStart)) {
      throw new ClientScopeReviewError(400, 'Reload the review before changing the service start date.')
    }
  }
  if (kind === 'complete' && (!Number.isInteger(input.year) || input.year < 1 || input.year > 9999)) {
    throw new ClientScopeReviewError(400, 'Choose a valid review year.')
  }

  return {
    id: input.id.toLowerCase(),
    kind,
    serviceStart: kind === 'start' ? input.serviceStart : null,
    year: kind === 'complete' ? input.year : null,
    note,
    previousStart,
  }
}

/** History is newest first, including actions that share a timestamp. */
export function clientScopeReviewDates(client, history, today) {
  const usableStart = (day) => validReviewDay(day) && day >= '0001-01-01' && day <= today ? day : null
  const recordedStart = usableStart(client.signedDay)
  const serviceStart = usableStart(history.find((entry) => entry.kind === 'start')?.serviceStart ?? recordedStart)
  const latestCompleted = history.reduce((year, entry) => Math.max(year, entry.year ?? 0), 0)
  const dueYear = client.stage === 'active' ? annualReviewDueYear(serviceStart, today, latestCompleted) : null
  const suggestedStart = !serviceStart && usableStart(client.firstDay)
  return { serviceStart, recordedStart, dueYear, ...(suggestedStart ? { suggestedStart } : {}) }
}

/** The caller holds the review write lock while evaluating and persisting this action. */
export function applyClientScopeReviewAction(client, history, action, actorId, today, createdAt) {
  const { id, kind, serviceStart, year, note } = action
  const existing = history.find((entry) => entry.id === id)
  if (existing) {
    if (existing.kind === kind && existing.serviceStart === serviceStart && existing.year === year &&
        existing.note === note && existing.actorId === actorId) {
      return null
    }
    throw new ClientScopeReviewError(409, 'This request was already used for a different review action. Reload and try again.')
  }
  const current = clientScopeReviewDates(client, history, today)
  if (kind === 'start' && action.previousStart !== current.serviceStart) {
    throw new ClientScopeReviewError(409, 'The service start date changed. Reload and try again.')
  }
  if (kind === 'complete' && year !== current.dueYear) {
    throw new ClientScopeReviewError(409, 'That review year is no longer due. Reload and try again.')
  }
  return { id, kind, serviceStart, year, note, actorId, createdAt }
}
