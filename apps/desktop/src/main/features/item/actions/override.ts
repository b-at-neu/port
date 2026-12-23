import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { expectedView, positiveInt, repoId } from '@/main/app/schemas'
import { refreshAfterWrite } from '@/main/features/board'
import { readyEntryOf } from '@/main/pipeline/context'
import { applyOverride } from '@/main/pipeline/operator/override'
import { OVERRIDE_STAGES } from '@/types/actions'

const SUBJECT = "'item:override'"

export const itemOverride = defineAction({
  name: 'item.override',
  kind: 'mutation',
  input: z.object({ repoId, kind: z.enum(['issue', 'pull-request']), number: positiveInt, to: z.enum(OVERRIDE_STAGES), expected: expectedView }),
  run: async (ctx, input) => {
    const entry = await readyEntryOf(ctx, SUBJECT, input.repoId, (message) => `${SUBJECT} could not list repositories: ${message}`)
    const result = await applyOverride(ctx, { request: input, snapshot: ctx.live.watcher.snapshot(), entry, auditDir: ctx.paths.userData, scratchDir: ctx.paths.temp })
    if (result.ok && result.outcome.kind === 'applied') await refreshAfterWrite(ctx, SUBJECT, input.repoId)
    return result
  },
})
