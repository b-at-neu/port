// The Board's own header — title, the always-on GitHub timing label, the
// view tabs, and Refresh — all on one line.
import { Columns3, List, RefreshCw } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/renderer/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { ScreenHeader } from '@/renderer/components/screen-header'
import { cn } from '@/renderer/lib/utils'
import type { BoardSnapshot } from '@/types/board'
import type { BoardView } from '@/types/router'
import { BOARD_LAYOUT_LABEL, BOARD_TITLE, boardViewLabel } from '@/renderer/pages/board/copy'
import { REFRESH_LABEL, freshnessIndicator } from '@/renderer/pipeline/copy'

interface BoardHeaderProps {
  readonly snapshot: BoardSnapshot | null
  readonly now: Date
  readonly refreshing: boolean
  readonly onRefresh: () => void
  readonly view: BoardView
  readonly onViewChange: (view: BoardView) => void
}

export function BoardHeader({ snapshot, now, refreshing, onRefresh, view, onViewChange }: BoardHeaderProps) {
  const indicator = snapshot !== null ? freshnessIndicator(snapshot, now) : null

  return (
    <ScreenHeader className="justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2">
        <span className="shrink-0">{BOARD_TITLE}</span>
        {indicator !== null ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span tabIndex={0} className={cn('truncate text-meta font-normal', indicator.tone === 'attention' ? 'text-attention-dot' : 'text-muted-foreground')}>
                {indicator.label}
              </span>
            </TooltipTrigger>
            <TooltipContent>
              {indicator.lines.map((line) => (
                <div key={line}>{line}</div>
              ))}
            </TooltipContent>
          </Tooltip>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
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
