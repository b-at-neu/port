// Pure decisions behind the Repositories screen and its list tab — no React, no data hooks.
import type { PageStateKind } from '@/renderer/components/page-state'
import { okDependency } from '@/renderer/components/readiness'
import type { Dependency, QueryLike } from '@/renderer/components/readiness'
import { inspectDenials } from '@/renderer/pipeline/denials/inspect'
import { CREATE_LABELS_REFUSED, REPO_INVOKE_ERROR, labelsCreatedCopy, labelsFailedCopy, labelsUnreadableCopy, problemCopy, problemLabel, registryBannerCopy } from '@/renderer/pages/repositories/copy'
import type { RegistryErrorReason } from '@/renderer/pages/repositories/copy'
import { MISSING_VERSION_HELP, NOT_ADOPTED_HELP, NOT_ADOPTED_LABEL, versionHelp, versionLabel } from '@/renderer/pages/repositories/version-copy'
import type { CreateLabelsResult } from '@/types/adoption'
import type { BoardSnapshot } from '@/types/board'
import type { PillStatus } from '@/types/components'
import type { RegistryFailureKind, ReposAddResponse, ReposListResponse, ReposRemoveResponse } from '@/types/ipc'
import type { ActionToast } from '@/types/toast'
import type { CompatibilityState, RepoId, RepositoryEntry } from '@/utils/repos'

type DenialInspection = ReturnType<typeof inspectDenials>

interface ListQuery {
  readonly data: ReposListResponse | undefined
  readonly status: 'pending' | 'error' | 'success'
}

export function repositoriesDependency(query: QueryLike<ReposListResponse>): Dependency {
  return okDependency(query, (data) => registryFailureCopy(data.kind), () => REPO_INVOKE_ERROR)
}

interface RepoLookup {
  readonly state: PageStateKind
  readonly entry: RepositoryEntry | null
  readonly failure: RegistryFailureKind | null
}

export function repoName(entry: RepositoryEntry): string {
  return 'config' in entry ? entry.config.repo : entry.displayName
}

const VERSION_STATUS: Readonly<Record<CompatibilityState, PillStatus>> = {
  ready: 'success',
  'upgrade-available': 'idle',
  'upgrade-required': 'attention',
  'update-port': 'attention',
}

export interface VersionPill {
  readonly status: PillStatus
  readonly label: string
  readonly help: string
}

/** A newer-than-port version wins over any config problem: it is what the user has to fix first. */
export function versionPillOf(entry: RepositoryEntry): VersionPill {
  const { compatibility } = entry
  if ('config' in entry) {
    if (compatibility === undefined) return { status: VERSION_STATUS['upgrade-required'], label: versionLabel('upgrade-required'), help: MISSING_VERSION_HELP }
    return { status: VERSION_STATUS[compatibility.state], label: versionLabel(compatibility.state), help: versionHelp(compatibility) }
  }
  if (compatibility?.state === 'update-port') return { status: 'attention', label: versionLabel('update-port'), help: versionHelp(compatibility) }
  if (entry.problem.kind === 'not-port-managed') return { status: 'idle', label: NOT_ADOPTED_LABEL, help: NOT_ADOPTED_HELP }
  return { status: 'danger', label: problemLabel(entry.problem), help: problemCopy(entry.problem) }
}

/** Stale data stays on screen, a typed registry failure is data the view renders, and only a rejected read with nothing in hand is `error`. */
export function repoLookup(query: ListQuery, repoId: string): RepoLookup {
  if (query.data === undefined) return { state: query.status === 'error' ? 'error' : 'loading', entry: null, failure: null }
  if (!query.data.ok) return { state: 'ready', entry: null, failure: query.data.kind }
  const entry = query.data.repositories.find((repository) => repository.id === repoId) ?? null
  return { state: entry === null ? 'empty' : 'ready', entry, failure: null }
}

export function registryReason(kind: RegistryFailureKind): RegistryErrorReason {
  if (kind === 'registry-malformed') return 'malformed'
  if (kind === 'registry-unsupported-version') return 'unsupported-version'
  return 'unreadable'
}

export function registryFailureCopy(kind: RegistryFailureKind): string {
  return registryBannerCopy({ path: 'registry.json', reason: registryReason(kind) })
}

function toast(tone: ActionToast['tone'], title: string): ActionToast {
  return { tone, title, description: null, action: null, cancel: null }
}

export function addResultToast(result: ReposAddResponse): ActionToast | null {
  if (!result.ok) return toast('error', `Couldn't add the repository: ${result.message}`)
  if (result.outcome === 'cancelled') return null
  if (result.outcome === 'already-registered') return toast('info', 'Already added.')
  const added = result.repositories.find((repository) => repository.id === result.added)
  return toast('success', `Added ${added === undefined ? result.added : repoName(added)}.`)
}

export function removeResultToast(name: string, result: ReposRemoveResponse): ActionToast {
  return result.ok ? toast('success', `Removed ${name}.`) : toast('error', `Couldn't remove ${name}: ${result.message}`)
}

export function createLabelsToast(repo: string, result: CreateLabelsResult): ActionToast {
  if (result.ok) return toast('success', labelsCreatedCopy(result.created.length, repo))
  if (result.kind === 'refused') return toast('error', CREATE_LABELS_REFUSED)
  if (result.kind === 'unreadable') return toast('error', labelsUnreadableCopy(result.message))
  return toast('error', labelsFailedCopy(result.created, result.message))
}

/** `null` when the repository isn't in the snapshot, or its state couldn't be read. */
export function denialsRegion(snapshot: BoardSnapshot, repoId: RepoId): DenialInspection | null {
  const repo = snapshot.state.repositories.find((r) => r.ok && r.repoId === repoId)
  if (repo === undefined || !repo.ok) return null
  return inspectDenials({ read: repo.denials, sessions: snapshot.state.sessions })
}

/** A failed read is not empty: it renders its own banner. */
export function isDenialsEmpty(inspection: DenialInspection | null): boolean {
  if (inspection === null) return true
  if (!inspection.ok) return false
  return !inspection.present || inspection.analysed === 0
}
