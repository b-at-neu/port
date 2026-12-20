import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { repoId } from '@/main/app/schemas'
import { readWorktreeChanges } from '@/main/features/worktrees/discard-leftover'

export const worktreesChanges = defineAction({
  name: 'worktrees.changes',
  kind: 'query',
  input: z.object({ id: repoId, path: z.string().min(1) }),
  run: (ctx, input) => readWorktreeChanges(ctx, input),
})
