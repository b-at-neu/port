// Navigation for code outside React components. The router imports every screen, so a screen-side module cannot import the router back; it is bound here once instead.
import type { router as appRouter } from '@/renderer/app/router'
import { ROUTE_IDS, sessionSearchFromRaw } from '@/renderer/app/routes'
import type { RepoId } from '@/utils/repos'

let bound: typeof appRouter | null = null

export function bindRouter(router: typeof appRouter): void {
  bound = router
}

export function openSession(key: string): void {
  if (bound === null) throw new Error('openSession called before the router was bound')
  void bound.navigate({ to: ROUTE_IDS.session, search: { key } })
}

/** The key of the session the session route is showing, or `null` on any other page. */
export function sessionKeyOnScreen(): string | null {
  if (bound === null) throw new Error('sessionKeyOnScreen called before the router was bound')
  const { pathname, search } = bound.state.location
  return pathname === ROUTE_IDS.session ? (sessionSearchFromRaw(search).key ?? null) : null
}

/** Replaces the current URL, so Back never returns to the page that was just left. */
export function openBoard(repo: RepoId | null): void {
  if (bound === null) throw new Error('openBoard called before the router was bound')
  void bound.navigate({ to: ROUTE_IDS.board, search: { repo }, replace: true })
}
