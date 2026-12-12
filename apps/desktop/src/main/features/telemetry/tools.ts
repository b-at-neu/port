// The launch-time tool-version probe. Every failure is null, so an unknown version never blocks launch or suppresses an event, and the promise never rejects.
import type { AppContext } from '@/main/app/context'
import { readClaudeVersion } from '@/main/sessions/runtime/version'
import type { CommandResult } from '@/types/platform'
import type { ToolVersions } from '@/types/telemetry'
import { NO_TOOL_VERSIONS, portPluginVersion, versionIn } from '@/utils/telemetry/versions'

const GIT_PROBE_TIMEOUT_MS = 8_000
const GH_PROBE_TIMEOUT_MS = 8_000
const PLUGIN_PROBE_TIMEOUT_MS = 10_000

export interface ToolProbe {
  readonly git: CommandResult
  readonly versions: ToolVersions
}

async function orNull(read: () => Promise<string | null>): Promise<string | null> {
  try {
    return await read()
  } catch {
    return null
  }
}

/** `git --version` always runs, because the git preflight needs it; `claude` and `gh` run only when telemetry is on. */
export async function probeTools(ctx: Pick<AppContext, 'run'>, enabled: boolean): Promise<ToolProbe> {
  const gitRun = ctx.run('git', ['--version'], { timeoutMs: GIT_PROBE_TIMEOUT_MS })
  if (!enabled) return { git: await gitRun, versions: NO_TOOL_VERSIONS }
  const [git, claude, gh, plugin] = await Promise.all([
    gitRun,
    orNull(async () => {
      const read = await readClaudeVersion(ctx)
      return read.ok ? read.raw : null
    }),
    orNull(async () => {
      const result = await ctx.run('gh', ['--version'], { timeoutMs: GH_PROBE_TIMEOUT_MS })
      return result.ok ? versionIn(result.stdout) : null
    }),
    orNull(async () => {
      const result = await ctx.run('claude', ['plugin', 'list', '--json'], { timeoutMs: PLUGIN_PROBE_TIMEOUT_MS })
      return result.ok ? portPluginVersion(result.stdout) : null
    }),
  ])
  return { git, versions: { claude_version: claude, gh_version: gh, git_version: git.ok ? versionIn(git.stdout) : null, plugin_version: plugin } }
}
