// The one `gh stack link` caller: reads live stack membership to pick append, noop, pair, or base-not-top.
import { describe } from '@/main/github/release'
import type { GitHubWriteContext } from '@/main/github/context'
import { appendAudit } from '@/main/github/writes/audit'
import { splitRepo } from '@/main/github/writes/apply'
import type { RerunContext, StackLinkAuditEntry } from '@/types/writes'

export type StackLinkResult =
  | { readonly kind: 'applied' }
  | { readonly kind: 'extension-missing' | 'write-failed' | 'base-not-top'; readonly message: string }

export const EXTENSION_MISSING_MESSAGE = "The gh-stack extension isn't installed. Run gh extension install github/gh-stack, then choose Retry link in Needs you."

export const BASE_NOT_TOP_MESSAGE = (base: number): string =>
  `PR#${String(base)} isn't the top of its stack, so port can't append to it. Link by hand above it.`

const EXTENSION_HINT = 'available as an official extension'

/** One parsed stack from `gh api repos/{owner}/{repo}/stacks`. `members` is ordered bottom → top. */
export interface ParsedStack {
  readonly stackNumber: number
  readonly members: readonly number[]
}

// Tolerant parser: drops unreadable rows; returns [] on empty body, null, non-array, or bad JSON.
export function parseStacks(stdout: string): readonly ParsedStack[] {
  const trimmed = stdout.trim()
  if (trimmed === '' || trimmed === 'null') return []
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  const out: ParsedStack[] = []
  for (const row of parsed) {
    if (row === null || typeof row !== 'object') continue
    const { number, pull_requests } = row as Record<string, unknown>
    if (typeof number !== 'number') continue
    if (!Array.isArray(pull_requests)) continue
    const members: number[] = []
    for (const pr of pull_requests) {
      if (pr === null || typeof pr !== 'object') continue
      const { number: prNumber } = pr as Record<string, unknown>
      if (typeof prNumber === 'number') members.push(prNumber)
    }
    if (members.length > 0) out.push({ stackNumber: number, members })
  }
  return out
}

export type StackLinkPlan =
  | { readonly kind: 'append'; readonly stackNumber: number }
  | { readonly kind: 'pair' }
  | { readonly kind: 'noop' }
  | { readonly kind: 'base-not-top'; readonly base: number }

// Pure decision over live stack membership: noop if already linked, append if base is top, base-not-top if base is mid-stack, pair if base is in no stack.
export function planStackLink(
  stacks: readonly ParsedStack[],
  params: { readonly base: number; readonly number: number; readonly bottomBase: string },
): StackLinkPlan {
  const { base, number } = params
  const baseStack = stacks.find((s) => s.members.includes(base))
  if (baseStack === undefined) return { kind: 'pair' }
  if (baseStack.members.includes(number)) return { kind: 'noop' }
  if (baseStack.members.at(-1) !== base) return { kind: 'base-not-top', base }
  return { kind: 'append', stackNumber: baseStack.stackNumber }
}

export async function linkStack(
  ctx: GitHubWriteContext,
  request: RerunContext,
  params: { readonly number: number; readonly base: number; readonly bottomBase: string; readonly cwd: string },
): Promise<StackLinkResult> {
  const repoRef = splitRepo(request.repo)
  const stacksArgv = ['api', `repos/${request.repo}/stacks`]
  const stacksResult = await ctx.ghWrite(repoRef, stacksArgv, { cwd: params.cwd })

  if (!stacksResult.ok) {
    const missing = 'stderr' in stacksResult && stacksResult.stderr.includes(EXTENSION_HINT)
    const message = missing ? EXTENSION_MISSING_MESSAGE : describe(stacksResult)
    await writeAudit(ctx, request, params, null, 'failed', message)
    return { kind: missing ? 'extension-missing' : 'write-failed', message }
  }

  const stacks = parseStacks(stacksResult.stdout)
  // Fail toward not running a command when the response parses to nothing but isn't an empty array — §4 fail direction.
  const unreadable = stacksResult.stdout.trim() !== '' && stacksResult.stdout.trim() !== '[]' && stacksResult.stdout.trim() !== 'null' && stacks.length === 0
  if (unreadable) {
    const message = 'Stacks response could not be parsed'
    await writeAudit(ctx, request, params, null, 'failed', message)
    return { kind: 'write-failed', message }
  }

  const plan = planStackLink(stacks, params)

  if (plan.kind === 'noop') {
    await writeAudit(ctx, request, params, null, 'applied', null)
    return { kind: 'applied' }
  }

  if (plan.kind === 'base-not-top') {
    const message = BASE_NOT_TOP_MESSAGE(params.base)
    await writeAudit(ctx, request, params, null, 'failed', message)
    return { kind: 'base-not-top', message }
  }

  const argv =
    plan.kind === 'append'
      ? ['stack', 'link', String(plan.stackNumber), String(params.number)]
      : ['stack', 'link', '--base', params.bottomBase, String(params.base), String(params.number)]

  const result = await ctx.ghWrite(repoRef, argv, { cwd: params.cwd })
  const missing = !result.ok && 'stderr' in result && result.stderr.includes(EXTENSION_HINT)
  const failure = result.ok ? null : missing ? EXTENSION_MISSING_MESSAGE : describe(result)

  await writeAudit(ctx, request, params, argv, failure === null ? 'applied' : 'failed', failure)

  if (failure === null) return { kind: 'applied' }
  return { kind: missing ? 'extension-missing' : 'write-failed', message: failure }
}

async function writeAudit(
  ctx: GitHubWriteContext,
  request: RerunContext,
  params: { readonly number: number; readonly base: number },
  call: readonly string[] | null,
  result: 'applied' | 'failed',
  failure: string | null,
): Promise<void> {
  const entry: StackLinkAuditEntry = {
    at: ctx.clock.now().toISOString(),
    repo: request.repo,
    repoId: request.repoId,
    action: 'observe-stack-link',
    number: params.number,
    base: params.base,
    call,
    result,
    failure,
  }
  await appendAudit(request.auditDir, entry)
}
