// Settings → General → Updates: the running version and the update check.
import { SettingsRow, SettingsSection } from '@/renderer/components/settings-section'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { useIpcQuery } from '@/renderer/data/query'
import { UpdateBannerSlot, UpdateCheckControl, UpdateErrorSlot } from '@/renderer/app/update/status'
import { cardReadError, UPDATES_SUBJECT, UPDATES_TITLE, VERSION_ROW_LABEL } from '@/renderer/pages/settings/copy'
import { formatAppVersion } from '@/utils/about/version'

export function UpdatesSection() {
  const query = useIpcQuery('app.info')

  let helper = <Skeleton className="h-4 w-20" />
  if (query.status === 'error') helper = <>{cardReadError(UPDATES_SUBJECT)}</>
  if (query.status === 'success') helper = <span className="font-mono">{formatAppVersion(query.data.app, query.data.commit, query.data.releaseBuild)}</span>

  return (
    <SettingsSection title={UPDATES_TITLE}>
      <SettingsRow label={VERSION_ROW_LABEL} helper={helper}>
        <UpdateCheckControl />
      </SettingsRow>
      <UpdateBannerSlot />
      <UpdateErrorSlot />
    </SettingsSection>
  )
}
