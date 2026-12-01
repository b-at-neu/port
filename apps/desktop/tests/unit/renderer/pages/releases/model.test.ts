import { describe, expect, it } from 'vitest'
import { releasesBody } from '@/renderer/pages/releases/model'
import type { ReleasesBody } from '@/renderer/pages/releases/model'
import type { ReposListResponse } from '@/types/ipc'
import type { RepoId, RepositoryEntry } from '@/utils/repos'
import { readyEntry } from '../../../../support/repo-config'

const READY = readyEntry({ id: 'repo-a' as RepoId })
const NOT_READY: RepositoryEntry = { id: 'repo-b' as RepoId, path: '/b', displayName: 'o/b', problem: { kind: 'not-a-git-repository' }, diagnostics: [] }
const LIST: ReposListResponse = { ok: true, repositories: [READY, NOT_READY] }
const UNREADABLE: ReposListResponse = { ok: false, kind: 'registry-unreadable', message: 'nope' }

describe('releasesBody', () => {
  it.each<readonly [string, ReposListResponse | undefined, RepoId | null, string | null, ReleasesBody['kind']]>([
    ['no data yet', undefined, 'repo-a' as RepoId, null, 'loading'],
    ['a failed read with no data', undefined, 'repo-a' as RepoId, 'boom', 'error'],
    ['no repository', LIST, null, null, 'no-repos'],
    ['an unknown repository on a known list', LIST, 'nope' as RepoId, null, 'unknown-repo'],
    ['a not-ready repository', LIST, 'repo-b' as RepoId, null, 'not-ready'],
    ['a ready repository', LIST, 'repo-a' as RepoId, null, 'repo'],
    ['an unreadable list', UNREADABLE, 'repo-a' as RepoId, null, 'no-repos'],
  ])('%s', (_name, reposData, scopedRepo, readError, kind) => {
    expect(releasesBody(reposData, scopedRepo, readError).kind).toBe(kind)
  })

  it('names a not-ready repository by its display name', () => {
    expect(releasesBody(LIST, 'repo-b' as RepoId, null)).toEqual({ kind: 'not-ready', label: 'o/b' })
  })
})
