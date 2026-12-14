// The upgrade pull request: one commit with every changed file (deleted ones included) onto the integration head at `port/upgrade`, then a pull request. No labels; assigned to the operator; `Closes` its ticket.
import type { GitHubWriteContext } from '@/main/github/context'
import { UPGRADE_BRANCH } from '@/main/github/adopt-base'
import { checksLines, commitAndOpenPr } from '@/main/github/writes/config-pr'
import type { ConfigChecksReport } from '@/types/config-checks'
import type { LabelMigrationTally } from '@/types/label-migration'
import type { BranchHead } from '@/types/release'
import type { AllowWriteContext, ConfigPrResult } from '@/types/writes'

export interface ProposeUpgradeParams {
  readonly head: BranchHead
  readonly files: readonly { readonly path: string; readonly content: string | null }[]
  readonly reasons: readonly string[]
  readonly labels: LabelMigrationTally | null
  readonly integration: string
  readonly to: string
  readonly checks: ConfigChecksReport
  /** The rendered key of the ticket this pull request closes. */
  readonly ticket: string
}

function labelLine(tally: LabelMigrationTally | null): string | null {
  if (tally === null) return null
  return `Labels on GitHub: renamed ${tally.renamed}, created ${tally.created}, recoloured ${tally.recoloured}, updated ${tally.itemsUpdated} items, deleted ${tally.deleted}.`
}

function bodyOf(params: ProposeUpgradeParams): string {
  const lines = [...params.reasons.map((reason) => `- ${reason}`), '', labelLine(params.labels), ...checksLines(params.checks, params.integration), 'port never merges this pull request. Merge it to finish the upgrade.', '', `Closes ${params.ticket}`]
  return `${lines.filter((line) => line !== null).join('\n')}\n`
}

/** Every argv that runs is appended to `calls`, so the caller can audit the last one. */
export function proposeUpgrade(ctx: GitHubWriteContext, request: AllowWriteContext, params: ProposeUpgradeParams, calls: string[][]): Promise<ConfigPrResult> {
  return commitAndOpenPr(
    ctx,
    request,
    { head: params.head, files: params.files, branch: UPGRADE_BRANCH, commitMessage: `${params.ticket} upgrade port config to ${params.to}`, title: `Upgrade port config to ${params.to}`, body: bodyOf(params), integration: params.integration },
    calls,
  )
}
