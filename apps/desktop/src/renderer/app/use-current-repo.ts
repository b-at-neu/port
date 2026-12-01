// The repository the rail's icons and the palette's screen entries point at.
import { useLocation } from '@tanstack/react-router'
import { useIpcQuery } from '@/renderer/data/query'
import { railRepoOf } from '@/renderer/app/repo-nav-model'
import { isRepoScreenRoute, shellPrefs } from '@/renderer/app/prefs'
import { useSidebarSelection } from '@/renderer/app/sidebar-selection'
import { isReadyRepo } from '@/utils/repos'
import type { RepoId } from '@/utils/repos'

/** The repository the rail's four icons point at, and its display name. */
export function useCurrentRepo(): { readonly repoId: RepoId; readonly name: string } | null {
  const repos = useIpcQuery('repos.list')
  const sessions = useIpcQuery('session.list')
  const location = useLocation()
  const selection = useSidebarSelection()
  const ready = repos.data?.ok === true ? repos.data.repositories.filter(isReadyRepo) : []
  const searchRepo = (location.search as { readonly repo?: RepoId | null }).repo ?? null
  const openSession = selection?.kind === 'session' ? (sessions.data ?? []).find((session) => session.sessionKey === selection.sessionKey) : undefined
  const repoId = railRepoOf({
    routeRepo: isRepoScreenRoute(location.pathname) ? searchRepo : null,
    openSessionRepo: openSession?.repoId ?? null,
    lastRepo: shellPrefs().lastRepo,
    readyRepoIds: ready.map((entry) => entry.id),
  })
  const entry = ready.find((candidate) => candidate.id === repoId)
  return repoId === null || entry === undefined ? null : { repoId, name: entry.config.repo }
}
