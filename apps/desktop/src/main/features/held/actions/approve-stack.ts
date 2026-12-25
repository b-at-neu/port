import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { positiveInt, repoId } from '@/main/app/schemas'
import { resolveApproveStack } from '@/main/features/held/resolve'

export const heldApproveStack = defineAction({
  name: 'held.approveStack',
  kind: 'mutation',
  input: z.object({ repoId, number: positiveInt, base: positiveInt }),
  run: (ctx, input) => resolveApproveStack(ctx, input),
})
