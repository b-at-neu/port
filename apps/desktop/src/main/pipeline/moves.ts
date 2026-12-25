// Pure: what each operator move makes of a ticket, keyed on the move and the status it leaves. A source the move does not name is `null`, which the table reports as `not-applicable`.
import type { OperatorMove } from '@/types/actions'
import { overrideNext } from '@/utils/actions/override'
import type { MoveNext } from '@/utils/actions/override'
import { queueReasonSchema } from '@/utils/pipeline/ticket'
import type { QueueReason, Status, Ticket } from '@/utils/pipeline/ticket'
import { exitsOf } from '@/utils/pipeline/exits'

export type { MoveNext }

type MoveOf<K extends OperatorMove['kind']> = Extract<OperatorMove, { readonly kind: K }>
type MoveTable = { readonly [K in OperatorMove['kind']]: (ticket: Ticket, move: MoveOf<K>, at: string) => MoveNext | null }

const queued = (at: string, reason: QueueReason): Status => ({ kind: 'queued', reason, since: at })
const held = (detail: string): Status => ({ kind: 'held', on: 'paused', detail })

/** The queue reason a pause recorded, or `retry` for a detail that names none. */
function reasonOf(detail: string): QueueReason {
  const parsed = queueReasonSchema.safeParse(detail)
  return parsed.success ? parsed.data : 'retry'
}

/** A pull request stage a refresh may interrupt: a review or revision waiting its turn, or an approved merge. */
export function refreshable(ticket: Ticket): boolean {
  if (ticket.pr === null) return false
  const { stage, status } = ticket
  if (stage === 'review' || stage === 'revise') return status.kind === 'queued'
  return stage === 'merge' && status.kind === 'waiting-on-you' && status.gate === 'merge'
}

export const OPERATOR_MOVES: MoveTable = {
  hold: ({ stage, status }) => {
    if (status.kind === 'queued') return { stage, status: held(status.reason) }
    if (status.kind === 'running' || status.kind === 'blocked') return { stage, status: held('retry') }
    return { stage, status: held((status as Extract<Status, { kind: 'held' }>).detail) }
  },
  resume: ({ stage, status }, _move, at) => ({ stage, status: queued(at, reasonOf((status as Extract<Status, { kind: 'held' }>).detail)) }),
  retry: ({ stage }, _move, at) => ({ stage, status: queued(at, 'retry') }),
  override: (ticket, { to }, at) => (ticket.status.kind === 'done' ? null : overrideNext(ticket, to, at)),
  refresh: (_ticket, _move, at) => ({ stage: 'refresh', status: queued(at, 'new') }),
  unblock: (_ticket, { route }, at) => {
    if (route === 'plan') return { stage: 'plan', status: queued(at, 'new') }
    if (route === 'implementation') return { stage: 'implement', status: queued(at, 'new') }
    if (route === 'review') return { stage: 'review', status: queued(at, 'new') }
    if (route === 'revision') return { stage: 'revise', status: queued(at, 'changes-requested') }
    return { stage: 'refresh', status: queued(at, 'new') }
  },
  revise: ({ pr }, _move, at) => ({
    stage: 'revise',
    status: queued(at, 'changes-requested'),
    pr: { ...pr!, approvedAt: null },
  }),
  grant: ({ stage, status }) => ({ stage, status }),
  'approve-plan': (_ticket, _move, at) => ({ stage: 'implement', status: queued(at, 'new') }),
  'request-plan-changes': (_ticket, _move, at) => ({ stage: 'plan', status: queued(at, 'changes-requested') }),
  escalate: ({ stage, status }, { detail }) => (status.kind === 'queued' || status.kind === 'held' || status.kind === 'running' ? { stage, status: { kind: 'waiting-on-you', gate: 'escalation', detail } } : null),
}

export function applyMove(ticket: Ticket, move: OperatorMove, at: string): MoveNext | null {
  if (move.kind !== 'escalate') {
    const exits = exitsOf(ticket)
    const allowed =
      move.kind === 'unblock'
        ? exits.some((e) => e.kind === 'unblock' && e.route === move.route)
        : move.kind === 'override'
          ? exits.some((e) => e.kind === 'override' && e.to === move.to)
          : exits.some((e) => e.kind === move.kind)
    if (!allowed) return null
  }
  const apply = OPERATOR_MOVES[move.kind] as (ticket: Ticket, move: OperatorMove, at: string) => MoveNext | null
  return apply(ticket, move, at)
}
