// Settings → Connections: the setup steps, Claude Code, GitHub, and the local reads, with one banner on top when setup is unfinished.
import { ErrorBanner } from '@/renderer/components/error-banner'
import { snapshotDependency } from '@/renderer/components/readiness'
import { SettingsRow, SettingsSection } from '@/renderer/components/settings-section'
import { StatusPill } from '@/renderer/components/status-pill'
import { useConnectionOverview } from '@/renderer/app/use-connection-overview'
import { LOCAL_READS_TITLE, NOTHING_SET_UP_BANNER, SETUP_INCOMPLETE_BANNER } from '@/renderer/pages/settings/copy'
import { GhSection } from '@/renderer/pages/settings/gh-section'
import { RuntimeSection } from '@/renderer/pages/settings/runtime-section'
import { SetupChecklist } from '@/renderer/components/setup-checklist'
import { SETUP_SECTION_TITLE } from '@/renderer/lib/setup-copy'
import { useSetup } from '@/renderer/actions/use-setup'
import type { PillStatus } from '@/types/components'

const TONE_PILL: Readonly<Record<'success' | 'attention' | 'danger' | 'idle', PillStatus>> = { success: 'success', attention: 'attention', danger: 'danger', idle: 'idle' }

export function ConnectionsTab() {
  const setup = useSetup()
  const overview = useConnectionOverview()
  const sourceLines = overview.lines.filter((line) => line.key.startsWith('source:'))
  const settled = !setup.loading.claude && !setup.loading.gh && !setup.loading.stack && !setup.loading.repo
  const nothingDone = setup.model.steps.every((step) => !step.done)

  return (
    <>
      {settled && !setup.model.complete ? <ErrorBanner message={nothingDone ? NOTHING_SET_UP_BANNER : SETUP_INCOMPLETE_BANNER} /> : null}
      <SettingsSection title={SETUP_SECTION_TITLE}>
        <SetupChecklist setup={setup} />
      </SettingsSection>
      <RuntimeSection setup={setup} />
      <GhSection overview={overview} />
      {snapshotDependency(overview.board).kind === 'settled' && sourceLines.length > 0 ? (
        <SettingsSection title={LOCAL_READS_TITLE}>
          {sourceLines.map((line) => (
            <SettingsRow key={line.key} label={line.label}>
              <StatusPill status={TONE_PILL[line.tone]} label={line.state} />
            </SettingsRow>
          ))}
        </SettingsSection>
      ) : null}
    </>
  )
}
