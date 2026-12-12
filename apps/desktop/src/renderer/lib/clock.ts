// Shared clocks for views that must age without new data arriving — one timer per tick rate, running only while something subscribes.
import { useSyncExternalStore } from 'react'

interface Clock {
  readonly subscribe: (listener: () => void) => () => void
  readonly getSnapshot: () => Date
}

function clock(tickMs: number): Clock {
  let current = new Date()
  let timer: ReturnType<typeof setInterval> | null = null
  const listeners = new Set<() => void>()

  return {
    subscribe(listener) {
      listeners.add(listener)
      if (timer === null) {
        current = new Date()
        timer = setInterval(() => {
          current = new Date()
          for (const notify of listeners) notify()
        }, tickMs)
      }
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0 && timer !== null) {
          clearInterval(timer)
          timer = null
        }
      }
    },
    getSnapshot: () => current,
  }
}

const minuteClock = clock(15_000)
const secondClock = clock(1_000)

export function useNow(): Date {
  return useSyncExternalStore(minuteClock.subscribe, minuteClock.getSnapshot)
}

export function useSecondsNow(): Date {
  return useSyncExternalStore(secondClock.subscribe, secondClock.getSnapshot)
}
