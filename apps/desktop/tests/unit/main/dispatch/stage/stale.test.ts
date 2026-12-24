import { describe, expect, it } from 'vitest'
import type { InterruptedStage } from '@/types/stage'
import type { RepositoryState } from '@/types/state'
import { staleInterrupted } from '@/main/dispatch/stage/stale'

function entryOf(agent: InterruptedStage['agent'], overrides: Partial<InterruptedStage> = {}): InterruptedStage {
  return {
    id: 'run-1',
    repoId: 'repo-1',
    agent,
    number: 5,
    kind: 'issue',
    stage: 'plan',
    model: 'sonnet',
    claudeSessionId: null,
    worktree: { path: '/wt/run-1', branch: null, baseSha: 'abc' },
    startedAt: '2026-01-01T00:00:00Z',
    interruptedAt: '2026-01-01T12:00:00Z',
    reason: 'crash',
    detail: null,
    resetsAt: null,
    costUsd: null,
    networkRetries: 0,
    ...overrides,
  } as unknown as InterruptedStage
}

function repoOf(ticketStatus: object): Extract<RepositoryState, { ok: true }> {
  return {
    ok: true,
    unavailable: [],
    truncated: [],
    freshness: { github: { at: '2026-01-01T13:00:00Z' } },
    items: [{ kind: 'issue', number: 5, ticket: { stage: 'plan', status: ticketStatus } }],
  } as unknown as Extract<RepositoryState, { ok: true }>
}

describe('staleInterrupted — plan-approval branch', () => {
  it.each([
    ['plan agent at plan-approval keeps the entry', 'plan', { kind: 'waiting-on-you', gate: 'plan-approval', detail: '' }, false],
    ['revise agent at plan-approval clears the entry', 'revise', { kind: 'waiting-on-you', gate: 'plan-approval', detail: '' }, true],
    ['plan agent at interrupted gate clears the entry', 'plan', { kind: 'waiting-on-you', gate: 'interrupted', detail: '' }, true],
    ['plan agent at running status keeps the entry', 'plan', { kind: 'running', runId: null }, false],
  ] as const)('%s', (_name, agent, status, expectCleared) => {
    const entry = entryOf(agent)
    const repo = repoOf(status)
    const result = staleInterrupted({ entries: [entry], repo, recent: [] })
    if (expectCleared) {
      expect(result.clear).toContain('run-1')
    } else {
      expect(result.clear).not.toContain('run-1')
      expect(result.recheck).toHaveLength(0)
    }
  })
})

describe('staleInterrupted — queued-at-same-stage keeps entry', () => {
  it('a re-queued entry at the same stage is kept — about to run again, not moved on', () => {
    const entry = entryOf('plan')
    const repo = repoOf({ kind: 'queued', reason: 'new', since: '2026-01-01T12:00:00Z' })
    const result = staleInterrupted({ entries: [entry], repo, recent: [] })
    expect(result.clear).not.toContain('run-1')
    expect(result.recheck).toHaveLength(0)
  })

  it('a re-queued entry whose stage changed is cleared — the ticket moved on to a different stage', () => {
    const entry = entryOf('plan', { stage: 'implement' as never })
    const repo = repoOf({ kind: 'queued', reason: 'new', since: '2026-01-01T12:00:00Z' })
    const result = staleInterrupted({ entries: [entry], repo, recent: [] })
    expect(result.clear).toContain('run-1')
  })
})
