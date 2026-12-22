import type { StateWriteContext } from '@/main/pipeline/context'
import { liveTicketOf, writeMove } from '@/main/pipeline/operator/apply'
import type { AutoApprovePlanParams } from '@/types/actions'
import type { WriteOutcome } from '@/types/writes'

// No ownership read here — the caller already confirmed it, and the writer re-checks the ticket's `rev` at write time.
export async function autoApprovePlan(ctx: StateWriteContext, params: AutoApprovePlanParams): Promise<WriteOutcome> {
  const ticket = liveTicketOf(ctx, params.entry.id, 'issue', params.item.number)
  if (ticket === null) return { kind: 'item-unavailable' }
  if (!ticket.autoPlan) return { kind: 'no-op' }
  return writeMove(ctx, { entry: params.entry, kind: 'issue', number: params.item.number, ticket, move: { kind: 'approve-plan' }, actor: null, assignees: { kind: 'exactly', logins: params.item.assignees }, addAssignees: [], action: 'auto-approve-plan', auditDir: params.auditDir })
}
