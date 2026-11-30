import { resolveLinearKey } from '@/main/linear/credential'
import type { Platform } from '@/main/platform'
import { pathOps } from '@/main/platform/paths'

interface ConfigShape {
  readonly tracker?: unknown
}

/** The SDK `env` for a Linear repository's session carrying the stored key, or `null` when nothing needs injecting. The SDK replaces `process.env` instead of merging, so the inherited variables are spread in. */
export async function linearSessionEnv(ctx: Pick<Platform, 'fs' | 'secrets' | 'env'>, cwd: string): Promise<Readonly<Record<string, string | undefined>> | null> {
  const config = await ctx.fs.readJson<ConfigShape>(pathOps.join(cwd, '.claude', 'port.config.json'))
  if (!config.ok || config.value.tracker !== 'linear') return null
  const key = await resolveLinearKey(ctx)
  if (!key.ok || key.source !== 'stored') return null
  return { ...ctx.env, LINEAR_API_KEY: key.key }
}
