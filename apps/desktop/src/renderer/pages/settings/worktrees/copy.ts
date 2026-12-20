// Every pure string the Settings → Logs → Worktrees view renders.
// No DOM here.
import type { ForcedFlags, InspectedWorktree, ReclaimedWorktree, ReclaimerFailure, WorktreesPurgeResult, WorktreesReclaimResult } from '@/types/reclaimer'

/** One line per kind, naming what was refused. */
export function failureCopy(failure: ReclaimerFailure): string {
  switch (failure.kind) {
    case 'not-a-repository':
      return 'This repository’s folder isn’t a git repository any more, so its worktrees can’t be read.'
    case 'no-integration-ref':
      return `Neither origin/${failure.integration} nor a local ${failure.integration} branch exists, so finished worktrees can’t be identified. Fetch the repository, then inspect again.`
    case 'github-unavailable':
      return 'GitHub couldn’t be reached, so nothing was reclaimed. A finished worktree can’t be told from an active one without it.'
    case 'path-not-registered':
      return 'That worktree isn’t registered any more, so nothing was touched.'
    case 'not-found':
      return 'Git wasn’t found. Make sure it’s installed and on your PATH.'
    case 'cwd-missing':
      return "This repository's working directory couldn't be found on disk."
    case 'nonzero':
      return `git failed: ${failure.message}`
    case 'timeout':
      return 'git timed out.'
    case 'signalled':
      return 'git was stopped before it finished.'
    case 'output-too-large':
      return 'git’s output was too large to read.'
    case 'spawn-failed':
      return `Couldn’t run git: ${failure.message}`
  }
}

export function producerCopy(producer: InspectedWorktree['producer']): string | null {
  if (producer === 'operator') return 'operator session'
  if (producer === 'dispatched') return 'dispatched agent'
  return null
}

// --- Reclaim -------------------------------------------------------------

// One named worktree when reclaiming a single row, the count otherwise.
export function reclaimDialogTitle(count: number, singleName: string | null): string {
  if (count === 1 && singleName !== null) return `Reclaim ${singleName}?`
  return `Reclaim ${String(count)} worktree${count === 1 ? '' : 's'}?`
}

export const RECLAIM_DIALOG_BODY = 'Removes each finished worktree’s directory and deletes its merged branch. Locked or dirty worktrees are kept.'
export const RECLAIM_CONFIRM_LABEL = 'Reclaim worktrees'

function failedEntryCopy(entry: ReclaimedWorktree): string {
  return `${entry.pathBasename}: ${entry.error ?? 'unknown reason'}`
}

/** The post-reclaim toast — the plan's own three example lines, generalized
 *  over however many candidates were reclaimed. */
export function reclaimResultToast(result: Extract<WorktreesReclaimResult, { ok: true }>): string {
  const failed = result.results.filter((r) => r.outcome === 'failed')
  const total = result.results.length
  if (failed.length === 0) return `Reclaimed ${String(result.removed)} worktree${result.removed === 1 ? '' : 's'}.`
  return `Reclaimed ${String(result.removed)} of ${String(total)}. ${failed.map(failedEntryCopy).join('; ')}`
}

export function reclaimFailureToast(result: Extract<WorktreesReclaimResult, { ok: false }>): string {
  return failureCopy(result)
}

// --- Forced reclaim ------------------------------------------------------

function uncommittedFiles(dirtyFiles: number): string {
  return dirtyFiles > 0 ? `${String(dirtyFiles)} uncommitted file${dirtyFiles === 1 ? '' : 's'}` : 'uncommitted files (port couldn’t count them)'
}

export function forcedActionLabel(flags: ForcedFlags): string {
  if (!flags.unlock) return 'Discard changes and reclaim'
  return flags.forceDirty ? 'Unlock and discard changes' : 'Unlock and reclaim'
}

export function forcedConfirmLabel(flags: ForcedFlags): string {
  if (!flags.unlock) return 'Discard and reclaim'
  return flags.forceDirty ? 'Unlock and discard' : 'Unlock and reclaim'
}

export function forcedDialogTitle(name: string, flags: ForcedFlags, dirtyFiles: number): string {
  if (flags.unlock) return flags.forceDirty ? `Unlock ${name} and discard its changes?` : `Unlock and reclaim ${name}?`
  return dirtyFiles > 0 ? `Discard ${uncommittedFiles(dirtyFiles)} in ${name}?` : `Discard uncommitted changes in ${name}?`
}

export function forcedDialogBody(name: string, flags: ForcedFlags, dirtyFiles: number): string {
  if (!flags.unlock) return `Deletes ${name}’s directory, uncommitted changes included, and its merged branch. Those changes can’t be recovered.`
  if (!flags.forceDirty) {
    return `Removes the lock on ${name}, then deletes its directory and its merged branch. A lock usually means someone is still using it, so only continue if you know nothing is.`
  }
  return `Removes the lock, then deletes the directory with its ${uncommittedFiles(dirtyFiles)}. Those changes can’t be recovered.`
}

export function forcedDialogIsDestructive(flags: ForcedFlags): boolean {
  return flags.forceDirty
}

export const LOCKED_IN_USE_HINT = 'Locked and still in use, so port won’t unlock it.'

