import { describe, expect, it } from 'vitest'
import type { HostedSessionSnapshot } from '@/types/hosting'
import { capHandbackText, isEndedRunTranscript, openHandbackOf } from '@/utils/stage/live'
import { runOf } from '../../../support/tickets'

describe('capHandbackText', () => {
  it('keeps text up to 120 characters and truncates beyond with an ellipsis', () => {
    expect(capHandbackText('x'.repeat(120))).toBe('x'.repeat(120))
    expect(capHandbackText('x'.repeat(121))).toBe(`${'x'.repeat(120)}…`)
  })
})

describe('isEndedRunTranscript', () => {
  const endedOverrides = { claudeSessionId: 'sdk-1', outcome: 'completed' as const, endedAt: '2026-01-01T00:00:00Z', worktree: null }

  it('ended run → true', () => {
    expect(isEndedRunTranscript('sdk-1', [runOf(endedOverrides)])).toBe(true)
  })

  it('open run → false', () => {
    expect(isEndedRunTranscript('sdk-1', [runOf({ claudeSessionId: 'sdk-1' })])).toBe(false)
  })

  it('blocked outcome (still open) → false', () => {
    expect(isEndedRunTranscript('sdk-1', [runOf({ claudeSessionId: 'sdk-1', outcome: 'blocked' })])).toBe(false)
  })

  it('questions outcome (still open) → false', () => {
    expect(isEndedRunTranscript('sdk-1', [runOf({ claudeSessionId: 'sdk-1', outcome: 'questions' })])).toBe(false)
  })

  it('no run with this session id → false', () => {
    expect(isEndedRunTranscript('sdk-1', [runOf({ claudeSessionId: 'other' })])).toBe(false)
  })

  it('empty run list → false', () => {
    expect(isEndedRunTranscript('sdk-1', [])).toBe(false)
  })
})

describe('openHandbackOf', () => {
  const ok = { subtype: 'success', isError: false, text: 'stopped', at: 'now' }
  const blocked = { kind: 'blocked', reason: 'no access', command: 'gh x', runId: 'r', at: 1 } as const
  const handedBack = { kind: 'handback', token: 'approved', arg: null, runId: 'r', at: 1 } as const

  it.each([
    ['a ready session that reported blocked', { phase: 'ready', lastResult: ok, recordedHandback: blocked }, { kind: 'blocked', reason: 'no access', command: 'gh x' }],
    ['a ready session that handed back', { phase: 'ready', lastResult: ok, recordedHandback: handedBack }, null],
    ['a ready session with nothing recorded', { phase: 'ready', lastResult: ok, recordedHandback: null }, null],
    ['a streaming session after blocked', { phase: 'streaming', lastResult: ok, recordedHandback: blocked }, null],
    ['a ready session with no result', { phase: 'ready', lastResult: null, recordedHandback: blocked }, null],
    ['a ready session with an error result', { phase: 'ready', lastResult: { ...ok, isError: true }, recordedHandback: blocked }, null],
  ] as const satisfies readonly (readonly [string, Pick<HostedSessionSnapshot, 'phase' | 'lastResult' | 'recordedHandback'>, unknown])[])('%s', (_name, session, expected) => {
    expect(openHandbackOf(session)).toEqual(expected)
  })
})
