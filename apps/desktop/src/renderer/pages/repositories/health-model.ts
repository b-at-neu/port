// Pure view-model: folds a ready repository's config with the board's own `BoardSnapshot` into the Labels section and the stacking warning.
import type { BoardSnapshot } from '@/types/board'
import { mirrorVocabularyOf, type DisplayKey } from '@/utils/labels/display'
import type { LabelSource, VocabularyProblem, VocabularyVerdict } from '@/utils/labels/vocabulary'
import type { RepoId, ResolvedRepoConfig } from '@/utils/repos'

interface LabelRow {
  readonly name: string
  readonly key: string
  readonly roleDisplay: string
  readonly source: LabelSource
  readonly present: boolean | null
}

interface RepoLabels {
  readonly verdict: VocabularyVerdict
  readonly unverifiedReason: string | undefined
  readonly problems: readonly VocabularyProblem[]
  readonly rows: readonly LabelRow[]
}

interface RepoHealth {
  readonly labels: RepoLabels | null
  /** Stacking is on, but GitHub keeps a merged pull request's head branch, so the pull request above it is never retargeted. */
  readonly stackingWarning: boolean
}

const DISPLAY_ROLE_NAMES: Readonly<Record<DisplayKey, string>> = {
  port: 'Marker',
  needsYou: 'Needs you',
  planning: 'Planning',
  implementing: 'Implementing',
  reviewing: 'Reviewing',
  revising: 'Revising',
  approved: 'Done',
}

/** Every repository lists the seven labels the app shows. */
function rowsOf(config: ResolvedRepoConfig): readonly Omit<LabelRow, 'present'>[] {
  return mirrorVocabularyOf(config).labels.labels.map((label) => ({ name: label.name, key: label.key, roleDisplay: DISPLAY_ROLE_NAMES[label.key], source: label.source }))
}

export function repoHealth(config: ResolvedRepoConfig, repoId: RepoId, snapshot: BoardSnapshot | undefined): RepoHealth {
  const state = snapshot?.state.repositories.find((r) => r.ok && r.repoId === repoId) ?? null
  const repoState = state !== null && state.ok ? state : null

  const labels: RepoLabels | null =
    repoState === null
      ? null
      : {
          verdict: repoState.vocabulary.verdict,
          unverifiedReason: repoState.vocabulary.unverifiedReason,
          problems: repoState.vocabulary.problems,
          rows: rowsOf(config).map((row) => ({
            ...row,
            present: repoState.vocabulary.verdict === 'unverified' ? null : repoState.vocabulary.present.includes(row.name),
          })),
        }

  const stackingWarning = config.concurrency.stacking && repoState?.deleteBranchOnMerge === false

  return { labels, stackingWarning }
}
