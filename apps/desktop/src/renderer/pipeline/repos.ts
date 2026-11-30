import type { RepositoryState } from '@/types/state'
import type { BoardSnapshot } from '@/types/board'

export type ReadyRepositoryState = Extract<RepositoryState, { readonly ok: true }>

/** The repositories whose config reads, which are the only ones the pipeline shows. */
export function readyRepositories(snapshot: Pick<BoardSnapshot, 'state'>): readonly ReadyRepositoryState[] {
  return snapshot.state.repositories.filter((repo): repo is ReadyRepositoryState => repo.ok)
}
