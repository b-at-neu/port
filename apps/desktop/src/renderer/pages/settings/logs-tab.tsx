// Settings → Logs: one tab over the audit log, incidents and denials, keyed on the `log` search param.
import { useNavigate, useSearch } from '@tanstack/react-router'
import { Tabs, TabsList, TabsTrigger } from '@/renderer/components/ui/tabs'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { LOG_LABEL, SETTINGS_GRID } from '@/renderer/pages/settings/copy'
import { AuditTab } from '@/renderer/pages/settings/audit/tab'
import { IncidentsTab } from '@/renderer/pages/settings/incidents/tab'
import { DenialsTab } from '@/renderer/pages/settings/denials/tab'
import { LOG_VIEWS } from '@/types/router'
import type { LogView } from '@/types/router'

function LogBody({ log }: { readonly log: LogView }) {
  switch (log) {
    case 'audit':
      return <AuditTab />
    case 'incidents':
      return <IncidentsTab />
    case 'denials':
      return <DenialsTab />
  }
}

export function LogsTab() {
  const search = useSearch({ from: ROUTE_IDS.settings })
  const navigate = useNavigate()
  const log = search.log ?? 'audit'

  return (
    <div className="flex flex-col gap-3">
      <Tabs value={log} onValueChange={(value) => void navigate({ to: ROUTE_IDS.settings, search: { section: 'logs', log: value as LogView }, replace: true })}>
        <TabsList className="mx-4 mt-2">
          {LOG_VIEWS.map((id) => (
            <TabsTrigger key={id} value={id}>
              {LOG_LABEL[id]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <div className={SETTINGS_GRID}>
        <LogBody log={log} />
      </div>
    </div>
  )
}
