import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { repoId } from '@/main/app/schemas'
import { proposeChecks } from '@/main/features/repos/propose-checks'

const checksInput = z
  .array(z.strictObject({ run: z.string().trim().min(1), fix: z.string().trim().min(1).nullable() }))
  .max(100)

export const reposProposeChecks = defineAction({
  name: 'repos.proposeChecks',
  kind: 'mutation',
  input: z.strictObject({ repoId, from: checksInput, to: checksInput }),
  run: (ctx, input) => proposeChecks(ctx, input),
})
