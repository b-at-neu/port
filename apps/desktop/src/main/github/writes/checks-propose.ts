// The Repositories page's checks writer: `commands.checks` as a pull request into integration, audited once per attempt. No labels, no ticket.
import type { GitHubWriteContext } from '@/main/github/context'
import { appendAudit } from '@/main/github/writes/audit'
import { commitAndOpenPr } from '@/main/github/writes/config-pr'
import type { BranchHead } from '@/types/release'
import type { AllowWriteContext, ChecksProposeAuditEntry, ConfigPrResult } from '@/types/writes'
import type { CheckEntry } from '@/utils/repos'

export interface ProposeChecksParams {
  readonly head: BranchHead
  readonly files: readonly { readonly path: string; readonly content: string }[]
  readonly branch: string
  readonly integration: string
  readonly checks: readonly CheckEntry[]
}

function checkLine(check: CheckEntry, index: number): string {
  return `${String(index + 1)}. \`${check.run}\` — ${check.fix === null ? 'no fix' : `fix: \`${check.fix}\``}`
}

function bodyOf(checks: readonly CheckEntry[]): string {
  const list = checks.length === 0 ? 'No checks: agents push without running any.' : checks.map(checkLine).join('\n')
  return `Replaces \`commands.checks\` in \`.claude/port.config.json\`. Opened from port's Repositories page.\n\n${list}\n`
}

export async function proposeChecks(ctx: GitHubWriteContext, request: AllowWriteContext, params: ProposeChecksParams, calls: string[][]): Promise<ConfigPrResult> {
  const proposed = await commitAndOpenPr(
    ctx,
    request,
    { head: params.head, files: params.files, branch: params.branch, commitMessage: '#0 update checks', title: 'Update checks', body: bodyOf(params.checks), integration: params.integration },
    calls,
  )
  const entry: ChecksProposeAuditEntry = {
    at: ctx.clock.now().toISOString(),
    repo: request.repo,
    repoId: request.repoId,
    action: 'checks-propose',
    checks: params.checks.map((check) => check.run),
    number: proposed.ok ? proposed.number : null,
    call: calls.at(-1) ?? null,
    result: proposed.ok ? 'applied' : 'failed',
    failure: proposed.ok ? null : proposed.message,
  }
  await appendAudit(request.auditDir, entry)
  return proposed
}
