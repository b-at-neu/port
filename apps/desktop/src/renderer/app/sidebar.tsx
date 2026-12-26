// The sidebar frame — expanded (248px) or a 48px collapsed rail.
import { Link, useLocation, useNavigate } from '@tanstack/react-router'
import { useSidebarCollapsed, toggleSidebarCollapsed, openNewSessionDialog } from '@/renderer/app/stores'
import { History, PanelLeftClose, PanelLeftOpen, Plus, Settings } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { ScrollArea } from '@/renderer/components/ui/scroll-area'
import { Separator } from '@/renderer/components/ui/separator'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { useIpcQuery } from '@/renderer/data/query'
import { needsYouCountErrorCopy } from '@/renderer/pages/needs-you/copy'
import { PENDING_READ, needsYouCountOf } from '@/renderer/pages/needs-you/readiness'
import type { NeedsYouCountView } from '@/renderer/pages/needs-you/readiness'
import { useBadgeNeedsYouItems, useNeedsYouReadiness } from '@/renderer/pages/needs-you/use-items'
import { repoNeedsYou } from '@/renderer/pipeline/needs-you'
import { IconButton } from '@/renderer/components/icon-button'
import { PhaseDot } from '@/renderer/components/phase-dot'
import { NEEDS_YOU_TONE } from '@/renderer/pipeline/phase-model'
import { PortMark } from '@/renderer/components/port-mark'
import { SidebarRepos } from '@/renderer/app/sidebar-repos'
import { SidebarFooter } from '@/renderer/app/sidebar-footer'
import { REPO_SCREENS, activeRepoScreen } from '@/renderer/app/repo-nav-model'
import { useCurrentRepo } from '@/renderer/app/use-current-repo'
import { setSidebarCollapsed } from '@/renderer/app/prefs'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { UpdateNotice, UpdateRailButton } from '@/renderer/app/update/notice'
import { SidebarUsage } from '@/renderer/app/sidebar-usage'
import type { RepoId } from '@/utils/repos'

const RAIL_LINK_CLASS = 'relative flex size-8 items-center justify-center rounded-md hover:bg-accent outline-none focus-visible:ring-2 focus-visible:ring-ring'

function RailDot({ view }: { readonly view: NeedsYouCountView }) {
  if (view.kind === 'loading') return <Skeleton aria-hidden className="absolute top-1 right-1 size-1.5 rounded-full" />
  if (view.kind === 'count' && view.count > 0) return <PhaseDot tone={NEEDS_YOU_TONE} className="absolute top-1 right-1" />
  return null
}

function Rail({ onExpand }: { readonly onExpand: () => void }) {
  const railRepo = useCurrentRepo()
  const location = useLocation()
  const needsYou = useBadgeNeedsYouItems()
  const searchRepo = (location.search as { readonly repo?: RepoId | null }).repo
  const active = activeRepoScreen(location.pathname, searchRepo)
  const needsYouCount = railRepo === null ? 0 : repoNeedsYou(needsYou, railRepo.repoId)
  const { readiness, githubOf } = useNeedsYouReadiness(railRepo === null ? [] : [railRepo.repoId], { withRepos: false })
  const countView = needsYouCountOf({ readiness, github: (railRepo === null ? null : githubOf(railRepo.repoId)) ?? PENDING_READ, count: needsYouCount, held: false })

  return (
    <div className="flex h-full w-12 flex-col items-center gap-1 border-r border-border bg-sidebar py-2">
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" onClick={onExpand} className="flex size-8 items-center justify-center rounded-md hover:bg-accent outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Show sidebar">
            <PanelLeftOpen className="size-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent>Show sidebar · Ctrl+B</TooltipContent>
      </Tooltip>
      {railRepo !== null ? (
        <div className="mt-2 flex flex-col gap-1">
          {REPO_SCREENS.map(({ key, to, icon: Icon, label }) => (
            <Tooltip key={key}>
              <TooltipTrigger asChild>
                <Link to={to} search={{ repo: railRepo.repoId }} className={RAIL_LINK_CLASS} aria-label={label} aria-current={active?.repoId === railRepo.repoId && active.screen === key ? 'page' : undefined}>
                  <Icon className="size-4" />
                  {key === 'needsYou' ? <RailDot view={countView} /> : null}
                </Link>
              </TooltipTrigger>
              <TooltipContent>
                {label} · {railRepo.name}
                {key === 'needsYou' && countView.kind === 'error' ? <div>{needsYouCountErrorCopy(countView.reason)}</div> : null}
              </TooltipContent>
            </Tooltip>
          ))}
        </div>
      ) : null}
      <div className="flex-1" />
      <UpdateRailButton />
      <Tooltip>
        <TooltipTrigger asChild>
          <Link to={ROUTE_IDS.settings} className="flex size-8 items-center justify-center rounded-md hover:bg-accent outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Settings">
            <Settings className="size-4" />
          </Link>
        </TooltipTrigger>
        <TooltipContent>Settings</TooltipContent>
      </Tooltip>
    </div>
  )
}

function SidebarVersion() {
  const info = useIpcQuery('app.info')
  return <span className="mr-1 flex-1 truncate text-small text-muted-foreground">{info.status === 'success' ? `v${info.data.app}` : null}</span>
}

export function Sidebar() {
  const collapsed = useSidebarCollapsed()

  function toggle(): void {
    setSidebarCollapsed(toggleSidebarCollapsed())
  }

  if (collapsed) return <Rail onExpand={toggle} />

  return (
    <aside className="flex h-full w-[248px] shrink-0 flex-col overflow-hidden border-r border-border bg-sidebar">
      <div className="flex h-11 shrink-0 items-center gap-1 px-3">
        <PortMark />
        <span className="text-body font-semibold">port</span>
        <SidebarVersion />
        <IconButton label="New session" tooltip="New session · Ctrl+N" onClick={() => openNewSessionDialog()}>
          <Plus />
        </IconButton>
        <HistoryButton />
        <IconButton label="Hide sidebar" tooltip="Hide sidebar · Ctrl+B" onClick={toggle}>
          <PanelLeftClose />
        </IconButton>
      </div>
      <ScrollArea className="min-h-24 flex-1">
        <div className="py-2">
          <SidebarRepos />
        </div>
      </ScrollArea>
      <UpdateNotice />
      <SidebarUsage />
      <Separator />
      <SidebarFooter />
    </aside>
  )
}

function HistoryButton() {
  const navigate = useNavigate()
  return (
    <IconButton label="History" tooltip="History" onClick={() => void navigate({ to: ROUTE_IDS.history, search: {} })}>
      <History />
    </IconButton>
  )
}
