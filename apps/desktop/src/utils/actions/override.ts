// Pure: where an operator override may send a ticket. Shared by the move table and the renderer's availability, so neither derives it twice.
import type { OverrideStage } from '@/types/actions'
import type { QueueReason, Stage, Status, Ticket } from '@/utils/pipeline/ticket'

export interface MoveNext {
  readonly stage: Stage
  readonly status: Status
  readonly pr?: Ticket['pr']
}

const queued = (at: string, reason: QueueReason): Status => ({ kind: 'queued', reason, since: at })

/** Why each agent target is queued; `merge` has no agent and no queue. */
const QUEUE_REASON: Readonly<Record<Exclude<OverrideStage, 'merge'>, QueueReason>> = {
  plan: 'new',
  implement: 'new',
  review: 'new',
  revise: 'changes-requested',
}

/** An override invalidates any existing approval, whether it re-opens the stage or moves to the merge gate. */
function withoutApproval(pr: Ticket['pr']): Pick<MoveNext, 'pr'> {
  return pr === null ? {} : { pr: { ...pr, approvedAt: null } }
}

/** `null` when the target needs a pull request state the ticket lacks, or when nothing would change. */
export function overrideNext(ticket: Pick<Ticket, 'stage' | 'status' | 'pr'>, to: OverrideStage, at: string): MoveNext | null {
  const { stage, status, pr } = ticket
  if (to === 'merge') {
    if (pr === null || (stage === 'merge' && status.kind === 'waiting-on-you' && status.gate === 'merge')) return null
    return { stage: 'merge', status: { kind: 'waiting-on-you', gate: 'merge', detail: '' }, ...withoutApproval(pr) }
  }
  if (to === 'implement' ? pr !== null : to !== 'plan' && pr === null) return null
  if (stage === to && status.kind === 'queued') return null
  return { stage: to, status: queued(at, QUEUE_REASON[to]), ...(to === 'implement' ? {} : withoutApproval(pr)) }
}
