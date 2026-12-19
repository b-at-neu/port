// The read-only config sections of one entry: Branches, Models, Gates & Limits, Commands & Docs, and any CLAUDE.md override no row shows.
import type { ReactNode } from 'react'
import { SettingsRow, SettingsSection } from '@/renderer/components/settings-section'
import { ConfigSwitch, ConfigValue } from '@/renderer/pages/repositories/config-value'
import { overrideFor, ROW_PATHS, unmatchedOverrides } from '@/renderer/pages/repositories/entry-model'
import { NO_CHECKS, NO_PRODUCTION_BRANCH, NOT_SET, overrideHelperCopy, overrideValueCopy, ROW_HELPER, ROW_LABEL, SECTION_TITLE } from '@/renderer/pages/repositories/copy'
import { StandardsRow } from '@/renderer/pages/repositories/standards-row'
import type { RepoId, ResolvedRepoConfig } from '@/utils/repos'

interface ConfigRowProps {
  readonly config: ResolvedRepoConfig
  readonly path: string
  readonly label: string
  readonly helper?: string
  readonly children: ReactNode
}

// A row's helper is its override's explanation when CLAUDE.md set it, else the row's own.
function ConfigRow({ config, path, label, helper, children }: ConfigRowProps) {
  const override = overrideFor(config.overrides, path)
  return (
    <SettingsRow label={label} helper={override === null ? helper : overrideHelperCopy(override)}>
      {children}
    </SettingsRow>
  )
}

export function ConfigSections({ config, repoId }: { readonly config: ResolvedRepoConfig; readonly repoId: RepoId }) {
  const checks = config.checks ?? []
  const extra = unmatchedOverrides(config.overrides, ROW_PATHS)
  return (
    <>
      <SettingsSection title={SECTION_TITLE.branches}>
        <ConfigRow config={config} path="branches.integration" label={ROW_LABEL.integration}>
          <ConfigValue value={config.branches.integration} mono />
        </ConfigRow>
        <ConfigRow config={config} path="branches.production" label={ROW_LABEL.production}>
          <ConfigValue value={config.branches.production ?? NO_PRODUCTION_BRANCH} mono={config.branches.production !== null} />
        </ConfigRow>
      </SettingsSection>

      <SettingsSection title={SECTION_TITLE.models}>
        <ConfigRow config={config} path="models.plan" label={ROW_LABEL.plan}>
          <ConfigValue value={config.models.plan} mono />
        </ConfigRow>
        <ConfigRow config={config} path="models.impl" label={ROW_LABEL.impl}>
          <ConfigValue value={config.models.impl} mono />
        </ConfigRow>
        <ConfigRow config={config} path="models.review" label={ROW_LABEL.review}>
          <ConfigValue value={config.models.review} mono />
        </ConfigRow>
        <ConfigRow config={config} path="models.revise" label={ROW_LABEL.revise}>
          <ConfigValue value={config.models.revise} mono />
        </ConfigRow>
      </SettingsSection>

      <SettingsSection title={SECTION_TITLE.gates}>
        <ConfigRow config={config} path="reviewCycleCap" label={ROW_LABEL.reviewCycleCap}>
          <ConfigValue value={String(config.reviewCycleCap)} />
        </ConfigRow>
        <ConfigRow config={config} path="modules.approvalGate" label={ROW_LABEL.approvalGate}>
          <ConfigSwitch checked={config.modules.approvalGate} label={ROW_LABEL.approvalGate} />
        </ConfigRow>
        <ConfigRow config={config} path="modules.release" label={ROW_LABEL.release}>
          <ConfigSwitch checked={config.modules.release} label={ROW_LABEL.release} />
        </ConfigRow>
        <ConfigRow config={config} path="modules.scope" label={ROW_LABEL.scope}>
          <ConfigSwitch checked={config.modules.scope} label={ROW_LABEL.scope} />
        </ConfigRow>
        <SettingsRow label={ROW_LABEL.budgetGate} helper={ROW_HELPER.budgetGate}>
          <ConfigSwitch checked={config.budgetGate} label={ROW_LABEL.budgetGate} />
        </SettingsRow>
        <SettingsRow label={ROW_LABEL.stacking} helper={ROW_HELPER.stacking}>
          <ConfigSwitch checked={config.concurrency.stacking} label={ROW_LABEL.stacking} />
        </SettingsRow>
        <ConfigRow config={config} path="concurrency.overlapThreshold" label={ROW_LABEL.concurrency} helper={ROW_HELPER.concurrency}>
          <ConfigValue value={String(config.concurrency.overlapThreshold)} />
        </ConfigRow>
      </SettingsSection>

      <SettingsSection title={SECTION_TITLE.commands}>
        {checks.length === 0 ? (
          <SettingsRow label={ROW_LABEL.checks}>
            <ConfigValue value={NO_CHECKS} />
          </SettingsRow>
        ) : (
          checks.map((check) => (
            <SettingsRow key={check} label={ROW_LABEL.check}>
              <ConfigValue value={check} mono />
            </SettingsRow>
          ))
        )}
        <StandardsRow repoId={repoId} />
        <SettingsRow label={ROW_LABEL.design}>
          <ConfigValue value={config.docs?.design ?? NOT_SET} mono={config.docs?.design != null} />
        </SettingsRow>
      </SettingsSection>

      {extra.length === 0 ? null : (
        <SettingsSection title={SECTION_TITLE.overrides}>
          {extra.map((override) => (
            <SettingsRow key={override.path ?? override.reason} label={overrideValueCopy(override)} helper={overrideHelperCopy(override)} />
          ))}
        </SettingsSection>
      )}
    </>
  )
}
