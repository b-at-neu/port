import { describe, expect, it } from 'vitest'
import type { QueryLike, Readiness } from '@/renderer/components/readiness'
import { needsYouCountOf, needsYouDependencies, needsYouPageOf, repoGithubRead } from '@/renderer/pages/needs-you/readiness'
import type { RepoGithubRead } from '@/renderer/pages/needs-you/readiness'
import { initialHealth } from '@/types/board'
import type { BoardSnapshot, RepositoryHealth } from '@/types/board'
import type { ReposListResponse } from '@/types/ipc'
import type { PipelineFailureKind } from '@/types/github'
import type { RepositoryState } from '@/types/state'
import type { RepoId } from '@/utils/repos'
import { boardSnapshot, repositoryState } from '../../../../support/board-snapshot'

const REPO = 'repo-a' as RepoId

function unavailable(kind: PipelineFailureKind): RepositoryState {
  return { ok: false, repoId: REPO, repo: 'o/a', displayName: 'o/a', reason: 'github-unavailable', kind, message: 'boom', freshness: repositoryState([]).freshness }
}

function health(attempted: boolean): RepositoryHealth {
  const github = initialHealth('github')
  return { repoId: REPO, github: attempted ? { ...github, lastAttemptAt: '2026-01-01T00:00:00Z' } : github, sessions: initialHealth('sessions'), worktrees: initialHealth('worktrees'), denials: initialHealth('denials') }
}

function snapshotOf(repository: RepositoryState | null, healthEntries: readonly RepositoryHealth[] = []): BoardSnapshot {
  return boardSnapshot(repository === null ? [] : [repository], undefined, { health: healthEntries })
}

describe('repoGithubRead', () => {
  it.each<readonly [string, BoardSnapshot, RepoGithubRead['kind']]>([
    ['ok', snapshotOf(repositoryState([])), 'settled'],
    ['not-ready', snapshotOf({ ok: false, repoId: REPO, displayName: 'o/a', reason: 'not-ready', problem: { kind: 'not-a-git-repository' } }), 'settled'],
    ['unavailable before any attempt', snapshotOf(unavailable('network'), [health(false)]), 'pending'],
    ['unavailable with no health entry', snapshotOf(unavailable('network')), 'pending'],
    ['unavailable after an attempt', snapshotOf(unavailable('network'), [health(true)]), 'failed'],
    ['repo missing from state', snapshotOf(null), 'pending'],
  ])('%s', (_name, snapshot, kind) => {
    expect(repoGithubRead(snapshot, REPO).kind).toBe(kind)
  })

  it('names the failure kind in the reason', () => {
    expect(repoGithubRead(snapshotOf(unavailable('unauthenticated'), [health(true)]), REPO)).toEqual({ kind: 'failed', reason: 'gh is signed out. Run `gh auth login`, then try again.' })
  })
})

describe('needsYouDependencies', () => {
  const settled = <D>(data: D): QueryLike<D> => ({ data, status: 'success' })
  const sessions = settled([])
  const repos = settled<ReposListResponse>({ ok: true, repositories: [] })
  const ready = settled(snapshotOf(repositoryState([])))

  it('is pending while the snapshot is unread', () => {
    const unread = settled(boardSnapshot([], undefined, { read: { kind: 'unread' } }))
    expect(needsYouDependencies({ snapshot: unread, sessions, repoIds: [] })).toContainEqual({ kind: 'pending' })
  })

  it('fails when session.list is rejected', () => {
    const rejected: QueryLike<readonly unknown[]> = { data: undefined, status: 'error', error: { message: 'no' } }
    expect(needsYouDependencies({ snapshot: ready, sessions: rejected, repoIds: [] })).toContainEqual({ kind: 'failed', reason: 'no' })
  })

  it('fails when repos.list is not ok', () => {
    const bad = settled<ReposListResponse>({ ok: false, kind: 'registry-unreadable', message: 'nope' })
    expect(needsYouDependencies({ snapshot: ready, sessions, repos: bad, repoIds: [] })).toContainEqual({ kind: 'failed', reason: 'nope' })
  })

  it('never fails on a failed GitHub read', () => {
    const failed = settled(snapshotOf(unavailable('network'), [health(true)]))
    const deps = needsYouDependencies({ snapshot: failed, sessions, repos, repoIds: [REPO] })
    expect(deps.some((dep) => dep.kind !== 'settled')).toBe(false)
  })

  it('waits on a repo whose GitHub read has not been attempted', () => {
    const waiting = settled(snapshotOf(unavailable('network'), [health(false)]))
    expect(needsYouDependencies({ snapshot: waiting, sessions, repoIds: [REPO] })).toContainEqual({ kind: 'pending' })
  })

  it('has no repos entry unless repos is passed', () => {
    expect(needsYouDependencies({ snapshot: ready, sessions, repoIds: [] })).toHaveLength(2)
    expect(needsYouDependencies({ snapshot: ready, sessions, repos, repoIds: [] })).toHaveLength(3)
  })
})

const LOADING: Readiness = { kind: 'loading' }
const READY: Readiness = { kind: 'ready' }
const TIMEOUT: Readiness = { kind: 'timeout', reason: 'slow' }
const FAILED: RepoGithubRead = { kind: 'failed', reason: 'github down' }
const SETTLED: RepoGithubRead = { kind: 'settled' }

describe('needsYouPageOf', () => {
  it.each<readonly [string, Readiness, RepoGithubRead | null, number, string, string | null]>([
    ['loading', LOADING, null, 0, 'loading', null],
    ['error', { kind: 'error', reason: 'bad' }, null, 0, 'error', null],
    ['timeout', TIMEOUT, null, 3, 'error', null],
    ['ready with no items', READY, SETTLED, 0, 'empty', null],
    ['ready with items', READY, SETTLED, 2, 'ready', null],
    ['GitHub failed, no items', READY, FAILED, 0, 'error', null],
    ['GitHub failed, items', READY, FAILED, 2, 'ready', 'github down Items from GitHub may be missing.'],
  ])('%s', (_name, readiness, github, itemCount, state, banner) => {
    expect(needsYouPageOf({ readiness, github, itemCount })).toMatchObject({ state, banner })
  })

  it('reports the GitHub reason, never the empty sentence', () => {
    expect(needsYouPageOf({ readiness: READY, github: FAILED, itemCount: 0 }).errorMessage).toBe('github down')
  })
})

describe('needsYouCountOf', () => {
  it.each<readonly [string, Readiness, RepoGithubRead, number, boolean, object]>([
    ['held, even while loading', LOADING, SETTLED, 4, true, { kind: 'count', count: 0 }],
    ['loading', LOADING, SETTLED, 0, false, { kind: 'loading' }],
    ['timeout', TIMEOUT, SETTLED, 0, false, { kind: 'error', reason: 'slow' }],
    ['GitHub failed, nothing counted', READY, FAILED, 0, false, { kind: 'error', reason: 'github down' }],
    ['GitHub failed, 2 counted', READY, FAILED, 2, false, { kind: 'count', count: 2 }],
    ['ready', READY, SETTLED, 3, false, { kind: 'count', count: 3 }],
  ])('%s', (_name, readiness, github, count, held, view) => {
    expect(needsYouCountOf({ readiness, github, count, held })).toEqual(view)
  })
})
