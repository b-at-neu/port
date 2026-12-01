import type { ReconciledItem } from '@/types/state'
import type { OccupiedEntry } from '@/utils/pipeline/contention'
import type { StackTicket } from '@/utils/pipeline/stackability'
import { stackabilitiesOf } from '@/utils/pipeline/stackability'

export function stackTicketOf(item: ReconciledItem): StackTicket {
  const { parent, blockers } = item
  const epic = parent === null || !parent.ok ? 'unread' : parent.number
  const openBlockers = blockers === null || !blockers.ok || blockers.shown < blockers.total ? 'unread' : blockers.open.map((b) => b.number)
  return { item: item.number, epic, openBlockers }
}

/** Candidate to the base it stacks on, for every candidate whose open blockers form one epic-sibling chain with an open pull request at its top. */
export function epicStacksOf(items: readonly ReconciledItem[], candidates: readonly number[], occupied: readonly OccupiedEntry[]): ReadonlyMap<number, number> {
  const known = new Map(items.filter((item) => item.kind === 'issue').map((item) => [item.number, stackTicketOf(item)]))
  const tickets = candidates.flatMap((number) => known.get(number) ?? [])
  const stacks = new Map<number, number>()
  for (const [item, result] of stackabilitiesOf(tickets, known, occupied)) {
    if (result.kind === 'stack') stacks.set(item, result.on)
  }
  return stacks
}
