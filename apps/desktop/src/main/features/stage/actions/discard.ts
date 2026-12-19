import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { discardStageWorktree } from '@/main/dispatch/stage/recover'

export const stageDiscard = defineAction({ name: 'stage.discard', kind: 'mutation', input: z.object({ id: z.string().min(1) }), run: (ctx, input) => discardStageWorktree(ctx, input.id) })
