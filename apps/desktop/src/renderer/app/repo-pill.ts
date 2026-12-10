// The sidebar repo pill's pure decisions — what it waits on, and what its menu offers.
import type { BoardSnapshot } from '@/types/board'
import type { RepoPill } from '@/types/shell'
import { snapshotDependency } from '@/renderer/components/readiness'
import type { Dependency, QueryLike } from '@/renderer/components/readiness'
import { RUN_STATE_LOADING, TERMINAL_RUNS_REASON } from '@/renderer/app/run-state-copy'

export const PILL_LOADING = 'Loading…'
export const PILL_FAILED = 'Read failed'
export const PILL_TIMED_OUT = 'Timed out'

export interface RunStateMenuItem {
  readonly key: 'run' | 'drain' | 'stop' | 'retry' | 'take-over'
  readonly label: string
  readonly hint: string
  readonly current: boolean
  readonly disabledReason: string | null
}

/** The run-state store is global, so one dependency covers every repo. `unreadable` is settled — it has its own pill. */
function storeDependency(snapshot: QueryLike<BoardSnapshot>): Dependency {
  return snapshot.data?.runStates.store.kind === 'unread' || snapshot.data === undefined ? { kind: 'pending' } : { kind: 'settled' }
}

export function repoPillDependencies(snapshot: QueryLike<BoardSnapshot>): readonly Dependency[] {
  return [snapshotDependency(snapshot), storeDependency(snapshot)]
}

function item(key: RunStateMenuItem['key'], label: string, hint: string, current: boolean, disabledReason: string | null): RunStateMenuItem {
  return { key, label, hint, current, disabledReason }
}

function disabledMenu(reason: string): readonly RunStateMenuItem[] {
  return [item('run', 'Run', 'start dispatching', false, reason), item('drain', 'Drain', 'finish in-flight', false, reason), item('stop', 'Stop', 'stop now', false, reason)]
}

export function runStateMenu(pill: RepoPill, ownershipReason: string | null, terminalOwned = false): readonly RunStateMenuItem[] {
  if (pill.kind === 'loading') return disabledMenu(RUN_STATE_LOADING)
  if (pill.kind === 'error') return [...disabledMenu(pill.reason), item('retry', 'Retry', 'read again', false, null)]
  if (terminalOwned) {
    return [item('take-over', 'Take over', 'run it here instead', false, null), item('run', 'Run', 'start dispatching', false, TERMINAL_RUNS_REASON), item('drain', 'Drain', 'finish in-flight', false, TERMINAL_RUNS_REASON)]
  }

  const { display } = pill
  return [
    item('run', 'Run', 'start dispatching', display === 'dispatching', display === 'dispatching' ? 'Already running' : ownershipReason),
    item('drain', 'Drain', 'finish in-flight', display === 'draining', display === 'draining' ? 'Already draining' : display === 'stopped' ? 'Already stopped' : ownershipReason),
    item('stop', 'Stop', 'stop now', display === 'stopped', display === 'stopped' ? 'Already stopped' : null),
  ]
}
