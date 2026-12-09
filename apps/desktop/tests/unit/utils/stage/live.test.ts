import { describe, expect, it } from 'vitest'
import type { HostedSessionSnapshot } from '@/types/hosting'
import { capHandbackText, openHandbackOf } from '@/utils/stage/live'

describe('capHandbackText', () => {
  it('keeps text up to 120 characters and truncates beyond with an ellipsis', () => {
    expect(capHandbackText('x'.repeat(120))).toBe('x'.repeat(120))
    expect(capHandbackText('x'.repeat(121))).toBe(`${'x'.repeat(120)}…`)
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
