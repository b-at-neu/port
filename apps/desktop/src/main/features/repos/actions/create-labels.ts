import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { repoId } from '@/main/app/schemas'
import { createMissingLabels } from '@/main/features/repos/create-labels'

export const reposCreateLabels = defineAction({
  name: 'repos.createLabels',
  kind: 'mutation',
  input: z.strictObject({ repoId }),
  run: (ctx, input) => createMissingLabels(ctx, input),
})
