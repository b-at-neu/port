// Commits an approved plugin declaration or skill onto the analyze branch: appended to the open pull request, or opening one when none exists yet. Every failure is a tool-result text for the agent to relay; nothing throws.
import { currentBranch, type AnalyzeWriteContext } from '@/main/features/analyze/write'
import type { FlowRun } from '@/main/features/flow/definitions'
import { readAdoptBase } from '@/main/github/adopt-base'
import { readPrBody } from '@/main/github/pull-body'
import { appendCommit, editPrBody } from '@/main/github/writes/analyze-branch'
import { appendAudit } from '@/main/github/writes/audit'
import { commitAndOpenPr } from '@/main/github/writes/config-pr'
import type { AnalyzeExtra } from '@/types/analyze'
import type { AnalyzeAuditEntry } from '@/types/writes'
import { isStepPath, withExtras } from '@/utils/analyze/extras'
import { prBody } from '@/utils/analyze/pr'

export interface BranchPlan {
  readonly files: readonly { readonly path: string; readonly content: string }[]
  readonly extras: readonly AnalyzeExtra[]
  readonly message: string
  readonly title: string
}

export type BranchDecision = { readonly ok: true; readonly plan: BranchPlan } | { readonly ok: false; readonly text: string }

export interface BranchStep {
  readonly step: 'plugin' | 'skill'
  /** Paths read at the branch head and handed to `decide`. */
  readonly paths: readonly string[]
  readonly decide: (texts: Readonly<Record<string, string | null>>) => BranchDecision
}

export async function commitToAnalyzePr(ctx: AnalyzeWriteContext, run: FlowRun, request: BranchStep): Promise<string> {
  const { entry, cwd } = run
  const repo = { owner: entry.config.owner, name: entry.config.name }
  const write = { repo: entry.config.repo, repoId: entry.id, auditDir: ctx.paths.userData, scratchDir: ctx.paths.temp }
  const branch = await currentBranch(ctx, cwd)
  if (branch === null) return "Couldn't read this session's branch."

  const onBranch = await readAdoptBase(ctx, { repo, integration: branch, paths: request.paths, branch })
  const open = onBranch.ok ? onBranch.openPr : null
  const base = open !== null && onBranch.ok ? onBranch : await readAdoptBase(ctx, { repo, integration: entry.config.branches.integration, paths: request.paths, branch })
  if (!base.ok) return `Couldn't read the repository: ${base.message}.`

  const decision = request.decide(base.texts)
  if (!decision.ok) return decision.text
  const { plan } = decision
  for (const file of plan.files) if (!isStepPath(request.step, file.path)) return `${file.path} isn't a path this step may write.`

  const calls: string[][] = []
  const audit = async (number: number | null, result: AnalyzeAuditEntry['result'], failure: string | null): Promise<void> => {
    await appendAudit(ctx.paths.userData, { at: ctx.clock.now().toISOString(), repo: entry.config.repo, repoId: entry.id, action: open === null ? 'analyze-pr' : 'analyze-commit', branch, number, paths: plan.files.map((file) => file.path), call: calls.at(-1) ?? null, result, failure })
  }

  if (open === null) {
    const opened = await commitAndOpenPr(ctx, write, { head: base.head, files: plan.files, branch, commitMessage: plan.message, title: plan.title, body: withExtras(prBody(plan.title), plan.extras), integration: entry.config.branches.integration }, calls)
    await audit(opened.ok ? opened.number : null, opened.ok ? 'opened' : 'failed', opened.ok ? null : `${opened.step}: ${opened.message}`)
    return opened.ok ? `Opened PR #${String(opened.number)}: ${opened.url}` : `Couldn't open the PR: ${opened.step} failed — ${opened.message}`
  }

  const current = await readPrBody(ctx, repo, open.number)
  if (!current.ok) return `Couldn't read PR #${String(open.number)}: ${current.message}.`
  const appended = await appendCommit(ctx, write, { head: base.head, files: plan.files, branch, commitMessage: plan.message }, calls)
  if (!appended.ok) {
    await audit(open.number, 'failed', `commit: ${appended.message}`)
    return `Couldn't commit to PR #${String(open.number)}: ${appended.message}`
  }
  const edited = await editPrBody(ctx, write, open.number, withExtras(current.body, plan.extras), calls)
  await audit(open.number, edited.ok ? 'committed' : 'failed', edited.ok ? null : `body: ${edited.message}`)
  return edited.ok ? `Committed to PR #${String(open.number)}: ${open.url}` : `Committed to PR #${String(open.number)} but couldn't update its description: ${edited.message}`
}
