// Per-repository run-state copy; `app/run-state.ts` drives the mutation.
import type { DispatchControlResult, HaltReport, RepoRunState, RunStatesSnapshot } from '@/types/dispatch'
import { formatShortTime } from '@/renderer/lib/time'

export const RUN_STATE_LOADING = 'Loading the saved run state…'

/** Why Run and Drain are unavailable while the terminal cockpit owns the repository. */
export const TERMINAL_RUNS_REASON = 'Your terminal cockpit runs this repo'

/** The row's store-aware line; the two store-level states override the repository's own persisted state. */
export function runStateLineCopy(repoRunState: RepoRunState, store: RunStatesSnapshot['store']): string {
  if (store.kind === 'unread') return RUN_STATE_LOADING
  if (store.kind === 'unreadable') return `Stopped — pipeline-state.json can't be read (${store.message}). Fix or delete it, then run it again.`

  const { state, since } = repoRunState
  if (state === 'dispatching') return since !== null ? `Running since ${formatShortTime(since)}` : 'Running'
  if (state === 'draining') return since !== null ? `Draining since ${formatShortTime(since)} — work in progress finishes, nothing new starts` : 'Draining — work in progress finishes, nothing new starts'
  return since !== null ? `Stopped since ${formatShortTime(since)} — press Run to start dispatching, or start your terminal cockpit to run it there` : 'Stopped — press Run to start dispatching, or start your terminal cockpit to run it there'
}

function ownershipRefusalNote(message: string | undefined): string {
  return `Stays stopped: its ownership record can't be read (${message}). Fix or delete it, then run it again.`
}

/** The line shown once a run, drain or take-over result needs attention; `null` for an ordinary success. A pause renders as a stop report instead. */
export function runStateResultNote(result: DispatchControlResult): string | null {
  if (result.command === 'take-over') {
    if (result.ok) return null
    if (result.reason === 'not-terminal') return 'Ownership changed — check the board'
    if (result.reason === 'ownership-unreadable') return ownershipRefusalNote(result.message)
    return `Couldn't run: ${result.path} couldn't be written (${result.message}). It's still stopped.`
  }
  if (result.command === 'run') {
    if (result.ok) return null
    if (result.reason === 'terminal-owns') return TERMINAL_RUNS_REASON
    if (result.reason === 'ownership-unreadable') return ownershipRefusalNote(result.message)
    if (result.reason === 'unwritable') return `Couldn't run: ${result.path} couldn't be written (${result.message}). It's still stopped.`
    return `Stays stopped: pipeline-state.json can't be read (${result.message}). Fix or delete it, then run it again.`
  }
  if (result.command === 'drain') {
    if (!result.ok) {
      if (result.reason === 'terminal-owns') return TERMINAL_RUNS_REASON
      if (result.reason === 'ownership-unreadable') return ownershipRefusalNote(result.message)
      return `Stays stopped: pipeline-state.json can't be read (${result.message}). Fix or delete it, then run it again.`
    }
    return result.persisted ? null : "Draining, but it wasn't saved to disk, so it won't survive a restart."
  }
  return null
}

export function pauseReportNote(report: Extract<HaltReport, { readonly kind: 'completed' }>, repoName: string): string {
  return `Nothing in ${repoName} will be picked up until you run it. Stopped tickets have no stage; Resume on a row restores it.`
}

export function pauseAbortedCopy(report: Extract<HaltReport, { readonly kind: 'aborted' }>): string {
  return `Nothing was stopped — ${report.path} couldn't be written (${report.message}). Labels were left alone.`
}
