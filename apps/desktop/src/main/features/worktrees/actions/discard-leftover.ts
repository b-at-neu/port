import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { repoId } from '@/main/app/schemas'
import { discardLeftover } from '@/main/features/worktrees/discard-leftover'

export const worktreesDiscardLeftover = defineAction({
  name: 'worktrees.discardLeftover',
  kind: 'mutation',
  input: z.object({ id: repoId, path: z.string().min(1) }),
  run: (ctx, input) => discardLeftover(ctx, input),
})
