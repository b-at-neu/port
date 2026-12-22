import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HostedQuery } from '@/main/platform/sdk'
import { DEFAULT_METER_THRESHOLDS, readPlanUsage } from '@/main/sessions/hosting/plan-usage'

const RESETS = '2026-12-12T18:30:00.000Z'

function answer(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    rate_limits_available: true,
    rate_limits: {
      five_hour: { utilization: 87, utilization_precise: 87.2, resets_at: RESETS },
      seven_day: { utilization: 10, resets_at: RESETS },
      meter: { show_from: 70, warning: 75, critical: 90 },
      limits: [],
    },
    ...overrides,
  }
}

function withLimits(patch: { five_hour?: unknown; meter?: unknown }): Record<string, unknown> {
  const base = answer()
  return { ...base, rate_limits: { ...(base['rate_limits'] as Record<string, unknown>), ...patch } }
}

function queryReturning(call: () => Promise<unknown>): HostedQuery {
  return { usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: call } as unknown as HostedQuery
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('readPlanUsage', () => {
  it('narrows a valid answer', async () => {
    const result = await readPlanUsage(queryReturning(() => Promise.resolve(answer())), 'k')
    expect(result).toEqual({ fiveHour: { percent: 87, resetsAt: RESETS }, meter: { warning: 75, critical: 90 } })
  })

  it('uses a valid custom meter from the server', async () => {
    const result = await readPlanUsage(queryReturning(() => Promise.resolve(withLimits({ meter: { warning: 60, critical: 80 } }))), 'k')
    expect(result?.meter).toEqual({ warning: 60, critical: 80 })
  })

  it.each([
    { name: 'missing meter', value: withLimits({ meter: null }) },
    { name: 'out-of-order thresholds', value: withLimits({ meter: { warning: 95, critical: 90 } }) },
    { name: 'threshold above 100', value: withLimits({ meter: { warning: 75, critical: 120 } }) },
  ])('falls back to defaults for $name', async ({ value }) => {
    const result = await readPlanUsage(queryReturning(() => Promise.resolve(value)), 'k')
    expect(result?.meter).toEqual(DEFAULT_METER_THRESHOLDS)
  })

  it.each([
    { name: 'rate limits unavailable', value: answer({ rate_limits_available: false }) },
    { name: 'rate_limits null', value: answer({ rate_limits: null }) },
    { name: 'not a record', value: 'nope' },
  ])('is null for $name', async ({ value }) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(await readPlanUsage(queryReturning(() => Promise.resolve(value)), 'k')).toBeNull()
  })

  it.each([
    { name: 'five_hour not a record', value: withLimits({ five_hour: null }), expectedPercent: 0, expectedResetsAt: null },
    { name: 'missing utilization', value: withLimits({ five_hour: { resets_at: RESETS } }), expectedPercent: 0, expectedResetsAt: RESETS },
    { name: 'non-numeric utilization', value: withLimits({ five_hour: { utilization: '87', resets_at: RESETS } }), expectedPercent: 0, expectedResetsAt: RESETS },
    { name: 'negative utilization', value: withLimits({ five_hour: { utilization: -1, resets_at: RESETS } }), expectedPercent: 0, expectedResetsAt: RESETS },
    { name: 'unparseable resets_at', value: withLimits({ five_hour: { utilization: 87, resets_at: 'soon' } }), expectedPercent: 87, expectedResetsAt: null },
  ])('treats $name as 0%', async ({ value, expectedPercent, expectedResetsAt }) => {
    const result = await readPlanUsage(queryReturning(() => Promise.resolve(value)), 'k')
    expect(result).toEqual({ fiveHour: { percent: expectedPercent, resetsAt: expectedResetsAt }, meter: DEFAULT_METER_THRESHOLDS })
  })

  it('is null when the call throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(await readPlanUsage(queryReturning(() => Promise.reject(new Error('boom'))), 'k')).toBeNull()
    expect(warn).toHaveBeenCalledOnce()
  })

  it('is null when the method is missing', async () => {
    expect(await readPlanUsage({} as unknown as HostedQuery, 'k')).toBeNull()
  })

  it('is null when the call times out', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(await readPlanUsage(queryReturning(() => new Promise(() => undefined)), 'k', 5)).toBeNull()
  })
})
