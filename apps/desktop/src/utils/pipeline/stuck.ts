// Pure stuck-ticket and stuck-repo classifiers. No I/O, no React, no renderer imports.
import type { DispatchOwner, RunState } from '@/types/dispatch'
import type { TicketView } from '@/utils/pipeline/stages'

/** True when a ticket is at the escalation gate with no recorded reason — its only exit is a manual unblock, but port can't say why. */
export function isStuckTicket(view: TicketView, hasReason: boolean): boolean {
  return view.status.kind === 'waiting-on-you' && view.status.gate === 'escalation' && !hasReason
}

export type StuckRepoCause = 'no-run-state' | 'paused' | 'unreadable'

export interface StuckRepoInput {
  /** `null` means no run-state entry — reads as paused, same as explicit `'paused'`. */
  readonly runState: RunState | null
  /** `true` when the run-state store is unreadable or the owner field is `'unreadable'`. */
  readonly storeUnreadable: boolean
  /** `null` when no dispatch record exists for this repository. */
  readonly owner: DispatchOwner | null
  /** Count of tickets in `queued` status for this repository. */
  readonly queued: number
}

/**
 * Returns the cause when the repository is effectively stopped and has queued tickets behind it,
 * or `null` when it is not stuck.
 *
 * Decision order (earlier wins):
 * 1. Terminal owner → `null` (intentionally stopped, not an error).
 * 2. No queued tickets → `null`.
 * 3. Store or owner unreadable → `'unreadable'`.
 * 4. No run-state entry → `'no-run-state'`.
 * 5. Explicitly paused → `'paused'`.
 * 6. Dispatching or draining → `null`.
 */
export function stuckRepo(input: StuckRepoInput): StuckRepoCause | null {
  if (input.owner === 'terminal') return null
  if (input.queued === 0) return null
  if (input.storeUnreadable) return 'unreadable'
  if (input.runState === null) return 'no-run-state'
  if (input.runState === 'paused') return 'paused'
  return null
}
