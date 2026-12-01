import { describe, expect, it } from 'vitest'
import { freshnessTone, sourceFreshness, worstFreshness } from '@/renderer/app/freshness-model'
import type { Freshness } from '@/renderer/app/freshness-model'
import type { SourceHealth } from '@/types/board'

const NOW = new Date('2026-01-01T12:00:00.000Z')
const BASE = 60_000

function ago(ms: number): string {
  return new Date(NOW.getTime() - ms).toISOString()
}

function health(overrides: Partial<SourceHealth>): SourceHealth {
  return { lastSuccessAt: null, lastAttemptAt: null, consecutiveFailures: 0, lastError: null, intervalMs: BASE, deferredUntil: null, ...overrides }
}

const FUTURE = new Date(NOW.getTime() + 300_000).toISOString()
const PAST = new Date(NOW.getTime() - 300_000).toISOString()

describe('sourceFreshness', () => {
  it.each([
    { name: 'fresh', health: health({ lastSuccessAt: ago(30_000) }), kind: 'fresh', tone: 'success' },
    { name: 'exactly 2x is still fresh', health: health({ lastSuccessAt: ago(2 * BASE) }), kind: 'fresh', tone: 'success' },
    { name: 'late', health: health({ lastSuccessAt: ago(3 * BASE) }), kind: 'late', tone: 'attention' },
    { name: 'stale', health: health({ lastSuccessAt: ago(6 * BASE) }), kind: 'stale', tone: 'danger' },
    { name: 'failing with a prior read', health: health({ lastSuccessAt: ago(10_000), consecutiveFailures: 1 }), kind: 'failing', tone: 'danger' },
    { name: 'failing never read', health: health({ consecutiveFailures: 2 }), kind: 'failing', tone: 'danger' },
    { name: 'deferred active', health: health({ lastSuccessAt: ago(10 * BASE), consecutiveFailures: 1, deferredUntil: FUTURE }), kind: 'deferred', tone: 'attention' },
    { name: 'deferred expired and not failing falls to the age rule', health: health({ lastSuccessAt: ago(3 * BASE), deferredUntil: PAST }), kind: 'late', tone: 'attention' },
    { name: 'deferred expired and failing is failing', health: health({ lastSuccessAt: ago(10_000), consecutiveFailures: 1, deferredUntil: PAST }), kind: 'failing', tone: 'danger' },
    { name: 'never read', health: health({}), kind: 'never-read', tone: 'idle' },
    { name: 'unparseable lastSuccessAt', health: health({ lastSuccessAt: 'not a date' }), kind: 'never-read', tone: 'idle' },
  ] as const)('$name', ({ health: input, kind, tone }) => {
    const freshness = sourceFreshness(input, BASE, NOW)
    expect(freshness.kind).toBe(kind)
    expect(freshnessTone(freshness)).toBe(tone)
  })

  it('measures against the base interval, not the backed-off one', () => {
    expect(sourceFreshness(health({ lastSuccessAt: ago(6 * BASE), intervalMs: 100 * BASE }), BASE, NOW).kind).toBe('stale')
  })
})

describe('worstFreshness', () => {
  const fresh: Freshness = { kind: 'fresh', ageMs: 1_000 }
  const late: Freshness = { kind: 'late', ageMs: 200_000 }
  const olderLate: Freshness = { kind: 'late', ageMs: 400_000 }
  const stale: Freshness = { kind: 'stale', ageMs: 500_000 }

  it.each([
    { name: 'danger beats attention', list: [late, stale, fresh], expected: stale },
    { name: 'a tie picks the older age', list: [late, olderLate], expected: olderLate },
    { name: 'attention beats idle', list: [{ kind: 'never-read' }, late], expected: late },
    { name: 'idle beats success', list: [fresh, { kind: 'never-read' }], expected: { kind: 'never-read' } },
  ] as const)('$name', ({ list, expected }) => {
    expect(worstFreshness(list)).toEqual(expected)
  })

  it('returns null for an empty list', () => {
    expect(worstFreshness([])).toBeNull()
  })
})
