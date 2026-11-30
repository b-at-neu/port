import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { repoId } from '@/main/app/schemas'
import { connectLinear } from '@/main/features/linear/connect'
import { LINEAR_TEAM_KEY } from '@/main/repos/config/schema'

export const linearConnect = defineAction({
  name: 'linear.connect',
  kind: 'mutation',
  input: z.strictObject({ repoId, teamKey: z.string().regex(LINEAR_TEAM_KEY) }),
  run: (ctx, input) => connectLinear(ctx, input),
})
