import { describe, expect, it } from 'vitest'
import type { HostedSessionSnapshot, PlanUsage, SessionRateLimit } from '@/types/hosting'
import type { SessionModels } from '@/utils/hosting/controls'
import { modelDisplayName, readableModelId, sessionElapsedMs, usageMeterOf } from '@/renderer/session/controls-model'

const NOW = new Date('2026-01-01T12:00:00.000Z')
const iso = (minutesFromNow: number) => new Date(NOW.getTime() + minutesFromNow * 60_000).toISOString()

function reading(overrides: Partial<SessionRateLimit>): SessionRateLimit {
  return { status: 'warning', window: 'five-hour', resetsAt: iso(60), observedAt: iso(-5), ...overrides }
}

function withReading(rateLimit: SessionRateLimit | null): Pick<HostedSessionSnapshot, 'rateLimit'> {
  return { rateLimit }
}

function plan(percent: number, resetsInMinutes: number | null = 120): PlanUsage {
  return { fiveHour: { percent, resetsAt: resetsInMinutes !== null ? iso(resetsInMinutes) : null }, meter: { warning: 75, critical: 90 } }
}

describe('usageMeterOf', () => {
  it('is null with no reading', () => {
    expect(usageMeterOf([], null, NOW)).toBeNull()
    expect(usageMeterOf([withReading(null)], null, NOW)).toBeNull()
  })

  it('takes the newest reading across sessions', () => {
    const older = reading({ window: 'five-hour', observedAt: iso(-10) })
    const newer = reading({ status: 'rejected', window: 'weekly', observedAt: iso(-1) })
    expect(usageMeterOf([withReading(newer), withReading(older)], null, NOW)).toEqual({ status: 'rejected', window: 'weekly', resetsAt: newer.resetsAt, bar: null })
    expect(usageMeterOf([withReading(older), withReading(newer)], null, NOW)?.window).toBe('weekly')
  })

  it('keeps an allowed reading', () => {
    expect(usageMeterOf([withReading(reading({ status: 'allowed' }))], null, NOW)?.status).toBe('allowed')
  })

  it('is null once the reset time has passed', () => {
    expect(usageMeterOf([withReading(reading({ resetsAt: iso(-1) }))], null, NOW)).toBeNull()
  })

  it('keeps a reading with no reset time', () => {
    expect(usageMeterOf([withReading(reading({ resetsAt: null }))], null, NOW)).toEqual({ status: 'warning', window: 'five-hour', resetsAt: null, bar: null })
  })
})

describe('usageMeterOf with a plan reading', () => {
  const none = [withReading(null)]

  it.each([
    { percent: 72, level: 'normal', status: 'allowed', barPercent: 72 },
    { percent: 82, level: 'warning', status: 'allowed', barPercent: 82 },
    { percent: 93, level: 'critical', status: 'warning', barPercent: 93 },
    { percent: 100, level: 'critical', status: 'rejected', barPercent: 100 },
    { percent: 140, level: 'critical', status: 'rejected', barPercent: 100 },
  ])('shows $percent% as $level with status $status', ({ percent, level, status, barPercent }) => {
    const meter = usageMeterOf(none, plan(percent), NOW)
    expect(meter?.status).toBe(status)
    expect(meter?.bar?.level).toBe(level)
    expect(meter?.bar?.percent).toBe(barPercent)
    expect(meter?.window).toBe('five-hour')
  })

  it('shows a normal bar below the warning threshold', () => {
    const meter = usageMeterOf(none, plan(40), NOW)
    expect(meter?.status).toBe('allowed')
    expect(meter?.bar?.level).toBe('normal')
    expect(meter?.bar?.percent).toBe(40)
  })

  it('lets a weekly rejection outrank the bar', () => {
    const weekly = reading({ status: 'rejected', window: 'weekly' })
    expect(usageMeterOf([withReading(weekly)], plan(82), NOW)).toEqual({ status: 'rejected', window: 'weekly', resetsAt: weekly.resetsAt, bar: null })
  })

  it('falls back to the event once the plan reset has passed', () => {
    expect(usageMeterOf([withReading(reading({ status: 'allowed' }))], plan(82, -1), NOW)?.bar).toBeNull()
    expect(usageMeterOf(none, plan(82, -1), NOW)).toBeNull()
  })

  it('treats a null reset time as not expired', () => {
    const meter = usageMeterOf(none, plan(82, null), NOW)
    expect(meter?.bar?.percent).toBe(82)
    expect(meter?.resetsAt).toBeNull()
  })

  it('treats a 5-hour rejection as reached and shows 100%', () => {
    const meter = usageMeterOf([withReading(reading({ status: 'rejected' }))], plan(40), NOW)
    expect(meter?.status).toBe('rejected')
    expect(meter?.bar?.percent).toBe(100)
  })
})

