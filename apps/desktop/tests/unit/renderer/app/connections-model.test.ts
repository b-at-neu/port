import { describe, expect, it } from 'vitest'
import { connectionOverview } from '@/renderer/app/connections-model'
import { formatHourMinute } from '@/renderer/lib/time'
import type { BoardSnapshot, RepositoryHealth, SourceHealth } from '@/types/board'

const NOW = new Date('2026-01-01T12:00:00.000Z')
const BASE = 60_000
const FUTURE = new Date(NOW.getTime() + 300_000).toISOString()

function ago(ms: number): string {
  return new Date(NOW.getTime() - ms).toISOString()
}

function source(overrides: Partial<SourceHealth>): SourceHealth {
  return { lastSuccessAt: ago(10_000), lastAttemptAt: null, consecutiveFailures: 0, lastError: null, intervalMs: BASE, deferredUntil: null, ...overrides }
}

function repositoryHealth(repoId: string, overrides: Partial<RepositoryHealth>): RepositoryHealth {
  return { repoId, github: source({}), sessions: source({}), worktrees: source({}), denials: source({}), ...overrides } as RepositoryHealth
}

function snapshotOf(health: readonly RepositoryHealth[]): BoardSnapshot {
  const baseIntervalMs = { github: BASE, sessions: BASE, worktrees: BASE, denials: BASE }
  return { state: { repositories: [] }, health, policy: { baseIntervalMs } } as unknown as BoardSnapshot
}

function lines(health: readonly RepositoryHealth[], displayNames: Record<string, string> = {}) {
  const pending = { status: 'pending', data: undefined } as const
  return connectionOverview({ preflight: pending, gh: pending, snapshot: snapshotOf(health), displayNames, now: NOW })
}

describe('connectionOverview repository lines', () => {
  it.each([
    { name: 'never read', github: source({ lastSuccessAt: null }), state: 'GitHub not read yet', tone: 'idle' },
    { name: 'fresh', github: source({ lastSuccessAt: ago(90_000) }), state: 'GitHub read 1m ago', tone: 'success' },
    { name: 'late', github: source({ lastSuccessAt: ago(3 * BASE) }), state: 'GitHub read 3m ago · late', tone: 'attention' },
    { name: 'stale', github: source({ lastSuccessAt: ago(6 * BASE) }), state: 'GitHub read 6m ago · not updating', tone: 'danger' },
    { name: 'failing with a prior read', github: source({ lastSuccessAt: ago(3 * BASE), consecutiveFailures: 1 }), state: 'GitHub read 3m ago · failing', tone: 'danger' },
    { name: 'failing never read', github: source({ lastSuccessAt: null, consecutiveFailures: 1 }), state: 'GitHub never read · failing', tone: 'danger' },
    {
      name: 'rate-limited',
      github: source({ lastSuccessAt: ago(10 * BASE), consecutiveFailures: 1, deferredUntil: FUTURE }),
      state: `GitHub read 10m ago · rate-limited until ${formatHourMinute(FUTURE)}`,
      tone: 'attention',
    },
  ] as const)('$name', ({ github, state, tone }) => {
    const line = lines([repositoryHealth('r1', { github })], { r1: 'Repo One' }).find((l) => l.key === 'repo:r1')
    expect(line).toMatchObject({ label: 'Repo One', state, tone })
  })
})

describe('connectionOverview source lines', () => {
  it('folds each source to its worst level across repositories', () => {
    const result = lines([
      repositoryHealth('r1', { sessions: source({ lastSuccessAt: ago(10_000) }), worktrees: source({ lastSuccessAt: ago(3 * BASE) }) }),
      repositoryHealth('r2', { sessions: source({ lastSuccessAt: ago(6 * BASE) }), worktrees: source({ lastSuccessAt: ago(10_000) }) }),
    ])
    const sources = result.filter((l) => l.key.startsWith('source:'))
    expect(sources.map((l) => ({ label: l.label, state: l.state, tone: l.tone }))).toEqual([
      { label: 'Sessions', state: 'read 6m ago · not updating', tone: 'danger' },
      { label: 'Worktrees', state: 'read 3m ago · late', tone: 'attention' },
      { label: 'Denials', state: 'read just now', tone: 'success' },
    ])
  })

  it('has no source lines without repositories', () => {
    expect(lines([]).some((l) => l.key.startsWith('source:'))).toBe(false)
  })
})
