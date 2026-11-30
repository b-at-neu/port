import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { repoId } from '@/main/app/schemas'
import { runLinearSetup } from '@/main/features/linear/resolve'
import { LINEAR_TEAM_KEY } from '@/main/repos/config/schema'

export const linearSetup = defineAction({
  name: 'linear.setup',
  kind: 'query',
  input: z.strictObject({ repoId, teamKey: z.string().regex(LINEAR_TEAM_KEY).optional() }),
  run: (ctx, input) => runLinearSetup(ctx, input.repoId, input.teamKey),
})
