import { defineAction } from '@/main/app/define'
import { queueCancelInput } from '@/main/features/session/schemas'

export const sessionQueueCancel = defineAction({
  name: 'session.queueCancel',
  kind: 'mutation',
  input: queueCancelInput,
  run: (ctx, input) => ctx.live.hostedStore.cancelQueued(input.sessionKey, input.queueId),
})
