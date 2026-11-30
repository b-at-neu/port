import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { checkLinear } from '@/main/features/linear/resolve'
import { LINEAR_TEAM_KEY } from '@/main/repos/config/schema'

export const linearCheck = defineAction({
  name: 'linear.check',
  kind: 'query',
  input: z.strictObject({ teamKey: z.string().regex(LINEAR_TEAM_KEY) }),
  run: (ctx, input) => checkLinear(ctx, input.teamKey),
})
