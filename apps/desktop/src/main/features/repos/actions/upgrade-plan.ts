import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { repoId } from '@/main/app/schemas'
import { upgradePlan } from '@/main/features/repos/upgrade'

export const reposUpgradePlan = defineAction({
  name: 'repos.upgradePlan',
  kind: 'query',
  input: z.strictObject({ repoId }),
  run: (ctx, input) => upgradePlan(ctx, input),
})
