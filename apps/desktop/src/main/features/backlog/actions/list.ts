import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { repoId } from '@/main/app/schemas'
import { backlogStacksOf } from '@/main/features/backlog/stacks'
import { readyEntryOf } from '@/main/pipeline/context'
import type { BacklogResponse } from '@/types/backlog'

const SUBJECT = "'backlog:list'"

export const backlogList = defineAction({
  name: 'backlog.list',
  kind: 'query',
  input: z.object({ repoId }),
  run: async (ctx, input): Promise<BacklogResponse> => {
    const entry = await readyEntryOf(ctx, SUBJECT, input.repoId, (message) => `${SUBJECT} could not list repositories: ${message}`)
    // An unseeded repository tracks nothing yet.
    const refs = ctx.stores.pipelineState.tracked(input.repoId) ?? []
    const tracked = new Set(refs.filter((ref) => ref.kind === 'issue').map((ref) => ref.number))
    const response = await ctx.tracker.listBacklog({ repo: { owner: entry.config.owner, name: entry.config.name }, tracked })
    if (!response.ok) return response
    const repository = ctx.live.watcher.snapshot().state.repositories.find((r) => r.repoId === input.repoId)
    const stacks = backlogStacksOf(response.items, repository)
    return { ...response, items: response.items.map((item) => ({ ...item, stackOn: stacks.get(item.number) ?? null })) }
  },
})
