// The one `gh pr edit --base` caller: moves a stacked pull request off a closed one, audited once per attempt. Never edits anything but the base.
import { describe } from '@/main/github/release'
import type { GitHubWriteContext } from '@/main/github/context'
import { appendAudit } from '@/main/github/writes/audit'
import { splitRepo } from '@/main/github/writes/apply'
import type { RerunContext, RetargetAuditEntry } from '@/types/writes'

type RetargetResult = { readonly kind: 'applied' } | { readonly kind: 'write-failed'; readonly message: string }

export async function retargetPullRequest(ctx: GitHubWriteContext, request: RerunContext, params: { readonly number: number; readonly base: string; readonly closed: number }): Promise<RetargetResult> {
  const argv = ['pr', 'edit', String(params.number), '--repo', request.repo, '--base', params.base]
  const result = await ctx.ghWrite(splitRepo(request.repo), argv)
  const failure = result.ok ? null : describe(result)
  const entry: RetargetAuditEntry = {
    at: ctx.clock.now().toISOString(),
    repo: request.repo,
    repoId: request.repoId,
    action: 'observe-stack-retarget',
    number: params.number,
    base: params.base,
    closed: params.closed,
    call: argv,
    result: failure === null ? 'applied' : 'failed',
    failure,
  }
  await appendAudit(request.auditDir, entry)
  return failure === null ? { kind: 'applied' } : { kind: 'write-failed', message: failure }
}
