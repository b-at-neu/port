// The Tickets tab's writer: `tracker` and `ticketPrefix` as a pull request into integration. One audit entry per attempt.
import type { GitHubWriteContext } from '@/main/github/context'
import { appendAudit } from '@/main/github/writes/audit'
import { checksLines, commitAndOpenPr } from '@/main/github/writes/config-pr'
import type { CheckedFile, ConfigChecksReport } from '@/types/config-checks'
import type { BranchHead } from '@/types/release'
import type { AllowWriteContext, ConfigPrResult, LinearConnectAuditEntry } from '@/types/writes'

export interface ProposeLinearConnectParams {
  readonly head: BranchHead
  readonly files: readonly CheckedFile[]
  readonly teamKey: string
  readonly branch: string
  readonly integration: string
  readonly checks: ConfigChecksReport
}

function bodyOf(params: ProposeLinearConnectParams): string {
  const lines = [`Sets \`tracker\` to \`linear\` and \`ticketPrefix\` to \`${params.teamKey}\` in \`.claude/port.config.json\`. Opened from port's Tickets tab.`, ...checksLines(params.checks, params.integration)]
  return `${lines.join('\n\n')}\n`
}

/** Commits the config onto the integration head and opens the pull request; no `Closes`, labels or assignee. */
export async function proposeLinearConnect(ctx: GitHubWriteContext, request: AllowWriteContext, params: ProposeLinearConnectParams): Promise<ConfigPrResult> {
  const calls: string[][] = []
  const outcome = await commitAndOpenPr(
    ctx,
    request,
    {
      head: params.head,
      files: params.files,
      branch: params.branch,
      commitMessage: `#0 connect linear team ${params.teamKey}`,
      title: `Connect Linear team ${params.teamKey}`,
      body: bodyOf(params),
      integration: params.integration,
    },
    calls,
  )
  const entry: LinearConnectAuditEntry = {
    at: ctx.clock.now().toISOString(),
    repo: request.repo,
    repoId: request.repoId,
    action: 'linear-connect',
    team: params.teamKey,
    call: calls.at(-1) ?? null,
    result: outcome.ok ? 'applied' : 'failed',
    failure: outcome.ok ? null : outcome.message,
  }
  await appendAudit(request.auditDir, entry)
  return outcome
}
