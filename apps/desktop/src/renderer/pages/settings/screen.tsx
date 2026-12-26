// The Settings screen: five tabs. General, Repositories, Connections and Usage read as one narrow column of sections; Logs runs edge to edge under its own segmented control.
// Only the active tab mounts, so a tab's queries do not run until it opens.
import type { ReactNode } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { Page } from '@/renderer/components/page'
import { ScreenHeader } from '@/renderer/components/screen-header'
import { Tabs, TabsList, TabsTrigger } from '@/renderer/components/ui/tabs'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { cn } from '@/renderer/lib/utils'
import { SETTINGS_SECTIONS } from '@/types/router'
import type { SettingsSection } from '@/types/router'
import { SECTION_LABEL, SETTINGS_COLUMN, SETTINGS_TITLE } from '@/renderer/pages/settings/copy'
import { GeneralTab } from '@/renderer/pages/settings/general-tab'
import { ConnectionsTab } from '@/renderer/pages/settings/connections-tab'
import { UsageTab } from '@/renderer/pages/settings/usage-tab'
import { LogsStrip, LogsTab } from '@/renderer/pages/settings/logs-tab'

interface SettingsScreenProps {
  /** The Repositories tab belongs to the Repositories page, so the router supplies it. */
  readonly repositoriesTab: ReactNode
}

function TabBody({ section, repositoriesTab }: { readonly section: SettingsSection; readonly repositoriesTab: ReactNode }) {
  switch (section) {
    case 'general':
      return (
        <div className={cn(SETTINGS_COLUMN, 'wrap-break-word')}>
          <GeneralTab />
        </div>
      )
    case 'repositories':
      return <div className={cn(SETTINGS_COLUMN, 'wrap-break-word')}>{repositoriesTab}</div>
    case 'connections':
      return (
        <div className={cn(SETTINGS_COLUMN, 'wrap-break-word')}>
          <ConnectionsTab />
        </div>
      )
    case 'usage':
      return (
        <div className={cn(SETTINGS_COLUMN, 'wrap-break-word')}>
          <UsageTab />
        </div>
      )
    case 'logs':
      return <LogsTab />
  }
}

export function SettingsScreen({ repositoriesTab }: SettingsScreenProps) {
  const search = useSearch({ from: ROUTE_IDS.settings })
  const navigate = useNavigate()
  const section = search.section ?? 'general'

  return (
    <Page
      variant={section === 'logs' ? 'list' : 'page'}
      bodyClassName={section === 'logs' ? 'flex overflow-hidden' : undefined}
      header={
        <>
          <ScreenHeader>{SETTINGS_TITLE}</ScreenHeader>
          <Tabs value={section} onValueChange={(value) => void navigate({ to: ROUTE_IDS.settings, search: { section: value as SettingsSection }, replace: true })} className="px-4 pb-2">
            <TabsList className="mt-2 w-full">
              {SETTINGS_SECTIONS.map((id) => (
                <TabsTrigger key={id} value={id}>
                  {SECTION_LABEL[id]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          {section === 'logs' ? <LogsStrip /> : null}
        </>
      }
    >
      <TabBody section={section} repositoriesTab={repositoriesTab} />
    </Page>
  )
}
