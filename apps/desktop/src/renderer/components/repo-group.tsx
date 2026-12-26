// One repository's group in the sidebar — header with its run-state menu, the four repo screens, then its sessions (DESIGN §4's `RepoGroup`).
import { Link, useNavigate } from '@tanstack/react-router'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { PhaseDot } from '@/renderer/components/phase-dot'
import { SessionRow } from '@/renderer/components/session-row'
import { StatusPill } from '@/renderer/components/status-pill'
import { StatusPillMenu } from '@/renderer/components/status-pill-menu'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { phaseLineOf } from '@/renderer/app/pipelines-model'
import { REPO_SCREENS } from '@/renderer/app/repo-nav-model'
import { runStateMenu } from '@/renderer/app/repo-pill'
import { TERMINAL_RUNS_REASON } from '@/renderer/app/run-state-copy'
import type { RunStateMenuItem } from '@/renderer/app/repo-pill'
import { LiveSessionEntry } from '@/renderer/app/sidebar-sessions'
import type { ActiveRepoScreen, PipelineRow, PipelineSessionRow, SidebarSelection } from '@/types/shell'
import type { SessionMarks } from '@/types/hosting'
import { cn } from '@/renderer/lib/utils'
import { SELECTED_ROW_CLASS, isUserSessionSelected, repoHoldsSelection, repoToggleLabel } from '@/renderer/app/sidebar-selection'
import { useRunState } from '@/renderer/app/run-state'
import { ROUTE_IDS } from '@/renderer/app/routes'

const SCREEN_ROW_CLASS = 'flex h-7 items-center gap-2 rounded-md px-2 text-body text-foreground-secondary hover:bg-accent outline-none focus-visible:ring-2 focus-visible:ring-ring'

/** `unreadable` ownership disables Run and Drain outright — the pill itself
 *  never reads `Running`/`Draining` under it. */
function ownershipDisabledReason(owner: Extract<PipelineRow, { readonly ready: true }>['owner'], unreadableMessage: string | null): string | null {
  if (owner === 'unreadable') return `.port/cockpit.json can't be read (${unreadableMessage ?? 'unknown reason'})`
  if (owner === 'terminal') return TERMINAL_RUNS_REASON
  return null
}

function pillTooltip(row: Extract<PipelineRow, { readonly ready: true }>): string | undefined {
  if (row.pill.kind === 'error') return row.pill.reason
  return row.owner === 'terminal' ? 'Your terminal cockpit runs this repo.' : undefined
}

function RunStateMenu({ row, onRetry }: { readonly row: Extract<PipelineRow, { readonly ready: true }>; readonly onRetry: () => void }) {
  const runState = useRunState()
  const ownershipReason = ownershipDisabledReason(row.owner, row.unreadableMessage)
  const selectors: Record<RunStateMenuItem['key'], () => void> = {
    run: () => runState.run(row.repoId, row.name),
    drain: () => runState.drain(row.repoId, row.name),
    stop: () => runState.stop(row.repoId, row.name),
    retry: onRetry,
    'take-over': () => runState.takeOver(row.repoId, row.name),
  }
  return (
    <>
      <StatusPillMenu
        status={row.pill.status}
        label={row.pill.label}
        pending={runState.pending}
        items={runStateMenu(row.pill, ownershipReason, row.owner === 'terminal').map((entry) => ({ ...entry, onSelect: selectors[entry.key] }))}
        tooltip={pillTooltip(row)}
      />
      {runState.confirmDialog}
    </>
  )
}

export type RepoCountView = { readonly kind: 'loading' } | { readonly kind: 'error'; readonly copy: string } | { readonly kind: 'count'; readonly count: number }

function CountPill({ view }: { readonly view: RepoCountView }) {
  if (view.kind === 'loading') return <Skeleton aria-hidden className="h-4 w-5 rounded-full" />
  if (view.kind === 'error') {
    const copy = view.copy
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span aria-label={copy} className="rounded-full bg-idle-pill px-1.5 py-0.5 text-meta font-medium text-idle-pill-foreground">
            ?
          </span>
        </TooltipTrigger>
        <TooltipContent>{copy}</TooltipContent>
      </Tooltip>
    )
  }
  if (view.count === 0) return null
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="rounded-full bg-phase-needs-you-pill px-1.5 py-0.5 text-meta font-medium tabular-nums text-phase-needs-you-pill-foreground">{view.count}</span>
      </TooltipTrigger>
      <TooltipContent>{view.count} waiting on you</TooltipContent>
    </Tooltip>
  )
}

