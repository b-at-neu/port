import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { repoId } from '@/main/app/schemas'
import { startAnalyze } from '@/main/features/analyze/start'

export const analyzeStartAction = defineAction({
  name: 'analyze.start',
  kind: 'mutation',
  input: z.strictObject({ repoId }),
  run: (ctx, input) => startAnalyze(ctx, input),
})
