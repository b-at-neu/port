import { z } from 'zod'
import { defineAction } from '@/main/app/define'
import { repoId } from '@/main/app/schemas'
import { openRepoConfig } from '@/main/features/repos/open-config'

export const reposOpenConfig = defineAction({
  name: 'repos.openConfig',
  kind: 'mutation',
  input: z.object({ id: repoId }),
  run: (ctx, input) => openRepoConfig(ctx, input.id),
})
