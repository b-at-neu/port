import { describe, expect, it } from 'vitest'
import type { SessionPhase } from '@/types/hosting'
import { composerActions, controlsDisabledReason } from '@/renderer/session/model'
import { CONTROLS_CLOSING_REASON, CONTROLS_ENDED_REASON, CONTROLS_STAGE_REASON, CONTROLS_STARTING_REASON } from '@/renderer/session/controls-copy'

describe('composerActions', () => {
  const table: ReadonlyArray<readonly [SessionPhase, boolean, ReturnType<typeof composerActions>]> = [
    ['starting', false, { send: 'send', stop: null }],
    ['starting', true, { send: 'send', stop: null }],
    ['ready', false, { send: 'send', stop: null }],
    ['ready', true, { send: 'send', stop: null }],
    ['streaming', false, { send: null, stop: 'enabled' }],
    ['streaming', true, { send: 'queue', stop: 'enabled' }],
    ['interrupting', false, { send: null, stop: 'stopping' }],
    ['interrupting', true, { send: 'queue', stop: 'stopping' }],
    ['closing', false, { send: null, stop: null }],
    ['closing', true, { send: null, stop: null }],
    ['ended', false, { send: null, stop: null }],
    ['ended', true, { send: null, stop: null }],
  ]

  it.each(table)('%s with draft=%s', (phase, hasDraft, expected) => {
    expect(composerActions(phase, hasDraft)).toEqual(expected)
  })
})

describe('controlsDisabledReason', () => {
  const stage = { agent: 'impl', number: 1, kind: 'issue' } as const

  it('names the pipeline for a stage session, whatever the phase', () => {
    for (const phase of ['starting', 'ready', 'streaming', 'interrupting', 'closing', 'ended'] as const) {
      expect(controlsDisabledReason(phase, stage)).toBe(CONTROLS_STAGE_REASON)
    }
  })

  it('names the phase for an own session', () => {
    expect(controlsDisabledReason('starting', null)).toBe(CONTROLS_STARTING_REASON)
    expect(controlsDisabledReason('closing', null)).toBe(CONTROLS_CLOSING_REASON)
    expect(controlsDisabledReason('ended', null)).toBe(CONTROLS_ENDED_REASON)
    expect(controlsDisabledReason('ready', null)).toBeNull()
    expect(controlsDisabledReason('streaming', null)).toBeNull()
    expect(controlsDisabledReason('interrupting', null)).toBeNull()
  })
})
