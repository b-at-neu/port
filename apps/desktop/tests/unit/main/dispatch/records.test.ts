import { describe, expect, it } from 'vitest'
import type { StageRecord } from '@/types/dispatch'
import type { StageOutcome } from '@/types/stage-session'
import type { TickActionable } from '@/types/tick'
import { REDISPATCH_FLOOR_MS, SETTLE_GRACE_MS, emptyRepoState, selectDispatches, stageLivenessOf } from '@/main/dispatch/records'

const NOW = new Date('2026-01-01T01:00:00.000Z')
const ago = (ms: number): string => new Date(NOW.getTime() - ms).toISOString()

describe('stageLivenessOf — unknown vs null vs object', () => {
  it('state undefined returns unknown — no entry yet for this repository', () => {
    expect(stageLivenessOf('#', undefined, [], new Set(), [], NOW)).toBe('unknown')
  })

  it('ownershipRead: false returns unknown — first tick before readOwnership has returned', () => {
    const state = emptyRepoState()
    expect(state.ownershipRead).toBe(false)
    expect(stageLivenessOf('#', state, [], new Set(), [], NOW)).toBe('unknown')
  })

  it('ownershipRead: true, owner: none returns null — read and confirmed not ours', () => {
    const state = { ...emptyRepoState(), ownershipRead: true, owner: 'none' as const }
    expect(stageLivenessOf('#', state, [], new Set(), [], NOW)).toBeNull()
  })

  it('ownershipRead: true, owner: app returns the live/interrupted object', () => {
    const state = { ...emptyRepoState(), ownershipRead: true, owner: 'app' as const }
    const result = stageLivenessOf('#', state, [], new Set(), [], NOW)
    expect(result).toEqual({ live: [], interrupted: [] })
  })
})

const OUTCOME: StageOutcome = { kind: 'completed', detail: null, costUsd: null, resetsAt: null, worktree: 'removed', operatorJoined: false, handback: null }

const CANDIDATE: TickActionable = { number: 7, kind: 'pull-request', stage: 'revise', mode: 'revise', agent: 'revise', unchecked: false, stackedOn: null, cycle: null }

function record(overrides: Partial<StageRecord>): StageRecord {
  const base: StageRecord = { runId: 'r', sessionKey: null, agent: 'revise', stage: 'revise', number: 7, kind: 'pull-request', state: 'ended', at: ago(10_000), endedAt: ago(1_000), detail: null, outcome: OUTCOME, claudeSessionId: null, operatorJoinedAt: null, leftover: null }
  return { ...base, ...overrides }
}

function kept(recent: readonly StageRecord[], pendingNumbers: ReadonlySet<number> = new Set()): boolean {
  return selectDispatches({ dispatchable: [CANDIDATE], recent, pendingNumbers, now: NOW }).length === 1
}

describe('selectDispatches', () => {
  it.each([
    ['no matching record', [], new Set<number>(), true],
    ['a started run', [record({ state: 'started', endedAt: null, outcome: null })], new Set<number>(), false],
    ['an ended, classified run a second ago', [record({})], new Set<number>(), true],
    ['an ended, unclassified run inside the grace', [record({ outcome: null, endedAt: ago(SETTLE_GRACE_MS - 1) })], new Set<number>(), false],
    ['an ended, unclassified run at the grace', [record({ outcome: null, endedAt: ago(SETTLE_GRACE_MS) })], new Set<number>(), true],
    ['an ended, classified run with a pending write', [record({})], new Set([7]), false],
    ['a failed run inside the floor', [record({ state: 'failed', at: ago(10_000), endedAt: null, outcome: null })], new Set<number>(), false],
    ['a failed run at the floor', [record({ state: 'failed', at: ago(REDISPATCH_FLOOR_MS), endedAt: null, outcome: null })], new Set<number>(), true],
    ['a failed run inside the floor whose leftover was discarded', [record({ state: 'failed', at: ago(10_000), endedAt: null, outcome: null, leftover: { path: '/w/7-x', discarded: true } })], new Set<number>(), true],
    ['a failed run inside the floor with its leftover still on disk', [record({ state: 'failed', at: ago(10_000), endedAt: null, outcome: null, leftover: { path: '/w/7-x', discarded: false } })], new Set<number>(), false],
    ['a failed run inside the floor with a pending write', [record({ state: 'failed', at: ago(10_000), endedAt: null, outcome: null })], new Set([7]), false],
    ['a failed run at the floor with a pending write', [record({ state: 'failed', at: ago(REDISPATCH_FLOOR_MS), endedAt: null, outcome: null })], new Set([7]), true],
    ['a different agent on the same number', [record({ agent: 'review', state: 'started', endedAt: null, outcome: null })], new Set<number>(), true],
    ['an older failed run and a newer settled one', [record({ state: 'failed', at: ago(20_000), endedAt: null, outcome: null }), record({ at: ago(10_000) })], new Set<number>(), true],
    ['an older settled run and a newer failed one', [record({ at: ago(20_000) }), record({ state: 'failed', at: ago(10_000), endedAt: null, outcome: null })], new Set<number>(), false],
  ] as const)('%s', (_name, recent, pending, expected) => {
    expect(kept(recent, pending)).toBe(expected)
  })
})
