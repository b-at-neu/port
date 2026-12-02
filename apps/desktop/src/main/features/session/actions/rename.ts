import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { sessionKey } from '@/main/app/schemas'
import { renameTitle } from '@/main/features/session/schemas'

export const sessionRename = defineAction({
  name: 'session.rename',
  kind: 'mutation',
  input: z.object({ sessionKey, title: renameTitle }),
  run: (ctx, input) => {
    const snapshot = ctx.live.hostedStore.snapshotOf(input.sessionKey)
    if (snapshot !== null && snapshot.stage !== null) throw new Error("'session:rename' cannot rename a stage session")
    return ctx.live.hostedStore.rename(input.sessionKey, input.title)
  },
})
