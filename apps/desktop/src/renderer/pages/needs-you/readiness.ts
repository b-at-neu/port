// What the Needs you screen and the sidebar counts wait on, and what each decides from it — pure, no React.
import { pageStateOf, queryDependency, reposListDependency, snapshotDependency } from '@/renderer/components/readiness'
import type { Dependency, QueryLike, Readiness } from '@/renderer/components/readiness'
import type { PageStateKind } from '@/renderer/components/page-state'
import { needsYouGithubFailedCopy, needsYouPartialCopy } from '@/renderer/pages/needs-you/copy'
import type { BoardSnapshot } from '@/types/board'
import type { ReposListResponse } from '@/types/ipc'
import type { RepoId } from '@/utils/repos'

export type RepoGithubRead = { readonly kind: 'pending' } | { readonly kind: 'settled' } | { readonly kind: 'failed'; readonly reason: string }

export const PENDING_READ: RepoGithubRead = { kind: 'pending' }
const SETTLED_READ: RepoGithubRead = { kind: 'settled' }

/** Before any read, `projectFromCache` reports `github-unavailable`; only the health entry says whether GitHub was ever asked. */
export function repoGithubRead(snapshot: BoardSnapshot, repoId: RepoId): RepoGithubRead {
  const repo = snapshot.state.repositories.find((entry) => entry.repoId === repoId)
  if (repo === undefined) return PENDING_READ
  if (repo.ok || repo.reason === 'not-ready') return SETTLED_READ
  const attempted = snapshot.health.find((entry) => entry.repoId === repoId)?.github.lastAttemptAt ?? null
  if (attempted === null) return PENDING_READ
  return { kind: 'failed', reason: needsYouGithubFailedCopy(repo.displayName, repo.kind, repo.message) }
}

interface DependencyInput {
  readonly snapshot: QueryLike<BoardSnapshot>
  readonly sessions: QueryLike<readonly unknown[]>
  readonly repos?: QueryLike<ReposListResponse>
  readonly repoIds: readonly RepoId[]
}

/** A failed GitHub read never blocks: `needsYouPageOf` decides it against the items. */
export function needsYouDependencies({ snapshot, sessions, repos, repoIds }: DependencyInput): readonly Dependency[] {
  const deps: Dependency[] = [snapshotDependency(snapshot), queryDependency(sessions)]
  if (repos !== undefined) deps.push(reposListDependency(repos))
  const data = snapshot.data
  if (data === undefined) return deps
  for (const repoId of repoIds) deps.push(repoGithubRead(data, repoId).kind === 'pending' ? { kind: 'pending' } : { kind: 'settled' })
  return deps
}

interface PageInput {
  readonly readiness: Readiness
  readonly github: RepoGithubRead | null
  readonly itemCount: number
}

export function needsYouPageOf({ readiness, github, itemCount }: PageInput): { readonly state: PageStateKind; readonly errorMessage: string; readonly banner: string | null } {
  if (readiness.kind === 'loading') return { state: 'loading', errorMessage: '', banner: null }
  if (readiness.kind === 'error' || readiness.kind === 'timeout') return { state: 'error', errorMessage: readiness.reason, banner: null }
  if (github?.kind === 'failed') {
    if (itemCount === 0) return { state: 'error', errorMessage: github.reason, banner: null }
    return { state: 'ready', errorMessage: '', banner: needsYouPartialCopy(github.reason) }
  }
  return { state: pageStateOf(readiness, itemCount === 0), errorMessage: '', banner: null }
}

export type NeedsYouCountView = { readonly kind: 'loading' } | { readonly kind: 'error'; readonly reason: string } | { readonly kind: 'count'; readonly count: number }

interface CountInput {
  readonly readiness: Readiness
  readonly github: RepoGithubRead
  readonly count: number
  readonly held: boolean
}

export function needsYouCountOf({ readiness, github, count, held }: CountInput): NeedsYouCountView {
  if (held) return { kind: 'count', count: 0 }
  if (readiness.kind === 'loading') return { kind: 'loading' }
  if (readiness.kind === 'error' || readiness.kind === 'timeout') return { kind: 'error', reason: readiness.reason }
  if (github.kind === 'failed' && count === 0) return { kind: 'error', reason: github.reason }
  return { kind: 'count', count }
}