/** One toast for a path-scoped reclaim: removed, removed nothing, or the target's own error. */
export function forcedReclaimToast(name: string, result: Extract<WorktreesReclaimResult, { ok: true }>): string {
  if (result.removed > 0) return `Reclaimed ${name}.`
  const failed = result.results.find((r) => r.outcome === 'failed')
  if (failed !== undefined) return `Couldn’t reclaim ${name}: ${failed.error ?? 'unknown reason'}.`
  return `Nothing was reclaimed. ${name} changed since it was checked; its row shows why.`
}

// --- Orphan directory ----------------------------------------------------

export function purgeDialogTitle(name: string): string {
  return `Delete ${name}?`
}

export const PURGE_DIALOG_BODY = 'Deletes this directory and everything in it. git doesn’t track it, so nothing else will clear it.'
export const PURGE_CONFIRM_LABEL = 'Delete directory'

// --- The view ------------------------------------------------------------

export const WORKTREES_EXPLAINER = 'A worktree is the folder port checks out for a ticket’s branch.'
export const ALL_REPOSITORIES = 'All repositories'
export const REPOSITORY_FILTER_LABEL = 'Filter by repository'
export const REFRESH_LABEL = 'Refresh'
export const SHOW_ALL_ACTION = 'Show all worktrees'
export const CLOSE_PANE_LABEL = 'Close details'
export const EMPTY_UNFILTERED = 'No worktrees. port creates one when a stage starts on a ticket.'
export const NO_VALUE = '—'
export const REMOVE_ACTION = 'Remove worktree'
export const DELETE_FOLDER_ACTION = 'Delete folder'
export const LEFTOVER_LABEL = 'Leftover'
export const LIVE_LABEL = 'Live'
export const NO_SESSION_LABEL = 'None'
export const NO_SESSION_RECORDED = 'None recorded'
export const UNTRACKED_LABEL = 'Untracked folder'
export const UNTRACKED_HINT = 'git doesn’t track this folder, so only deleting it clears it.'
export const LEFTOVER_CALLOUT = 'This ticket is merged or closed and no session is using the worktree. Incidents reports it as a leftover worktree.'
export const BLOCKING_CALLOUT = "A stage can't start until this worktree is gone. It holds uncommitted changes from an earlier run."
export const OPEN_INCIDENTS_LINK = 'Open in Incidents'
export const DIRTY_UNKNOWN = 'Couldn’t check'
export const DIRTY_NONE = 'None'

export function emptyFilteredCopy(repo: string): string {
  return `No worktrees in ${repo}.`
}

export function removeFinishedLabel(count: number): string {
  return `Remove finished (${String(count)})`
}

export function readFailedCopy(repo: string, failure: ReclaimerFailure): string {
  return `${repo}: ${failureCopy(failure)}`
}

export function githubWarningCopy(repo: string): string {
  return `${repo}: GitHub couldn’t be reached, so a finished worktree can’t be told from an unresolved one.`
}

export function porcelainWarningCopy(repo: string): string {
  return `${repo}: the worktree list couldn’t be read directly, so a registered-but-missing folder isn’t flagged.`
}

export const COLUMN_HEADER = {
  ticket: 'Ticket',
  title: 'Title',
  branch: 'Branch',
  repository: 'Repository',
  status: 'Ticket status',
  session: 'Session',
  path: 'Path',
} as const

export const FIELD_LABEL = {
  path: 'Path',
  branch: 'Branch',
  repository: 'Repository',
  ticket: 'Ticket',
  status: 'Ticket status',
  lastSession: 'Last session',
  uncommitted: 'Uncommitted work',
  state: 'State',
  createdBy: 'Created by',
} as const

export const STATUS_LABEL = {
  open: 'Open',
  merged: 'Merged',
  closed: 'Closed',
  unknown: 'Unknown',
  none: 'No ticket',
} as const

export const NO_REMOVAL_COPY = {
  'live-session': 'A session is using this worktree. Stop it before removing.',
  active: 'The ticket is still open.',
  unresolved: 'port couldn’t match this worktree to a ticket, so it won’t remove it.',
  outside: 'This worktree is outside the folder port manages, so port won’t remove it.',
} as const

export function uncommittedCopy(dirtyFiles: number): string {
  if (dirtyFiles < 0) return DIRTY_UNKNOWN
  if (dirtyFiles === 0) return DIRTY_NONE
  return `${String(dirtyFiles)} changed file${dirtyFiles === 1 ? '' : 's'}`
}

export function lastSessionCopy(title: string | null, ago: string, live: boolean): string {
  return `${title ?? 'Untitled session'} · ${ago} · ${live ? 'Live' : 'Ended'}`
}

export function purgeResultToast(result: Extract<WorktreesPurgeResult, { ok: true }>): string {
  const name = result.pathBasename
  if (result.outcome === 'deleted') return `Deleted ${name}.`
  if (result.outcome === 'refused') return `Didn’t delete ${name}. It’s no longer an untracked directory.`
  if (result.cause === 'file-in-use') return `Couldn’t delete ${name}: a file under it is still open. Close whatever holds it, then try again.`
  return `Couldn’t delete ${name}: ${result.message ?? 'unknown reason'}.`
}
