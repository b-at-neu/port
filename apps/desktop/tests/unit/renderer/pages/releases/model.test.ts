import { describe, expect, it } from 'vitest'
import { releasesBody, releasesDependencies } from '@/renderer/pages/releases/model'
import type { ReleasesBody } from '@/renderer/pages/releases/model'
import { readinessOf } from '@/renderer/components/readiness'
import type { QueryLike } from '@/renderer/components/readiness'
import type { ReposListResponse } from '@/types/ipc'
import type { ReleaseQueryLike, ReleaseStatusResponse } from '@/types/release'
import type { RepoId, RepositoryEntry } from '@/utils/repos'
import { readyEntry } from '../../../../support/repo-config'

const READY = readyEntry({ id: 'repo-a' as RepoId })
const NOT_READY: RepositoryEntry = { id: 'repo-b' as RepoId, path: '/b', displayName: 'o/b', problem: { kind: 'not-a-git-repository' }, diagnostics: [] }
const LIST: ReposListResponse = { ok: true, repositories: [READY, NOT_READY] }
const UNREADABLE: ReposListResponse = { ok: false, kind: 'registry-unreadable', message: 'nope' }

describe('releasesBody', () => {
  it.each<readonly [string, RepoId | null, ReleasesBody['kind']]>([
    ['no repository', null, 'no-repos'],
    ['an unknown repository on a known list', 'nope' as RepoId, 'unknown-repo'],
    ['a not-ready repository', 'repo-b' as RepoId, 'not-ready'],
    ['a ready repository', 'repo-a' as RepoId, 'repo'],
  ])('%s', (_name, scopedRepo, kind) => {
    expect(releasesBody([READY, NOT_READY], scopedRepo).kind).toBe(kind)
  })

  it('names a not-ready repository by its display name', () => {
    expect(releasesBody([READY, NOT_READY], 'repo-b' as RepoId)).toEqual({ kind: 'not-ready', label: 'o/b' })
  })
})

function repos(data: ReposListResponse | undefined, status: QueryLike<ReposListResponse>['status'] = data === undefined ? 'pending' : 'success'): QueryLike<ReposListResponse> {
  return { data, status }
}

function release(data: ReleaseStatusResponse | undefined, status: ReleaseQueryLike['status'] = data === undefined ? 'pending' : 'success'): { readonly repo: string; readonly query: ReleaseQueryLike } {
  return { repo: 'o/a', query: { status, data, isError: status === 'error', errorMessage: null, dataUpdatedAt: 0 } }
}

describe('releasesDependencies', () => {
  const failed: ReleaseStatusResponse = { ok: false, message: 'offline', readAt: '2026-01-01T00:00:00Z' }
  const loaded = { ok: true, status: {} } as unknown as ReleaseStatusResponse

  it.each<readonly [string, QueryLike<ReposListResponse>, ReturnType<typeof release> | null, 'loading' | 'error' | 'ready']>([
    ['the list pending', repos(undefined), null, 'loading'],
    ['the list unreadable', repos(UNREADABLE), null, 'error'],
    ['the list rejected', repos(undefined, 'error'), null, 'error'],
    ['the list ok with no release query', repos(LIST), null, 'ready'],
    ['the release pending', repos(LIST), release(undefined), 'loading'],
    ['the release read failed', repos(LIST), release(failed), 'error'],
    ['the release rejected', repos(LIST), release(undefined, 'error'), 'error'],
    ['the release loaded', repos(LIST), release(loaded), 'ready'],
  ])('%s', (_name, list, query, kind) => {
    expect(readinessOf(releasesDependencies(list, query), false).kind).toBe(kind)
  })
})
