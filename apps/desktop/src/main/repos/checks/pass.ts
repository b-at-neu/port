// Runs the repository's own checks and fixes over port's planned files in a throwaway worktree, then reads back only port's paths. Fails open: any problem leaves the planned files as they were and is named in the report.
import type { Platform } from '@/main/platform'
import { pathOps } from '@/main/platform/paths'
import { checkCommandsOf, type CheckCommands } from '@/main/repos/checks/commands'
import type { CheckedFile, ConfigChecksReport, FailingCheck } from '@/types/config-checks'
import type { CommandResult } from '@/types/platform'

type ChecksContext = Pick<Platform, 'git' | 'fs' | 'shell' | 'clock' | 'paths'>

const BOOTSTRAP_TIMEOUT_MS = 10 * 60_000
const CHECK_TIMEOUT_MS = 5 * 60_000
const PASS_TIMEOUT_MS = 20 * 60_000

export interface ConfigChecksParams {
  readonly root: string
  readonly integration: string
  readonly headOid: string
  readonly configText: string
  readonly files: readonly CheckedFile[]
}

export interface ConfigChecksOutcome {
  readonly files: readonly CheckedFile[]
  readonly report: ConfigChecksReport
}

type Failure = Exclude<CommandResult, { ok: true }>

function describe(failure: Failure): string {
  switch (failure.kind) {
    case 'nonzero':
      return `exited ${String(failure.code)}`
    case 'timeout':
      return 'timed out'
    default:
      return failure.kind
  }
}

/** Runs one command bounded by `limitMs` and by what is left of the pass. */
async function runBounded(ctx: ChecksContext, params: { readonly command: string; readonly cwd: string; readonly limitMs: number; readonly deadline: number }): Promise<'passed' | 'failed' | 'timed-out' | 'out-of-time'> {
  const remaining = params.deadline - ctx.clock.now().getTime()
  if (remaining <= 0) return 'out-of-time'
  const result = await ctx.shell(params.command, { cwd: params.cwd, timeoutMs: Math.min(params.limitMs, remaining) })
  if (result.ok) return 'passed'
  return result.kind === 'timeout' ? 'timed-out' : 'failed'
}

/** Puts every tracked file the fix touched outside port's paths back, so the re-run measures what will land. */
async function restoreOthers(ctx: ChecksContext, worktree: string, ownPaths: ReadonlySet<string>): Promise<void> {
  const changed = await ctx.git(['diff', '--name-only', '-z'], worktree)
  if (!changed.ok) return
  const others = changed.stdout.split('\0').filter((path) => path !== '' && !ownPaths.has(path))
  if (others.length === 0) return
  await ctx.git(['restore', '--source=HEAD', '--worktree', '--', ...others], worktree)
}

async function writePlanned(ctx: ChecksContext, worktree: string, files: readonly CheckedFile[]): Promise<string | null> {
  for (const file of files) {
    const target = pathOps.join(worktree, file.path)
    if (file.content === null) {
      await ctx.fs.remove(target)
      continue
    }
    const made = await ctx.fs.ensureDir(pathOps.dirname(target))
    const written = made.ok ? await ctx.fs.writeText(target, file.content) : made
    if (!written.ok) return `couldn't write ${file.path}`
  }
  return null
}

async function runChecks(ctx: ChecksContext, params: { readonly worktree: string; readonly commands: CheckCommands; readonly ownPaths: ReadonlySet<string>; readonly deadline: number }): Promise<readonly FailingCheck[]> {
  const { worktree, commands, ownPaths, deadline } = params
  const failing: FailingCheck[] = []
  for (const check of commands.checks) {
    let outcome = await runBounded(ctx, { command: check.run, cwd: worktree, limitMs: CHECK_TIMEOUT_MS, deadline })
    if (outcome === 'failed' && check.fix !== null) {
      const fixed = await runBounded(ctx, { command: check.fix, cwd: worktree, limitMs: CHECK_TIMEOUT_MS, deadline })
      await restoreOthers(ctx, worktree, ownPaths)
      outcome = fixed === 'out-of-time' ? 'out-of-time' : await runBounded(ctx, { command: check.run, cwd: worktree, limitMs: CHECK_TIMEOUT_MS, deadline })
    }
    if (outcome === 'passed') continue
    failing.push({ run: check.run, outcome: outcome === 'out-of-time' ? 'not-run' : outcome })
  }
  return failing
}

async function readBack(ctx: ChecksContext, worktree: string, files: readonly CheckedFile[]): Promise<CheckedFile[]> {
  return Promise.all(
    files.map(async (file) => {
      if (file.content === null) return file
      const read = await ctx.fs.readText(pathOps.join(worktree, file.path))
      return read.ok ? { path: file.path, content: read.value } : file
    }),
  )
}

export async function runConfigChecks(ctx: ChecksContext, params: ConfigChecksParams): Promise<ConfigChecksOutcome> {
  const { root, integration, headOid, files } = params
  const unchanged = (report: ConfigChecksReport): ConfigChecksOutcome => ({ files, report })

  const commands = checkCommandsOf(params.configText)
  if (!commands.ok) return unchanged({ kind: 'skipped', reason: commands.reason })
  if (commands.checks.length === 0) return unchanged({ kind: 'none' })

  const fetched = await ctx.git(['fetch', '--no-tags', 'origin', `refs/heads/${integration}`], root)
  if (!fetched.ok) return unchanged({ kind: 'skipped', reason: `fetching ${integration} ${describe(fetched)}` })
  const worktree = pathOps.join(ctx.paths.temp, `port-config-checks-${globalThis.crypto.randomUUID()}`)
  const added = await ctx.git(['worktree', 'add', '--detach', worktree, headOid], root)
  if (!added.ok) return unchanged({ kind: 'skipped', reason: `creating a checkout ${describe(added)}` })

  try {
    const deadline = ctx.clock.now().getTime() + PASS_TIMEOUT_MS
    const failedWrite = await writePlanned(ctx, worktree, files)
    if (failedWrite !== null) return unchanged({ kind: 'skipped', reason: failedWrite })

    for (const command of commands.bootstrap) {
      const outcome = await runBounded(ctx, { command, cwd: worktree, limitMs: BOOTSTRAP_TIMEOUT_MS, deadline })
      if (outcome !== 'passed') return unchanged({ kind: 'skipped', reason: `\`${command}\` ${outcome === 'failed' ? 'failed' : 'ran out of time'}` })
    }

    const failing = await runChecks(ctx, { worktree, commands, ownPaths: new Set(files.map((file) => file.path)), deadline })
    return { files: await readBack(ctx, worktree, files), report: failing.length === 0 ? { kind: 'passed' } : { kind: 'failing', checks: failing } }
  } finally {
    await ctx.git(['worktree', 'remove', '--force', worktree], root)
    await ctx.git(['worktree', 'prune'], root)
  }
}
