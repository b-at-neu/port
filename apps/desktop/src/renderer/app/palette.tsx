// The command palette (Ctrl/Cmd+K) — Go to, Sessions, Pipelines, View.
import { useNavigate } from '@tanstack/react-router'
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut } from '@/renderer/components/ui/command'
import { useBadgeNeedsYouItems } from '@/renderer/pages/needs-you/use-items'
import { sessionTitle } from '@/utils/hosting/label'
import { isReadyRepo } from '@/utils/repos'
import { isRunningSession } from '@/utils/stage/live'
import { useIpcQuery } from '@/renderer/data/query'
import { selectSession } from '@/renderer/session/actions'
import { useThemePreference } from '@/renderer/app/theme'
import { usePaletteState, closePalette, openNewSessionDialog, setPaletteOpen, toggleSidebarCollapsed } from '@/renderer/app/stores'
import { useRunState } from '@/renderer/app/run-state'
import { displayRunState } from '@/renderer/app/pipelines-model'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { setSidebarCollapsed } from '@/renderer/app/prefs'
import { useCurrentRepo } from '@/renderer/app/use-current-repo'

export function CommandPalette() {
  const { open } = usePaletteState()
  const navigate = useNavigate()
  const snapshot = useIpcQuery('board.snapshot')
  const sessions = useIpcQuery('session.list')
  const repos = useIpcQuery('repos.list')
  const [, setThemePreference] = useThemePreference()
  const runState = useRunState()
  const current = useCurrentRepo()

  const needsYouCount = useBadgeNeedsYouItems().length
  const readyRepos = repos.data?.ok === true ? repos.data.repositories.filter(isReadyRepo) : []
  const live = (sessions.data ?? []).filter((s) => isRunningSession(s.phase))

  function go(to: string): void {
    void navigate({ to })
    closePalette()
  }

  function goScreen(to: typeof ROUTE_IDS.board | typeof ROUTE_IDS.needsYou | typeof ROUTE_IDS.backlog | typeof ROUTE_IDS.releases): void {
    void navigate({ to, search: { repo: current?.repoId ?? null } })
    closePalette()
  }

  return (
    <>
      <CommandDialog open={open} onOpenChange={setPaletteOpen}>
        <CommandInput placeholder="Type a command or search…" />
        <CommandList>
          <CommandEmpty>No matching commands.</CommandEmpty>
          <CommandGroup heading="Go to">
            <CommandItem onSelect={() => goScreen(ROUTE_IDS.needsYou)}>
              Needs you{needsYouCount > 0 ? ` (${String(needsYouCount)})` : ''}
            </CommandItem>
            <CommandItem onSelect={() => goScreen(ROUTE_IDS.board)}>Board</CommandItem>
            <CommandItem onSelect={() => goScreen(ROUTE_IDS.backlog)}>Backlog</CommandItem>
            <CommandItem onSelect={() => goScreen(ROUTE_IDS.releases)}>Releases</CommandItem>
            <CommandItem
              onSelect={() => {
                void navigate({ to: ROUTE_IDS.settings, search: { section: 'repositories' } })
                closePalette()
              }}
            >
              Repositories
            </CommandItem>
            <CommandItem onSelect={() => go(ROUTE_IDS.settings)}>Settings</CommandItem>
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="Sessions">
            <CommandItem
              onSelect={() => {
                openNewSessionDialog()
                closePalette()
              }}
            >
              New session
              <CommandShortcut>⌘N</CommandShortcut>
            </CommandItem>
            {live.map((session) => (
              <CommandItem
                key={session.sessionKey}
                className="min-w-0 wrap-anywhere"
                onSelect={() => {
                  selectSession(session.sessionKey)
                  closePalette()
                }}
              >
                Open {sessionTitle(session)}
              </CommandItem>
            ))}
            <CommandItem onSelect={() => go(ROUTE_IDS.history)}>History…</CommandItem>
            <CommandItem
              onSelect={() => {
                void navigate({ to: ROUTE_IDS.settings, search: { section: 'logs', log: 'audit' } })
                closePalette()
              }}
            >
              Audit log
            </CommandItem>
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="Pipelines">
            {readyRepos.map((repo) => {
              const runStateNow = displayRunState(snapshot.data, repo.id, sessions.data ?? [])
              return (
                <div key={repo.id}>
                  {runStateNow !== 'dispatching' ? (
                    <CommandItem
                      className="min-w-0 wrap-anywhere"
                      onSelect={() => {
                        runState.run(repo.id, repo.config.repo)
                        closePalette()
                      }}
                    >
                      Run {repo.config.repo}
                    </CommandItem>
                  ) : null}
                  {runStateNow === 'dispatching' ? (
                    <CommandItem
                      className="min-w-0 wrap-anywhere"
                      onSelect={() => {
                        runState.drain(repo.id, repo.config.repo)
                        closePalette()
                      }}
                    >
                      Drain {repo.config.repo}
                    </CommandItem>
                  ) : null}
                  {runStateNow !== 'stopped' ? (
                    <CommandItem
                      className="min-w-0 wrap-anywhere"
                      onSelect={() => {
                        runState.stop(repo.id, repo.config.repo)
                        closePalette()
                      }}
                    >
                      Stop {repo.config.repo}
                    </CommandItem>
                  ) : null}
                </div>
              )
            })}
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="View">
            <CommandItem onSelect={() => setThemePreference('system')}>Theme: System</CommandItem>
            <CommandItem onSelect={() => setThemePreference('light')}>Theme: Light</CommandItem>
            <CommandItem onSelect={() => setThemePreference('dark')}>Theme: Dark</CommandItem>
            <CommandItem
              onSelect={() => {
                setSidebarCollapsed(toggleSidebarCollapsed())
                closePalette()
              }}
            >
              Toggle sidebar
              <CommandShortcut>⌘B</CommandShortcut>
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>
      {runState.confirmDialog}
    </>
  )
}
