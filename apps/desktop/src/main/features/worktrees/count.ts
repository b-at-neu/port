// countWorktrees: how many linked worktrees exist across the ready repositories, read from local git only.
import { isReadyEntry } from '@/main/repos'
import { readWorktrees } from '@/main/repos/local/worktrees'
import type { AppContext } from '@/main/app/context'
import type { WorktreeCount } from '@/types/reclaimer'

export type CountContext = Pick<AppContext, 'repos' | 'git' | 'clock'>

/** A repository whose read fails is named in `unreadable`, never a failure of the whole count; an unlistable registry throws. */
export async function countWorktrees(ctx: CountContext): Promise<WorktreeCount> {
  const list = await ctx.repos.list()
  if (!list.ok) throw new Error(`could not list repositories: ${list.message}`)

  const reads = await Promise.all(
    list.repositories.filter(isReadyEntry).map(async (entry) => ({ repo: entry.config.repo, read: await readWorktrees(ctx, entry.path, entry.config.ticketPrefix) })),
  )
  let count = 0
  const unreadable: string[] = []
  for (const { repo, read } of reads) {
    if (!read.ok) unreadable.push(repo)
    else count += read.entries.filter((entry) => !entry.isMain).length
  }
  return { count, unreadable }
}
