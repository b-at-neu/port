import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { repoId } from '@/main/app/schemas'
import { inspectAdoption } from '@/main/features/repos/inspect-adoption'
import { LINEAR_TEAM_KEY } from '@/main/repos/config/schema'

export const reposInspectAdoption = defineAction({
  name: 'repos.inspectAdoption',
  kind: 'query',
  input: z.strictObject({ repoId, linearTeam: z.string().regex(LINEAR_TEAM_KEY).optional() }),
  run: (ctx, input) => inspectAdoption(ctx, input),
})
