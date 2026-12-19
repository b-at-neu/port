// The pure view of one Repositories entry: its header pill, its banners, which overrides sit on which row, and what the Update config button may do.
import {
  ADD_KEY,
  ADOPT_REPOSITORY,
  diagnosticCopy,
  LINEAR_KEY_MISSING,
  OPEN_CONFIG_FILE,
  problemCopy,
  problemLabel,
  STACKING_DELETE_BRANCH_WARNING,
  UPDATE_CONFIG_NEWER_PORT,
  UPDATE_CONFIG_NO_VERSION,
  UPDATE_CONFIG_PLAN_LOADING,
  UPDATE_CONFIG_PLAN_UNREADABLE,
  UPDATE_CONFIG_UP_TO_DATE,
  updateConfigOpenPr,
  UPDATE_PORT,
  updatePortNotice,
} from '@/renderer/pages/repositories/copy'
import { heldGateCopy } from '@/renderer/pages/repositories/version-copy'
import type { PillStatus } from '@/types/components'
import { holdOf } from '@/utils/repo-hold'
import type { AppliedOverride, RepoCompatibility, RepoProblem, RepositoryEntry } from '@/utils/repos'
import { isReadyRepo } from '@/utils/repos'

/** The config file itself is broken, as opposed to the folder being gone or never adopted. */
export function isConfigError(problem: RepoProblem): boolean {
  switch (problem.kind) {
    case 'config-malformed':
    case 'config-invalid':
    case 'config-unreadable':
    case 'config-ref-unreadable':
    case 'effective-config-unreadable':
      return true
    case 'directory-missing':
    case 'not-a-git-repository':
    case 'not-port-managed':
      return false
  }
}

interface HeaderPill {
  readonly status: PillStatus
  readonly label: string
}

/** A problem wins, then a held dispatch, then the run state the sidebar shows. */
export function entryHeaderPill(entry: RepositoryEntry, runPill: HeaderPill): HeaderPill {
  if (!isReadyRepo(entry)) return isConfigError(entry.problem) ? { status: 'danger', label: 'Config error' } : { status: 'idle', label: problemLabel(entry.problem) }
  if (holdOf(entry) !== null) return { status: 'attention', label: 'Held' }
  return runPill
}

export type BannerAction = 'update-port' | 'add-key' | 'open-config' | 'adopt'

export interface EntryBanner {
  readonly key: string
  readonly tone: 'danger' | 'attention'
  readonly message: string
  readonly action?: { readonly kind: BannerAction; readonly label: string }
}

interface BannerInput {
  readonly entry: RepositoryEntry
  readonly name: string
  readonly keyMissing: boolean
  readonly stackingWarning: boolean
}

/** Stops first, warnings after. */
export function entryBanners({ entry, name, keyMissing, stackingWarning }: BannerInput): readonly EntryBanner[] {
  const banners: EntryBanner[] = []
  if (entry.compatibility?.state === 'update-port') banners.push({ key: 'update-port', tone: 'danger', message: updatePortNotice(name), action: { kind: 'update-port', label: UPDATE_PORT } })
  if (!isReadyRepo(entry)) return banners
  if (keyMissing) banners.push({ key: 'key-missing', tone: 'danger', message: LINEAR_KEY_MISSING, action: { kind: 'add-key', label: ADD_KEY } })
  if (holdOf(entry) === 'upgrade-required') banners.push({ key: 'upgrade-required', tone: 'danger', message: heldGateCopy('upgrade-required', entry.compatibility, name).body })
  entry.diagnostics.forEach((diagnostic, index) => banners.push({ key: `diagnostic-${String(index)}`, tone: 'attention', message: diagnosticCopy(diagnostic) }))
  if (stackingWarning) banners.push({ key: 'stacking', tone: 'attention', message: STACKING_DELETE_BRANCH_WARNING })
  return banners
}

/** The one banner a repository that never became ready carries. */
export function bannerFor(problem: RepoProblem): EntryBanner {
  const message = problemCopy(problem)
  if (problem.kind === 'config-malformed' || problem.kind === 'config-invalid') return { key: 'problem', tone: 'danger', message, action: { kind: 'open-config', label: OPEN_CONFIG_FILE } }
  if (problem.kind === 'not-port-managed') return { key: 'problem', tone: 'danger', message, action: { kind: 'adopt', label: ADOPT_REPOSITORY } }
  return { key: 'problem', tone: 'danger', message }
}

/** Every config path a row of its own shows; an override on any other path gets the Overrides section. */
export const ROW_PATHS: readonly string[] = [
  'branches.integration',
  'branches.production',
  'models.plan',
  'models.impl',
  'models.review',
  'models.revise',
  'reviewCycleCap',
  'modules.approvalGate',
  'modules.release',
  'modules.scope',
  'concurrency.overlapThreshold',
]

export function overrideFor(overrides: readonly AppliedOverride[], path: string): AppliedOverride | null {
  return overrides.find((override) => override.path === path) ?? null
}

export function unmatchedOverrides(overrides: readonly AppliedOverride[], rowPaths: readonly string[]): readonly AppliedOverride[] {
  return overrides.filter((override) => !rowPaths.includes(override.path))
}

export type UpdateConfigState = { readonly kind: 'ready' } | { readonly kind: 'disabled'; readonly reason: string }

export type UpgradePlanState = { readonly kind: 'loading' } | { readonly kind: 'unreadable' } | { readonly kind: 'ready'; readonly openPr: number | null }

/** The button always shows; this says whether pressing it can do anything. */
export function updateConfigState(compatibility: RepoCompatibility | undefined, plan: UpgradePlanState): UpdateConfigState {
  if (compatibility === undefined) return { kind: 'disabled', reason: UPDATE_CONFIG_NO_VERSION }
  if (compatibility.state === 'ready') return { kind: 'disabled', reason: UPDATE_CONFIG_UP_TO_DATE }
  if (compatibility.state === 'update-port') return { kind: 'disabled', reason: UPDATE_CONFIG_NEWER_PORT }
  if (plan.kind === 'loading') return { kind: 'disabled', reason: UPDATE_CONFIG_PLAN_LOADING }
  if (plan.kind === 'unreadable') return { kind: 'disabled', reason: UPDATE_CONFIG_PLAN_UNREADABLE }
  if (plan.openPr !== null) return { kind: 'disabled', reason: updateConfigOpenPr(plan.openPr) }
  return { kind: 'ready' }
}
