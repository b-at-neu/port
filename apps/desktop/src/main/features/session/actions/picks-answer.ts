import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { sessionKey } from '@/main/app/schemas'

export const sessionPicksAnswer = defineAction({
  name: 'session.picksAnswer',
  kind: 'mutation',
  input: z.object({ sessionKey, permissionId: z.string().min(1), picked: z.array(z.string().min(1)).max(10) }),
  run: (ctx, input) => ctx.live.hostedStore.answerPicks(input.sessionKey, input.permissionId, input.picked),
})
