import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { repoId } from '@/main/app/schemas'
import { upgradeRepository } from '@/main/features/repos/upgrade'

export const reposUpgrade = defineAction({
  name: 'repos.upgrade',
  kind: 'mutation',
  input: z.strictObject({ repoId }),
  run: (ctx, input) => upgradeRepository(ctx, input),
})
