import { describe, expect, it } from 'vitest'
import { backlogReposInvokeErrorCopy, backlogReposReadErrorCopy } from '@/renderer/pages/backlog/copy'
import { backlogDependencies, backlogView } from '@/renderer/pages/backlog/model'
import type { BacklogBody } from '@/renderer/pages/backlog/model'
import type { BacklogGroupView } from '@/types/backlog'
import type { ReposListResponse } from '@/types/ipc'
import type { RepoId, RepositoryEntry } from '@/utils/repos'
import { readyEntry } from '../../../../support/repo-config'

const READY = readyEntry({ id: 'repo-a' as RepoId })
const NOT_READY: RepositoryEntry = { id: 'repo-b' as RepoId, path: '/b', displayName: 'o/b', problem: { kind: 'not-a-git-repository' }, diagnostics: [] }
const LIST: ReposListResponse = { ok: true, repositories: [READY, NOT_READY] }
const UNREADABLE: ReposListResponse = { ok: false, kind: 'registry-unreadable', message: 'nope' }

describe('backlogView', () => {
  it.each<readonly [string, ReposListResponse | undefined, RepoId | null, BacklogBody['kind']]>([
    ['no repository', LIST, null, 'no-repos'],
    ['an unknown repository on a known list', LIST, 'nope' as RepoId, 'unknown-repo'],
    ['a not-ready repository', LIST, 'repo-b' as RepoId, 'not-ready'],
    ['a ready repository', LIST, 'repo-a' as RepoId, 'repo'],
    ['an unreadable list', UNREADABLE, 'repo-a' as RepoId, 'no-repos'],
    ['no data yet', undefined, 'repo-a' as RepoId, 'no-repos'],
  ])('%s', (_name, reposData, scopedRepo, kind) => {
    expect(backlogView({ reposData, scopedRepo }).kind).toBe(kind)
  })

  it('carries the ready repository through', () => {
    expect(backlogView({ reposData: LIST, scopedRepo: 'repo-a' as RepoId })).toEqual({ kind: 'repo', repo: { id: 'repo-a', repo: 'o/a' } })
  })
})

describe('backlogDependencies', () => {
  const ID = 'repo-a' as RepoId
  const OK = { data: LIST, status: 'success' } as const
  const LOADED: BacklogGroupView = { kind: 'loaded', repoId: ID, repo: 'o/a', items: [], totalCount: 0 } as unknown as BacklogGroupView

  it('waits on a pending repos read', () => {
    expect(backlogDependencies({ data: undefined, status: 'pending' }, undefined)).toEqual([{ kind: 'pending' }])
  })

  it('fails a rejected repos read with the invoke copy', () => {
    expect(backlogDependencies({ data: undefined, status: 'error' }, undefined)).toEqual([{ kind: 'failed', reason: backlogReposInvokeErrorCopy() }])
  })

  it('fails an ok: false repos read with the read copy', () => {
    expect(backlogDependencies({ data: UNREADABLE, status: 'success' }, undefined)).toEqual([{ kind: 'failed', reason: backlogReposReadErrorCopy('nope') }])
  })

  it('has only the repos entry without a group', () => {
    expect(backlogDependencies(OK, undefined)).toEqual([{ kind: 'settled' }])
  })

  it.each<readonly [string, BacklogGroupView, object]>([
    ['loading', { kind: 'loading', repoId: ID, repo: 'o/a' }, { kind: 'pending' }],
    ['read-error', { kind: 'read-error', repoId: ID, repo: 'o/a', message: 'gh is signed out' }, { kind: 'failed', reason: 'gh is signed out' }],
    ['invoke-error', { kind: 'invoke-error', repoId: ID, repo: 'o/a', message: 'bridge' }, { kind: 'failed', reason: 'bridge' }],
    ['loaded', LOADED, { kind: 'settled' }],
  ])('group %s', (_name, group, dependency) => {
    expect(backlogDependencies(OK, group)).toEqual([{ kind: 'settled' }, dependency])
  })
})
