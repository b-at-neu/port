// The upgrade card's pure decisions: badge roles, the confirm dialog, and the toast each result shows.
import type { ConfirmSpec } from '@/renderer/components/confirm-dialog'
import { OPEN_PR_LABEL } from '@/renderer/pages/repositories/version-copy'
import type { PillStatus } from '@/types/components'
import type { LabelMigrationTally } from '@/types/label-migration'
import type { ActionToast } from '@/types/toast'
import type { UpgradeBadge, UpgradePlanView, UpgradeResult } from '@/types/upgrade'

export const BADGE_PILL: Readonly<Record<UpgradeBadge, { readonly status: PillStatus; readonly label: string }>> = {
  create: { status: 'success', label: 'Create' },
  edit: { status: 'attention', label: 'Edit' },
  rename: { status: 'attention', label: 'Rename' },
  delete: { status: 'danger', label: 'Delete' },
}

export function upgradeConfirm(plan: UpgradePlanView, repoName: string, integration: string): ConfirmSpec {
  const labelRows = plan.changes.some((change) => change.target === 'label')
  return {
    title: `Upgrade ${repoName} to ${plan.to}?`,
    description: labelRows
      ? `Labels change on GitHub now; the file changes go up as a pull request into ${integration} for you to merge.`
      : `The file changes go up as a pull request into ${integration} for you to merge.`,
    confirmLabel: labelRows ? 'Rename labels and open PR' : 'Open PR',
    tone: 'default',
  }
}

export function upgradePending(repoName: string): string {
  return `Upgrading ${repoName}…`
}

export function tallyLine(tally: LabelMigrationTally): string {
  const parts: [number, string][] = [
    [tally.renamed, 'renamed'],
    [tally.created, 'created'],
    [tally.recoloured, 'recoloured'],
    [tally.deleted, 'deleted'],
    [tally.itemsUpdated, 'items updated'],
  ]
  return parts
    .filter(([count]) => count > 0)
    .map(([count, word]) => `${String(count)} ${word}`)
    .join(', ')
}

function labelsChanged(tally: LabelMigrationTally | null): tally is LabelMigrationTally {
  return tally !== null && tallyLine(tally) !== ''
}

export function upgradeResultToast(result: UpgradeResult, repoName: string, openUrl: (url: string) => void): ActionToast {
  switch (result.kind) {
    case 'proposed':
      return { tone: 'success', title: `Opened PR #${String(result.number)}`, description: null, action: { label: OPEN_PR_LABEL, onClick: () => openUrl(result.url) }, cancel: null }
    case 'already-proposed':
      return { tone: 'info', title: `PR #${String(result.number)} already upgrades ${repoName}`, description: null, action: { label: OPEN_PR_LABEL, onClick: () => openUrl(result.url) }, cancel: null }
    case 'refused':
      return { tone: 'error', title: `Couldn't upgrade ${repoName}`, description: result.reason, action: null, cancel: null }
    case 'failed':
      return {
        tone: 'error',
        title: `Upgrade stopped at ${result.step}`,
        description: labelsChanged(result.labels) ? `${result.message} Labels already changed: ${tallyLine(result.labels)}.` : result.message,
        action: null,
        cancel: null,
      }
  }
}
