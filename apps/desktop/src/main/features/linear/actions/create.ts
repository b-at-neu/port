import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { repoId } from '@/main/app/schemas'
import { createLinearMissing } from '@/main/features/linear/resolve'
import { LINEAR_TEAM_KEY } from '@/main/repos/config/schema'

export const linearCreateMissing = defineAction({
  name: 'linear.createMissing',
  kind: 'mutation',
  input: z.strictObject({ repoId, teamKey: z.string().regex(LINEAR_TEAM_KEY) }),
  run: (ctx, input) => createLinearMissing(ctx, input.repoId, input.teamKey),
})
