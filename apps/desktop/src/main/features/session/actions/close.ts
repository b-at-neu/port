import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { sessionKey } from '@/main/app/schemas'
import { closeSession } from '@/main/features/session/resolve'

export const sessionClose = defineAction({
  name: 'session.close',
  kind: 'mutation',
  input: z.object({ sessionKey, worktree: z.enum(['keep', 'remove', 'force']) }),
  run: (ctx, input) => ctx.live.sessionMenu.withRefresh(closeSession(ctx, input)),
})
