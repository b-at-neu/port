import type { HostedStore } from '@/types/hosting'

/** The worktree paths a live hosted session holds; an open run whose session died holds none. */
export function liveWorktreesOf(store: Pick<HostedStore, 'list'>): ReadonlySet<string> {
  const live = new Set<string>()
  for (const snapshot of store.list()) {
    if (snapshot.phase !== 'ended' && snapshot.workspace.worktree !== null) live.add(snapshot.workspace.worktree.path)
  }
  return live
}
