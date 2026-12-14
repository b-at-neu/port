import { defineAction } from '@/main/app/define'
import { noInput } from '@/main/app/schemas'
import { countWorktrees } from '@/main/features/worktrees/count'

export const worktreesCount = defineAction({ name: 'worktrees.count', kind: 'query', input: noInput, run: (ctx) => countWorktrees(ctx) })
