// Settings → Connections: what the snapshot-backed cards wait on before they show a read.
import type { BoardSnapshot } from '@/types/board'
import type { ReposListResponse } from '@/types/ipc'
import { optionalDependency, snapshotDependency } from '@/renderer/components/readiness'
import type { Dependency, QueryLike } from '@/renderer/components/readiness'

export function connectionsDependencies(board: QueryLike<BoardSnapshot>, repos: QueryLike<ReposListResponse>): readonly Dependency[] {
  return [snapshotDependency(board), optionalDependency(repos)]
}
