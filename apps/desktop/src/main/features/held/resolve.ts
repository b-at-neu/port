// The held-ticket writes: "Dispatch anyway" and "Stack on #N". Each re-reads the watcher's latest
// snapshot and this repository's own dispatch status, never trusting what the renderer already saw.
import type { RepoId } from '@/utils/repos'
import type { HeldApproveStackResult, HeldForceDispatchResult } from '@/types/dispatch'
import type { DispatchLive } from '@/main/dispatch/context'

export interface ForceDispatchContext {
  readonly live: {
    readonly dispatcher: Pick<DispatchLive['dispatcher'], 'status'>
    readonly watcher: Pick<DispatchLive['watcher'], 'snapshot' | 'republish'>
    readonly memos: Pick<DispatchLive['memos'], 'forceDispatch'>
  }
}

export interface ApproveStackContext {
  readonly live: {
    readonly dispatcher: ForceDispatchContext['live']['dispatcher']
    readonly watcher: ForceDispatchContext['live']['watcher']
    readonly memos: Pick<DispatchLive['memos'], 'stackApprovals'>
  }
}

export async function resolveApproveStack(ctx: ApproveStackContext, request: { readonly repoId: RepoId; readonly number: number; readonly base: number }): Promise<HeldApproveStackResult> {
  const { repoId, number, base } = request
  const owner = ctx.live.dispatcher.status().find((s) => s.repoId === repoId)?.owner ?? 'none'
  if (owner !== 'app') return { kind: 'not-owned' }

  const report = ctx.live.watcher.snapshot().tick.find((t) => t.repoId === repoId)
  const held = report?.held.find((h) => h.number === number)
  if (held === undefined || held.reason !== 'stackable' || held.recommend?.base !== base) return { kind: 'not-held' }

  // The report is only recomputed on the next poll, so a just-approved ticket still reads as held there.
  const approvals = ctx.live.memos.stackApprovals
  const taken = report?.actionable.some((a) => a.stackedOn === base) || report?.held.some((h) => h.number !== number && h.recommend?.base === base && approvals.get(repoId, h.number) === base)
  if (taken) return { kind: 'base-taken' }

  await ctx.live.memos.stackApprovals.approve(repoId, number, base)
  ctx.live.watcher.republish()
  return { kind: 'ok' }
}

export function resolveForceDispatch(ctx: ForceDispatchContext, request: { readonly repoId: RepoId; readonly number: number }): HeldForceDispatchResult {
  const { repoId, number } = request
  const owner = ctx.live.dispatcher.status().find((s) => s.repoId === repoId)?.owner ?? 'none'
  if (owner !== 'app') return { kind: 'not-owned' }

  const report = ctx.live.watcher.snapshot().tick.find((t) => t.repoId === repoId)
  const held = report?.held.find((h) => h.number === number)
  if (held === undefined || held.reason !== 'contended') return { kind: 'not-held' }

  ctx.live.memos.forceDispatch.set(repoId, number)
  ctx.live.watcher.republish()
  return { kind: 'ok' }
}
