// The Maintenance section — the repository's logs, its folder, and removing it from port.
import { useNavigate } from '@tanstack/react-router'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { SettingsRow, SettingsSection } from '@/renderer/components/settings-section'
import { Button } from '@/renderer/components/ui/button'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { ConfigValue } from '@/renderer/pages/repositories/config-value'
import { LOGS_HELPER, OPEN_LOGS, REMOVE_DESCRIPTION, REMOVE_HELPER, REMOVE_REPOSITORY, removeTitle, removingCopy, ROW_LABEL, SECTION_TITLE } from '@/renderer/pages/repositories/copy'
import { removeResultToast } from '@/renderer/pages/repositories/model'
import type { RepoId } from '@/utils/repos'

interface MaintenanceSectionProps {
  readonly repoId: RepoId
  readonly name: string
  readonly path: string
}

export function MaintenanceSection({ repoId, name, path }: MaintenanceSectionProps) {
  const navigate = useNavigate()
  const remove = useActionMutation('repos.remove', {
    confirm: () => ({ title: removeTitle(name), description: REMOVE_DESCRIPTION, confirmLabel: REMOVE_REPOSITORY, tone: 'destructive' }),
    toast: { pending: removingCopy(name), result: (result) => removeResultToast(name, result) },
    invalidates: ['repos.list'],
  })
  return (
    <SettingsSection title={SECTION_TITLE.maintenance}>
      <SettingsRow label={ROW_LABEL.logs} helper={LOGS_HELPER}>
        <Button variant="outline" size="small" onClick={() => void navigate({ to: ROUTE_IDS.settings, search: { section: 'logs', log: 'audit', repo: repoId } })}>
          {OPEN_LOGS}
        </Button>
      </SettingsRow>
      <SettingsRow label={ROW_LABEL.folder}>
        <ConfigValue value={path} mono />
      </SettingsRow>
      <SettingsRow label={REMOVE_REPOSITORY} helper={REMOVE_HELPER}>
        <Button variant="destructive" size="small" disabled={remove.pending} onClick={() => remove.request({ id: repoId })}>
          {REMOVE_REPOSITORY}
        </Button>
      </SettingsRow>
      {remove.confirmDialog}
    </SettingsSection>
  )
}
