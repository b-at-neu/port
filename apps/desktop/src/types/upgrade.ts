// The upgrade action's plan and result, as the upgrade card reads them.
import type { PendingMigration } from '@/types/adoption'
import type { LabelMigrationTally } from '@/types/label-migration'
import type { PortVersion } from '@/utils/repos'

export type UpgradeBadge = 'create' | 'edit' | 'rename' | 'delete'

export interface UpgradeChange {
  readonly target: 'label' | 'file'
  readonly badge: UpgradeBadge
  readonly name: string
  readonly reason: string
}

export interface UpgradePlanView {
  readonly from: PortVersion
  readonly to: PortVersion
  readonly required: boolean
  readonly migrations: readonly PendingMigration[]
  /** Labels first, then files, each in execution order. */
  readonly changes: readonly UpgradeChange[]
  /** Kept labels, dropped overrides, a skipped Linear label step. */
  readonly notes: readonly string[]
  readonly openPr: { readonly number: number; readonly url: string } | null
}

export type UpgradePlanReply = { readonly ok: true; readonly plan: UpgradePlanView } | { readonly ok: false; readonly kind: 'refused' | 'unreadable'; readonly message: string }

export type UpgradeResult =
  | { readonly kind: 'proposed' | 'already-proposed'; readonly number: number; readonly url: string; readonly labels: LabelMigrationTally | null }
  /** Nothing was written. */
  | { readonly kind: 'refused'; readonly reason: string }
  | { readonly kind: 'failed'; readonly step: 'read' | 'labels' | 'ticket' | 'commit' | 'pr'; readonly message: string; readonly labels: LabelMigrationTally | null }
