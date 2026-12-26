// The Board kanban's TicketCard — identity, phase pill and the one next action, with a narrow edge in the card's own phase tone.
import type { KeyboardEvent, ReactNode } from 'react'
import { Send, Sparkles } from 'lucide-react'
import { cn } from '@/renderer/lib/utils'
import type { BoardItemRow } from '@/types/board'
import { AUTO_PLAN_TAG_TITLE, DISPATCHED_TAG_TITLE, NO_TICKET_TAG_LABEL, NO_TICKET_TAG_TITLE, OPERATOR_JOINED_TAG_LABEL, OPERATOR_JOINED_TAG_TITLE } from '@/renderer/pipeline/copy'
import { isDispatchedRow, phaseLabelFor, phaseToneFor } from '@/renderer/pipeline/row-model'
import { prSuffixOf } from '@/utils/tickets/ticket'
import { BlockedOnTag } from '@/renderer/components/blocked-on-tag'
import { StackedOnTag } from '@/renderer/components/stacked-on-tag'
import { HeldTag } from '@/renderer/components/held-tag'
import { NextActionLink } from '@/renderer/components/next-action-link'
import { PhasePill } from '@/renderer/components/phase-pill'
import { PHASE_EDGE_CLASS } from '@/renderer/components/phase-classes'
import { InlineMarkdown } from '@/renderer/components/markdown'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import type { useListSelection } from '@/renderer/app/list-selection'

interface TicketCardProps {
  readonly row: BoardItemRow
  readonly operatorJoined?: boolean
  readonly rowProps: ReturnType<ReturnType<typeof useListSelection>['rowProps']>
}

function IconTag({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} aria-label={label} className="shrink-0 text-muted-foreground">
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

export function TicketCard({ row, operatorJoined = false, rowProps }: TicketCardProps) {
  const ref = row.ticket.ref
  const prSuffix = prSuffixOf(ref)
  const tone = phaseToneFor(row)

  function handleKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Enter') rowProps.onFocus()
  }

  return (
    <div
      data-slot="ticket-card"
      role="button"
      {...rowProps}
      onKeyDown={handleKeyDown}
      className={cn('flex min-w-0 flex-col gap-1 rounded-lg border border-border bg-card p-2 text-body hover:bg-accent', PHASE_EDGE_CLASS[tone.palette], rowProps.className)}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="shrink-0 font-mono tabular-nums text-muted-foreground">
          {ref.key}
        </span>
        {prSuffix !== null ? <span className="shrink-0 tabular-nums text-muted-foreground">{prSuffix}</span> : null}
        {ref.kind === 'unlinked-pr' ? (
          <span title={NO_TICKET_TAG_TITLE} className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-meta text-foreground-secondary">
            {NO_TICKET_TAG_LABEL}
          </span>
        ) : null}
        {row.item.ticket?.autoPlan || isDispatchedRow(row) ? (
          <span className="ml-auto flex shrink-0 items-center gap-2">
            {row.item.ticket?.autoPlan ? (
              <IconTag label={AUTO_PLAN_TAG_TITLE}>
                <Sparkles aria-hidden="true" className="size-4" />
              </IconTag>
            ) : null}
            {isDispatchedRow(row) ? (
              <IconTag label={DISPATCHED_TAG_TITLE}>
                <Send aria-hidden="true" className="size-4" />
              </IconTag>
            ) : null}
          </span>
        ) : null}
      </div>
      <div title={ref.title} className="line-clamp-2 wrap-anywhere text-foreground">
        <InlineMarkdown source={ref.title} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <PhasePill tone={tone} label={phaseLabelFor(row)} className="shrink-0" />
        {row.held !== null ? <HeldTag held={row.held} /> : null}
        {row.blockedOn !== null ? <BlockedOnTag blockedOn={row.blockedOn} wrap /> : null}
        {row.stack !== null ? <StackedOnTag stack={row.stack} /> : null}
        {operatorJoined ? (
          <span title={OPERATOR_JOINED_TAG_TITLE} aria-label={OPERATOR_JOINED_TAG_TITLE} className="max-w-full truncate rounded-full bg-muted px-1.5 py-0.5 text-meta text-foreground-secondary">
            {OPERATOR_JOINED_TAG_LABEL}
          </span>
        ) : null}
        <span className="flex-1" />
        <NextActionLink row={row} />
      </div>
    </div>
  )
}
