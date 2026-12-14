import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { positiveInt, repoId } from '@/main/app/schemas'
import { resolveRetryLink } from '@/main/features/stack/resolve'

export const stackRetryLink = defineAction({
  name: 'stack.retryLink',
  kind: 'mutation',
  input: z.object({ repoId, number: positiveInt }),
  run: (ctx, input) => resolveRetryLink(ctx, input),
})
