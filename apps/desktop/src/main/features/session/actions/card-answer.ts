import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { sessionKey } from '@/main/app/schemas'
import { cardDecision } from '@/main/features/session/schemas'

export const sessionCardAnswer = defineAction({
  name: 'session.cardAnswer',
  kind: 'mutation',
  input: z.object({ sessionKey, permissionId: z.string().min(1), decision: cardDecision }),
  run: (ctx, input) => ctx.live.hostedStore.answerCard(input.sessionKey, input.permissionId, input.decision),
})
