// DESIGN §4 SessionPane — the always-open Activity · Files · Checks pane, docked from `lg` up and a rail below it.
import { useMemo } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Activity, FolderGit } from 'lucide-react'
import { DetailPane } from '@/renderer/components/detail-pane'
import { EmptyState } from '@/renderer/components/empty-state'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/renderer/components/ui/tabs'
import { paneTabOf, ROUTE_IDS } from '@/renderer/app/routes'
import { cn } from '@/renderer/lib/utils'
import { useIpcQuery } from '@/renderer/data/query'
import type { HostedSessionSnapshot } from '@/types/hosting'
import type { SessionPaneTab, SessionSearch } from '@/types/router'
import type { TranscriptEntry } from '@/utils/sessions/transcript'
import { checkRowsOf, checksCountOf, checksStateOf } from '@/renderer/session/pane/checks-model'
import type { CheckRow, ChecksState } from '@/renderer/session/pane/checks-model'
import { ChecksTab } from '@/renderer/session/pane/checks-tab'
import { ACTIVITY_EMPTY, FILES_NO_WORKSPACE, PANE_TABS_LABEL } from '@/renderer/session/pane/copy'
import { filesViewOf } from '@/renderer/session/pane/files-model'
import { FilesTab } from '@/renderer/session/pane/files-tab'
import { ControlsBox } from '@/renderer/session/controls-box'
import { PANE_TABS } from '@/renderer/session/pane/model'
import type { TabCount } from '@/renderer/session/pane/model'
import { PaneRail } from '@/renderer/session/pane/pane-rail'

interface SessionPaneProps {
  readonly snapshot: HostedSessionSnapshot
  readonly tab: SessionPaneTab
  readonly entries: readonly TranscriptEntry[]
  readonly onReveal: (uuid: string) => void
}

interface ChecksView {
  readonly rows: readonly CheckRow[]
  readonly state: ChecksState
}

export function SessionPane({ snapshot, tab, entries, onReveal }: SessionPaneProps) {
  const navigate = useNavigate()
  const repos = useIpcQuery('repos.list')
  const hasWorkspace = snapshot.workspace.root !== null
  const changes = useIpcQuery('session.changes', { sessionKey: snapshot.sessionKey }, { refetchInterval: 5000, enabled: hasWorkspace })

  const checks = useMemo<ChecksView>(() => {
    const repo = repos.data?.ok === true ? repos.data.repositories.find((candidate) => candidate.id === snapshot.repoId) : undefined
    const configured = repo !== undefined && 'config' in repo ? (repo.config.checks ?? []) : []
    const rows = checkRowsOf(configured, entries)
    return { rows, state: checksStateOf(snapshot.repoId, configured, rows) }
  }, [repos.data, snapshot.repoId, entries])

  const filesCount = hasWorkspace && changes.data?.ok === true ? filesViewOf(changes.data).count : 0
  const counts: Readonly<Record<SessionPaneTab, TabCount>> = {
    activity: null,
    files: filesCount > 0 ? { text: String(filesCount), tone: 'default' } : null,
    checks: checksCountOf(checks.state === 'rows' ? checks.rows : []),
  }

  function select(next: SessionPaneTab): void {
    void navigate({ to: ROUTE_IDS.session, search: (prev: SessionSearch) => ({ ...prev, pane: next }), replace: true })
  }

  return (
    <>
      <DetailPane focusOnMount={false} rootClassName="hidden lg:flex" aria-label={PANE_TABS_LABEL} data-slot="session-pane">
        <Tabs value={tab} onValueChange={(value) => select(paneTabOf(value))} className="min-h-0 flex-1 gap-3">
          <TabsList className="grid w-full grid-cols-3">
            {PANE_TABS.map(({ key, label }) => {
              const count = counts[key]
              return (
                <TabsTrigger key={key} value={key}>
                  {label}
                  {count !== null ? (
                    <span className={cn('rounded-full px-1.5 text-meta tabular-nums', count.tone === 'danger' ? 'bg-danger-pill text-danger-pill-foreground' : 'bg-background text-muted-foreground')}>{count.text}</span>
                  ) : null}
                </TabsTrigger>
              )
            })}
          </TabsList>
          {PANE_TABS.map(({ key }) => (
            <TabsContent key={key} value={key}>
              <PaneBody snapshot={snapshot} tab={key} checks={checks} onReveal={onReveal} />
            </TabsContent>
          ))}
        </Tabs>
        <ControlsBox snapshot={snapshot} />
      </DetailPane>
      <PaneRail tab={tab} onSelect={select} footer={<ControlsBox snapshot={snapshot} />}>
        {(dismissOverlay) => (
          <PaneBody
            snapshot={snapshot}
            tab={tab}
            checks={checks}
            onReveal={(uuid) => {
              dismissOverlay()
              onReveal(uuid)
            }}
          />
        )}
      </PaneRail>
    </>
  )
}

function PaneBody({ snapshot, tab, checks, onReveal }: { readonly snapshot: HostedSessionSnapshot; readonly tab: SessionPaneTab; readonly checks: ChecksView; readonly onReveal: (uuid: string) => void }) {
  switch (tab) {
    case 'activity':
      return <EmptyState icon={Activity} message={ACTIVITY_EMPTY} />
    case 'files':
      return snapshot.workspace.root === null ? <EmptyState icon={FolderGit} message={FILES_NO_WORKSPACE} /> : <FilesTab snapshot={snapshot} />
    case 'checks':
      return <ChecksTab rows={checks.rows} state={checks.state} onReveal={onReveal} />
  }
}
