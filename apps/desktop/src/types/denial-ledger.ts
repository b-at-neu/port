import type { DenialHit, DenialLedgerEntry } from '@/utils/pipeline/denial-ledger'
import type { RepoId } from '@/utils/repos'

export interface DenialLedgerRead {
  /** The message when the file could not be read for an I/O reason, so nothing is written this launch. */
  readonly unreadable: string | null
  readonly repositories: readonly { readonly repoId: RepoId; readonly entries: readonly DenialLedgerEntry[] }[]
}

export type DenialSort = 'lastSeen' | 'count'

export interface DenialRowView {
  readonly key: string
  readonly repoId: RepoId
  readonly repoName: string
  readonly entry: DenialLedgerEntry
}

export interface DenialLedgerStore {
  /** Settles once the file is loaded and seeded. */
  readonly ready: Promise<void>
  /** Never rejects: a lost write costs a count, never the session. */
  record: (repoId: RepoId, denial: { readonly rule: string } & DenialHit) => Promise<void>
  read: () => DenialLedgerRead
}
