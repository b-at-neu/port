// readWorktreeReport: the read half of worktree hygiene, with item states resolved from GitHub.
import type { InspectedWorktree, ReadWorktreeReportParams, WorktreeState, WorktreesReport } from '@/types/reclaimer'
import { isReclaimableState } from '@/types/reclaimer'
import { pathOps } from '@/main/platform/paths'
import { inspectWorktrees, type ReclaimContext } from '@/main/features/worktrees/inspect'

export async function readWorktreeReport(ctx: ReclaimContext, params: ReadWorktreeReportParams): Promise<WorktreesReport> {
  const readAt = ctx.clock.now().toISOString()

  const inspection = await inspectWorktrees(ctx, { ...params, unlock: false, forceDirty: false })
  if (!inspection.ok) return { ...inspection, readAt }

  const worktrees: InspectedWorktree[] = inspection.candidates.map((c) => ({
    path: c.entry.path,
    pathBasename: pathOps.basename(c.entry.path),
    branch: c.entry.branch,
    head: c.entry.head,
    state: c.state,
    reason: c.reason,
    issue: c.correlation?.number ?? null,
    itemState: c.itemState,
    rung: c.correlation?.rung ?? null,
    locked: c.entry.locked,
    lockReason: c.entry.lockReason,
    dirtyFiles: c.dirtyFiles,
    reclaimable: isReclaimableState(c.state),
    otherwiseReclaimable: c.otherwiseReclaimable,
    prunable: c.entry.prunable,
    producer: c.entry.producer,
  }))

  const byState: Partial<Record<WorktreeState, number>> = {}
  for (const worktree of worktrees) byState[worktree.state] = (byState[worktree.state] ?? 0) + 1

  return {
    ok: true,
    mainRoot: inspection.mainPath,
    integrationRef: inspection.integrationRef,
    worktrees,
    orphanDirs: inspection.orphanDirs,
    registered: worktrees.length,
    byState,
    githubResolution: inspection.githubError === null ? 'resolved' : 'unavailable',
    porcelainJoin: 'joined',
    readAt,
  }
}
