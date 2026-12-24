import { describe, expect, it } from 'vitest'
import type { PlanUsage } from '@/types/hosting'
import { pickPlanUsage } from '@/main/sessions/hosting/plan-usage-aggregate'

const METER = { warning: 75, critical: 90 } as const

const NOW = new Date('2026-12-24T18:00:00.000Z')
const RESETS_FUTURE = '2026-12-24T18:50:00.000Z'
const RESETS_OLDER = '2026-12-24T17:50:00.000Z'
const RESETS_EXPIRED = '2026-12-24T17:30:00.000Z'

function usage(percent: number, resetsAt: string | null = RESETS_FUTURE): PlanUsage {
  return { fiveHour: { percent, resetsAt }, meter: METER }
}

describe('pickPlanUsage', () => {
  it.each([
    {
      name: 'single reading',
      readings: [usage(50)],
      held: null,
      expected: usage(50),
    },
    {
      name: 'two readings same window — higher percent wins',
      readings: [usage(40), usage(70)],
      held: null,
      expected: usage(70),
    },
    {
      name: 'held higher than fresh same window — held holds, no backwards step',
      readings: [usage(50)],
      held: usage(80),
      expected: usage(80),
    },
    {
      name: 'newer window with lower percent supersedes held',
      readings: [usage(30, RESETS_FUTURE)],
      held: usage(80, RESETS_OLDER),
      expected: usage(30, RESETS_FUTURE),
    },
    {
      name: 'expired held dropped — fresh reading wins',
      readings: [usage(50)],
      held: usage(99, RESETS_EXPIRED),
      expected: usage(50),
    },
    {
      name: 'all-null resetsAt — highest percent wins',
      readings: [usage(30, null), usage(60, null)],
      held: null,
      expected: usage(60, null),
    },
    {
      name: 'empty readings with valid held — held returned',
      readings: [],
      held: usage(55),
      expected: usage(55),
    },
    {
      name: 'empty readings with expired held — null',
      readings: [],
      held: usage(99, RESETS_EXPIRED),
      expected: null,
    },
    {
      name: 'malformed resetsAt — inWindow empty, falls back to highest percent across all candidates',
      readings: [{ fiveHour: { percent: 55, resetsAt: 'not-a-date' }, meter: METER }],
      held: null,
      expected: { fiveHour: { percent: 55, resetsAt: 'not-a-date' }, meter: METER },
    },
  ])('$name', ({ readings, held, expected }) => {
    expect(pickPlanUsage(readings, held, NOW)).toEqual(expected)
  })

  it('empty readings with absent held — null', () => {
    expect(pickPlanUsage([], null, NOW)).toBeNull()
  })

  it('all readings null — returns null when no held', () => {
    expect(pickPlanUsage([null, null], null, NOW)).toBeNull()
  })

  it('ties on percent stable — first candidate wins', () => {
    const a = { fiveHour: { percent: 50, resetsAt: RESETS_FUTURE }, meter: METER }
    const b = { fiveHour: { percent: 50, resetsAt: RESETS_FUTURE }, meter: { warning: 60, critical: 80 } }
    expect(pickPlanUsage([a, b], null, NOW)).toBe(a)
  })
})
