// The route guard behind the four repo screens — it resolves a missing or unknown `repo` to a ready one before the screen renders.
import type { QueryClient } from '@tanstack/react-query'
import { ipcQueryOptions } from '@/renderer/data/query'
import { scopeRedirectRepo } from '@/renderer/app/repo-nav-model'
import type { ActionOutput } from '@/types/ipc'
import { isReadyRepo } from '@/utils/repos'
import type { RepoId } from '@/utils/repos'

let queryClient: QueryClient | null = null

/** Called once from `main.tsx`'s boot, beside `setSessionsQueryClient`. */
export function bindRepoScopeQueryClient(client: QueryClient): void {
  queryClient = client
}

function readyIds(response: ActionOutput<'repos.list'>): readonly RepoId[] {
  return response.ok ? response.repositories.filter(isReadyRepo).map((entry) => entry.id) : []
}

/** The ready repositories; a requested repo missing from the cached list triggers one fresh read for a repo just added. A failed read logs and yields none. */
export async function readyRepoIdsFor(requested: string | null): Promise<readonly RepoId[]> {
  if (queryClient === null) {
    console.error('[repo-scope] query client is not bound')
    return []
  }
  try {
    const options = ipcQueryOptions('repos.list')
    const cached = readyIds(await queryClient.ensureQueryData(options))
    if (requested === null || cached.some((id) => id === requested)) return cached
    return readyIds(await queryClient.fetchQuery({ ...options, staleTime: 0 }))
  } catch (error) {
    console.error('[repo-scope] repos.list failed', error)
    return []
  }
}

/** The repo to redirect a repo screen to, or `null` to leave the URL alone. */
export async function repoScopeRedirect(requested: RepoId | null, fallbackCandidates: readonly (string | null)[]): Promise<RepoId | null> {
  return scopeRedirectRepo(requested, fallbackCandidates, await readyRepoIdsFor(requested))
}
