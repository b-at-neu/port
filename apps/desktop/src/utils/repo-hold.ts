import type { RepoId, RepositoryEntry } from '@/utils/repos'
import { isReadyRepo } from '@/utils/repos'

export type HoldCause = 'upgrade-required' | 'update-port'

/** A ready entry with no compatibility is held: an absent signal never counts as a passing one. */
export function holdOf(entry: RepositoryEntry): HoldCause | null {
  if (!isReadyRepo(entry)) return null
  const state = entry.compatibility?.state
  if (state === undefined) return 'upgrade-required'
  return state === 'upgrade-required' || state === 'update-port' ? state : null
}

export function heldRepoIds(entries: readonly RepositoryEntry[]): ReadonlySet<RepoId> {
  return new Set(entries.filter((entry) => holdOf(entry) !== null).map((entry) => entry.id))
}
