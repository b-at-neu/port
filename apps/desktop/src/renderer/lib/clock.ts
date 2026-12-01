// A shared clock for views that must age without new data arriving.
import { useSyncExternalStore } from 'react'

const TICK_MS = 15_000

let current = new Date()
let timer: ReturnType<typeof setInterval> | null = null
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (timer === null) {
    current = new Date()
    timer = setInterval(() => {
      current = new Date()
      for (const notify of listeners) notify()
    }, TICK_MS)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && timer !== null) {
      clearInterval(timer)
      timer = null
    }
  }
}

function getSnapshot(): Date {
  return current
}

export function useNow(): Date {
  return useSyncExternalStore(subscribe, getSnapshot)
}
