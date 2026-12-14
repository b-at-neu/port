// Settings → General → Updates: the running version and the update check.
import { SettingsRow, SettingsSection } from '@/renderer/components/settings-section'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { useIpcQuery } from '@/renderer/data/query'
import { UpdateStatus } from '@/renderer/app/update/status'
import { cardReadError, UPDATES_SUBJECT, UPDATES_TITLE, VERSION_ROW_LABEL } from '@/renderer/pages/settings/copy'
import { formatAppVersion } from '@/utils/about/version'

export function UpdatesSection() {
  const query = useIpcQuery('app.info')

  return (
    <SettingsSection title={UPDATES_TITLE}>
      <SettingsRow label={VERSION_ROW_LABEL} helper={query.status === 'error' ? cardReadError(UPDATES_SUBJECT) : undefined}>
        {query.status === 'pending' ? <Skeleton className="h-4 w-20" /> : null}
        {query.status === 'success' ? <span className="font-mono text-small text-foreground">{formatAppVersion(query.data.app, query.data.commit, query.data.releaseBuild)}</span> : null}
      </SettingsRow>
      <div className="py-3">
        <UpdateStatus />
      </div>
    </SettingsSection>
  )
}
