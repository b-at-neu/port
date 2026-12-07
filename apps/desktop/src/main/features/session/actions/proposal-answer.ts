import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { sessionKey } from '@/main/app/schemas'
import { proposalDecision } from '@/main/features/session/schemas'

export const sessionProposalAnswer = defineAction({
  name: 'session.proposalAnswer',
  kind: 'mutation',
  input: z.object({ sessionKey, permissionId: z.string().min(1), decision: proposalDecision }),
  run: (ctx, input) => ctx.live.hostedStore.answerProposal(input.sessionKey, input.permissionId, input.decision),
})
