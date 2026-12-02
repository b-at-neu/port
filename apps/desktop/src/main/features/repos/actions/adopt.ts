import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { repoId } from '@/main/app/schemas'
import { adoptRepository } from '@/main/features/repos/adopt'
import { adoptFormSchema } from '@/utils/adoption'

export const reposAdopt = defineAction({
  name: 'repos.adopt',
  kind: 'mutation',
  input: z.strictObject({ repoId, form: adoptFormSchema }),
  run: (ctx, input) => adoptRepository(ctx, input),
})
