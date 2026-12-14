// The adoption pull request: one commit with every built file onto the integration head at `port/adopt`, then a pull request. No labels; assigned to the operator; `Closes` its ticket.
import type { GitHubWriteContext } from '@/main/github/context'
import { ADOPT_BRANCH } from '@/utils/adoption'
import { checksLines, commitAndOpenPr } from '@/main/github/writes/config-pr'
import type { AdoptCreated } from '@/types/adoption'
import type { CheckedFile, ConfigChecksReport } from '@/types/config-checks'
import type { BranchHead } from '@/types/release'
import type { AllowWriteContext, ConfigPrResult } from '@/types/writes'

export interface ProposeAdoptionParams {
  readonly head: BranchHead
  readonly files: readonly CheckedFile[]
  readonly summaries: readonly string[]
  readonly created: AdoptCreated
  readonly integration: string
  readonly checks: ConfigChecksReport
  /** The rendered key of the ticket this pull request closes. */
  readonly ticket: string
}

function createdLine(created: AdoptCreated): string | null {
  const parts = [
    ...(created.githubLabels.length > 0 ? [`GitHub labels ${created.githubLabels.join(', ')}`] : []),
    ...(created.linear.length > 0 ? [`Linear ${created.linear.join(', ')}`] : []),
  ]
  return parts.length === 0 ? null : `Created in the tracker: ${parts.join('; ')}.`
}

function bodyOf(params: ProposeAdoptionParams): string {
  const lines = [...params.summaries.map((summary) => `- ${summary}`), '', createdLine(params.created), ...checksLines(params.checks, params.integration), 'port never merges this pull request. Merge it, and the repository is ready to dispatch.', '', `Closes ${params.ticket}`]
  return `${lines.filter((line) => line !== null).join('\n')}\n`
}

/** Every argv that runs is appended to `calls`, so the caller can audit the last one. */
export function proposeAdoption(ctx: GitHubWriteContext, request: AllowWriteContext, params: ProposeAdoptionParams, calls: string[][]): Promise<ConfigPrResult> {
  return commitAndOpenPr(
    ctx,
    request,
    { head: params.head, files: params.files, branch: ADOPT_BRANCH, commitMessage: `${params.ticket} adopt port`, title: 'Adopt port', body: bodyOf(params), integration: params.integration },
    calls,
  )
}
