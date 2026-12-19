// The Tracker section — where the repository's tickets live, the Linear setup for a Linear repository, and the way to switch a GitHub one.
import { Button } from '@/renderer/components/ui/button'
import { SettingsRow, SettingsSection } from '@/renderer/components/settings-section'
import { ConfigValue } from '@/renderer/pages/repositories/config-value'
import { ROW_LABEL, SECTION_TITLE } from '@/renderer/pages/repositories/copy'
import { LinearKeySection } from '@/renderer/pages/repositories/linear-key-section'
import { LinearSetupSection } from '@/renderer/pages/repositories/linear-setup-section'
import { SWITCH_TO_LINEAR, SWITCH_TO_LINEAR_HELPER, trackerLabel } from '@/renderer/pages/repositories/tickets-copy'
import type { RepoId, ResolvedRepoConfig } from '@/utils/repos'

interface TrackerSectionProps {
  readonly config: ResolvedRepoConfig
  readonly repoId: RepoId
  readonly onSwitch: () => void
}

export function TrackerSection({ config, repoId, onSwitch }: TrackerSectionProps) {
  const linear = config.tracker === 'linear'
  return (
    <SettingsSection title={SECTION_TITLE.tracker}>
      <SettingsRow label={ROW_LABEL.tracker}>
        <ConfigValue value={trackerLabel(config.tracker, config.ticketPrefix)} />
      </SettingsRow>
      {linear ? (
        <div className="flex flex-col gap-4 py-3">
          <LinearKeySection compact />
          <LinearSetupSection repoId={repoId} team={config.ticketPrefix} />
        </div>
      ) : (
        <SettingsRow label={SWITCH_TO_LINEAR_HELPER}>
          <Button variant="outline" size="small" onClick={onSwitch}>
            {SWITCH_TO_LINEAR}
          </Button>
        </SettingsRow>
      )}
    </SettingsSection>
  )
}
