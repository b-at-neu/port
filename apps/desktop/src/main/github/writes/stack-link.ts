// The one `gh stack link` caller: registers a stacked pull request above its base in GitHub's stack view, audited once per attempt. Passes pull request numbers only, so it never pushes a branch or marks anything ready.
import { describe } from '@/main/github/release'
import type { GitHubWriteContext } from '@/main/github/context'
import { appendAudit } from '@/main/github/writes/audit'
import { splitRepo } from '@/main/github/writes/apply'
import type { RerunContext, StackLinkAuditEntry } from '@/types/writes'

export type StackLinkResult = { readonly kind: 'applied' } | { readonly kind: 'extension-missing' | 'write-failed'; readonly message: string }

export const EXTENSION_MISSING_MESSAGE = "The gh-stack extension isn't installed. Run gh extension install github/gh-stack, then choose Retry link in Needs you."

const EXTENSION_HINT = 'available as an official extension'

export async function linkStack(ctx: GitHubWriteContext, request: RerunContext, params: { readonly number: number; readonly base: number; readonly bottomBase: string; readonly cwd: string }): Promise<StackLinkResult> {
  const argv = ['stack', 'link', '--base', params.bottomBase, String(params.base), String(params.number)]
  const result = await ctx.ghWrite(splitRepo(request.repo), argv, { cwd: params.cwd })
  const missing = !result.ok && 'stderr' in result && result.stderr.includes(EXTENSION_HINT)
  const failure = result.ok ? null : missing ? EXTENSION_MISSING_MESSAGE : describe(result)
  const entry: StackLinkAuditEntry = {
    at: ctx.clock.now().toISOString(),
    repo: request.repo,
    repoId: request.repoId,
    action: 'observe-stack-link',
    number: params.number,
    base: params.base,
    call: argv,
    result: failure === null ? 'applied' : 'failed',
    failure,
  }
  await appendAudit(request.auditDir, entry)
  if (failure === null) return { kind: 'applied' }
  return { kind: missing ? 'extension-missing' : 'write-failed', message: failure }
}
