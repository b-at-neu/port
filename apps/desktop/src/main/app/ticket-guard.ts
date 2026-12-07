// Whether port has already taken a ticket up, read live, before any body overwrite.
import type { GitHubRepoRef } from '@/types/github'
import type { TakenUpRefusal } from '@/types/ticket-writes'
import type { Tracker } from '@/types/tracker'
import type { DisplayVocabulary } from '@/utils/labels/display'
import { matchedKeysOf } from '@/utils/labels/vocabulary'
import { takenUpReason } from '@/utils/pipeline/taken-up'
import type { RepoId } from '@/utils/repos'

export type RecordState = 'tracked' | 'untracked' | 'unknown'

export interface TakenUpCheck {
  readonly repoId: RepoId
  readonly repo: GitHubRepoRef
  readonly number: number
  readonly vocabulary: DisplayVocabulary
}

/** Fails closed: a ticket that cannot be read, or a pipeline store not yet seeded, is `unverifiable`, since an overwritten body cannot be undone and a retry after the next poll is cheap. */
export async function checkTakenUp(tracker: Pick<Tracker, 'readClaimPreflight'>, records: (repoId: RepoId, number: number) => RecordState, check: TakenUpCheck): Promise<TakenUpRefusal | null> {
  const read = await tracker.readClaimPreflight({ repo: check.repo, number: check.number })
  if (!read.ok) return { kind: 'unverifiable', message: read.message }
  if (read.item === null) return { kind: 'unverifiable', message: 'the ticket could not be read' }
  const record = records(check.repoId, check.number)
  const reason = takenUpReason({ labels: read.item.labels, vocabulary: check.vocabulary, tracked: record === 'tracked' })
  if (reason === 'pipeline-record') return { kind: 'pipeline-record' }
  if (reason !== null) {
    const keys = matchedKeysOf(read.item.labels, check.vocabulary)
    const key = reason === 'port-marker' ? 'port' : keys.find((candidate) => candidate !== 'port')
    return { kind: reason, label: check.vocabulary.labels.find((label) => label.key === key)?.name ?? '' }
  }
  return record === 'unknown' ? { kind: 'unverifiable', message: "port's pipeline state has not been read yet" } : null
}
