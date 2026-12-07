// The pure query-state → group-view projection for the Releases screen.
import type { ReleaseQueryLike, ReleaseStatusResponse } from '@/types/release'
import type { ReposListResponse } from '@/types/ipc'
import { isReadyRepo } from '@/utils/repos'
import type { RepoId, RepositoryEntry } from '@/utils/repos'
import { READ_FAILED, okDependency } from '@/renderer/components/readiness'
import type { Dependency, QueryLike } from '@/renderer/components/readiness'
import { readFailureCopy, repoListFailureCopy } from '@/renderer/pages/releases/copy'

export const WATCH_INTERVAL_MS = 60_000

export type ReleasesBody =
  | { readonly kind: 'no-repos' }
  | { readonly kind: 'unknown-repo'; readonly repoId: RepoId }
  | { readonly kind: 'not-ready'; readonly label: string }
  | { readonly kind: 'repo'; readonly repo: { readonly id: RepoId; readonly repo: string } }

/** Reads a repository list that has already loaded; readiness of the read itself is `releasesDependencies`. */
export function releasesBody(repositories: readonly RepositoryEntry[], scopedRepo: RepoId | null): ReleasesBody {
  if (scopedRepo === null) return { kind: 'no-repos' }
  const entry = repositories.find((candidate) => candidate.id === scopedRepo)
  if (entry === undefined) return { kind: 'unknown-repo', repoId: scopedRepo }
  if (!isReadyRepo(entry)) return { kind: 'not-ready', label: entry.displayName }
  return { kind: 'repo', repo: { id: entry.id, repo: entry.config.repo } }
}

export function releaseDependency(repo: string, query: ReleaseQueryLike): Dependency {
  if (query.data === undefined) {
    return query.status === 'error' || query.isError ? { kind: 'failed', reason: readFailureCopy(repo, query.errorMessage ?? READ_FAILED) } : { kind: 'pending' }
  }
  return query.data.ok ? { kind: 'settled' } : { kind: 'failed', reason: readFailureCopy(repo, query.data.message) }
}

export function releasesDependencies(repos: QueryLike<ReposListResponse>, release: { readonly repo: string; readonly query: ReleaseQueryLike } | null): readonly Dependency[] {
  return [okDependency(repos, (data) => repoListFailureCopy(data.message), repoListFailureCopy), ...(release === null ? [] : [releaseDependency(release.repo, release.query)])]
}

/** A refetch runs only while a release waits on a merge — nothing else moves without the operator. */
export function refetchIntervalFor(query: { readonly state: { readonly data: ReleaseStatusResponse | undefined } }): number | false {
  const response = query.state.data
  if (response?.ok !== true) return false
  const kind = response.status.phase.kind
  return kind === 'waiting-bump' || kind === 'waiting-merge' ? WATCH_INTERVAL_MS : false
}

/** The earliest read still shown behind a group whose refetch has since failed. */
export function staleSinceAt(queries: readonly ReleaseQueryLike[]): number | null {
  let earliest: number | null = null
  for (const query of queries) {
    if (!query.isError || query.data === undefined) continue
    if (earliest === null || query.dataUpdatedAt < earliest) earliest = query.dataUpdatedAt
  }
  return earliest
}

export const ISSUE_CAP = 10

/** The rows the panel draws and how many the cap hides; expanding shows every row. */
export function visibleIssues<T>(issues: readonly T[], expanded: boolean): { readonly shown: readonly T[]; readonly hidden: number } {
  if (expanded || issues.length <= ISSUE_CAP) return { shown: issues, hidden: 0 }
  return { shown: issues.slice(0, ISSUE_CAP), hidden: issues.length - ISSUE_CAP }
}

export function shortOid(oid: string): string {
  return oid.slice(0, 7)
}
