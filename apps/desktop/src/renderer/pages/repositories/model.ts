// Pure decisions behind the Repositories screen and its list tab — no React, no data hooks.
import type { PageStateKind } from '@/renderer/components/page-state'
import { okDependency } from '@/renderer/components/readiness'
import type { Dependency, QueryLike } from '@/renderer/components/readiness'
import { blankRunRows, checkDraftsOf, checksOf } from '@/renderer/components/check-rows-model'
import type { CheckDraft } from '@/renderer/components/check-rows-model'
import {
  CREATE_LABELS_REFUSED,
  OPEN_PR,
  REPO_INVOKE_ERROR,
  checksAlreadyProposedToast,
  checksAlreadySetToast,
  checksFailedToast,
  checksInvalidToast,
  checksProposedToast,
  checksStaleToast,
  checksUnparseableToast,
  labelsCreatedCopy,
  labelsFailedCopy,
  labelsUnreadableCopy,
  registryBannerCopy,
} from '@/renderer/pages/repositories/copy'
import type { RegistryErrorReason } from '@/renderer/pages/repositories/copy'
import type { CreateLabelsResult } from '@/types/adoption'
import type { ProposeChecksResult } from '@/types/checks-proposal'
import type { RegistryFailureKind, ReposAddResponse, ReposListResponse, ReposRemoveResponse } from '@/types/ipc'
import type { ActionToast } from '@/types/toast'
import { sameChecks } from '@/utils/repos'
import type { CheckEntry, RepositoryEntry } from '@/utils/repos'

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

function toast(tone: ActionToast['tone'], title: string, action: ActionToast['action'] = null): ActionToast {
  return { tone, title, description: null, action, cancel: null }
}

export interface ChecksEdit {
  readonly from: readonly CheckEntry[]
  readonly draft: readonly CheckDraft[]
}

export function startChecksEdit(checks: readonly CheckEntry[]): ChecksEdit {
  return { from: checks, draft: checkDraftsOf(checks) }
}

interface ChecksSave {
  readonly invalidRows: readonly number[]
  readonly blocked: 'blank-run' | 'unchanged' | null
  readonly to: CheckEntry[]
}

export function checksSave(edit: ChecksEdit): ChecksSave {
  const invalidRows = blankRunRows(edit.draft)
  const to = checksOf(edit.draft)
  const blocked = invalidRows.length > 0 ? 'blank-run' : sameChecks(to, edit.from) ? 'unchanged' : null
  return { invalidRows, blocked, to }
}

/** Every `ok` reply closes the editor; a failure keeps the draft so nothing typed is lost. */
export function closesChecksEditor(result: ProposeChecksResult): boolean {
  return result.ok
}

export function proposeChecksToast(repo: string, result: ProposeChecksResult, openUrl: (url: string) => void): ActionToast {
  const openPr = (url: string) => ({ label: OPEN_PR, onClick: () => openUrl(url) })
  if (result.ok) {
    if (result.kind === 'already-set') return toast('info', checksAlreadySetToast(result.integration))
    if (result.kind === 'already-proposed') return toast('info', checksAlreadyProposedToast(result.number), openPr(result.url))
    return toast('success', checksProposedToast(result.number, repo), openPr(result.url))
  }
  switch (result.kind) {
    case 'stale':
      return toast('error', checksStaleToast(result.integration))
    case 'unparseable':
      return toast('error', checksUnparseableToast(result.integration))
    case 'invalid':
      return toast('error', checksInvalidToast(result.message))
    case 'failed':
      return toast('error', checksFailedToast(result.message))
  }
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
