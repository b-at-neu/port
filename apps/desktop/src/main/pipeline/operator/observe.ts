// State-first, then (only once the state moved, and only when the plan carries one) the comment —
// a failed comment must still leave the state write standing.
import { stateMoved } from '@/types/writes'
import type { StateWriteContext } from '@/main/pipeline/context'
import { writeMove } from '@/main/pipeline/operator/apply'

import { observationWrite, snapshotTrails } from '@/main/pipeline/observation'
import { observationIntent } from '@/main/pipeline/incidents/raise'
import { commentRepeats } from '@/utils/pipeline/gates'

import type { ApplyObservationResult, ApplyObservationParams } from '@/types/actions'

export async function applyObservation(ctx: StateWriteContext, params: ApplyObservationParams): Promise<ApplyObservationResult> {
  const { entry, item, observation } = params
  const ticket = ctx.stores.pipelineState.ticket(entry.id, { kind: observation.itemKind, number: observation.number })
  if (ticket === null) return { labels: { kind: 'item-unavailable' }, comment: null }

  const plan = observationWrite(observation, item, entry.config.branches.integration)
  if (plan.move.kind === 'escalate' && snapshotTrails(ticket, params.snapshotAt)) return { labels: { kind: 'no-op' }, comment: null }
  const incident = observationIntent(observation, item, plan, params.snapshotAt ?? null)
  const labels = await writeMove(ctx, {
    ...(incident === null ? {} : { incident }),
    entry,
    kind: observation.itemKind,
    number: observation.number,
    ticket,
    move: plan.move,
    actor: null,
    assignees: { kind: 'exactly', logins: item.assignees },
    addAssignees: [],
    action: plan.action,
    auditDir: params.auditDir,
  })
  if (!stateMoved(labels) || plan.comment === null) return { labels, comment: null }
  if (commentRepeats({ body: plan.comment, comments: item.comments ?? undefined, headRefOid: item.headRefOid ?? '' })) return { labels, comment: null }

  const comment = await ctx.tracker.postComment({
    request: {
      repoId: entry.id,
      repo: entry.config.repo,
      kind: observation.itemKind,
      number: observation.number,
      body: plan.comment,
      action: plan.action,
      scratchDir: params.scratchDir,
    },
    repoRoot: entry.path,
    auditDir: params.auditDir,
  })
  return { labels, comment }
}
