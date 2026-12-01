// The Board's read-only kanban — pinned column headers over one grid.
import { PhaseDot } from '@/renderer/components/phase-dot'
import { PHASE_RULE_CLASS } from '@/renderer/components/phase-classes'
import { TicketCard } from '@/renderer/components/ticket-card'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { cn } from '@/renderer/lib/utils'
import { EMPTY_COLUMN_LABEL } from '@/renderer/pages/board/copy'
import { rowKey } from '@/renderer/pipeline/row-model'
import type { BoardColumn } from '@/types/board'
import type { useListSelection } from '@/renderer/app/list-selection'

const KANBAN_COLUMNS = 6
const KANBAN_COLUMN_MIN_PX = 240
const KANBAN_GAP_PX = 16
const KANBAN_PADDING_PX = 16

// The narrowest the kanban lays out without scrolling; the Board's detail pane leaves it this much room.
export const KANBAN_MIN_WIDTH_PX = KANBAN_COLUMNS * KANBAN_COLUMN_MIN_PX + (KANBAN_COLUMNS - 1) * KANBAN_GAP_PX + 2 * KANBAN_PADDING_PX

const GRID_CLASS = 'grid'
const GRID_STYLE = { gridTemplateColumns: `repeat(${KANBAN_COLUMNS}, minmax(${KANBAN_COLUMN_MIN_PX}px, 1fr))`, gap: KANBAN_GAP_PX, paddingInline: KANBAN_PADDING_PX } as const
const ROOT_CLASS = 'min-h-0 flex-1 overflow-auto'
const HEADER_ROW_CLASS = `sticky top-0 z-10 bg-background pt-4 ${GRID_CLASS}`

interface BoardKanbanProps {
  readonly columns: readonly BoardColumn[]
  readonly selection: ReturnType<typeof useListSelection>
}

function ColumnHeaders({ columns }: { readonly columns: readonly BoardColumn[] }) {
  return (
    <div className={HEADER_ROW_CLASS} style={GRID_STYLE}>
      {columns.map((column) => (
        <h3 key={column.key} className={cn('flex h-8 items-center gap-2 text-small font-medium text-foreground-secondary', PHASE_RULE_CLASS[column.tone.palette])}>
          <PhaseDot tone={column.tone} />
          <span>{column.name}</span>
          <span className="tabular-nums">· {column.cards.length}</span>
        </h3>
      ))}
    </div>
  )
}

function ColumnCells({ columns, selection }: BoardKanbanProps) {
  return (
    <>
      {columns.map((column) => (
        <section key={column.key} aria-label={column.name} className="flex flex-col gap-2">
          {column.cards.length === 0 ? <span className="text-meta text-muted-foreground">{EMPTY_COLUMN_LABEL}</span> : null}
          {column.cards.map((card) => (
            <TicketCard key={rowKey(card.row)} row={card.row} rowProps={selection.rowProps(rowKey(card.row))} />
          ))}
        </section>
      ))}
    </>
  )
}

export function BoardKanban({ columns, selection }: BoardKanbanProps) {
  return (
    <div data-slot="board-kanban" className={ROOT_CLASS}>
      <div className="min-w-fit">
        <ColumnHeaders columns={columns} />
        <div className={cn('py-2', GRID_CLASS)} style={GRID_STYLE}>
          <ColumnCells columns={columns} selection={selection} />
        </div>
      </div>
    </div>
  )
}

export function BoardKanbanSkeleton() {
  return (
    <div data-slot="board-kanban" className={ROOT_CLASS}>
      <div className={HEADER_ROW_CLASS} style={GRID_STYLE}>
        {Array.from({ length: KANBAN_COLUMNS }, (_, column) => (
          <Skeleton key={column} className="h-8 w-full" />
        ))}
      </div>
      <div className={cn('py-2', GRID_CLASS)} style={GRID_STYLE}>
        {Array.from({ length: KANBAN_COLUMNS }, (_, column) => (
          <div key={column} className="flex flex-col gap-2">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ))}
      </div>
    </div>
  )
}
