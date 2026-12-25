import { pathOps } from '@/main/platform/paths'
import type { PlatformFs, WhichEnv, WhichResult } from '@/types/platform'
import type { TokenBridge } from '@/types/token-bridge'

interface ConfigShape {
  readonly repo?: unknown
}

interface BridgeEnvCtx {
  readonly fs: PlatformFs
  readonly which: (command: string) => Promise<WhichResult>
  readonly env: WhichEnv
  readonly bin: string
  readonly userData: string
}

/** POSIX-safe path string for use in a shell command value. */
function toPosixStr(p: string): string {
  return pathOps.toPosix(p)
}

/** The env delta that makes the bridge available to a session, or `null` when the cwd carries no parseable GitHub slug. */
export async function bridgeSessionEnv(ctx: BridgeEnvCtx, bridge: TokenBridge, cwd: string): Promise<Readonly<Record<string, string | undefined>> | null> {
  const config = await ctx.fs.readJson<ConfigShape>(pathOps.join(cwd, '.claude', 'port.config.json'))
  if (!config.ok) return null
  const repo = config.value.repo
  if (typeof repo !== 'string') return null
  const slash = repo.indexOf('/')
  if (slash < 1 || slash === repo.length - 1) return null
  const owner = repo.slice(0, slash)
  const name = repo.slice(slash + 1)
  if (owner === '' || name === '' || name.includes('/')) return null

  const ghConfigDir = pathOps.join(ctx.userData, 'bridge', 'gh-config')
  // Best-effort: a failed ensureDir still leaves GH_CONFIG_DIR pointing somewhere isolated.
  await ctx.fs.ensureDir(ghConfigDir)

  const [ghResult, nodeResult] = await Promise.all([ctx.which('gh'), ctx.which('node')])

  const delimiter = pathOps.flavour === 'win32' ? ';' : ':'
  const delta: Record<string, string | undefined> = {
    PATH: `${ctx.bin}${delimiter}${ctx.env.PATH ?? ''}`,
    PORT_TOKEN_BRIDGE_URL: bridge.url,
    PORT_TOKEN_BRIDGE_SECRET: bridge.secretFor({ owner, name }),
    GH_CONFIG_DIR: ghConfigDir,
  }

  if (ghResult.ok) delta['PORT_REAL_GH'] = ghResult.path

  if (nodeResult.ok) {
    const nodePosix = toPosixStr(nodeResult.path)
    const helperPosix = toPosixStr(pathOps.join(ctx.bin, 'git-credential-port.mjs'))
    // Inject git credential helper via env config: first entry resets the helper list for github.com,
    // second entry sets ours. Applied after all config files, so it overrides user/system config.
    const existingCount = parseInt(ctx.env.GIT_CONFIG_COUNT ?? '0', 10)
    const base = isNaN(existingCount) ? 0 : existingCount
    delta['GIT_CONFIG_COUNT'] = String(base + 2)
    delta[`GIT_CONFIG_KEY_${base}`] = 'credential.https://github.com.helper'
    delta[`GIT_CONFIG_VALUE_${base}`] = ''
    delta[`GIT_CONFIG_KEY_${base + 1}`] = 'credential.https://github.com.helper'
    delta[`GIT_CONFIG_VALUE_${base + 1}`] = `!"${nodePosix}" "${helperPosix}"`
  }

  return delta
}
