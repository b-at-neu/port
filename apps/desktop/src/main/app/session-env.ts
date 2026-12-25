// Composition root: may import both linear and github layers.
import { linearSessionEnv } from '@/main/linear/session-env'
import { bridgeSessionEnv } from '@/main/github/bridge/session-env'
import type { Platform } from '@/main/platform'
import type { TokenBridge } from '@/types/token-bridge'

export type SessionEnvCtx = Pick<Platform, 'fs' | 'secrets' | 'which' | 'env'> & {
  readonly bin: string
  readonly userData: string
}

/** The SDK `env` for a session in `cwd`, merging Linear and bridge deltas over `ctx.env`. Returns `null` to inherit the process environment. */
export async function sessionEnvFor(ctx: SessionEnvCtx, bridge: TokenBridge, cwd: string): Promise<Readonly<Record<string, string | undefined>> | null> {
  const [linearDelta, bridgeDelta] = await Promise.all([linearSessionEnv(ctx, cwd), bridgeSessionEnv(ctx, bridge, cwd)])
  if (linearDelta === null && bridgeDelta === null) return null
  return { ...ctx.env, ...linearDelta, ...bridgeDelta }
}
