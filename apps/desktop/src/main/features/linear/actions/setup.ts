import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { repoId } from '@/main/app/schemas'
import { runLinearSetup } from '@/main/features/linear/resolve'

export const linearSetup = defineAction({
  name: 'linear.setup',
  kind: 'query',
  input: z.strictObject({ repoId }),
  run: (ctx, input) => runLinearSetup(ctx, input.repoId),
})
