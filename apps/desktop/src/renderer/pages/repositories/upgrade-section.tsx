// The config upgrade: the hook behind the bar's Update config button, and the section that lists what it will change.
import type { ReactNode } from 'react'
import { SettingsRow, SettingsSection } from '@/renderer/components/settings-section'
import { StatusPill } from '@/renderer/components/status-pill'
import { Button } from '@/renderer/components/ui/button'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { useIpcQuery } from '@/renderer/data/query'
import { SECTION_TITLE } from '@/renderer/pages/repositories/copy'
import { updateConfigState } from '@/renderer/pages/repositories/entry-model'
import type { UpdateConfigState, UpgradePlanState } from '@/renderer/pages/repositories/entry-model'
import { BADGE_PILL, upgradeConfirm, upgradePending, upgradeResultToast } from '@/renderer/pages/repositories/upgrade-model'
import { isLegacyConfig, OPEN_PR_LABEL, upgradeCardDescription, upgradeCardTitle, UPGRADE_RETRY } from '@/renderer/pages/repositories/version-copy'
import type { UpgradePlanView } from '@/types/upgrade'
import type { RepoCompatibility, RepoId, ResolvedRepoConfig } from '@/utils/repos'

function openUrl(url: string): void {
  window.open(url, '_blank', 'noreferrer')
}

interface UpgradeControl {
  readonly state: UpdateConfigState
  readonly pending: boolean
  readonly request: () => void
  readonly confirmDialog: ReactNode
  readonly plan: UpgradePlanView | null
  readonly retry: (() => void) | null
  readonly unreadableMessage: string | null
}

/** One upgrade per entry, shared by the bar's Update config button and the Upgrade section. */
export function useUpgrade(repoId: RepoId, config: ResolvedRepoConfig, compatibility: RepoCompatibility | undefined): UpgradeControl {
  const wanted = compatibility?.state === 'upgrade-available' || compatibility?.state === 'upgrade-required'
  const query = useIpcQuery('repos.upgradePlan', { repoId }, { enabled: wanted })
  const reply = query.data
  const plan = reply?.ok === true ? reply.plan : null
  const upgrade = useActionMutation('repos.upgrade', {
    confirm: () => (plan === null ? null : upgradeConfirm(plan, config.repo, config.branches.integration)),
    toast: { pending: upgradePending(config.repo), result: (result) => upgradeResultToast(result, config.repo, openUrl) },
    invalidates: ['repos.upgradePlan', 'repos.list'],
  })
  const planState: UpgradePlanState = !wanted || reply === undefined ? { kind: 'loading' } : reply.ok ? { kind: 'ready', openPr: reply.plan.openPr?.number ?? null } : { kind: 'unreadable' }
  return {
    state: updateConfigState(compatibility, planState),
    pending: upgrade.pending,
    request: () => upgrade.request({ repoId }),
    confirmDialog: upgrade.confirmDialog,
    plan,
    retry: reply !== undefined && !reply.ok && reply.kind === 'unreadable' ? () => void query.refetch() : null,
    unreadableMessage: reply !== undefined && !reply.ok && reply.kind === 'unreadable' ? reply.message : null,
  }
}

export function UpgradeSection({ control, compatibility }: { readonly control: UpgradeControl; readonly compatibility: RepoCompatibility }) {
  const { plan } = control
  if (plan === null) {
    return control.retry === null ? null : (
      <SettingsSection title={SECTION_TITLE.upgrade}>
        <ErrorBanner message={control.unreadableMessage ?? (control.state.kind === 'disabled' ? control.state.reason : '')} action={{ label: UPGRADE_RETRY, onClick: control.retry }} />
      </SettingsSection>
    )
  }
  return (
    <SettingsSection title={upgradeCardTitle(plan.to)} description={upgradeCardDescription(plan.from, plan.to, isLegacyConfig(compatibility))}>
      {plan.openPr === null ? null : (
        <SettingsRow label={`PR #${String(plan.openPr.number)}`}>
          <Button variant="ghost" size="small" onClick={() => openUrl(plan.openPr?.url ?? '')}>
            {OPEN_PR_LABEL}
          </Button>
        </SettingsRow>
      )}
      <div data-slot="upgrade-changes" className="flex flex-col">
        {plan.changes.map((change) => (
          <SettingsRow key={`${change.target}-${change.badge}-${change.name}`} label={<span className="font-mono">{change.name}</span>} helper={change.reason}>
            <StatusPill status={BADGE_PILL[change.badge].status} label={BADGE_PILL[change.badge].label} className="w-20 shrink-0" />
          </SettingsRow>
        ))}
      </div>
      {plan.notes.map((note) => (
        <p key={note} className="py-1 text-meta text-muted-foreground">
          {note}
        </p>
      ))}
    </SettingsSection>
  )
}
