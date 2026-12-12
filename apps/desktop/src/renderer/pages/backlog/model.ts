// The Backlog page's pure decisions: what the body shows for the one repository, and which page state that is.
import type { Dependency } from '@/renderer/components/readiness'
import { backlogReposInvokeErrorCopy, backlogReposReadErrorCopy } from '@/renderer/pages/backlog/copy'
import type { BacklogGroupView } from '@/types/backlog'
import type { ReposListResponse } from '@/types/ipc'
import { isReadyRepo } from '@/utils/repos'
import type { RepoId, RepositoryEntry } from '@/utils/repos'

export interface ReadyRepo {
  readonly id: RepoId
  readonly repo: string
}

export type BacklogBody =
  | { readonly kind: 'no-repos' }
  | { readonly kind: 'unknown-repo'; readonly repoId: RepoId }
  | { readonly kind: 'not-ready'; readonly entry: RepositoryEntry }
  | { readonly kind: 'repo'; readonly repo: ReadyRepo }

export function backlogView(params: { readonly reposData: ReposListResponse | undefined; readonly scopedRepo: RepoId | null }): BacklogBody {
  const { reposData, scopedRepo } = params
  if (scopedRepo === null || reposData?.ok !== true) return { kind: 'no-repos' }
  const entry = reposData.repositories.find((candidate) => candidate.id === scopedRepo)
  if (entry === undefined) return { kind: 'unknown-repo', repoId: scopedRepo }
  if (!isReadyRepo(entry)) return { kind: 'not-ready', entry }
  return { kind: 'repo', repo: { id: entry.id, repo: entry.config.repo } }
}

interface ReposQueryLike {
  readonly data: ReposListResponse | undefined
  readonly status: 'pending' | 'error' | 'success'
}

function reposDependency({ data, status }: ReposQueryLike): Dependency {
  if (data === undefined) return status === 'error' ? { kind: 'failed', reason: backlogReposInvokeErrorCopy() } : { kind: 'pending' }
  return data.ok ? { kind: 'settled' } : { kind: 'failed', reason: backlogReposReadErrorCopy(data.message) }
}

function groupDependency(group: BacklogGroupView): Dependency {
  switch (group.kind) {
    case 'loading':
      return { kind: 'pending' }
    case 'invoke-error':
    case 'read-error':
      return { kind: 'failed', reason: group.message }
    case 'loaded':
      return { kind: 'settled' }
  }
}

/** A failed read with nothing in hand is an error, never "no repositories"; a reply that says `ok: false` is shown, not hidden. */
export function backlogDependencies(reposQuery: ReposQueryLike, group: BacklogGroupView | undefined): readonly Dependency[] {
  return group === undefined ? [reposDependency(reposQuery)] : [reposDependency(reposQuery), groupDependency(group)]
}
