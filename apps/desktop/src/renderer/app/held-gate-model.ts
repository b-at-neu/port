// Which routed screen sits behind the held gate.
import { activeRepoScreen } from '@/renderer/app/repo-nav-model'
import { holdOf } from '@/utils/repo-hold'
import type { HoldCause } from '@/utils/repo-hold'
import { isReadyRepo } from '@/utils/repos'
import type { RepoCompatibility, RepoId, RepositoryEntry } from '@/utils/repos'

export interface HeldScreen {
  readonly repoId: RepoId
  readonly name: string
  readonly cause: HoldCause
  readonly compatibility: RepoCompatibility | undefined
}

/** `null` off the four repository screens, and for a repository that is not held. */
export function heldScreenOf(pathname: string, searchRepo: RepoId | null | undefined, entries: readonly RepositoryEntry[]): HeldScreen | null {
  const active = activeRepoScreen(pathname, searchRepo)
  if (active === null) return null
  const entry = entries.find((candidate) => candidate.id === active.repoId)
  if (entry === undefined || !isReadyRepo(entry)) return null
  const cause = holdOf(entry)
  return cause === null ? null : { repoId: entry.id, name: entry.config.repo, cause, compatibility: entry.compatibility }
}
