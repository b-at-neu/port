import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { repoId } from '@/main/app/schemas'
import { analyzeStatus } from '@/main/features/analyze/status'

export const analyzeStatusAction = defineAction({
  name: 'analyze.status',
  kind: 'query',
  input: z.strictObject({ repoId }),
  run: (ctx, input) => analyzeStatus(ctx, input),
})
