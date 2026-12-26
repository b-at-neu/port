// Resume and Restart compositions for an interrupted stage session — operator-only, never called
// from the dispatch loop itself. Nothing here restarts anything on its own.
import { applyRetry } from '@/main/pipeline/operator/apply'
import { readyEntryOf } from '@/main/pipeline/context'
import { discardLeftoverWorktree } from '@/main/repos/worktree/stage-worktree'
import { liveWorktreesOf } from '@/main/dispatch/stage/live-worktrees'
import { removeSessionWorktreeAt } from '@/main/repos/worktree/worktree'
import type { RecoverContext } from '@/main/dispatch/context'
import { isLeftover } from '@/main/dispatch/stage/leftover'
import { pathOps } from '@/main/platform/paths'
import type { ResolvedStageRoot, StageDiscardResult, StageResumeResult, StageRestartResult } from '@/types/stage'
import type { PipelineItemKind } from '@/types/github'
import type { RepoId } from '@/utils/repos'
import { itemKey } from '@/utils/tickets/key'
import { bareTicketLabel } from '@/utils/tickets/ticket'

/** Sent after a resumed session's `init`. */
export const RESUME_PROMPT = 'You were interrupted. Continue your pipeline stage for <key> from where you stopped.'

export function resumePromptOf(prefix: string, kind: PipelineItemKind, number: number): string {
  return RESUME_PROMPT.replace('<key>', itemKey(prefix, kind, number))
}

/** Sent when a plan session is restarted with a seeded draft from the previous run. */
export const RESTART_PLAN_PROMPT = 'Plan stage for issue <key>. Run your pipeline stage for <key>. port has already moved its label. A draft plan from your previous session is at .temp/plan-<number>.md — review and refine it rather than starting from scratch. Follow your Pre-flight, Work, and Handoff steps exactly.'

export function restartPlanPromptOf(prefix: string, kind: PipelineItemKind, number: number): string {
  return RESTART_PLAN_PROMPT.replaceAll('<key>', itemKey(prefix, kind, number)).replace('<number>', String(number))
}

function freeSlotsOf(limit: number, open: number): number {
  return Math.max(0, limit - open)
}

async function readyRootOf(ctx: Pick<RecoverContext, 'repos'>, repoId: RepoId): Promise<ResolvedStageRoot | null> {
  const list = await ctx.repos.list()
  if (!list.ok) return null
  const entry = list.repositories.find((e) => e.id === repoId)
  return entry !== undefined && 'config' in entry ? { path: entry.path, sessionRequiredPaths: entry.config.sessionRequiredPaths, ticketPrefix: entry.config.ticketPrefix, models: entry.config.models } : null
}

/** The kept worktree, resumed through the launcher and sent `RESUME_PROMPT`. The launcher opens the run again in place. */
export async function resumeStage(ctx: RecoverContext, id: string): Promise<StageResumeResult> {
  const entry = ctx.stores.runs.list().find((e) => e.id === id)
  if (entry === undefined) return { kind: 'unknown-stage' }
  if (entry.claudeSessionId === null) return { kind: 'no-session-id' }

  const { limit } = await ctx.live.hostedStore.capacity()
  const open = ctx.live.hostedStore.list().filter((s) => s.phase !== 'ended').length
  if (freeSlotsOf(limit, open) <= 0) return { kind: 'at-capacity', limit }

  const root = await readyRootOf(ctx, entry.repoId)
  if (root === null) return { kind: 'start-failed', message: `repository ${entry.repoId} is no longer configured` }

  const result = await ctx.live.stageLauncher.resume({ entry, root, prompt: resumePromptOf(root.ticketPrefix, entry.kind, entry.number) })
  if (result.ok) return { kind: 'ok', sessionKey: result.sessionKey }
  if (result.kind === 'at-capacity') return { kind: 'at-capacity', limit: result.limit }
  return { kind: 'start-failed', message: result.message }
}

