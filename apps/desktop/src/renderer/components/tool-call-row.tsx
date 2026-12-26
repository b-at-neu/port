// A one-line row that expands; an edit's own diff replaces the raw result payload.
import { useState } from 'react'
import { Bot, ChevronRight, FileEdit, FileSearch, FileText, Globe, ListChecks, Search, SquareTerminal, Wrench } from 'lucide-react'
import { cn } from '@/renderer/lib/utils'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/renderer/components/ui/collapsible'
import { DiffView } from '@/renderer/components/diff-view'
import { defaultOpen, toolSummary } from '@/renderer/components/conversation-model'
import type { ReactNode } from 'react'
import { editCountsLabel, NEW_FILE } from '@/renderer/components/conversation-copy'
import type { FileDiff } from '@/utils/sessions/transcript'
import type { RowMarks, RowView } from '@/types/components'
import { BashBody, LookupBody, TaskBody, TaskItemBody, TodoBody } from '@/renderer/components/tool-call-detail'

function ToolIcon({ name, className }: { readonly name: string; readonly className: string }) {
  switch (name) {
    case 'Read':
      return <FileText aria-hidden="true" className={className} />
    case 'Write':
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return <FileEdit aria-hidden="true" className={className} />
    case 'Bash':
      return <SquareTerminal aria-hidden="true" className={className} />
    case 'Glob':
      return <FileSearch aria-hidden="true" className={className} />
    case 'Grep':
      return <Search aria-hidden="true" className={className} />
    case 'WebFetch':
    case 'WebSearch':
      return <Globe aria-hidden="true" className={className} />
    case 'TodoWrite':
    case 'TaskCreate':
    case 'TaskUpdate':
      return <ListChecks aria-hidden="true" className={className} />
    case 'Task':
    case 'Agent':
      return <Bot aria-hidden="true" className={className} />
    default:
      return <Wrench aria-hidden="true" className={className} />
  }
}

export function EditCounts({ diff }: { readonly diff: Pick<FileDiff, 'additions' | 'deletions' | 'isNewFile'> }) {
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-meta tabular-nums" aria-label={editCountsLabel(diff.additions, diff.deletions)}>
      {diff.isNewFile ? <span className="font-mono text-muted-foreground">{NEW_FILE}</span> : null}
      <span aria-hidden="true" className="text-diff-added-foreground">
        +{diff.additions}
      </span>
      <span aria-hidden="true" className="text-diff-removed-foreground">
        -{diff.deletions}
      </span>
    </span>
  )
}

/** `children` are a subagent's already-rendered entries, supplied by the caller that owns entry rendering. */
export function ToolCallRow({ row, childCount, marks, children }: { readonly row: Extract<RowView, { readonly kind: 'tool-call' }>; readonly childCount: number; readonly marks: RowMarks; readonly children: ReactNode }) {
  const [userOpen, setUserOpen] = useState<boolean | null>(null)
  const open = userOpen ?? defaultOpen(row, marks)
  const running = row.uuid === marks.runningUuid
  const summary = toolSummary(row, marks, childCount)

  return (
    <Collapsible open={open} onOpenChange={setUserOpen} data-slot="tool-call-row">
      <CollapsibleTrigger
        data-running={running ? 'true' : undefined}
        aria-current={running ? 'step' : undefined}
        className={cn('flex h-7 w-full items-center gap-2 px-1 text-left text-small outline-none focus-visible:ring-2 focus-visible:ring-ring', running ? 'rounded-lg bg-working-pill' : 'rounded-md hover:bg-accent')}
      >
        <ChevronRight aria-hidden="true" className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
        <ToolIcon name={row.name} className="size-3.5 shrink-0 text-muted-foreground" />
        <span title={row.name} className={cn('max-w-2/5 shrink-0 truncate', running ? 'text-foreground' : 'text-foreground-secondary')}>{row.name === 'Task' || row.name === 'Agent' ? 'Subagent' : row.name === 'TaskCreate' || row.name === 'TaskUpdate' ? 'Todo' : row.name}</span>
        {row.detail?.kind === 'task' && row.detail.subagentType !== null ? <span title={row.detail.subagentType} className="max-w-32 shrink-0 truncate rounded bg-muted px-1 font-mono text-meta text-muted-foreground">{row.detail.subagentType}</span> : null}
        <span title={row.headline} className={cn('min-w-0 flex-1 truncate font-mono text-meta', running ? 'text-foreground' : 'text-muted-foreground')}>{row.headline}</span>
        {row.diff !== null && row.result.kind !== 'error' ? (
          <EditCounts diff={row.diff} />
        ) : (
          <span title={summary} className={cn('max-w-2/5 shrink-0 truncate text-meta', row.result.kind === 'error' ? 'text-danger-pill-foreground' : running ? 'text-working-pill-foreground' : 'text-muted-foreground')}>{summary}</span>
        )}
      </CollapsibleTrigger>
      <CollapsibleContent className="flex min-w-0 flex-col gap-2 py-1 pl-9 wrap-anywhere">
        {row.diff !== null ? (
          <DiffView diff={row.diff} />
        ) : row.detail?.kind === 'bash' ? (
          <BashBody row={row} />
        ) : row.detail?.kind === 'todos' ? (
          <TodoBody row={row} />
        ) : row.detail?.kind === 'task' ? (
          <TaskBody row={row} childCount={childCount}>
            {children}
          </TaskBody>
        ) : row.detail?.kind === 'task-item' ? (
          <TaskItemBody row={row} />
        ) : row.detail?.kind === 'lookup' ? (
          <LookupBody row={row} />
        ) : (
          <div className="flex flex-col gap-1">
            <span className="text-meta font-medium text-muted-foreground">Input</span>
            <pre className="wrap-anywhere rounded-md bg-muted p-2 font-mono text-meta whitespace-pre-wrap">{row.input.text}</pre>
            {row.input.omittedChars > 0 ? <p className="text-meta text-muted-foreground">{row.input.omittedChars} characters not shown</p> : null}
            {row.result.kind !== 'none' ? (
              <div className="flex flex-col gap-1">
                <span className="text-meta font-medium text-muted-foreground">Result</span>
                <pre className="wrap-anywhere rounded-md bg-muted p-2 font-mono text-meta whitespace-pre-wrap">{row.result.payload.text}</pre>
                {row.result.payload.omittedChars > 0 ? <p className="text-meta text-muted-foreground">{row.result.payload.omittedChars} characters not shown</p> : null}
              </div>
            ) : null}
          </div>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}
