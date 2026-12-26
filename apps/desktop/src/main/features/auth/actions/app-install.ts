import { z } from 'zod'
import { repoId } from '@/main/app/schemas'
import { defineAction } from '@/main/app/define'
import type { AppInstallStatus } from '@/types/token'

const input = z.object({ repoId })

export const authAppInstall = defineAction({
  name: 'auth.appInstall',
  kind: 'query',
  input,
  async run(ctx, { repoId: id }): Promise<AppInstallStatus> {
    const resolution = await ctx.repos.resolve(id)
    if (!resolution.ok) return { kind: 'signed-out' }

    const { owner, name } = resolution.entry.config
    const result = await ctx.tokenCache.get({ owner, name }, { refresh: true })

    if (result.ok) return { kind: 'installed' }
    switch (result.kind) {
      case 'app-not-installed':
        return { kind: 'not-installed', installUrl: result.installUrl ?? null }
      case 'service-unreachable':
        return { kind: 'service-unreachable' }
      case 'signed-out':
        return { kind: 'signed-out' }
      case 'forbidden':
        return { kind: 'no-access' }
    }
  },
})
