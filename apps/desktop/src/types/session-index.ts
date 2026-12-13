import type { FlowTag } from '@/types/flow'
import type { HostedSessionSnapshot } from '@/types/hosting'
import type { StageTag } from '@/types/stage-session'
import type { RepoId } from '@/utils/repos'

/** One app-hosted session's durable history row — kept after the session closes, unlike `hosting.json`'s restore set. */
export interface SessionIndexEntry {
  readonly claudeSessionId: string
  readonly repoId: RepoId | null
  readonly cwd: string
  readonly branch: string | null
  readonly title: string | null
  readonly stage: StageTag | null
  /** `null` for a session that is not a flow, and for an entry written before flows existed. */
  readonly flow: FlowTag | null
  readonly startedAt: string
  readonly endedAt: string | null
  readonly lastActiveAt: string | null
  readonly costUsd: number | null
  readonly operatorJoinedAt: string | null
}

export interface SessionIndex {
  load(): Promise<void>
  observe(snapshot: HostedSessionSnapshot): void
  list(): readonly SessionIndexEntry[]
  /** Waits for the file to load, then returns the entry, or `null` when the session was never indexed. */
  find(claudeSessionId: string): Promise<SessionIndexEntry | null>
}
