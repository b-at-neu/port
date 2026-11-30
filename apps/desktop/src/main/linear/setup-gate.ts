import type { LinearContext } from '@/main/linear/client'
import { checkLinearSetup } from '@/main/linear/setup'
import type { Platform } from '@/main/platform'
import type { LinearSetupGate, LinearSetupResult, LinearSetupSubject } from '@/types/linear'

const FAILED_TTL_MS = 5 * 60_000
const UNAVAILABLE_TTL_MS = 60_000
const INVALIDATING = ['unauthenticated', 'forbidden', 'graphql', 'unparseable']

interface Entry {
  readonly result: LinearSetupResult
  readonly at: number
}

function keyOf(subject: LinearSetupSubject): string {
  return [subject.ticketPrefix, ...subject.displayVocabulary.labels.map((label) => label.name)].join('\u0000')
}

/** Passed holds until invalidated; failed and unavailable expire so a fixed team or a recovered network unblocks on its own. */
export function createLinearSetupGate(ctx: LinearContext & Pick<Platform, 'clock'>): LinearSetupGate {
  const cache = new Map<string, Entry>()
  const inFlight = new Map<string, Promise<LinearSetupResult>>()
  // The check's own reads must not report back, or a failing check would invalidate itself.
  const reads: LinearContext & Pick<Platform, 'clock'> = { secrets: ctx.secrets, env: ctx.env, linearHttp: ctx.linearHttp, clock: ctx.clock }

  function fresh(entry: Entry): boolean {
    switch (entry.result.kind) {
      case 'passed':
        return true
      case 'failed':
        return ctx.clock.now().getTime() - entry.at < FAILED_TTL_MS
      case 'unavailable':
        return ctx.clock.now().getTime() - entry.at < UNAVAILABLE_TTL_MS
    }
  }

  function run(subject: LinearSetupSubject): Promise<LinearSetupResult> {
    const key = keyOf(subject)
    const existing = inFlight.get(key)
    if (existing !== undefined) return existing
    const started = checkLinearSetup(reads, subject)
      .then((result) => {
        cache.set(key, { result, at: ctx.clock.now().getTime() })
        return result
      })
      .finally(() => inFlight.delete(key))
    inFlight.set(key, started)
    return started
  }

  async function verdict(subject: LinearSetupSubject): Promise<LinearSetupResult | null> {
    if (subject.tracker !== 'linear') return null
    const cached = cache.get(keyOf(subject))
    return cached !== undefined && fresh(cached) ? cached.result : run(subject)
  }

  function invalidate(): void {
    cache.clear()
  }

  function failed(kind: string): void {
    if (INVALIDATING.includes(kind)) invalidate()
  }

  return { verdict, run, invalidate, failed }
}