/** Force-removes a leftover's worktree, then clears the record. A failed removal leaves the record alone. */
export async function discardStageWorktree(ctx: RecoverContext, id: string): Promise<StageDiscardResult> {
  const entry = ctx.stores.runs.list().find((e) => e.id === id)
  if (entry === undefined) return { kind: 'unknown-stage' }
  if (!isLeftover(entry)) return { kind: 'not-leftover' }

  const root = await readyRootOf(ctx, entry.repoId)
  if (root === null) return { kind: 'worktree-remove-failed', detail: `repository ${entry.repoId} is no longer configured` }

  const removed = await discardLeftoverWorktree(ctx, { root: root.path, path: entry.worktree.path, liveWorktrees: liveWorktreesOf(ctx.live.hostedStore) })
  if (removed.kind === 'live' || removed.kind === 'foreign') return removed
  if (removed.kind === 'failed') return { kind: 'worktree-remove-failed', detail: removed.message }

  await ctx.stores.runs.cleared(entry.repoId, id)
  return { kind: 'ok' }
}

/** Removes the kept worktree without force, applies the existing `retry` plan, then clears the run's interruption. Stops at the first failure; a dirty worktree never reaches the label step. For an interrupted plan session, reads the draft plan before removing the worktree and seeds it into the new session when capacity allows. */
export async function restartStage(ctx: RecoverContext, id: string): Promise<StageRestartResult> {
  const entry = ctx.stores.runs.list().find((e) => e.id === id)
  if (entry === undefined) return { kind: 'unknown-stage' }

  let planBody: string | undefined
  if (entry.agent === 'plan') {
    const planRead = await ctx.fs.readText(pathOps.join(entry.worktree.path, '.temp', `plan-${String(entry.number)}.md`))
    if (planRead.ok && planRead.value.trim() !== '') planBody = planRead.value
  }

  const removed = await removeSessionWorktreeAt(ctx, { path: entry.worktree.path, force: false, reason: 'restart' })
  if (removed.outcome === 'dirty') return { kind: 'worktree-dirty' }
  if (removed.outcome === 'failed') return { kind: 'worktree-remove-failed', message: removed.message }

  const ready = await readyEntryOf(ctx, "'stage:restart'", entry.repoId, (message) => `'stage:restart' could not list repositories: ${message}`)
  const retried = await applyRetry(ctx, {
    request: { repoId: entry.repoId, kind: entry.kind, number: entry.number, expected: { stage: entry.stage, status: { kind: 'running' } } },
    snapshot: ctx.live.watcher.snapshot(),
    entry: ready,
    auditDir: ctx.paths.userData,
  })
  if (!retried.ok) return { kind: 'label-refused', reason: retried.reason }

  await ctx.stores.runs.cleared(entry.repoId, id)

  const replan = entry.agent === 'plan' ? (ctx.stores.pipelineState.ticket(entry.repoId, { kind: entry.kind, number: entry.number })?.replan ?? null) : null
  const model = replan === null ? entry.model : ready.config.models.plan
  // A draft from the weaker model is not seeded into the stronger one.
  if (planBody !== undefined && model === entry.model) {
    const { limit } = await ctx.live.hostedStore.capacity()
    const open = ctx.live.hostedStore.list().filter((s) => s.phase !== 'ended').length
    if (freeSlotsOf(limit, open) > 0) {
      const title = entry.title ?? bareTicketLabel(ready.config.ticketPrefix, entry.number, entry.kind)
      await ctx.live.stageLauncher.launch({
        entry: ready,
        agent: 'plan',
        stage: entry.stage,
        number: entry.number,
        kind: entry.kind,
        mode: 'fresh',
        model,
        ...(replan === null ? {} : { replanReason: replan.reason }),
        prompt: restartPlanPromptOf(ready.config.ticketPrefix, entry.kind, entry.number),
        title,
        target: { kind: 'issue', title },
        review: null,
        operator: null,
        stackBase: null,
        stackUpstream: null,
        seedPlan: planBody,
      })
    }
  }

  return { kind: 'ok' }
}
