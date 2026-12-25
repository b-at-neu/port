// Pure stuck-ticket and stuck-repo classifiers. No I/O, no React, no renderer imports.
import type { DispatchOwner, RunState } from '@/types/dispatch'
import type { TicketView } from '@/utils/pipeline/stages'

// True when a ticket is at the escalation gate with no recorded reason — its only exit is a manual unblock.
export function isStuckTicket(view: TicketView, hasReason: boolean): boolean {
  return view.status.kind === 'waiting-on-you' && view.status.gate === 'escalation' && !hasReason
}

export type StuckRepoCause = 'no-run-state' | 'paused' | 'unreadable'

export interface StuckRepoInput {
  // null = no run-state entry; reads as paused the same as explicit 'paused'.
  readonly runState: RunState | null
  // true when runStates.store.kind === 'unreadable' or dispatch owner === 'unreadable'.
  readonly storeUnreadable: boolean
  // null when no dispatch record exists for this repository.
  readonly owner: DispatchOwner | null
  readonly queued: number
}

// Decision order: terminal → null; queued=0 → null; storeUnreadable → 'unreadable';
// runState null → 'no-run-state'; runState 'paused' → 'paused'; else → null.
export function stuckRepo(input: StuckRepoInput): StuckRepoCause | null {
  if (input.owner === 'terminal') return null
  if (input.queued === 0) return null
  if (input.storeUnreadable) return 'unreadable'
  if (input.runState === null) return 'no-run-state'
  if (input.runState === 'paused') return 'paused'
  return null
}
