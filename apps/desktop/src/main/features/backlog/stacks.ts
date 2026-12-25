import { stackTicketOf } from '@/main/pipeline/tick/epic-stacks'
import { occupiedSetOf } from '@/main/pipeline/tick/plan'
import type { BacklogItem } from '@/types/backlog'
import type { RepositoryState } from '@/types/state'
import type { StackTicket } from '@/utils/pipeline/stackability'
import { stackabilitiesOf } from '@/utils/pipeline/stackability'

function rowStackTicketOf(row: BacklogItem): StackTicket {
  const { parent, blockers } = row
  const epic = parent.ok ? (parent.parent?.number ?? null) : 'unread'
  const openBlockers = !blockers.ok || blockers.shown < blockers.total ? 'unread' : blockers.open.map((b) => b.number)
  return { item: row.number, epic, openBlockers }
}

/** Backlog row to the base port suggests stacking it on, judged against the board the tick plans from. A suggestion only: nothing stacks until the operator approves it. */
export function backlogStacksOf(rows: readonly BacklogItem[], repository: RepositoryState | undefined): ReadonlyMap<number, number> {
  const stacks = new Map<number, number>()
  if (repository === undefined || !repository.ok || !repository.concurrency.stacking) return stacks
  const occupants = occupiedSetOf(repository.items)
  const occupied = new Set(occupants.map((o) => o.item))
  const boardTickets = repository.items.filter((item) => item.kind === 'issue').map(stackTicketOf)
  const known = new Map([...rows.map((row) => rowStackTicketOf(row)), ...boardTickets].map((ticket) => [ticket.item, ticket]))
  const rowNumbers = new Set(rows.map((row) => row.number))
  const candidates = [...rowNumbers, ...boardTickets.map((t) => t.item).filter((n) => !occupied.has(n))].flatMap((n) => known.get(n) ?? [])
  for (const [item, result] of stackabilitiesOf(candidates, known, occupants)) {
    if (result.kind === 'stack' && rowNumbers.has(item)) stacks.set(item, result.on)
  }
  return stacks
}
