// DESIGN §4: a fixed-width table with one flexible column, a sticky header and a Load more footer; lower-priority columns drop while a detail pane is open.
import type { ReactNode } from 'react'
import { Button } from '@/renderer/components/ui/button'
import type { useListSelection } from '@/renderer/app/list-selection'
import { cn } from '@/renderer/lib/utils'

export const TABLE_PAGE_SIZE = 50
export const LOAD_MORE_LABEL = 'Load more'

export interface DataTableColumn<Row> {
  readonly id: string
  readonly header: string
  /** A Tailwind width class, or `null` for the one flexible column. */
  readonly width: string | null
  /** Dropped while `compact`. */
  readonly wide?: boolean
  readonly cell: (row: Row) => ReactNode
  readonly cellClassName?: (row: Row) => string
}

interface DataTableProps<Row> {
  readonly columns: readonly DataTableColumn<Row>[]
  /** The rows to show; the caller slices its page. */
  readonly rows: readonly Row[]
  readonly rowKey: (row: Row) => string
  readonly selection: ReturnType<typeof useListSelection>
  readonly selectedKey: string | null
  readonly compact: boolean
  readonly rowSlot: string
  /** Rows beyond those shown; Load more appears while positive. */
  readonly remaining: number
  readonly onLoadMore: () => void
  readonly footnotes?: readonly string[]
}

// Fixed widths can't shrink, so a narrow table drops the lower-priority columns, then shares the width evenly.
const WIDE_FIT = '@max-5xl:hidden'
const COLUMN_FIT = '@max-xl:w-auto'

/** A truncated text cell keeps its full text reachable on hover. */
function cellTitle(content: ReactNode): string | undefined {
  return typeof content === 'string' ? content : undefined
}

export function DataTable<Row>({ columns, rows, rowKey, selection, selectedKey, compact, rowSlot, remaining, onLoadMore, footnotes = [] }: DataTableProps<Row>) {
  const visible = compact ? columns.filter((column) => column.wide !== true) : columns
  return (
    <div className="@container min-h-0 flex-1 overflow-y-auto" {...selection.surfaceProps()}>
      <table className="w-full table-fixed">
        <thead className="sticky top-0 z-10 h-8 bg-sidebar">
          <tr>
            {visible.map((column) => (
              <th key={column.id} scope="col" className={cn('truncate px-3 text-left text-meta font-medium text-muted-foreground', column.width, COLUMN_FIT, column.wide === true && WIDE_FIT)}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const key = rowKey(row)
            const props = selection.rowProps(key)
            return (
              <tr key={key} data-slot={rowSlot} aria-selected={key === selectedKey} {...props} className={cn('h-9 cursor-pointer border-b border-border', props.className)}>
                {visible.map((column) => (
                  <td key={column.id} title={cellTitle(column.cell(row))} className={cn('truncate whitespace-nowrap px-3 text-small', column.wide === true && WIDE_FIT, column.cellClassName?.(row))}>
                    {column.cell(row)}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
      <div className="flex flex-col items-center gap-1 px-4 py-2">
        {footnotes.map((note) => (
          <p key={note} className="text-meta text-muted-foreground">
            {note}
          </p>
        ))}
        {remaining > 0 ? (
          <Button variant="ghost" size="small" onClick={onLoadMore}>
            {LOAD_MORE_LABEL}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

export function DetailFields({ fields }: { readonly fields: readonly { readonly label: string; readonly value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-small">
      {fields.map((field) => (
        <div key={field.label} className="contents">
          <dt className="text-muted-foreground">{field.label}</dt>
          <dd className="min-w-0 wrap-anywhere text-foreground">{field.value}</dd>
        </div>
      ))}
    </dl>
  )
}
