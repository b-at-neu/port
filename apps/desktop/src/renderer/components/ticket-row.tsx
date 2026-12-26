// The Board's TicketRow (36px) — identity, PhaseBar/phase pill, and the
// one next-action link; every operator action lives in the detail pane.
import type { KeyboardEvent } from 'react'
import { cn } from '@/renderer/lib/utils'
import type { BoardItemRow } from '@/types/board'
import {
  AUTO_PLAN_TAG_LABEL,
  AUTO_PLAN_TAG_TITLE,
  DISPATCHED_TAG_LABEL,
  DISPATCHED_TAG_TITLE,
  NO_TICKET_TAG_LABEL,
  NO_TICKET_TAG_TITLE,
  OPERATOR_JOINED_TAG_LABEL,
  OPERATOR_JOINED_TAG_TITLE,
} from '@/renderer/pipeline/copy'
import { prSuffixOf } from '@/utils/tickets/ticket'
import { isDispatchedRow, phaseLabelFor, phaseToneFor } from '@/renderer/pipeline/row-model'
import { NextActionLink } from '@/renderer/components/next-action-link'
import { PhaseBar } from '@/renderer/components/phase-bar'
import { ticketViewOfItem } from '@/utils/pipeline/stages'
import { PhasePill } from '@/renderer/components/phase-pill'
import { BlockedOnTag } from '@/renderer/components/blocked-on-tag'
import { StackedOnTag } from '@/renderer/components/stacked-on-tag'
import { HeldTag } from '@/renderer/components/held-tag'
import { InlineMarkdown } from '@/renderer/components/markdown'
import type { useListSelection } from '@/renderer/app/list-selection'

interface TicketRowProps {
  readonly row: BoardItemRow
  readonly rowProps: ReturnType<ReturnType<typeof useListSelection>['rowProps']>
  /** `true` when an operator has typed into one of this item's stage sessions — renders an `Operator joined` tag after the phase pill. */
  readonly operatorJoined?: boolean
}

export function TicketRow({ row, rowProps, operatorJoined = false }: TicketRowProps) {
  const { item } = row
  const ref = row.ticket.ref
  const prSuffix = prSuffixOf(ref)

  function handleKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Enter') rowProps.onFocus()
  }

  return (
    <div data-slot="ticket-row" role="button" {...rowProps} onKeyDown={handleKeyDown} className={cn('flex min-h-9 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 px-4 py-1 text-body', rowProps.className)}>
      <span className="flex min-w-0 flex-1 basis-60 items-center gap-2">
        <span className="min-w-10 shrink-0 font-mono tabular-nums text-muted-foreground">
          {ref.key}
        </span>
        <span title={ref.title} className="min-w-0 truncate text-foreground"><InlineMarkdown source={ref.title} /></span>
        {prSuffix !== null ? <span className="shrink-0 tabular-nums text-muted-foreground">{prSuffix}</span> : null}
      </span>
      <span className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-x-2 gap-y-1">
        {ref.kind === 'unlinked-pr' ? (
          <span title={NO_TICKET_TAG_TITLE} className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-meta text-foreground-secondary">
            {NO_TICKET_TAG_LABEL}
          </span>
        ) : null}
        <span title={item.repo} className="max-w-40 shrink-0 truncate text-meta text-muted-foreground">{item.repo}</span>
        {item.ticket?.autoPlan ? (
          <span title={AUTO_PLAN_TAG_TITLE} className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-meta text-foreground-secondary">
            {AUTO_PLAN_TAG_LABEL}
          </span>
        ) : null}
        <PhaseBar view={ticketViewOfItem(item)} className="shrink-0" />
        <PhasePill tone={phaseToneFor(row)} label={phaseLabelFor(row)} className="shrink-0" />
        {row.held !== null ? <HeldTag held={row.held} /> : null}
        {row.blockedOn !== null ? <BlockedOnTag blockedOn={row.blockedOn} /> : null}
        {row.stack !== null ? <StackedOnTag stack={row.stack} /> : null}
        {isDispatchedRow(row) ? (
          <span title={DISPATCHED_TAG_TITLE} aria-label={DISPATCHED_TAG_TITLE} className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-meta text-foreground-secondary">
            {DISPATCHED_TAG_LABEL}
          </span>
        ) : null}
        {operatorJoined ? (
          <span title={OPERATOR_JOINED_TAG_TITLE} aria-label={OPERATOR_JOINED_TAG_TITLE} className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-meta text-foreground-secondary">
            {OPERATOR_JOINED_TAG_LABEL}
          </span>
        ) : null}
        <NextActionLink row={row} />
      </span>
    </div>
  )
}
