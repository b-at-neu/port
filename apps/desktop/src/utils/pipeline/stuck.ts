// Pure stuck-ticket and stuck-repo classifiers. No I/O, no React, no renderer imports.
import type { DispatchOwner, RunState } from '@/types/dispatch'
import type { PullRequestCommentNode } from '@/types/github'
import type { TicketView } from '@/utils/pipeline/stages'
import { escalationOf } from '@/utils/actions/decide'

export interface EscalationRecord {
  // The ticket record's own status detail; empty for an imported escalation.
  readonly detail: string
  // null = never read, so a missing reason is unproven.
  readonly comments: readonly PullRequestCommentNode[] | null
}

export function isStuckTicket(view: TicketView, record: EscalationRecord): boolean {
  if (view.status.kind !== 'waiting-on-you' || view.status.gate !== 'escalation') return false
  return record.detail === '' && record.comments !== null && escalationOf(record.comments).reason === null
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

export function stuckRepo(input: StuckRepoInput): StuckRepoCause | null {
  if (input.owner === 'terminal') return null
  if (input.queued === 0) return null
  if (input.storeUnreadable) return 'unreadable'
  if (input.runState === null) return 'no-run-state'
  if (input.runState === 'paused') return 'paused'
  return null
}
