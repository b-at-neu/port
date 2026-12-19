// Settings → Logs: a full-width segmented control over the audit log, incidents, denials and worktrees, keyed on the `log` search param.
import { useNavigate, useSearch } from '@tanstack/react-router'
import { Tabs, TabsList, TabsTrigger } from '@/renderer/components/ui/tabs'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { LOG_LABEL } from '@/renderer/pages/settings/copy'
import { AuditTab } from '@/renderer/pages/settings/audit/tab'
import { IncidentsTab } from '@/renderer/pages/settings/incidents/tab'
import { DenialsTab } from '@/renderer/pages/settings/denials/tab'
import { WorktreesTab } from '@/renderer/pages/settings/worktrees/tab'
import { LOG_VIEWS } from '@/types/router'
import type { LogView } from '@/types/router'

export function LogsStrip() {
  const search = useSearch({ from: ROUTE_IDS.settings })
  const navigate = useNavigate()
  const log = search.log ?? 'audit'

  return (
    <Tabs value={log} onValueChange={(value) => void navigate({ to: ROUTE_IDS.settings, search: { section: 'logs', log: value as LogView }, replace: true })} className="border-b border-border px-4 pb-3">
      <TabsList className="w-full">
        {LOG_VIEWS.map((id) => (
          <TabsTrigger key={id} value={id}>
            {LOG_LABEL[id]}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  )
}

export function LogsTab() {
  const search = useSearch({ from: ROUTE_IDS.settings })
  const log = search.log ?? 'audit'

  switch (log) {
    case 'audit':
      return <AuditTab />
    case 'incidents':
      return <IncidentsTab />
    case 'denials':
      return <DenialsTab />
    case 'worktrees':
      return <WorktreesTab />
  }
}
