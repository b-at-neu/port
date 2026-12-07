// The one visible-items read: the screen, the sidebar count, the palette and the per-repo dots all
// go through it, so a dismissed or auto-cleared item can never disagree between them.
import type { Readiness } from '@/renderer/components/readiness'
import { useReadiness } from '@/renderer/components/use-readiness'
import { useIpcQuery } from '@/renderer/data/query'
import { needsYouDependencies, repoGithubRead } from '@/renderer/pages/needs-you/readiness'
import type { RepoGithubRead } from '@/renderer/pages/needs-you/readiness'
import type { RepoId } from '@/utils/repos'
import { dismissedNeedsYouItems, useDismissed, visibleNeedsYouItems } from '@/renderer/pages/needs-you/dismissed'
import type { NeedsYouItem } from '@/types/board'
import { heldRepoIds } from '@/utils/repo-hold'

export function useNeedsYouItems(): readonly NeedsYouItem[] {
  const snapshot = useIpcQuery('board.snapshot')
  const sessions = useIpcQuery('session.list')
  const dismissed = useDismissed()
  if (snapshot.data === undefined) return []
  return visibleNeedsYouItems(snapshot.data, new Date(), sessions.data ?? [], dismissed)
}

/** The items every count shows: a held repository's items stay on its gated screen but never count. */
export function useBadgeNeedsYouItems(): readonly NeedsYouItem[] {
  const items = useNeedsYouItems()
  const repos = useIpcQuery('repos.list')
  if (repos.data === undefined || !repos.data.ok) return items
  const held = heldRepoIds(repos.data.repositories)
  return items.filter((item) => item.repoId === null || !held.has(item.repoId))
}

interface NeedsYouReadiness {
  readonly readiness: Readiness
  readonly retry: () => void
  readonly restart: () => void
  /** `null` until the snapshot has data. */
  readonly githubOf: (repoId: RepoId) => RepoGithubRead | null
}

/** Readiness over the same cached queries the item hooks read, so it adds no IPC traffic of its own. A held repository is never projected, so its GitHub read is not waited on. */
export function useNeedsYouReadiness(repoIds: readonly RepoId[], options: { readonly withRepos: boolean }): NeedsYouReadiness {
  const snapshot = useIpcQuery('board.snapshot')
  const sessions = useIpcQuery('session.list')
  const repos = useIpcQuery('repos.list')
  const held = repos.data?.ok === true ? heldRepoIds(repos.data.repositories) : new Set<RepoId>()
  const deps = needsYouDependencies({ snapshot, sessions, repos: options.withRepos ? repos : undefined, repoIds: repoIds.filter((repoId) => !held.has(repoId)) })
  const { readiness, retry, restart } = useReadiness(deps, [() => snapshot.refetch(), () => sessions.refetch(), () => repos.refetch()])
  const githubOf = (repoId: RepoId): RepoGithubRead | null => (snapshot.data === undefined ? null : repoGithubRead(snapshot.data, repoId))
  return { readiness, retry, restart, githubOf }
}

/** The Show dismissed view's own read; sidebar counts, the palette and the notifier never see these. */
export function useDismissedNeedsYouItems(): readonly NeedsYouItem[] {
  const snapshot = useIpcQuery('board.snapshot')
  const sessions = useIpcQuery('session.list')
  const dismissed = useDismissed()
  if (snapshot.data === undefined) return []
  return dismissedNeedsYouItems(snapshot.data, new Date(), sessions.data ?? [], dismissed)
}
