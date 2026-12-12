import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { repoId } from '@/main/app/schemas'
import { startFlow } from '@/main/features/flow/start'

const flowTarget = z.union([z.object({ kind: z.literal('main') }), z.object({ kind: z.literal('worktree'), branch: z.string().min(1), base: z.string().min(1).nullable() })])

export const flowStart = defineAction({
  name: 'flow.start',
  kind: 'mutation',
  input: z.object({ repoId, flow: z.string().min(1), target: flowTarget, subject: z.string().min(1).max(200), message: z.string().min(1) }),
  run: (ctx, input) => startFlow(ctx, input),
})
