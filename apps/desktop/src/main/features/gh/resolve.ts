// `'gh:status'`'s composition — the footer's status dot. This file never
// throws for a gh failure itself; every outcome is a value.
import type { GhStackExtension, GhStatus } from '@/types/gh'
import type { AppContext } from '@/main/app/context'
import type { CommandResult } from '@/types/platform'

// Every failure `ctx.run` can return once 'not-found' and 'nonzero' are handled separately below.
function messageFor(result: Exclude<CommandResult, { ok: true } | { ok: false; kind: 'not-found' | 'nonzero' }>): string {
  switch (result.kind) {
    case 'cwd-missing':
      return `working directory not found: ${result.cwd}`
    case 'signalled':
      return `gh was terminated by signal ${result.signal}`
    case 'timeout':
      return `gh timed out after ${String(result.timeoutMs)}ms`
    case 'output-too-large':
      return 'gh produced more output than this app will buffer'
    case 'spawn-failed':
      return result.message
  }
}

/** Parses the version string from `gh --version` stdout, e.g. "gh version 2.40.1 (…)" → "2.40.1". Returns `null` when unparseable. */
export function parseGhVersion(stdout: string): string | null {
  const match = /^gh version (\S+)/m.exec(stdout)
  return match?.[1] ?? null
}

/** Binary presence check: `present` when `gh --version` exits 0, `missing` when the binary is not found, `unknown` for any other failure. */
export async function readGhStatus(ctx: Pick<AppContext, 'run' | 'clock'>): Promise<GhStatus> {
  const checkedAt = ctx.clock.now().toISOString()
  const result = await ctx.run('gh', ['--version'], { timeoutMs: 8_000 })
  if (result.ok) return { kind: 'present', checkedAt, version: parseGhVersion(result.stdout) }
  if (result.kind === 'not-found') return { kind: 'missing', checkedAt }
  if (result.kind === 'nonzero') return { kind: 'unknown', message: result.stderr.trim() || 'gh --version failed', checkedAt }
  return { kind: 'unknown', message: messageFor(result), checkedAt }
}

const STACK_EXTENSION_REPO = 'github/gh-stack'

/** True when any `gh extension list` row is published from `github/gh-stack`; a different extension also named `stack` does not count. */
export function parseGhExtensions(stdout: string): boolean {
  return stdout.split(/\r?\n/).some((line) => line.split('\t')[1]?.trim().toLowerCase() === STACK_EXTENSION_REPO)
}

export async function readGhStackExtension(ctx: Pick<AppContext, 'run' | 'clock'>): Promise<GhStackExtension> {
  const checkedAt = ctx.clock.now().toISOString()
  const result = await ctx.run('gh', ['extension', 'list'], { timeoutMs: 8_000 })
  if (result.ok) return { kind: parseGhExtensions(result.stdout) ? 'installed' : 'missing', checkedAt }
  if (result.kind === 'not-found') return { kind: 'gh-missing', checkedAt }
  if (result.kind === 'nonzero') return { kind: 'unknown', message: result.stderr.trim() || 'gh extension list failed', checkedAt }
  return { kind: 'unknown', message: messageFor(result), checkedAt }
}
