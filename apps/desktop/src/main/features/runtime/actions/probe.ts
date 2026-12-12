import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { repoId } from '@/main/app/schemas'
import { probeRuntime } from '@/main/features/runtime/resolve'
import { claudePreflight } from '@/utils/telemetry/funnel'

export const runtimeProbe = defineAction({
  name: 'runtime.probe',
  kind: 'mutation',
  input: z.object({ repoId: repoId.nullable() }),
  run: async (ctx, input) => {
    const result = await probeRuntime(ctx, input.repoId)
    ctx.funnel.preflight(claudePreflight(result.diagnosis, false))
    return result
  },
})
