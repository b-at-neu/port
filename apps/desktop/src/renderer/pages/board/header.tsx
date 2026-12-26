// The Board's own header — title, the view tabs, and Refresh — all on one line.
import { Columns3, List, RefreshCw } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/renderer/components/ui/tabs'
import { ScreenHeader } from '@/renderer/components/screen-header'
import type { BoardView } from '@/types/router'
import { BOARD_LAYOUT_LABEL, BOARD_TITLE, boardViewLabel } from '@/renderer/pages/board/copy'
import { REFRESH_LABEL } from '@/renderer/pipeline/copy'

interface BoardHeaderProps {
  readonly refreshing: boolean
  readonly onRefresh: () => void
  readonly view: BoardView
  readonly onViewChange: (view: BoardView) => void
}

export function BoardHeader({ refreshing, onRefresh, view, onViewChange }: BoardHeaderProps) {
  return (
    <ScreenHeader className="h-auto min-h-11 flex-wrap justify-between gap-x-2 gap-y-1 py-1">
      <span className="shrink-0">{BOARD_TITLE}</span>
      <div className="flex flex-wrap items-center gap-2">
        <Tabs value={view} onValueChange={(value) => onViewChange(value as BoardView)}>
          <TabsList aria-label={BOARD_LAYOUT_LABEL} className="text-foreground-secondary">
            <TabsTrigger value="list">
              <List aria-hidden="true" className="size-4" />
              {boardViewLabel('list')}
            </TabsTrigger>
            <TabsTrigger value="board">
              <Columns3 aria-hidden="true" className="size-4" />
              {boardViewLabel('board')}
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <Button variant="ghost" size="small" onClick={onRefresh} disabled={refreshing}>
          <RefreshCw aria-hidden="true" className={refreshing ? 'size-3.5 animate-spin' : 'size-3.5'} />
          {REFRESH_LABEL}
        </Button>
      </div>
    </ScreenHeader>
  )
}
