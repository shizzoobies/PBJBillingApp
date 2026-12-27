import { ApiError } from './types'

export function qboError(error: unknown, fallback: string) {
  return error instanceof ApiError ? error.message : fallback
}
