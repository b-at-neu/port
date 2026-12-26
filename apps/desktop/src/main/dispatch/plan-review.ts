// The state writes a plan session's review card drives: presenting, reopening and approving the plan, each as one result the launcher turns into a card answer.
import type { ReadyEntry } from '@/types/actions'
import type { PlanApprover, PlanWriteResult } from '@/types/dispatch'
import type { StageEvent } from '@/types/stage-labels'
import type { Platform } from '@/main/platform'
import type { Repos } from '@/main/repos'
import { readyOf } from '@/main/repos'
import type { StateWriteContext } from '@/main/pipeline/context'
import { liveTicketOf, writeMove } from '@/main/pipeline/operator/apply'
import { applyStageTransition, refusalOf } from '@/main/pipeline/operator/stage'
import type { PipelineWatcher } from '@/types/state'
import type { RunStore } from '@/types/stage'
import { stateMoved } from '@/types/writes'
import type { RepoId } from '@/utils/repos'
import { requestRead } from '@/main/dispatch/context'
import { planApprovedBody } from '@/utils/actions/bodies'
import { canReplan } from '@/utils/pipeline/plan-model'

export type PlanReviewContext = StateWriteContext &
  Pick<Platform, 'paths'> & {
    readonly repos: Pick<Repos, 'list'>
    readonly stores: { readonly runs: RunStore }
    readonly live: { readonly watcher: Pick<PipelineWatcher, 'refresh'> }
  }

export interface PlanReview {
  presentPlan(repoId: RepoId, runId: string, plan: string): Promise<PlanWriteResult>
  reopenPlan(repoId: RepoId, runId: string): Promise<PlanWriteResult>
  approvePlan(repoId: RepoId, runId: string, plan: string, by: PlanApprover): Promise<PlanWriteResult>
  replanPlan(repoId: RepoId, runId: string, reason: string): Promise<PlanWriteResult>
}

const fail = (message: string): PlanWriteResult => ({ ok: false, message })

