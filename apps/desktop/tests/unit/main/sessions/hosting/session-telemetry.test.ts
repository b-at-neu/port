import { describe, expect, it } from 'vitest'
import { sessionKindOf, sessionOutcomeOf } from '@/main/sessions/hosting/session-telemetry'
import type { SessionEndReason } from '@/types/hosting'

describe('sessionKindOf', () => {
  it('is stage, flow or interactive', () => {
    expect(sessionKindOf({ stage: {} as never, flow: null })).toBe('stage')
    expect(sessionKindOf({ stage: null, flow: {} as never })).toBe('flow')
    expect(sessionKindOf({ stage: null, flow: null })).toBe('interactive')
  })
})

describe('sessionOutcomeOf', () => {
  const REASONS: Record<SessionEndReason, string> = {
    completed: 'completed',
    closed: 'interrupted',
    'exit-nonzero': 'failed',
    signal: 'failed',
    'process-error': 'failed',
    'stream-error': 'failed',
    'resume-rejected': 'failed',
  }

  it.each(Object.entries(REASONS))('maps %s to %s', (reason, outcome) => {
    expect(sessionOutcomeOf({ reason: reason as SessionEndReason })).toBe(outcome)
  })

  it('maps a missing end to failed', () => {
    expect(sessionOutcomeOf(null)).toBe('failed')
  })
})
