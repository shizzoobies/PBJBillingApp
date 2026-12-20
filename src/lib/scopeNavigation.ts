import { useSyncExternalStore } from 'react'

// One active client record. Keep the draft on that record. Expose only
// navigation callbacks and the presence of pending edits to the app shell.
type Guard = { back: (event: PopStateEvent) => void; leave: (target: string) => boolean }
let active: Guard | undefined
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useScopePending() {
  return useSyncExternalStore(subscribe, () => Boolean(active), () => false)
}

export function handleScopeBack(event: PopStateEvent) {
  active?.back(event)
}

export function guardScope(guard: Guard) {
  active = guard
  listeners.forEach(listener => listener())
  return () => {
    if (active !== guard) return
    active = undefined
    listeners.forEach(listener => listener())
  }
}

// Shortcuts that call navigate() bypass link clicks and beforeunload.
export function canLeaveScope(target: string) {
  return active?.leave(target) ?? true
}
