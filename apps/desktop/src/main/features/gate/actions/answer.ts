import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { positiveInt, repoId } from '@/main/app/schemas'
import { refreshAfterWrite } from '@/main/features/board'
import { gateAnswer as answer } from '@/main/pipeline/operator/gate'
import { GATE_DECISIONS, type GateAnswerResponse } from '@/types/gate'
import type { CardDecision } from '@/utils/flow/cards'

const input = z
  .object({ repoId, number: positiveInt, decision: z.enum(GATE_DECISIONS), feedback: z.string().nullable(), skipComment: z.boolean() })
  .refine((value) => value.decision !== 'request-changes' || value.skipComment || (value.feedback !== null && value.feedback.trim() !== ''), {
    path: ['feedback'],
    message: "'feedback' is required when requesting changes without skipping the comment",
  })

const NO_FEEDBACK = 'The operator asked for changes without saying which.'

export const gateAnswer = defineAction({
  name: 'gate.answer',
  kind: 'mutation',
  input,
  run: async (ctx, request): Promise<GateAnswerResponse> => {
    // A plan session still waiting on its card owns the decision, and its feedback reaches the session rather than a comment.
    const card = ctx.live.stageLauncher.planCardOf(request.repoId, request.number)
    if (card !== null) {
      const decision: CardDecision = request.decision === 'approve' ? { kind: 'approve' } : { kind: 'keep-editing', feedback: request.feedback?.trim() || NO_FEEDBACK }
      const answered = await ctx.live.stageLauncher.answerPlan(card.sessionKey, card.permissionId, decision, 'operator')
      if (answered !== null) {
        if (answered.ok) {
          await refreshAfterWrite(ctx, "'gate:answer'", request.repoId)
          return { kind: 'answered', comment: null, labels: { kind: 'applied', argv: [] } }
        }
        return { kind: 'answered', comment: null, labels: { kind: 'state-unsaved', message: answered.kind === 'plan-not-approved' ? answered.message : 'the plan card is no longer waiting' } }
      }
    }
    const result = await answer(ctx, { ...request, auditDir: ctx.paths.userData, scratchDir: ctx.paths.temp })
    if (result.kind === 'answered' && result.labels.kind === 'applied') await refreshAfterWrite(ctx, "'gate:answer'", request.repoId)
    return result
  },
})
