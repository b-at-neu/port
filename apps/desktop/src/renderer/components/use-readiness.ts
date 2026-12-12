import { useCallback, useMemo, useState, useSyncExternalStore } from 'react'
import { READ_TIMEOUT_MS, readinessOf } from '@/renderer/components/readiness'
import type { Dependency, Readiness } from '@/renderer/components/readiness'

interface UseReadiness {
  readonly readiness: Readiness
  readonly retry: () => void
  /** Restarts only the clock, for a screen whose read starts later than its mount, such as a search submit. */
  readonly restart: () => void
}

/** The deadline is a store, not an effect: the timer is armed only while a dependency is pending, and `retry` restarts the 15 seconds. */
export function useReadiness(deps: readonly Dependency[], retries: readonly (() => unknown)[]): UseReadiness {
  const [startedAt, setStartedAt] = useState(() => Date.now())
  const deadline = startedAt + READ_TIMEOUT_MS
  const pending = deps.some((dep) => dep.kind === 'pending')
  const subscribe = useMemo(
    () => (notify: () => void) => {
      if (!pending) return () => undefined
      const timer = setTimeout(notify, Math.max(0, deadline - Date.now()))
      return () => clearTimeout(timer)
    },
    [pending, deadline],
  )
  const timedOut = useSyncExternalStore(subscribe, () => Date.now() >= deadline)
  const restart = useCallback(() => {
    setStartedAt(Date.now())
  }, [])
  const retry = useCallback(() => {
    for (const run of retries) void run()
    restart()
  }, [retries, restart])
  return { readiness: readinessOf(deps, timedOut), retry, restart }
}
