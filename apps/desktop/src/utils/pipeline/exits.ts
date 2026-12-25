// Pure: the operator moves each ticket state accepts; `moves.ts` and `decide.ts` read it so what the UI offers and what a move accepts can't disagree.
import { OVERRIDE_STAGES } from '@/types/actions'
import type { OperatorMove, OverrideStage, UnblockRoute } from '@/types/actions'
import { overrideNext } from '@/utils/actions/override'
import type { Ticket } from '@/utils/pipeline/ticket'

export interface OperatorExit {
  readonly kind: Exclude<OperatorMove['kind'], 'escalate'>
  readonly route?: UnblockRoute
  readonly to?: OverrideStage
}

export function exitsOf(ticket: Pick<Ticket, 'stage' | 'status' | 'pr'>): readonly OperatorExit[] {
  const { stage, status, pr } = ticket
  if (status.kind === 'done') return []
  const exits: OperatorExit[] = []

  if (status.kind === 'queued' || status.kind === 'running' || status.kind === 'blocked' || (status.kind === 'held' && status.on !== 'paused')) {
    exits.push({ kind: 'hold' })
  }

  if (status.kind === 'held' && status.on === 'paused') {
    exits.push({ kind: 'resume' })
  }

  if (status.kind === 'running') {
    exits.push({ kind: 'retry' })
  }

  if (pr !== null) {
    const isRefreshable = ((stage === 'review' || stage === 'revise') && status.kind === 'queued') || (stage === 'merge' && status.kind === 'waiting-on-you' && status.gate === 'merge')
    if (isRefreshable) exits.push({ kind: 'refresh' })
  }

  if (stage === 'merge' && status.kind === 'waiting-on-you' && status.gate === 'merge' && pr !== null) {
    exits.push({ kind: 'revise' })
  }

  if (stage === 'revise' && status.kind === 'queued' && status.reason === 'changes-requested') {
    exits.push({ kind: 'grant' })
  }

  if (stage === 'plan' && status.kind === 'waiting-on-you' && status.gate === 'plan-approval') {
    exits.push({ kind: 'approve-plan' })
    exits.push({ kind: 'request-plan-changes' })
  }

  for (const to of OVERRIDE_STAGES) {
    if (overrideNext(ticket, to, '') !== null) exits.push({ kind: 'override', to })
  }

  if (status.kind === 'waiting-on-you' && status.gate === 'escalation') {
    if (pr === null) {
      exits.push({ kind: 'unblock', route: 'plan' })
      exits.push({ kind: 'unblock', route: 'implementation' })
    } else {
      exits.push({ kind: 'unblock', route: 'refresh' })
      exits.push({ kind: 'unblock', route: 'review' })
      exits.push({ kind: 'unblock', route: 'revision' })
    }
  } else if (stage === 'implement' && status.kind === 'blocked') {
    exits.push({ kind: 'unblock', route: 'implementation' })
  }

  return exits
}
