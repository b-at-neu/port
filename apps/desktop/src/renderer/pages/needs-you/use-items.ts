// The one visible-items read: the screen, the sidebar count, the palette and the per-repo dots all
// go through it, so a dismissed or auto-cleared item can never disagree between them.
import { useIpcQuery } from '@/renderer/data/query'
import { dismissedNeedsYouItems, useDismissed, visibleNeedsYouItems } from '@/renderer/pages/needs-you/dismissed'
import type { NeedsYouItem } from '@/types/board'
import { heldRepoIds } from '@/utils/repo-hold'

export function useNeedsYouItems(): readonly NeedsYouItem[] {
  const snapshot = useIpcQuery('board.snapshot')
  const sessions = useIpcQuery('session.list')
  const dismissed = useDismissed()
  if (snapshot.data === undefined) return []
  return visibleNeedsYouItems(snapshot.data, new Date(), sessions.data ?? [], dismissed)
}

/** The items every count shows: a held repository's items stay on its gated screen but never count. */
export function useBadgeNeedsYouItems(): readonly NeedsYouItem[] {
  const items = useNeedsYouItems()
  const repos = useIpcQuery('repos.list')
  if (repos.data === undefined || !repos.data.ok) return items
  const held = heldRepoIds(repos.data.repositories)
  return items.filter((item) => item.repoId === null || !held.has(item.repoId))
}

/** The Show dismissed view's own read; sidebar counts, the palette and the notifier never see these. */
export function useDismissedNeedsYouItems(): readonly NeedsYouItem[] {
  const snapshot = useIpcQuery('board.snapshot')
  const sessions = useIpcQuery('session.list')
  const dismissed = useDismissed()
  if (snapshot.data === undefined) return []
  return dismissedNeedsYouItems(snapshot.data, new Date(), sessions.data ?? [], dismissed)
}
