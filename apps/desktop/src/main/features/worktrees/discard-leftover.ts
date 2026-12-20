// `worktrees.discardLeftover` and `worktrees.changes`: force-remove a stage worktree that blocks a launch, and list what that would lose.
import type { DiscardLeftoverResult, WorktreeChangesResult } from '@/types/reclaimer'
import type { RepoId } from '@/utils/repos'
import type { AppContext } from '@/main/app/context'
import { liveWorktreesOf } from '@/main/dispatch/stage/live-worktrees'
import { isLeftover } from '@/main/dispatch/stage/leftover'
import { isReadyEntry } from '@/main/repos'
import { pathOps } from '@/main/platform/paths'
import { dirtyPaths, discardLeftoverWorktree, isStageWorktree } from '@/main/repos/worktree/stage-worktree'

export type DiscardLeftoverContext = Pick<AppContext, 'repos' | 'git' | 'fs'> & {
  readonly stores: Pick<AppContext['stores'], 'runs'>
  readonly live: { readonly hostedStore: Pick<AppContext['live']['hostedStore'], 'list'>; readonly watcher: Pick<AppContext['live']['watcher'], 'republish'> }
}

interface LeftoverRequest {
  readonly id: RepoId
  readonly path: string
}

async function readyRootOf(ctx: Pick<AppContext, 'repos'>, repoId: RepoId): Promise<string | null> {
  const list = await ctx.repos.list()
  if (!list.ok) return null
  const entry = list.repositories.find((repository) => repository.id === repoId)
  return entry !== undefined && isReadyEntry(entry) ? entry.path : null
}

/** The paths git reports as changed in a stage worktree; a folder that does not look like one is refused. */
export async function readWorktreeChanges(ctx: Pick<AppContext, 'repos' | 'git' | 'fs'>, request: LeftoverRequest): Promise<WorktreeChangesResult> {
  const root = await readyRootOf(ctx, request.id)
  if (root === null) return { ok: false, kind: 'unknown-repo' }
  if (!isStageWorktree(root, request.path)) return { ok: false, kind: 'foreign' }
  if (!(await ctx.fs.exists(request.path))) return { ok: true, paths: [] }
  const paths = await dirtyPaths(ctx.git, request.path)
  return paths === null ? { ok: false, kind: 'unreadable' } : { ok: true, paths }
}

/** A removal marks the failed launches and clears the cleanup-failed runs that pointed at the worktree; a refused or failed one marks nothing, so the retry floor still holds. */
export async function discardLeftover(ctx: DiscardLeftoverContext, request: LeftoverRequest): Promise<DiscardLeftoverResult> {
  const root = await readyRootOf(ctx, request.id)
  if (root === null) return { ok: false, kind: 'unknown-repo' }

  const outcome = await discardLeftoverWorktree(ctx, { root, path: request.path, liveWorktrees: liveWorktreesOf(ctx.live.hostedStore) })
  if (outcome.kind === 'foreign' || outcome.kind === 'live') return { ok: false, kind: outcome.kind }
  if (outcome.kind === 'failed') return { ok: false, kind: 'remove-failed', message: outcome.message }

  const same = (path: string): boolean => pathOps.samePath(path, request.path)
  for (const run of ctx.stores.runs.records(request.id)) {
    if (run.leftover !== null && !run.leftover.discarded && same(run.leftover.path)) await ctx.stores.runs.leftoverDiscarded(request.id, run.runId)
  }
  for (const entry of ctx.stores.runs.list(request.id)) {
    if (isLeftover(entry) && same(entry.worktree.path)) await ctx.stores.runs.cleared(request.id, entry.id)
  }
  ctx.live.watcher.republish()
  return { ok: true }
}
