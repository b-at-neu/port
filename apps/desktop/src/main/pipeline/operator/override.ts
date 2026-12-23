import { addAssigneesOf, overrideFor } from '@/utils/actions/plan'
import { RUN_TARGET } from '@/types/dispatch'
import type { ApplyItemOverrideParams, ItemOverrideResult } from '@/types/actions'
import { assigneesOf, refusalOf, resolveOperatorTarget, writeMove } from '@/main/pipeline/operator/apply'
import type { OperatorWriteContext } from '@/main/pipeline/operator/apply'
import { mergeApprovedBody } from '@/utils/actions/bodies'
import { stateMoved } from '@/types/writes'

/** Ends any live session for the ticket, then moves it to the chosen stage. A stale view refuses before the session is touched, and the write itself runs under the ticket's `rev`. */
export async function applyOverride(ctx: OperatorWriteContext, params: ApplyItemOverrideParams): Promise<ItemOverrideResult> {
  const { request, snapshot, entry, auditDir, scratchDir } = params
  const target = resolveOperatorTarget(ctx, { request, snapshot, entry })
  if ('ok' in target) return target
  const { repoState, item, ticket, view } = target

  const availability = overrideFor({ view, item: { ...item, ticket }, viewer: repoState.viewer })
  if (!availability.available) return refusalOf(availability.reason, item, `'override' is not applicable to ${request.kind} #${String(request.number)}`)
  if (!availability.targets.includes(request.to)) throw new Error(`'override' to '${request.to}' is not offered for ${request.kind} #${String(request.number)}`)
  if (ticket === null || repoState.viewer === null) throw new Error(`'override' needs a tracked ticket for ${request.kind} #${String(request.number)}`)

  const ended = await ctx.live.dispatcher.stopFor(entry.id, request.number)
  const outcome = await writeMove(ctx, {
    entry,
    kind: request.kind,
    number: request.number,
    ticket,
    move: { kind: 'override', to: request.to },
    actor: repoState.viewer,
    assignees: assigneesOf(item, repoState.viewer),
    addAssignees: addAssigneesOf(item, repoState.viewer),
    auditDir,
  })
  if (stateMoved(outcome) && request.to === 'merge' && request.kind === 'pull-request') {
    // Best-effort: the audit log already records the operator; a failed comment loses only the mention.
    await ctx.tracker.postComment({
      request: { repoId: entry.id, repo: entry.config.repo, kind: 'pull-request', number: request.number, body: mergeApprovedBody(repoState.viewer), action: 'override', scratchDir },
      repoRoot: entry.path,
      auditDir,
    }).catch(() => undefined)
  }
  const status = ctx.live.dispatcher.status().find((s) => s.repoId === entry.id)
  const startsNow = request.to !== 'merge' && status !== undefined && status.owner === 'app' && status.runState === RUN_TARGET.run
  return { ok: true, outcome, ended, startsNow }
}
