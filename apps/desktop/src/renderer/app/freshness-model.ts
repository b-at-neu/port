// Pure freshness of one integration read — the single place the dot's thresholds live.
import type { SourceHealth } from '@/types/board'
import { isDeferred } from '@/types/board'
import type { ConnectionLine } from '@/types/settings'

export const LATE_FACTOR = 2
export const STALE_FACTOR = 5

export type Freshness =
  | { readonly kind: 'never-read' }
  | { readonly kind: 'fresh' | 'late' | 'stale'; readonly ageMs: number }
  | { readonly kind: 'failing'; readonly ageMs: number | null }
  | { readonly kind: 'deferred'; readonly ageMs: number | null; readonly until: string }

type Tone = ConnectionLine['tone']

export const TONE_RANK: Readonly<Record<Tone, number>> = { danger: 3, attention: 2, idle: 1, success: 0 }

function readAge(health: SourceHealth, now: Date): number | null {
  if (health.lastSuccessAt === null) return null
  const at = Date.parse(health.lastSuccessAt)
  return Number.isNaN(at) ? null : now.getTime() - at
}

/** First matching rule wins. A rate-limited read also counts a failure, so the deferral is checked first; the base interval is used because backoff doubles `intervalMs` and would hide staleness. */
export function sourceFreshness(health: SourceHealth, baseIntervalMs: number, now: Date): Freshness {
  const ageMs = readAge(health, now)
  if (health.deferredUntil !== null && isDeferred(health, now)) return { kind: 'deferred', ageMs, until: health.deferredUntil }
  if (health.consecutiveFailures > 0) return { kind: 'failing', ageMs }
  if (ageMs === null) return { kind: 'never-read' }
  if (ageMs > baseIntervalMs * STALE_FACTOR) return { kind: 'stale', ageMs }
  if (ageMs > baseIntervalMs * LATE_FACTOR) return { kind: 'late', ageMs }
  return { kind: 'fresh', ageMs }
}

export function freshnessTone(freshness: Freshness): Tone {
  switch (freshness.kind) {
    case 'fresh':
      return 'success'
    case 'late':
    case 'deferred':
      return 'attention'
    case 'stale':
    case 'failing':
      return 'danger'
    case 'never-read':
      return 'idle'
  }
}

function ageOf(freshness: Freshness): number {
  return freshness.kind === 'never-read' || freshness.ageMs === null ? Infinity : freshness.ageMs
}

/** The highest-ranked level; a tie picks the oldest age. `null` for an empty list. */
export function worstFreshness(list: readonly Freshness[]): Freshness | null {
  let worst: Freshness | null = null
  for (const candidate of list) {
    if (worst === null) {
      worst = candidate
      continue
    }
    const rank = TONE_RANK[freshnessTone(candidate)] - TONE_RANK[freshnessTone(worst)]
    if (rank > 0 || (rank === 0 && ageOf(candidate) > ageOf(worst))) worst = candidate
  }
  return worst
}
