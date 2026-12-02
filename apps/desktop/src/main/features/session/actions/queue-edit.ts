import { defineAction } from '@/main/app/define'
import { queueEditInput } from '@/main/features/session/schemas'

export const sessionQueueEdit = defineAction({
  name: 'session.queueEdit',
  kind: 'mutation',
  input: queueEditInput,
  run: (ctx, input) => ctx.live.hostedStore.editQueued(input.sessionKey, input.queueId, input.text),
})
