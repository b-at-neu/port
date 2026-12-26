// The launcher's side of a plan session's review card: the file read when the card opens, and the operator's decision on it.
import type { PlanApprover, PlanWriteResult } from '@/types/dispatch'
import type { SessionKey } from '@/types/hosting'
import type { StageLauncherHandle } from '@/types/stage'
import type { StageAgent } from '@/types/tick'
import type { CardDecision } from '@/utils/flow/cards'
import type { RepoId } from '@/utils/repos'
import type { StageOutcome } from '@/types/stage-session'
import { requestRead, type StageLaunchContext } from '@/main/dispatch/context'
import { pathOps } from '@/main/platform/paths'

export const PLAN_FILE_MISSING_MESSAGE = (number: number): string => `Write the full issue body to .temp/plan-${String(number)}.md before calling present_plan.`
export const PLAN_NOT_PRESENTED_MESSAGE = 'The plan could not be presented — try again.'

/** What the cards read of a tracked stage session. */
interface HeldStage {
  readonly repoId: RepoId
  readonly runId: string
  readonly agent: StageAgent
  readonly number: number
}

interface PresentRequest {
  readonly repoId: RepoId
  readonly runId: string
  readonly number: number
  readonly worktree: string
}

export type PlanCards = Pick<StageLauncherHandle, 'answerPlan' | 'planCardOf' | 'holdsPlanSession'> & {
  /** The `prepare` of a plan session's `present_plan` card: reads the plan file and moves the ticket to plan approval, or denies the call with a message the agent can act on. On an auto-plan ticket the approval happens immediately inside the hook; the returned `allowed` flag tells the broker to resolve allow without opening a card. */
  presentHook(request: PresentRequest): () => Promise<PlanWriteResult & { readonly allowed?: true }>
}

/** `finish` ends an approved session and releases its worktree; the ticket has already moved on, so it records no outcome. */
export function createPlanCards(ctx: StageLaunchContext, held: ReadonlyMap<SessionKey, HeldStage>, finish: (sessionKey: SessionKey, handback?: StageOutcome['handback']) => Promise<void>): PlanCards {
  // What each run's card last showed, so an approval posts exactly that.
  const presented = new Map<string, string>()

  function presentHook(request: PresentRequest): () => Promise<PlanWriteResult & { readonly allowed?: true }> {
    return async () => {
      try {
        const read = await ctx.fs.readText(pathOps.join(request.worktree, '.temp', `plan-${String(request.number)}.md`))
        if (!read.ok || read.value.trim() === '') return { ok: false, message: PLAN_FILE_MISSING_MESSAGE(request.number) }
        const result = await ctx.live.dispatcher.presentPlan(request.repoId, request.runId, read.value)
        if (result.ok) presented.set(request.runId, read.value)
        if (result.ok && result.autoPlan === true) {
          // finish must not block the returned promise — schedule after the allow resolves.
          let sessionKey: SessionKey | undefined
          for (const [key, entry] of held) {
            if (entry.runId === request.runId) { sessionKey = key; break }
          }
          if (sessionKey !== undefined) {
            const approved = await ctx.live.dispatcher.approvePlan(request.repoId, request.runId, read.value, 'auto')
            if (approved.ok) {
              // Finish after the broker resolves the allow; don't block this return on worktree teardown.
              void finish(sessionKey)
              return { ok: true, allowed: true }
            }
            // Approval refused — fall through so the card opens for manual approval.
          }
        }
        return result
      } catch {
        return { ok: false, message: PLAN_NOT_PRESENTED_MESSAGE }
      }
    }
  }

  function planCardOf(repoId: RepoId, number: number): { readonly sessionKey: SessionKey; readonly permissionId: string } | null {
    for (const [sessionKey, entry] of held) {
      if (entry.agent !== 'plan' || entry.repoId !== repoId || entry.number !== number) continue
      const permissionId = ctx.live.hostedStore.pendingCardOf(sessionKey, 'plan-review')
      if (permissionId !== null) return { sessionKey, permissionId }
    }
    return null
  }

  async function answerPlan(sessionKey: SessionKey, permissionId: string, decision: CardDecision, by: PlanApprover) {
    const entry = held.get(sessionKey)
    if (entry === undefined || entry.agent !== 'plan' || ctx.live.hostedStore.pendingCardOf(sessionKey, 'plan-review') !== permissionId) return null
    if (decision.kind !== 'approve' && decision.kind !== 'keep-editing' && decision.kind !== 'replan') return null
    const refused = (message: string) => ({ ok: false, kind: 'plan-not-approved', message }) as const

    if (decision.kind === 'replan') {
      const reason = decision.reason ?? 'The operator asked for a replan.'
      const replanned = await ctx.live.dispatcher.replanPlan(entry.repoId, entry.runId, reason)
      if (!replanned.ok) return refused(replanned.message)
      const answered = ctx.live.hostedStore.answerCard(sessionKey, permissionId, decision)
      presented.delete(entry.runId)
      await finish(sessionKey, { token: 'needs-stronger-model', arg: reason })
      // Read only once the old session is gone, so the next one never runs beside it.
      requestRead(ctx, entry.repoId)
      return answered
    }

    if (decision.kind === 'keep-editing') {
      const reopened = await ctx.live.dispatcher.reopenPlan(entry.repoId, entry.runId)
      return reopened.ok ? ctx.live.hostedStore.answerCard(sessionKey, permissionId, decision) : refused(reopened.message)
    }

    const plan = presented.get(entry.runId)
    if (plan === undefined) return refused('this session has not presented a plan')
    const approved = await ctx.live.dispatcher.approvePlan(entry.repoId, entry.runId, plan, by)
    if (!approved.ok) return refused(approved.message)
    const answered = ctx.live.hostedStore.answerCard(sessionKey, permissionId, decision)
    presented.delete(entry.runId)
    await finish(sessionKey)
    return answered
  }

  function holdsPlanSession(repoId: RepoId, number: number): boolean {
    for (const [, entry] of held) {
      if (entry.agent === 'plan' && entry.repoId === repoId && entry.number === number) return true
    }
    return false
  }

  return { presentHook, planCardOf, answerPlan, holdsPlanSession }
}
