// The Board's kanban projection — each ticket lands in its phase's column, one of five.
import { columnName } from '@/renderer/pipeline/copy'
import { columnOf, stageGroupOf } from '@/utils/pipeline/stages'
import type { BoardColumn, BoardColumnCard, BoardColumnKey, BoardItemRow } from '@/types/board'
import type { PhaseTone } from '@/types/components'
import type { RepoId } from '@/utils/repos'

interface BoardColumnsParams {
  readonly repo: RepoId
}

export const COLUMN_KEYS: readonly BoardColumnKey[] = ['plan', 'implement', 'review', 'revise', 'merge']

const COLUMN_PALETTE: Readonly<Record<BoardColumnKey, PhaseTone['palette']>> = {
  plan: 'plan',
  implement: 'implement',
  review: 'review',
  revise: 'revise',
  merge: 'done',
}

function cardColumnOf(row: BoardItemRow): BoardColumnKey {
  return columnOf(row.view)
}

function pipelineRank(row: BoardItemRow): number {
  return stageGroupOf(row.view).rank
}

export function boardColumns(rows: readonly BoardItemRow[], params: BoardColumnsParams): readonly BoardColumn[] {
  const inRepo = (row: BoardItemRow): boolean => row.item.repoId === params.repo
  const byColumn = new Map<BoardColumnKey, BoardColumnCard[]>(COLUMN_KEYS.map((key) => [key, []]))

  const ordered = rows
    .filter(inRepo)
    .map((row, index) => ({ row, index }))
    .sort((a, b) => pipelineRank(a.row) - pipelineRank(b.row) || a.index - b.index)
  for (const { row } of ordered) byColumn.get(cardColumnOf(row))?.push({ row })

  return COLUMN_KEYS.map((key): BoardColumn => ({ key, name: columnName(key), tone: { palette: COLUMN_PALETTE[key], fill: 'active', pulse: false }, cards: byColumn.get(key) ?? [] }))
}
