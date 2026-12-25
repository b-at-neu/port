import { pathOps } from '@/main/platform/paths'
import type { GitHubRepoRef } from '@/types/github'
import type { PlatformFs, WhichEnv, WhichResult } from '@/types/platform'
import type { TokenBridge } from '@/types/token-bridge'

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

/** The env delta that makes the bridge available to a session for `repo`, its registered repository; `null` gets no secret, so `gh` and `git` fail. */
export async function bridgeSessionEnv(ctx: BridgeEnvCtx, bridge: TokenBridge, repo: GitHubRepoRef | null):Promise<Readonly<Record<string, string | undefined>>> {
  const ghConfigDir = pathOps.join(ctx.userData, 'bridge', 'gh-config')
  // Best-effort: GH_CONFIG_DIR only hides the operator's gh settings, not the keyring.
  await ctx.fs.ensureDir(ghConfigDir)

  const [url, ghResult, nodeResult] = await Promise.all([bridge.ready, ctx.which('gh'), ctx.which('node')])

  const delimiter = pathOps.flavour === 'win32' ? ';' : ':'
  const delta: Record<string, string | undefined> = {
    PATH: `${ctx.bin}${delimiter}${ctx.env.PATH ?? ''}`,
    PORT_TOKEN_BRIDGE_URL: url ?? undefined,
    PORT_TOKEN_BRIDGE_SECRET: repo === null ? undefined : bridge.secretFor(repo),
    GH_CONFIG_DIR: ghConfigDir,
    // Deliberately invalid: a call that bypasses the wrapper fails instead of reading the keyring.
    GH_TOKEN: 'port-token-bridge-required',
  }

  if (ghResult.ok) delta['PORT_REAL_GH'] = ghResult.path

  // Injected via env config, which applies after all config files: an empty entry resets the
  // helper list for github.com, so the operator's own helper never answers, then ours is added.
  const values = ['']
  if (nodeResult.ok) {
    const helperPosix = toPosixStr(pathOps.join(ctx.bin, 'git-credential-port.mjs'))
    values.push(`!"${toPosixStr(nodeResult.path)}" "${helperPosix}"`)
  }
  const existingCount = parseInt(ctx.env.GIT_CONFIG_COUNT ?? '0', 10)
  const base = isNaN(existingCount) ? 0 : existingCount
  delta['GIT_CONFIG_COUNT'] = String(base + values.length)
  values.forEach((value, index) => {
    delta[`GIT_CONFIG_KEY_${base + index}`] = 'credential.https://github.com.helper'
    delta[`GIT_CONFIG_VALUE_${base + index}`] = value
  })

  return delta
}
