// Runs `release.versionCommand` in a throwaway detached worktree at the integration head, then reads back the version files and any other tracked file it modified. The operator's checkout, index and HEAD are never touched.
import type { AppContext } from '@/main/app/context'
import { parseNodeCommand } from '@/main/features/worktrees/command'
import { pathOps } from '@/main/platform/paths'
import type { CommandResult } from '@/types/platform'
import type { VersionFileWrite } from '@/types/release'

type VersionContext = Pick<AppContext, 'run' | 'fs' | 'paths'>

const COMMAND_TIMEOUT_MS = 5 * 60_000

export type VersionCommandResult =
  | { readonly kind: 'ran'; readonly files: readonly VersionFileWrite[] }
  | { readonly kind: 'refused'; readonly message: string }
  | { readonly kind: 'failed'; readonly stderr: string }

function describeFailure(result: Exclude<CommandResult, { ok: true }>): string {
  switch (result.kind) {
    case 'nonzero':
      return result.stderr.trim() !== '' ? result.stderr.trim() : `exited ${String(result.code)}`
    case 'timeout':
      return `timed out after ${String(result.timeoutMs)} ms`
    case 'signalled':
      return `stopped by ${result.signal}`
    case 'not-found':
      return `${result.command} isn't on PATH`
    case 'spawn-failed':
      return result.message
    default:
      return result.kind
  }
}

function refusal(message: string): VersionCommandResult {
  return { kind: 'refused', message }
}

export interface VersionCommandParams {
  readonly root: string
  readonly integration: string
  readonly integrationOid: string
  readonly command: string
  readonly version: string
  readonly versionFiles: readonly string[]
}

export async function runVersionCommand(ctx: VersionContext, params: VersionCommandParams): Promise<VersionCommandResult> {
  const parsed = parseNodeCommand(params.command)
  if (!parsed.ok) {
    return refusal(
      parsed.kind === 'unsupported-runner'
        ? `release.versionCommand starts with '${parsed.token}', and port only runs a node command without a shell. Wrap it in a node script, then try again.`
        : 'release.versionCommand has a shell character or an unbalanced quote. Write it as a plain node command, then try again.',
    )
  }
  const args = parsed.args.map((token) => token.replaceAll('{{version}}', params.version))

  const fetched = await ctx.run('git', ['fetch', '--no-tags', 'origin', `refs/heads/${params.integration}`], { cwd: params.root })
  if (!fetched.ok) return { kind: 'failed', stderr: describeFailure(fetched) }

  const worktree = pathOps.join(ctx.paths.temp, `release-version-${globalThis.crypto.randomUUID()}`)
  const added = await ctx.run('git', ['worktree', 'add', '--detach', worktree, params.integrationOid], { cwd: params.root })
  if (!added.ok) return { kind: 'failed', stderr: describeFailure(added) }
  try {
    const ran = await ctx.run('node', args, { cwd: worktree, timeoutMs: COMMAND_TIMEOUT_MS })
    if (!ran.ok) return ran.kind === 'not-found' ? refusal("release.versionCommand needs node on PATH, and port couldn't find it.") : { kind: 'failed', stderr: describeFailure(ran) }
    const modified = await ctx.run('git', ['diff', '--name-only', '--diff-filter=M'], { cwd: worktree })
    if (!modified.ok) return { kind: 'failed', stderr: describeFailure(modified) }
    const extra = modified.stdout.split('\n').map((line) => line.trim()).filter((line) => line !== '')
    const files: VersionFileWrite[] = []
    for (const path of new Set([...params.versionFiles, ...extra])) {
      const read = await ctx.fs.readText(pathOps.join(worktree, path))
      if (!read.ok) return { kind: 'failed', stderr: `Couldn't read ${path} after release.versionCommand ran: ${read.message}` }
      files.push({ path, content: read.value })
    }
    return { kind: 'ran', files }
  } finally {
    await ctx.run('git', ['worktree', 'remove', '--force', worktree], { cwd: params.root })
    await ctx.run('git', ['worktree', 'prune'], { cwd: params.root })
  }
}
