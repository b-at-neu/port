import { describe, expect, it } from 'vitest'
import type { HostedSessionSnapshot, SessionRateLimit } from '@/types/hosting'
import { sessionElapsedMs, usageMeterOf } from '@/renderer/session/controls-model'

const NOW = new Date('2026-01-01T12:00:00.000Z')
const iso = (minutesFromNow: number) => new Date(NOW.getTime() + minutesFromNow * 60_000).toISOString()

function reading(overrides: Partial<SessionRateLimit>): SessionRateLimit {
  return { status: 'warning', window: 'five-hour', resetsAt: iso(60), observedAt: iso(-5), ...overrides }
}

function withReading(rateLimit: SessionRateLimit | null): Pick<HostedSessionSnapshot, 'rateLimit'> {
  return { rateLimit }
}

describe('usageMeterOf', () => {
  it('is null with no reading', () => {
    expect(usageMeterOf([], NOW)).toBeNull()
    expect(usageMeterOf([withReading(null)], NOW)).toBeNull()
  })

  it('takes the newest reading across sessions', () => {
    const older = reading({ window: 'five-hour', observedAt: iso(-10) })
    const newer = reading({ status: 'rejected', window: 'weekly', observedAt: iso(-1) })
    expect(usageMeterOf([withReading(newer), withReading(older)], NOW)).toEqual({ status: 'rejected', window: 'weekly', resetsAt: newer.resetsAt })
    expect(usageMeterOf([withReading(older), withReading(newer)], NOW)?.window).toBe('weekly')
  })

  it('keeps an allowed reading', () => {
    expect(usageMeterOf([withReading(reading({ status: 'allowed' }))], NOW)?.status).toBe('allowed')
  })

  it('is null once the reset time has passed', () => {
    expect(usageMeterOf([withReading(reading({ resetsAt: iso(-1) }))], NOW)).toBeNull()
  })

  it('keeps a reading with no reset time', () => {
    expect(usageMeterOf([withReading(reading({ resetsAt: null }))], NOW)).toEqual({ status: 'warning', window: 'five-hour', resetsAt: null })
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
