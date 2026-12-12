// The legacy-label migration's facts, plan and results.
import type { DisplayKey } from '@/utils/labels/display'

export type LegacyKey =
  | 'marker'
  | 'autoPlan'
  | 'ready'
  | 'planChangesRequested'
  | 'planApproved'
  | 'readyForReview'
  | 'needsRevision'
  | 'refreshBranch'
  | 'planning'
  | 'inProgress'
  | 'reviewing'
  | 'revising'
  | 'refreshing'
  | 'planReview'
  | 'blocked'
  | 'needsHuman'
  | 'prOpened'
  | 'approved'

/** `null`: the label is absent from the repository. */
export type LabelFact = { readonly name: string; readonly color: string } | null

export interface MigrationItem {
  readonly kind: 'issue' | 'pull-request'
  readonly number: number
  readonly labels: readonly string[]
}

export type OldLabelFact = (NonNullable<LabelFact> & { readonly items: readonly MigrationItem[]; readonly truncated: boolean; readonly total: number }) | null

export interface LabelFacts {
  readonly old: Readonly<Record<LegacyKey, OldLabelFact>>
  readonly current: Readonly<Record<DisplayKey, LabelFact>>
}

export type LabelChange =
  /** A `null` colour keeps the repository's own. */
  | { readonly kind: 'rename'; readonly from: string; readonly to: string; readonly color: string | null; readonly items: number }
  | { readonly kind: 'create'; readonly name: string; readonly color: string; readonly description: string }
  | { readonly kind: 'recolour'; readonly name: string; readonly from: string; readonly to: string }
  | { readonly kind: 'delete'; readonly name: string; readonly items: number }

export interface LabelAdd {
  readonly kind: 'issue' | 'pull-request'
  readonly number: number
  readonly names: readonly string[]
}

export interface DroppedOverride {
  readonly key: string
  readonly value: string
  readonly source: 'config' | 'CLAUDE.md'
}

export interface LabelMigrationPlan {
  /** Renames, creates, recolours and deletes, in execution order. */
  readonly changes: readonly LabelChange[]
  readonly adds: readonly LabelAdd[]
  readonly addCounts: readonly { readonly name: string; readonly items: number }[]
  readonly kept: readonly { readonly name: string; readonly reason: 'no-successor' | 'unverifiable'; readonly items: number }[]
  readonly dropped: readonly DroppedOverride[]
}

export type LabelMigrationPlanReply = { readonly ok: true; readonly plan: LabelMigrationPlan } | { readonly ok: false; readonly kind: 'linear' | 'unreadable'; readonly message: string }

export interface LabelMigrationTally {
  readonly renamed: number
  readonly created: number
  readonly recoloured: number
  readonly itemsUpdated: number
  readonly deleted: number
}

export type LabelMigrationResult =
  | { readonly ok: true; readonly applied: LabelMigrationTally; readonly kept: LabelMigrationPlan['kept'] }
  | { readonly ok: false; readonly step: 'read' | 'ownership' | 'rename' | 'create' | 'recolour' | 'add' | 'verify' | 'delete'; readonly message: string; readonly applied: LabelMigrationTally }
