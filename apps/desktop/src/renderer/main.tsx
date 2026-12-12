import '@/renderer/styles/app.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { TooltipProvider } from '@/renderer/components/ui/tooltip'
import { router } from '@/renderer/app/router'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { bindRepoScopeQueryClient } from '@/renderer/app/repo-scope'
import type { RepoId } from '@/utils/repos'
import { createQueryClient, ipcQueryOptions } from '@/renderer/data/query'
import { connectQueryCache } from '@/renderer/data/subscriptions'
import { connectErrorReporting, reportRendererError } from '@/renderer/data/error-report'
import { connectItemActionPruning } from '@/renderer/pages/board/screen'
import { connectNeedsYouNotifications } from '@/renderer/pages/needs-you/notify'
import { connectPermissionTitle } from '@/renderer/session/permission/title'
import { themeStore } from '@/renderer/app/theme'
import { initSidebarCollapsed, openNewSessionDialog, openPalette, setRenaming, toggleSidebarCollapsed } from '@/renderer/app/stores'
import { isRepoScreenRoute, restoreHashOf, setLastRepo, shellPrefs, setSidebarCollapsed, trackLastRoute } from '@/renderer/app/prefs'
import { installKeyboardMap, runAppCommand } from '@/renderer/app/keyboard'
import type { KeyboardDeps } from '@/types/shell'
import { isStageSession, liveSessionKeys, selectSession, setSessionsQueryClient } from '@/renderer/session/actions'
import { currentListNavigator } from '@/renderer/app/list-navigator'
import { sessionKeyOf } from '@/renderer/app/session-key'
import { shouldRedirectToSetup } from '@/renderer/pages/setup/launch-redirect'
import { sharedSubscriptions } from '@/renderer/data/subscriptions'
import { checkForUpdates } from '@/renderer/app/update/actions'
import { createScreenTracker } from '@/renderer/app/screen-tracking'
import { perform } from '@/renderer/data/perform'

const app = document.querySelector<HTMLDivElement>('#app')

// Boot order: error reporting, theme, query client, push-cache wiring, React mount, keyboard map.
connectErrorReporting(window)
themeStore().apply()
const queryClient = createQueryClient()
connectQueryCache(queryClient)
connectItemActionPruning(queryClient)
connectNeedsYouNotifications(queryClient)
connectPermissionTitle(queryClient)
setSessionsQueryClient(queryClient)
bindRepoScopeQueryClient(queryClient)
initSidebarCollapsed(shellPrefs().sidebarCollapsed)
if (app) {
  // Supplying these replaces React's `reportError`, so a render error does not also reach the window listener.
  createRoot(app, {
    onCaughtError: (error, info) => {
      console.error(error, info.componentStack)
      reportRendererError('error_boundary', error)
    },
    onUncaughtError: (error, info) => {
      console.error(error, info.componentStack)
      reportRendererError('error_boundary', error)
    },
  }).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <RouterProvider router={router} />
        </TooltipProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
}

// Built once so the keymap and the app-menu/notification push run the identical action.
const actionDeps: KeyboardDeps = {
  openPalette,
  openNewSessionDialog,
  liveSessionKeys,
  currentSessionKey: () => sessionKeyOf(router.state.location),
  selectSession,
  openNeedsYou: (focus, repo) => void router.navigate({ to: ROUTE_IDS.needsYou, search: { focus, repo: repo as RepoId | null } }),
  toggleSidebar: () => setSidebarCollapsed(toggleSidebarCollapsed()),
  startRename: () => {
    const key = sessionKeyOf(router.state.location)
    if (key === null || isStageSession(key)) return
    if (shellPrefs().sidebarCollapsed) setSidebarCollapsed(toggleSidebarCollapsed())
    setRenaming(key)
  },
  checkForUpdates: () => void checkForUpdates(queryClient),
  currentListNavigator: () => currentListNavigator() ?? undefined,
}

const trackScreen = createScreenTracker((screen) => {
  void perform({ name: 'telemetry.screenViewed', input: { screen }, toast: { result: () => null, unreachable: null } }, { client: queryClient })
})

installKeyboardMap(actionDeps)
sharedSubscriptions().subscribe('app.command', (command) => runAppCommand(command, actionDeps))

async function boot(): Promise<void> {
  router.subscribe('onResolved', () => {
    const { pathname, search } = router.state.location
    trackLastRoute(pathname)
    trackScreen(pathname)
    const repo: unknown = (search as Record<string, unknown>).repo
    if (isRepoScreenRoute(pathname) && typeof repo === 'string' && repo !== '') setLastRepo(repo)
  })
  // Restores the last screen on a fresh launch; an explicit deep link wins.
  const restoreHash = restoreHashOf(shellPrefs())
  if (restoreHash !== null && (location.hash === '' || location.hash === '#/')) router.history.replace(restoreHash)
  await router.load()
  if (await shouldRedirectToSetup(queryClient)) await router.navigate({ to: ROUTE_IDS.setup })
  // Seeds the `repos.list` cache once; the Repositories list's own query keeps it current from here on.
  void queryClient.fetchQuery(ipcQueryOptions('repos.list'))
}
void boot()
