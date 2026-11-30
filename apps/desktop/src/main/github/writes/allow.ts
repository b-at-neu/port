// The "Allow from now on" writer: the rule's commit and pull request into integration, through the shared config-pr steps. One audit entry per attempt.
import { createHash } from 'node:crypto'
import type { GitHubWriteContext } from '@/main/github/context'
import { commitAndOpenPr } from '@/main/github/writes/config-pr'
import { appendAudit } from '@/main/github/writes/audit'
import type { ProposeAllowParams, StageDenial } from '@/types/stage'
import type { AllowAuditEntry, AllowWriteContext, ConfigPrResult } from '@/types/writes'
import { STAGE_PROMPT_NAMES } from '@/utils/stage/prompt'

const SLUG_CAP = 40

/** Deterministic, so a repeat Allow finds the same branch; the `allow/` prefix keeps the tick's `N-` duplicate-pull-request predicate from matching it. */
export function allowBranchName(rule: string): string {
  const slug = rule
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_CAP)
    .replace(/-+$/, '')
  return `allow/${slug === '' ? 'rule' : slug}-${createHash('sha1').update(rule).digest('hex').slice(0, 8)}`
}

function bodyOf(rule: string, denial: StageDenial): string {
  const phase = STAGE_PROMPT_NAMES[denial.agent].toLowerCase()
  return `Adds \`${rule}\` to \`.claude/settings.json\` and \`extraAllow\` in \`.claude/port.config.json\`. Requested in port after the ${phase} stage on #${String(denial.number)} was denied: \`${denial.inputSummary}\`.\n`
}

function attempt(ctx: GitHubWriteContext, request: AllowWriteContext, params: ProposeAllowParams, calls: string[][]): Promise<ConfigPrResult> {
  return commitAndOpenPr(
    ctx,
    request,
    {
      head: params.head,
      files: params.files,
      branch: allowBranchName(params.rule),
      commitMessage: `#0 allow ${params.rule} for stage sessions`,
      title: `Allow ${params.rule} for stage sessions`,
      body: bodyOf(params.rule, params.denial),
      integration: params.integration,
    },
    calls,
  )
}

/** Commits both `.claude/` files onto the integration head at `allow/<slug>-<hash>` and opens the pull request; no `Closes`, labels or assignee. */
export async function proposeAllowRule(ctx: GitHubWriteContext, request: AllowWriteContext, params: ProposeAllowParams): Promise<ConfigPrResult> {
  const calls: string[][] = []
  const outcome = await attempt(ctx, request, params, calls)
  const entry: AllowAuditEntry = {
    at: ctx.clock.now().toISOString(),
    repo: request.repo,
    repoId: request.repoId,
    action: 'allow-propose',
    rule: params.rule,
    call: calls.at(-1) ?? null,
    result: outcome.ok ? 'applied' : 'failed',
    failure: outcome.ok ? null : outcome.message,
  }
  await appendAudit(request.auditDir, entry)
  return outcome
}
