import { defineAction } from '@/main/app/define'
import { noInput } from '@/main/app/schemas'
import { runtimePreflight } from '@/main/sessions/runtime/preflight'
import { claudePreflight } from '@/utils/telemetry/funnel'

export const runtimePreflightAction = defineAction({
  name: 'runtime.preflight',
  kind: 'query',
  input: noInput,
  run: async (ctx) => {
    const result = await runtimePreflight(ctx)
    ctx.funnel.preflight(claudePreflight(result.diagnosis, result.version?.belowMinimum ?? false))
    return result
  },
})
