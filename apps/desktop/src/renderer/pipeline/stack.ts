// The one "stacked on" derivation: the card tag, the list row, the phase pill and the item pane all read `row.stack`.
import type { RowStack } from '@/types/board'
import type { Ticket } from '@/types/ticket'
import type { Ticket as TicketRecord } from '@/utils/pipeline/ticket'
import type { TicketView } from '@/utils/pipeline/stages'
import { needsYouKindOf, ticketViewOfItem } from '@/utils/pipeline/stages'
import { ticketKey } from '@/utils/tickets/key'

interface StackOfParams {
  readonly record: TicketRecord | null
  readonly view: TicketView | null
  readonly base: Ticket | undefined
  readonly prefix: string
}

function approved(view: TicketView | null): boolean {
  return view !== null && view.stage === 'merge' && view.status.kind !== 'done' && view.status.kind !== 'blocked'
}

function mergeOrderOf(view: TicketView | null, base: Ticket | undefined): RowStack['mergeOrder'] {
  if (!approved(view)) return null
  if (base === undefined) return 'base-open'
  const baseView = ticketViewOfItem(base.primary)
  if (baseView?.status.kind === 'done') return null
  return needsYouKindOf(baseView, false) === 'needs-human' ? 'base-needs-you' : 'base-open'
}

/** `null` unless the record is stacked; an approved row with a base that has not merged (or that port cannot see) carries a merge order. */
export function stackOf(params: StackOfParams): RowStack | null {
  const { record, view, base, prefix } = params
  const on = record?.stackedOn ?? null
  if (on === null) return null
  return {
    on,
    key: base?.ref.key ?? ticketKey(prefix, on),
    title: base?.ref.title ?? null,
    url: base?.issue?.url ?? base?.ref.url ?? null,
    mergeOrder: mergeOrderOf(view, base),
  }
}
