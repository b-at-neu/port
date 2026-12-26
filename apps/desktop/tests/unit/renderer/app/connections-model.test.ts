import { describe, expect, it } from 'vitest'
import { connectionOverview } from '@/renderer/app/connections-model'
import { formatHourMinute } from '@/renderer/lib/time'
import type { BoardSnapshot, RepositoryHealth, SourceHealth } from '@/types/board'
import type { GhStatus } from '@/types/gh'
import type { RuntimePreflight } from '@/types/runtime'
import type { OlderModel } from '@/utils/runtime/models'
import type { TokenServiceStatus } from '@/types/token'

const NOW = new Date('2026-01-01T12:00:00.000Z')
const BASE = 60_000
const FUTURE = new Date(NOW.getTime() + 300_000).toISOString()
const CHECKED = NOW.toISOString()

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

const pending = { status: 'pending', data: undefined } as const

function lines(health: readonly RepositoryHealth[], displayNames: Record<string, string> = {}) {
  return connectionOverview({ preflight: pending, olderModels: [], gh: pending, tokenService: pending, snapshot: snapshotOf(health), displayNames, now: NOW })
}

describe('connectionOverview claude line', () => {
  const older: readonly OlderModel[] = [{ reported: { family: 'sonnet', major: 4, minor: 6 }, newest: { family: 'sonnet', major: 5, minor: 6 } }]

  it.each([
    { name: 'older model', diagnosis: 'unverified', olderModels: older, state: 'older model', tone: 'attention' },
    { name: 'no older model', diagnosis: 'unverified', olderModels: [], state: 'ready', tone: 'success' },
    { name: 'a missing CLI still wins', diagnosis: 'cli-missing', olderModels: older, state: undefined, tone: 'danger' },
  ] as const)('$name', ({ diagnosis, olderModels, state, tone }) => {
    const preflight = { status: 'success', data: { diagnosis, checkedAt: CHECKED } as RuntimePreflight } as const
    const line = connectionOverview({ preflight, olderModels, gh: pending, tokenService: pending, snapshot: snapshotOf([]), displayNames: {}, now: NOW })[0]
    expect(line?.tone).toBe(tone)
    if (state !== undefined) expect(line?.state).toBe(state)
  })
})

function ghQuery(data: GhStatus): { status: 'success'; data: GhStatus } {
  return { status: 'success', data }
}

function tokenServiceQuery(data: TokenServiceStatus): { status: 'success'; data: TokenServiceStatus } {
  return { status: 'success', data }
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

describe('connectionOverview token-service line', () => {
  function tokenServiceLine(query: { status: 'pending'; data: undefined } | { status: 'success'; data: TokenServiceStatus } | { status: 'error'; data: undefined }) {
    return connectionOverview({ preflight: pending, olderModels: [], gh: pending, tokenService: query, snapshot: snapshotOf([]), displayNames: {}, now: NOW }).find((l) => l.key === 'token-service')
  }

  it('shows checking while pending', () => {
    expect(tokenServiceLine(pending)).toMatchObject({ label: 'Token service', state: 'checking…', tone: 'idle' })
  })

  it('shows reachable when the service responds', () => {
    expect(tokenServiceLine(tokenServiceQuery({ reachable: true, checkedAt: CHECKED }))).toMatchObject({ state: 'reachable', tone: 'success' })
  })

  it('shows unreachable when the service does not respond', () => {
    expect(tokenServiceLine(tokenServiceQuery({ reachable: false, checkedAt: CHECKED }))).toMatchObject({ state: 'unreachable', tone: 'danger' })
  })

  it('shows an age when checked', () => {
    const line = tokenServiceLine(tokenServiceQuery({ reachable: true, checkedAt: ago(90_000) }))
    expect(line?.age).toMatch(/checked/)
  })
})

describe('connectionOverview gh line', () => {
  function ghLine(query: { status: 'success'; data: GhStatus } | { status: 'pending'; data: undefined }) {
    return connectionOverview({ preflight: pending, olderModels: [], gh: query, tokenService: pending, snapshot: snapshotOf([]), displayNames: {}, now: NOW }).find((l) => l.key === 'gh')
  }

  it.each([
    { name: 'present with version', data: { kind: 'present', checkedAt: CHECKED, version: '2.40.1' } satisfies GhStatus, state: 'gh 2.40.1', tone: 'success' },
    { name: 'present without version', data: { kind: 'present', checkedAt: CHECKED, version: null } satisfies GhStatus, state: 'installed', tone: 'success' },
    { name: 'missing', data: { kind: 'missing', checkedAt: CHECKED } satisfies GhStatus, state: 'not installed', tone: 'danger' },
    { name: 'unknown', data: { kind: 'unknown', checkedAt: CHECKED, message: 'failed' } satisfies GhStatus, state: "couldn't check", tone: 'idle' },
  ] satisfies readonly { name: string; data: GhStatus; state: string; tone: string }[])('$name', ({ data, state, tone }) => {
    expect(ghLine(ghQuery(data))).toMatchObject({ state, tone })
  })
})
