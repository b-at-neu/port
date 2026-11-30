// The pure query-state → group-view projection for the Releases screen.
import type { ReleaseGroupView, ReleaseQueryLike, ReleaseStatusResponse } from '@/types/release'
import type { ReposListResponse } from '@/types/ipc'
import { isReadyRepo } from '@/utils/repos'
import type { RepoId } from '@/utils/repos'
import { readFailureCopy, repoListFailureCopy } from '@/renderer/pages/releases/copy'

export const WATCH_INTERVAL_MS = 60_000

export type ReleasesBody =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'no-repos' }
  | { readonly kind: 'unknown-repo'; readonly repoId: RepoId }
  | { readonly kind: 'not-ready'; readonly label: string }
  | { readonly kind: 'repo'; readonly repo: { readonly id: RepoId; readonly repo: string } }

/** An unreadable repository list shows as no repositories, never as a repository that is missing. */
export function releasesBody(reposData: ReposListResponse | undefined, scopedRepo: RepoId | null, readError: string | null): ReleasesBody {
  if (reposData === undefined) return readError === null ? { kind: 'loading' } : { kind: 'error', message: repoListFailureCopy(readError) }
  if (scopedRepo === null || !reposData.ok) return { kind: 'no-repos' }
  const entry = reposData.repositories.find((candidate) => candidate.id === scopedRepo)
  if (entry === undefined) return { kind: 'unknown-repo', repoId: scopedRepo }
  if (!isReadyRepo(entry)) return { kind: 'not-ready', label: entry.displayName }
  return { kind: 'repo', repo: { id: entry.id, repo: entry.config.repo } }
}

export function buildReleaseGroup(repoId: RepoId, repo: string, query: ReleaseQueryLike): ReleaseGroupView {
  if (query.data === undefined) {
    return query.status === 'error' || query.isError ? { kind: 'error', repoId, repo, message: readFailureCopy(repo, query.errorMessage ?? 'the read was rejected') } : { kind: 'loading', repoId, repo }
  }
  if (!query.data.ok) return { kind: 'error', repoId, repo, message: readFailureCopy(repo, query.data.message) }
  return { kind: 'loaded', repoId, repo, status: query.data.status }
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