type ElapsedInput = Pick<HostedSessionSnapshot, 'phase' | 'startedAt' | 'lastResult' | 'usage'>

function elapsedInput(phase: HostedSessionSnapshot['phase'], options: { readonly resultAt?: string; readonly usageAt?: string }): ElapsedInput {
  return {
    phase,
    startedAt: iso(-30),
    lastResult: options.resultAt === undefined ? null : { subtype: 'success', isError: false, text: null, at: options.resultAt },
    usage: options.usageAt === undefined ? null : ({ observedAt: options.usageAt } as ElapsedInput['usage']),
  }
}

describe('sessionElapsedMs', () => {
  it('counts a running session up to now', () => {
    expect(sessionElapsedMs(elapsedInput('streaming', {}), NOW)).toBe(30 * 60_000)
  })

  it('counts an ended session up to its last result', () => {
    expect(sessionElapsedMs(elapsedInput('ended', { resultAt: iso(-10), usageAt: iso(-5) }), NOW)).toBe(20 * 60_000)
  })

  it('falls back to the usage reading when there is no result', () => {
    expect(sessionElapsedMs(elapsedInput('ended', { usageAt: iso(-5) }), NOW)).toBe(25 * 60_000)
  })

  it('is null for an ended session with neither', () => {
    expect(sessionElapsedMs(elapsedInput('ended', {}), NOW)).toBeNull()
  })
})

describe('readableModelId', () => {
  it.each([
    ['claude-opus-5-5', 'Opus 5.5'],
    ['claude-sonnet-5-5', 'Sonnet 5.5'],
    ['claude-haiku-5-5', 'Haiku 5.5'],
    ['claude-haiku-4-5-20251001', 'Haiku 4.5'],
    ['claude-3-5-haiku-20241022', 'Haiku 3.5'],
    ['claude-opus-5-5[1m]', 'Opus 5.5 (1M context)'],
    ['opus', 'Opus'],
    ['my-proxy-model', 'my-proxy-model'],
    ['claude-5-5', 'claude-5-5'],
  ])('reads %s as %s', (id, expected) => {
    expect(readableModelId(id)).toBe(expected)
  })
})

describe('modelDisplayName', () => {
  const ready: SessionModels = {
    kind: 'ready',
    models: [{ value: 'opus', displayName: 'Opus (latest)', efforts: [] }],
  } as unknown as SessionModels
  const pending = { kind: 'pending' } as SessionModels
  const unavailable = { kind: 'unavailable', message: 'offline' } as SessionModels

  it('reads no model as Default', () => {
    expect(modelDisplayName(ready, null)).toBe('Default')
  })

  it('prefers the list display name on an exact match', () => {
    expect(modelDisplayName(ready, 'opus')).toBe('Opus (latest)')
  })

  it.each([
    ['ready', ready],
    ['pending', pending],
    ['unavailable', unavailable],
  ])('falls back to the readable form when the list is %s', (_kind, models) => {
    expect(modelDisplayName(models, 'claude-opus-5-5')).toBe('Opus 5.5')
  })
})
