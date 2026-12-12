import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { sessionKey } from '@/main/app/schemas'

export const sessionEditResend = defineAction({
  name: 'session.editResend',
  kind: 'mutation',
  input: z.object({ sessionKey, messageUuid: z.string().min(1).max(128), text: z.string().refine((text) => text.trim() !== '') }),
  run: (ctx, input) => ctx.live.hostedStore.editResend(input.sessionKey, input.messageUuid, input.text),
})