function StageLinks({ sessions, selectedKey }: { readonly sessions: readonly PipelineSessionRow[]; readonly selectedKey: string | null }) {
  const navigate = useNavigate()

  function open(session: PipelineSessionRow): void {
    if (session.sessionKey !== null) {
      void navigate({ to: ROUTE_IDS.session, search: { key: session.sessionKey } })
    } else if (session.transcript !== null) {
      void navigate({
        to: ROUTE_IDS.transcript,
        params: { sessionId: session.transcript.sessionId },
        search: { agentId: session.transcript.agentId, from: 'pipeline', focusIndex: null, title: session.label, item: { repoId: session.repoId, number: session.number } },
      })
    }
  }

  return (
    <div className="flex flex-col">
      {sessions.map((session) => (
        <SessionRow
          key={session.key}
          density="nested"
          leading={<PhaseDot tone={session.tone} />}
          title={session.label}
          statusText={session.statusText}
          tooltip={{ title: session.label, line: phaseLineOf(session) }}
          selected={session.key === selectedKey}
          onOpen={() => open(session)}
          marks={null}
        />
      ))}
    </div>
  )
}

interface RepoGroupProps {
  readonly row: PipelineRow
  readonly count: RepoCountView
  readonly collapsed: boolean
  readonly selectedKey: string | null
  readonly selection: SidebarSelection
  readonly activeScreen: ActiveRepoScreen | null
  readonly marks: SessionMarks | undefined
  readonly onToggle: () => void
  readonly onRetry: () => void
}

function SessionsList({ row, selectedKey, selection, marks }: Pick<RepoGroupProps, 'row' | 'selectedKey' | 'selection' | 'marks'>) {
  if (row.sessions.length === 0 && row.userSessions.length === 0) return null
  return (
    <div className="flex flex-col pb-0.5">
      <StageLinks sessions={row.sessions} selectedKey={selectedKey} />
      {row.userSessions.map((session) => (
        <div key={session.sessionKey} className="pl-6">
          <LiveSessionEntry session={session} marks={marks} selected={isUserSessionSelected(session.sessionKey, selection)} />
        </div>
      ))}
    </div>
  )
}

export function RepoGroup({ row, count, collapsed, selectedKey, selection, activeScreen, marks, onToggle, onRetry }: RepoGroupProps) {
  if (!row.ready) {
    const rowClass = 'flex h-7 items-center gap-1.5 rounded-md px-2 text-body text-foreground-secondary hover:bg-accent'
    const content = (
      <>
        <span className="w-3.5 shrink-0" />
        <span className="flex-1 truncate" title={row.name}>
          {row.label}
        </span>
        {row.notice === 'config-error' ? <StatusPill status="danger" label="Config error" /> : <StatusPill status="idle" label="Not ready" />}
      </>
    )
    return (
      <div>
        {row.notice === 'adopt' ? (
          <Link to={ROUTE_IDS.settingsRepo} params={{ repoId: row.repoId }} search={{}} className={rowClass}>
            {content}
          </Link>
        ) : (
          <Link to={ROUTE_IDS.settings} search={{ section: 'repositories', repo: row.repoId }} className={rowClass}>
            {content}
          </Link>
        )}
        <SessionsList row={row} selectedKey={selectedKey} selection={selection} marks={marks} />
      </div>
    )
  }

  const holds = repoHoldsSelection(row, collapsed, selectedKey, activeScreen, selection)
  const toggleLabel = repoToggleLabel(row.label, collapsed, holds)

  return (
    <div data-slot="repo-group">
      <div className={cn('flex h-7 items-center gap-1.5 rounded-md px-2 text-body text-foreground-secondary hover:bg-accent', holds !== null && SELECTED_ROW_CLASS)}>
        <button type="button" onClick={onToggle} className="shrink-0 outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={toggleLabel} aria-expanded={!collapsed}>
          {collapsed ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
        </button>
        <span className="flex-1 truncate" title={row.name}>
          {row.label}
        </span>
        {row.held !== null || row.needsKey || row.appNotInstalled ? (
          <Link to={ROUTE_IDS.settings} search={{ section: 'repositories', repo: row.repoId }} className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {row.held !== null ? <StatusPill status="attention" label="Held" /> : row.needsKey ? <StatusPill status="danger" label="Needs key" /> : <StatusPill status="danger" label="Needs app" />}
          </Link>
        ) : (
          <>
            <CountPill view={count} />
            <RunStateMenu row={row} onRetry={onRetry} />
          </>
        )}
      </div>
      {!collapsed ? (
        <>
          <div className="flex flex-col gap-0.5 py-0.5 pl-6">
            {REPO_SCREENS.map(({ key, to, label, icon: Icon }) => {
              const active = activeScreen?.repoId === row.repoId && activeScreen.screen === key
              return (
                <Link key={key} to={to} search={{ repo: row.repoId }} data-slot="repo-screen" data-active={active} aria-current={active ? 'page' : undefined} className={cn(SCREEN_ROW_CLASS, active && 'bg-accent text-primary-text')}>
                  <Icon className="size-4 shrink-0" />
                  <span className="flex-1 truncate">{label}</span>
                  {key === 'needsYou' ? <CountPill view={count} /> : null}
                </Link>
              )
            })}
          </div>
          <SessionsList row={row} selectedKey={selectedKey} selection={selection} marks={marks} />
        </>
      ) : null}
    </div>
  )
}
