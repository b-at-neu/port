import { describe, expect, it } from 'vitest'
import { backlogPageState, backlogView } from '@/renderer/pages/backlog/model'
import type { BacklogBody } from '@/renderer/pages/backlog/model'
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

describe('backlogPageState', () => {
  const REPO: BacklogBody = { kind: 'repo', repo: { id: 'repo-a' as RepoId, repo: 'o/a' } }

  it.each<readonly [string, Parameters<typeof backlogPageState>[0], BacklogBody, string]>([
    ['a repo body is ready', { data: LIST, status: 'success' }, REPO, 'ready'],
    ['any other body is empty', { data: LIST, status: 'success' }, { kind: 'no-repos' }, 'empty'],
    ['a failed read with nothing in hand is an error', { data: undefined, status: 'error' }, { kind: 'no-repos' }, 'error'],
    ['an unreadable list is an error', { data: UNREADABLE, status: 'success' }, { kind: 'no-repos' }, 'error'],
    ['a pending read is loading', { data: undefined, status: 'pending' }, { kind: 'no-repos' }, 'loading'],
  ])('%s', (_name, query, body, state) => {
    expect(backlogPageState(query, body).state).toBe(state)
  })
})
