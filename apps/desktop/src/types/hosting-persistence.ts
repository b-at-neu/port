import type { FlowTag } from '@/types/flow'
import type { SessionDefaults, SessionMarks } from '@/types/hosting'
import type { NotificationPrefs } from '@/types/settings'
import type { RepoId } from '@/utils/repos'

export interface HostingPersistence {
  load(): Promise<HostingPersistedState>
  /** Fire-and-forget, deduplicated by last-written JSON; only the newest pending state survives. */
  save(state: HostingPersistedState): void
  /** Drops every later `save` — called before quitting overwrites the persisted set. */
  freeze(): void
}

export interface HostingPersistedState {
  readonly limit: number
  readonly open: readonly PersistedOpenEntry[]
  readonly defaults: SessionDefaults
  readonly marks: SessionMarks
  readonly notifications: NotificationPrefs
}

export interface PersistedOpenEntry {
  readonly repoId: RepoId | null
  readonly claudeSessionId: string
  readonly title: string | null
  readonly startedAt: string
  /** Additive, no version bump — a v1 file without it still restores through the registry path. */
  readonly cwd?: string
  /** Additive, no version bump — an older entry reads as not a flow. */
  readonly flow?: FlowTag
}
