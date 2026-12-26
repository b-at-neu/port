// Two or more consecutive tool calls of one kind, folded into a single expandable row.
import { useState } from 'react'
import { ChevronRight, FileText, Globe, Search, SquareTerminal, Wrench } from 'lucide-react'
import { cn } from '@/renderer/lib/utils'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/renderer/components/ui/collapsible'
import { groupMemberLabels } from '@/renderer/components/conversation-groups'
import { groupTitle, moreCount } from '@/renderer/components/conversation-copy'
import type { ReactNode } from 'react'
import type { ConversationItem, RowMarks, ToolGroupKind } from '@/types/components'

type ToolGroup = Extract<ConversationItem, { readonly kind: 'tool-group' }>

function GroupIcon({ kind }: { readonly kind: ToolGroupKind }) {
  const className = 'size-3.5 shrink-0 text-muted-foreground'
  switch (kind) {
    case 'read':
      return <FileText aria-hidden="true" className={className} />
    case 'search':
      return <Search aria-hidden="true" className={className} />
    case 'command':
      return <SquareTerminal aria-hidden="true" className={className} />
    case 'web':
      return <Globe aria-hidden="true" className={className} />
    default:
      return <Wrench aria-hidden="true" className={className} />
  }
}

/** `children` are the member rows, supplied by the caller that owns entry rendering. */
export function ToolGroupRow({ group, marks, children }: { readonly group: ToolGroup; readonly marks: RowMarks; readonly children: ReactNode }) {
  const [userOpen, setUserOpen] = useState<boolean | null>(null)
  const open = userOpen ?? (marks.focusUuid !== null && group.memberUuids.includes(marks.focusUuid))
  const { shown, rest } = groupMemberLabels(group)
  const preview = [...shown, ...(rest > 0 ? [moreCount(rest)] : [])].join(', ')

  return (
    <Collapsible open={open} onOpenChange={setUserOpen} data-slot="tool-group-row" data-kind={group.groupKind}>
      <CollapsibleTrigger className="flex h-7 w-full items-center gap-2 rounded-md px-1 text-left text-small outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
        <ChevronRight aria-hidden="true" className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
        <GroupIcon kind={group.groupKind} />
        <span className="shrink-0 text-foreground-secondary">{groupTitle(group.groupKind, group.callCount)}</span>
        <span title={preview} className="min-w-0 flex-1 truncate font-mono text-meta text-muted-foreground">{preview}</span>
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-1 border-l border-border py-1 pl-6">{children}</CollapsibleContent>
    </Collapsible>
  )
}
