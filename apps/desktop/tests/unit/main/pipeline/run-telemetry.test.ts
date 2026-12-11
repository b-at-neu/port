import { describe, expect, it } from 'vitest'
import { runTelemetryEvent, type RunTransition } from '@/main/pipeline/run-telemetry'
import { INTERRUPTED_REASONS, type InterruptedReason, type Run } from '@/utils/pipeline/ticket'
import { runOf } from '../../../support/tickets'

const START = Date.parse('2026-11-23T12:00:00.000Z')
const handback = { token: 'pr-opened', arg: null }

function transition(overrides: Partial<RunTransition> & { readonly after: Run }): RunTransition {
  return { change: { kind: 'quit' }, before: runOf(), reviewCycles: 2, openedAtMs: START, nowMs: START + 30_000, ...overrides }
}

function interrupted(reason: InterruptedReason, extra: Partial<Run> = {}): Run {
  return runOf({ endedAt: '2026-11-23T12:00:30.000Z', interruption: { reason, detail: null, at: '2026-11-23T12:00:30.000Z', resetsAt: null }, ...extra })
}

describe('runTelemetryEvent', () => {
  it('starts on a fresh run and on a resume, with the review cycle', () => {
    expect(runTelemetryEvent(transition({ change: { kind: 'run-start' }, before: null, after: runOf() }))).toEqual({ event: 'stage_started', props: { stage: 'impl', review_cycle: 2 } })
    const closed = interrupted('crash')
    expect(runTelemetryEvent(transition({ change: { kind: 'resumed', sessionKey: 's' as never }, before: closed, after: runOf() }))?.event).toBe('stage_started')
  })

  it('starts nothing for a launch that never got a worktree', () => {
    expect(runTelemetryEvent(transition({ change: { kind: 'run-start' }, before: null, after: runOf({ worktree: null, outcome: 'error' }) }))).toBeNull()
  })

  it('finishes handed_back with a hand-back and no_handback without one', () => {
    const done = runOf({ outcome: 'completed', endedAt: '2026-11-23T12:00:30.000Z' })
    expect(runTelemetryEvent(transition({ after: { ...done, handback } }))).toEqual({ event: 'stage_finished', props: { stage: 'impl', outcome: 'handed_back', duration: '10s-1m', review_cycle: 2 } })
    expect(runTelemetryEvent(transition({ after: done }))).toMatchObject({ event: 'stage_finished', props: { outcome: 'no_handback' } })
    expect(runTelemetryEvent(transition({ after: { ...done, outcome: 'error' } }))).toMatchObject({ props: { outcome: 'failed' } })
  })

  it('finishes with questions or blocked while the run stays open', () => {
    for (const kind of ['questions', 'blocked'] as const) {
      const outcome = { kind, detail: null, costUsd: null, resetsAt: null, worktree: 'kept', operatorJoined: false, handback: null } as const
      expect(runTelemetryEvent(transition({ change: { kind: 'handback', outcome }, after: runOf({ outcome: kind }) }))).toMatchObject({ event: 'stage_finished', props: { outcome: kind } })
    }
  })

  const MAPPED: Record<InterruptedReason, readonly [string, string]> = {
    'no-handback': ['stage_finished', 'no_handback'],
    error: ['stage_finished', 'failed'],
    'cleanup-failed': ['stage_finished', 'failed'],
    stopped: ['stage_interrupted', 'user_stopped'],
    quit: ['stage_interrupted', 'app_quit'],
    crash: ['stage_interrupted', 'crash_recovery'],
    'usage-limit': ['stage_interrupted', 'budget_gate'],
    network: ['stage_interrupted', 'network'],
    'superseded-by-merge': ['stage_interrupted', 'superseded'],
  }

  it.each(INTERRUPTED_REASONS)('maps the %s interruption', (reason) => {
    const [event, value] = MAPPED[reason]
    const emitted = runTelemetryEvent(transition({ after: interrupted(reason) }))
    expect(emitted?.event).toBe(event)
    expect(emitted?.props).toMatchObject(event === 'stage_finished' ? { outcome: value } : { reason: value })
  })

  it('finishes a cleanup failure handed_back when the run holds a hand-back', () => {
    expect(runTelemetryEvent(transition({ after: interrupted('cleanup-failed', { handback }) }))?.props).toMatchObject({ outcome: 'handed_back' })
  })

  it('reports nothing for an interruption applied to a run that is already closed', () => {
    expect(runTelemetryEvent(transition({ before: interrupted('quit'), after: interrupted('crash') }))).toBeNull()
  })

  it('measures from the open time, and falls back to the recorded start', () => {
    const after = interrupted('quit')
    expect(runTelemetryEvent(transition({ after, openedAtMs: START + 29_000 }))?.props).toMatchObject({ duration: '<10s' })
    expect(runTelemetryEvent(transition({ after, openedAtMs: null, nowMs: Date.parse(runOf().startedAt) + 3_600_001 }))?.props).toMatchObject({ duration: '1-4h' })
  })
})
