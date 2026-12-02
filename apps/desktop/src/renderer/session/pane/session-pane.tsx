// DESIGN §4 SessionPane — the always-open Activity · Files · Checks pane, docked from `lg` up and a rail below it.
import { useNavigate } from '@tanstack/react-router'
import { Activity, FolderGit, ListChecks } from 'lucide-react'
import { DetailPane } from '@/renderer/components/detail-pane'
import { EmptyState } from '@/renderer/components/empty-state'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/renderer/components/ui/tabs'
import { paneTabOf, ROUTE_IDS } from '@/renderer/app/routes'
import type { HostedSessionSnapshot } from '@/types/hosting'
import type { SessionPaneTab, SessionSearch } from '@/types/router'
import { ChangesBody } from '@/renderer/session/changes-pane'
import { ControlsBox } from '@/renderer/session/controls-box'
import { PaneRail } from '@/renderer/session/pane/pane-rail'
import { ACTIVITY_EMPTY, CHECKS_EMPTY, FILES_NO_WORKSPACE, PANE_TABS_LABEL } from '@/renderer/session/pane/copy'
import { PANE_TABS } from '@/renderer/session/pane/model'

export function SessionPane({ snapshot, tab }: { readonly snapshot: HostedSessionSnapshot; readonly tab: SessionPaneTab }) {
  const navigate = useNavigate()

  function select(next: SessionPaneTab): void {
    void navigate({ to: ROUTE_IDS.session, search: (prev: SessionSearch) => ({ ...prev, pane: next }), replace: true })
  }

  return (
    <>
      <DetailPane focusOnMount={false} rootClassName="hidden lg:flex" aria-label={PANE_TABS_LABEL} data-slot="session-pane">
        <Tabs value={tab} onValueChange={(value) => select(paneTabOf(value))} className="min-h-0 flex-1 gap-3">
          <TabsList className="grid w-full grid-cols-3">
            {PANE_TABS.map(({ key, label, count }) => (
              <TabsTrigger key={key} value={key}>
                {label}
                {count !== null ? <span className="rounded-full bg-background px-1.5 text-meta tabular-nums text-muted-foreground">{count}</span> : null}
              </TabsTrigger>
            ))}
          </TabsList>
          {PANE_TABS.map(({ key }) => (
            <TabsContent key={key} value={key}>
              <PaneBody snapshot={snapshot} tab={key} />
            </TabsContent>
          ))}
        </Tabs>
        <ControlsBox snapshot={snapshot} />
      </DetailPane>
      <PaneRail tab={tab} onSelect={select} footer={<ControlsBox snapshot={snapshot} />}>
        <PaneBody snapshot={snapshot} tab={tab} />
      </PaneRail>
    </>
  )
}

function PaneBody({ snapshot, tab }: { readonly snapshot: HostedSessionSnapshot; readonly tab: SessionPaneTab }) {
  switch (tab) {
    case 'activity':
      return <EmptyState icon={Activity} message={ACTIVITY_EMPTY} />
    case 'files':
      return snapshot.workspace.root === null ? <EmptyState icon={FolderGit} message={FILES_NO_WORKSPACE} /> : <ChangesBody snapshot={snapshot} />
    case 'checks':
      return <EmptyState icon={ListChecks} message={CHECKS_EMPTY} />
  }
}
