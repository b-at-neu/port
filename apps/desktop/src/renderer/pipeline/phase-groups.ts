// The Board list's groups: the kanban's columns, in the same order, minus the empty ones.
import { boardColumns } from '@/renderer/pipeline/columns'
import type { BoardColumnKey, BoardItemRow } from '@/types/board'
import type { PhaseTone } from '@/types/components'
import type { RepoId } from '@/utils/repos'

export interface BoardPhaseGroup {
  readonly key: BoardColumnKey
  readonly name: string
  readonly tone: PhaseTone
  readonly rows: readonly BoardItemRow[]
}

export function boardPhaseGroups(rows: readonly BoardItemRow[], params: { readonly repo: RepoId }): readonly BoardPhaseGroup[] {
  return boardColumns(rows, params)
    .filter((column) => column.cards.length > 0)
    .map((column) => ({ key: column.key, name: column.name, tone: column.tone, rows: column.cards.map((card) => card.row) }))
}
