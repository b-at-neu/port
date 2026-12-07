import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { repoId } from '@/main/app/schemas'
import { FLOW_DEFINITIONS } from '@/main/features/flow/definitions'
import type { FlowAvailability } from '@/types/flow'

export const flowAvailability = defineAction({
  name: 'flow.availability',
  kind: 'query',
  input: z.object({ repoId, flow: z.string().min(1) }),
  run: async (ctx, input): Promise<FlowAvailability> => {
    const definition = FLOW_DEFINITIONS[input.flow]
    if (definition === undefined) throw new Error(`flow.availability named unknown flow '${input.flow}'`)
    const resolved = await ctx.repos.resolve(input.repoId)
    if (!resolved.ok) return { kind: 'disabled', reason: 'not-ready' }
    return (await definition.available?.(ctx, resolved.entry)) ?? { kind: 'ready' }
  },
})
