import type { SessionChangesFailureKind } from '@/types/workspace'
import { shortSha } from '@/renderer/session/copy'

export const PANE_ACTIVITY_LABEL = 'Activity'
export const PANE_FILES_LABEL = 'Files'
export const PANE_CHECKS_LABEL = 'Checks'

export const PANE_TABS_LABEL = 'Session pane'
export const PANE_RAIL_LABEL = 'Session pane tabs'
export const PANE_CLOSE_LABEL = 'Close pane'

export const ACTIVITY_EMPTY = 'Nothing is running in the background.'
export const FILES_NO_WORKSPACE = 'This session has no workspace to diff.'

export const REFRESH_CHANGES = 'Refresh changes'
export const FILE_NEW_TAG = 'New, not added'
export const FILE_BINARY_TAG = 'Binary'

export function filesCountLine(count: number): string {
  return `${String(count)} file${count === 1 ? '' : 's'}`
}

export function filesChangedAria(additions: number, deletions: number): string {
  return `${String(additions)} lines added, ${String(deletions)} removed`
}

export function filesUpdatedLine(age: string): string {
  return `Updated ${age}`
}

export function changesEmpty(sha: string): string {
  return `No changes since ${shortSha(sha)}.`
}

export function changesTooLarge(count: number): string {
  return `This diff is too large to show here. ${String(count)} file${count === 1 ? '' : 's'} changed.`
}

export function changesErrorCopy(failure: { readonly kind: SessionChangesFailureKind; readonly message: string } | 'unreachable', baseSha: string | null): string {
  if (failure === 'unreachable') return 'Could not reach the main process.'
  switch (failure.kind) {
    case 'base-missing':
      return baseSha !== null ? `The base commit ${shortSha(baseSha)} is gone from this repository.` : 'The base commit is gone from this repository.'
    case 'folder-missing':
      return "This session's folder no longer exists."
    case 'git-failed':
      return `git couldn't compute the diff: ${failure.message}`
    case 'unknown-session':
      return 'This session is no longer open.'
    case 'not-git':
      return "This session's folder isn't a git repository."
  }
}

export const CHECKS_NEVER_RAN = "Claude hasn't run this repository's checks in this session."
export const CHECKS_NONE_CONFIGURED = 'This repository has no checks configured.'
export const CHECKS_NO_REPO = "This session isn't in a port repository, so it has no checks."
export const CHECK_SHOW_IN_CONVERSATION = 'Show in conversation'

export const CHECK_STATUS_LABEL = {
  passed: 'Passed',
  failed: 'Failed',
  running: 'Running',
  'not-run': 'Not run',
} as const

export function checkDurationText(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000))
  return seconds < 60 ? `${String(seconds)}s` : `${String(Math.round(seconds / 60))}m`
}

export function checkMetaLine(status: 'passed' | 'failed' | 'running', age: string, durationMs: number | null): string {
  if (status === 'running') return `Started ${age}`
  return durationMs === null ? `Ran ${age}` : `Ran ${age} · took ${checkDurationText(durationMs)}`
}
