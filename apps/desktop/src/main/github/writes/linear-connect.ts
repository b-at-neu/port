// The Tickets tab's writer: `tracker` and `ticketPrefix` as a pull request into integration. No labels; assigned to the operator; `Closes` its ticket.
import type { GitHubWriteContext } from '@/main/github/context'
import { checksLines, commitAndOpenPr } from '@/main/github/writes/config-pr'
import type { CheckedFile, ConfigChecksReport } from '@/types/config-checks'
import type { BranchHead } from '@/types/release'
import type { AllowWriteContext, ConfigPrResult } from '@/types/writes'

export interface ProposeLinearConnectParams {
  readonly head: BranchHead
  readonly files: readonly CheckedFile[]
  readonly teamKey: string
  readonly branch: string
  readonly integration: string
  readonly checks: ConfigChecksReport
  /** The rendered key of the ticket this pull request closes. */
  readonly ticket: string
}

function bodyOf(params: ProposeLinearConnectParams): string {
  const lines = [`Sets \`tracker\` to \`linear\` and \`ticketPrefix\` to \`${params.teamKey}\` in \`.claude/port.config.json\`. Opened from port's Tickets tab.`, ...checksLines(params.checks, params.integration), `Closes ${params.ticket}`]
  return `${lines.join('\n\n')}\n`
}

/** Every argv that runs is appended to `calls`, so the caller can audit the last one. */
export function proposeLinearConnect(ctx: GitHubWriteContext, request: AllowWriteContext, params: ProposeLinearConnectParams, calls: string[][]): Promise<ConfigPrResult> {
  return commitAndOpenPr(
    ctx,
    request,
    {
      head: params.head,
      files: params.files,
      branch: params.branch,
      commitMessage: `${params.ticket} connect linear team ${params.teamKey}`,
      title: `Connect Linear team ${params.teamKey}`,
      body: bodyOf(params),
      integration: params.integration,
    },
    calls,
  )
}