export function createPlanReview(ctx: PlanReviewContext): PlanReview {
  async function resolve(repoId: RepoId, runId: string): Promise<{ readonly entry: ReadyEntry; readonly number: number } | string> {
    const found = readyOf(await ctx.repos.list(), repoId)
    if (!found.ok) return found.message
    const record = ctx.stores.runs.records(repoId).find((r) => r.runId === runId)
    if (record === undefined) return 'the plan run is no longer tracked'
    return { entry: found.entry, number: record.number }
  }

  /** Whether the ticket this run planned may still move to the stronger model. */
  function mayReplan(entry: ReadyEntry, runId: string, number: number): boolean {
    const model = ctx.stores.runs.runsOf(entry.id, 'issue', number).find((run) => run.id === runId)?.model
    return model !== undefined && canReplan({ models: entry.config.models, model, replan: liveTicketOf(ctx, entry.id, 'issue', number)?.replan ?? null })
  }

  async function transition(repoId: RepoId, runId: string, event: StageEvent): Promise<PlanWriteResult> {
    const target = await resolve(repoId, runId)
    if (typeof target === 'string') return fail(target)
    const record = { number: target.number, kind: 'issue', agent: 'plan', stage: 'plan' } as const
    const result = await applyStageTransition(ctx, { entry: target.entry, record, event, auditDir: ctx.paths.userData, scratchDir: ctx.paths.temp })
    if (result.kind === 'applied') return { ok: true }
    return fail(result.detail ?? (result.reason === 'moved' ? 'the ticket is no longer at the plan stage' : `the ticket could not be updated (${result.reason})`))
  }

  async function presentPlan(repoId: RepoId, runId: string, plan: string): Promise<PlanWriteResult> {
    await ctx.stores.runs.plan(repoId, runId, { kind: 'read', body: plan })
    const target = await resolve(repoId, runId)
    if (typeof target === 'string') return fail(target)
    const record = { number: target.number, kind: 'issue', agent: 'plan', stage: 'plan' } as const
    const result = await applyStageTransition(ctx, { entry: target.entry, record, event: { kind: 'plan-presented' }, auditDir: ctx.paths.userData, scratchDir: ctx.paths.temp })
    if (result.kind !== 'applied') return fail(result.detail ?? (result.reason === 'moved' ? 'the ticket is no longer at the plan stage' : `the ticket could not be updated (${result.reason})`))
    const ticket = liveTicketOf(ctx, repoId, 'issue', target.number)
    const offer = mayReplan(target.entry, runId, target.number) ? { replanModel: target.entry.config.models.plan } : {}
    return ticket?.autoPlan === true ? { ok: true, autoPlan: true, ...offer } : { ok: true, ...offer }
  }

  async function replanPlan(repoId: RepoId, runId: string, reason: string): Promise<PlanWriteResult> {
    const target = await resolve(repoId, runId)
    if (typeof target === 'string') return fail(target)
    const { entry, number } = target

    const ticket = liveTicketOf(ctx, repoId, 'issue', number)
    if (ticket === null || ticket.stage !== 'plan' || ticket.status.kind !== 'waiting-on-you' || ticket.status.gate !== 'plan-approval') return fail('the ticket is no longer waiting on plan approval')
    if (!mayReplan(entry, runId, number)) return fail('this ticket was already replanned')

    const fetch = await ctx.tracker.readGatePreflight({ repo: { owner: entry.config.owner, name: entry.config.name }, number })
    if (!fetch.ok) return fail(fetch.message)
    return transition(repoId, runId, { kind: 'plan-replanned', reason, actor: fetch.viewer })
  }

  function reopenPlan(repoId: RepoId, runId: string): Promise<PlanWriteResult> {
    return transition(repoId, runId, { kind: 'plan-reopened' })
  }

  async function approvePlan(repoId: RepoId, runId: string, plan: string, by: PlanApprover): Promise<PlanWriteResult> {
    const target = await resolve(repoId, runId)
    if (typeof target === 'string') return fail(target)
    const { entry, number } = target

    const ticket = liveTicketOf(ctx, repoId, 'issue', number)
    // Recovery path: ticket was swapped to implement/queued by an earlier outside auto-approval before the session could approve inside present_plan.
    if (ticket !== null && ticket.stage === 'implement' && ticket.status.kind === 'queued' && ticket.autoPlan) {
      const fetch = await ctx.tracker.readGatePreflight({ repo: { owner: entry.config.owner, name: entry.config.name }, number })
      if (!fetch.ok) return fail(fetch.message)
      if (fetch.item === null) return fail('the issue could not be read')
      const posted = await ctx.tracker.postPlanBody({
        request: { repoId, repo: entry.config.repo, kind: 'issue', number, body: plan, action: 'stage-handback-plan-body', scratchDir: ctx.paths.temp },
        repoRoot: entry.path,
        auditDir: ctx.paths.userData,
      })
      if (!stateMoved(posted)) {
        const refused = refusalOf(posted)
        return fail(refused.kind === 'refused' ? (refused.detail ?? `the plan body could not be posted (${refused.reason})`) : 'the plan body could not be posted')
      }
      return { ok: true }
    }
    if (ticket === null || ticket.stage !== 'plan' || ticket.status.kind !== 'waiting-on-you' || ticket.status.gate !== 'plan-approval') return fail('the ticket is no longer waiting on plan approval')
    if (by === 'auto' && !ticket.autoPlan) return fail('auto plan is off for this ticket')

    const fetch = await ctx.tracker.readGatePreflight({ repo: { owner: entry.config.owner, name: entry.config.name }, number })
    if (!fetch.ok) return fail(fetch.message)
    if (fetch.item === null) return fail('the issue could not be read')

    const posted = await ctx.tracker.postPlanBody({
      request: { repoId, repo: entry.config.repo, kind: 'issue', number, body: plan, action: 'stage-handback-plan-body', scratchDir: ctx.paths.temp },
      repoRoot: entry.path,
      auditDir: ctx.paths.userData,
    })
    if (!stateMoved(posted)) {
      const refused = refusalOf(posted)
      return fail(refused.kind === 'refused' ? (refused.detail ?? `the plan body could not be posted (${refused.reason})`) : 'the plan body could not be posted')
    }

    const moved = await writeMove(ctx, {
      entry,
      kind: 'issue',
      number,
      ticket,
      move: { kind: 'approve-plan' },
      actor: by === 'auto' ? null : fetch.viewer,
      assignees: by === 'auto' ? { kind: 'exactly', logins: fetch.item.assignees } : { kind: 'any' },
      addAssignees: [],
      action: by === 'auto' ? 'auto-approve-plan' : 'approve-plan',
      auditDir: ctx.paths.userData,
    })
    if (!stateMoved(moved)) {
      const refused = refusalOf(moved)
      return fail(refused.kind === 'refused' ? (refused.detail ?? `the ticket could not be moved on (${refused.reason})`) : 'the ticket could not be moved on')
    }
    if (by !== 'auto') {
      // Best-effort: the audit log already records the operator; a failed comment loses only the mention.
      await ctx.tracker.postComment({
        request: { repoId, repo: entry.config.repo, kind: 'issue', number, body: planApprovedBody(fetch.viewer), action: 'approve-plan', scratchDir: ctx.paths.temp },
        repoRoot: entry.path,
        auditDir: ctx.paths.userData,
      }).catch(() => undefined)
    }
    requestRead(ctx, repoId)
    return { ok: true }
  }

  return { presentPlan, reopenPlan, approvePlan, replanPlan }
}
