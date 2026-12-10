import { defineAction } from '@/main/app/define'
import { noInput } from '@/main/app/schemas'
import { readGhStatus } from '@/main/features/gh/resolve'
import { ghPreflight } from '@/utils/telemetry/funnel'

export const ghStatus = defineAction({
  name: 'gh.status',
  kind: 'query',
  input: noInput,
  run: async (ctx) => {
    const result = await readGhStatus(ctx)
    ctx.funnel.preflight(ghPreflight(result.kind))
    return result
  },
})
