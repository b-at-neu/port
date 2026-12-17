// The app's one router — code-based, hash history (`loadFile` serves
// `file://`, where path history cannot resolve).
import { createHashHistory, createRootRoute, createRoute, createRouter, redirect } from '@tanstack/react-router'
import { ROUTE_IDS, auditSearchFromRaw, backlogSearchFromRaw, boardSearchFromRaw, historySearchFromRaw, needsYouSearchFromRaw, releasesSearchFromRaw, repoSearchFromRaw, searchSearchFromRaw, sessionSearchFromRaw, settingsSearchFromRaw, transcriptSearchFromRaw } from '@/renderer/app/routes'
import type { AuditSearch, BacklogSearch, BoardSearch, HistorySearch, NeedsYouSearch, ReleasesSearch, RepoSearch, SearchSearch, SessionSearch, SettingsSearch, TranscriptSearch } from '@/types/router'
import type { RepoId } from '@/utils/repos'
import { bindRouter } from '@/renderer/app/navigation'
import { repoScopeRedirect } from '@/renderer/app/repo-scope'
import { SettingsScreen } from '@/renderer/pages/settings/screen'
import { BacklogScreen } from '@/renderer/pages/backlog/screen'
import { ReleasesScreen } from '@/renderer/pages/releases/screen'
import { NeedsYouScreen } from '@/renderer/pages/needs-you/screen'
import { SetupScreen } from '@/renderer/pages/setup/screen'
import { BoardScreen } from '@/renderer/pages/board/screen'
import { RepoScreen } from '@/renderer/pages/repositories/repo-screen'
import { RepositoriesTab } from '@/renderer/pages/repositories/list-tab'
import { SessionScreen } from '@/renderer/session/screen'
import { HistoryScreen } from '@/renderer/pages/history/screen'
import { TranscriptScreen } from '@/renderer/pages/transcript/screen'
import { SearchScreen } from '@/renderer/pages/search/screen'
import { ShellLayout } from '@/renderer/app/layout'

function SettingsRouteScreen() {
  return <SettingsScreen repositoriesTab={<RepositoriesTab />} />
}

const rootRoute = createRootRoute({ component: ShellLayout })

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: ROUTE_IDS.board })
  },
})

const boardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: ROUTE_IDS.board,
  component: BoardScreen,
  validateSearch: (search: Record<string, unknown>): BoardSearch => boardSearchFromRaw(search),
  beforeLoad: async ({ search }) => {
    const repo = await repoScopeRedirect(search.repo ?? null, [search.item?.repoId ?? null])
    if (repo !== null) throw redirect({ to: ROUTE_IDS.board, search: { ...search, repo }, replace: true })
  },
})
const reposRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: ROUTE_IDS.repos,
  beforeLoad: () => {
    throw redirect({ to: ROUTE_IDS.settings, search: { section: 'repositories' } })
  },
})
const repoRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: ROUTE_IDS.repo,
  validateSearch: (search: Record<string, unknown>): RepoSearch => repoSearchFromRaw(search),
  beforeLoad: ({ params, search }) => {
    throw redirect({ to: ROUTE_IDS.settingsRepo, params, search })
  },
})
const settingsRepoRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: ROUTE_IDS.settingsRepo,
  component: RepoScreen,
  validateSearch: (search: Record<string, unknown>): RepoSearch => repoSearchFromRaw(search),
  beforeLoad: ({ params, search }) => {
    if (search.movedTo != null) throw redirect({ to: ROUTE_IDS.settings, search: { section: 'logs', log: search.movedTo, repo: params.repoId as RepoId }, replace: true })
  },
})

const historyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: ROUTE_IDS.history,
  component: HistoryScreen,
  validateSearch: (search: Record<string, unknown>): HistorySearch => historySearchFromRaw(search),
})
const searchRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: ROUTE_IDS.search,
  component: SearchScreen,
  validateSearch: (search: Record<string, unknown>): SearchSearch => searchSearchFromRaw(search),
})

const transcriptRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: ROUTE_IDS.transcript,
  component: TranscriptScreen,
  validateSearch: (search: Record<string, unknown>): TranscriptSearch => transcriptSearchFromRaw(search),
})

const sessionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: ROUTE_IDS.session,
  component: SessionScreen,
  validateSearch: (search: Record<string, unknown>): SessionSearch => sessionSearchFromRaw(search),
})
const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: ROUTE_IDS.settings,
  component: SettingsRouteScreen,
  validateSearch: (search: Record<string, unknown>): SettingsSearch => settingsSearchFromRaw(search),
})
const backlogRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: ROUTE_IDS.backlog,
  component: BacklogScreen,
  validateSearch: (search: Record<string, unknown>): BacklogSearch => backlogSearchFromRaw(search),
  beforeLoad: async ({ search }) => {
    const repo = await repoScopeRedirect(search.repo ?? null, [])
    if (repo !== null) throw redirect({ to: ROUTE_IDS.backlog, search: { ...search, repo }, replace: true })
  },
})
const releasesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: ROUTE_IDS.releases,
  component: ReleasesScreen,
  validateSearch: (search: Record<string, unknown>): ReleasesSearch => releasesSearchFromRaw(search),
  beforeLoad: async ({ search }) => {
    const repo = await repoScopeRedirect(search.repo ?? null, [])
    if (repo !== null) throw redirect({ to: ROUTE_IDS.releases, search: { ...search, repo }, replace: true })
  },
})
const auditRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: ROUTE_IDS.audit,
  validateSearch: (search: Record<string, unknown>): AuditSearch => auditSearchFromRaw(search),
  beforeLoad: ({ search }) => {
    throw redirect({ to: ROUTE_IDS.settings, search: { section: 'logs', log: 'audit', repo: search.repo, number: search.number } })
  },
})
const needsYouRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: ROUTE_IDS.needsYou,
  component: NeedsYouScreen,
  validateSearch: (search: Record<string, unknown>): NeedsYouSearch => needsYouSearchFromRaw(search),
  beforeLoad: async ({ search }) => {
    const repo = await repoScopeRedirect(search.repo ?? null, [])
    if (repo !== null) throw redirect({ to: ROUTE_IDS.needsYou, search: { ...search, repo }, replace: true })
  },
})
const setupRoute = createRoute({ getParentRoute: () => rootRoute, path: ROUTE_IDS.setup, component: SetupScreen })
const aboutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: ROUTE_IDS.about,
  beforeLoad: () => {
    throw redirect({ to: ROUTE_IDS.settings, search: { section: 'connections' } })
  },
})

// Any unknown path redirects to /board; a bare `*` route is TanStack Router's own catch-all.
const catchAllRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '*',
  beforeLoad: () => {
    throw redirect({ to: ROUTE_IDS.board })
  },
})

const routeTree = rootRoute.addChildren([
  indexRoute,
  boardRoute,
  reposRoute,
  repoRoute,
  settingsRepoRoute,
  historyRoute,
  searchRoute,
  transcriptRoute,
  sessionRoute,
  settingsRoute,
  backlogRoute,
  releasesRoute,
  auditRoute,
  needsYouRoute,
  setupRoute,
  aboutRoute,
  catchAllRoute,
])

export const router = createRouter({ routeTree, history: createHashHistory() })
bindRouter(router)

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
