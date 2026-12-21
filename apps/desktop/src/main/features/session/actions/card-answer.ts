import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { sessionKey } from '@/main/app/schemas'
import { cardDecision } from '@/main/features/session/schemas'

export const sessionCardAnswer = defineAction({
  name: 'session.cardAnswer',
  kind: 'mutation',
  input: z.object({ sessionKey, permissionId: z.string().min(1), decision: cardDecision }),
  // A plan session's review card moves its ticket on, so the launcher answers it; every other card is answered on the session itself.
  run: async (ctx, input) => (await ctx.live.stageLauncher.answerPlan(input.sessionKey, input.permissionId, input.decision, 'operator')) ?? ctx.live.hostedStore.answerCard(input.sessionKey, input.permissionId, input.decision),
})
