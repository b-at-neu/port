import type { RunState } from '@/types/dispatch'

/** The command that restores the state a run/drain just left, or `null` when it was not a reversible step. */
export function undoCommandFor(prior: RunState | null, command: 'run' | 'drain'): 'run' | 'drain' | 'pause' | null {
  if (command === 'run') {
    if (prior === 'draining') return 'drain'
    if (prior === 'paused') return 'pause'
    return null
  }
  return prior === 'dispatching' ? 'run' : null
}
