// Pure: where the tickets stacked on a pull request that closed unmerged move to. Never guesses a branch it was not told.
import type { ClosedPull } from '@/types/github'
import type { Ticket } from '@/utils/pipeline/ticket'

export interface Retarget {
  readonly upper: Ticket
  /** The branch the upper pull request is retargeted onto; `null` when it has no pull request yet. */
  readonly base: string | null
  readonly stackedOn: number | null
  /** The closed branch's tip the refresh rebases past; `null` when nothing is retargeted. */
  readonly dropOid: string | null
}

/** Each ticket stacked on `closed` moves to the closed ticket's own base. `closedPrs` are this poll's closed pull requests, whose tickets are pruned anyway. */
export function retargetsAfterClose(tickets: readonly Ticket[], closed: Ticket, pull: ClosedPull | undefined, integration: string, closedPrs: ReadonlySet<number>): readonly Retarget[] {
  const closedBase = pull?.baseRefName ?? (closed.stackedOn === null ? integration : null)
  if (closedBase === null) return []
  return tickets
    .filter((upper) => upper.stackedOn === closed.ticket && upper.ticket !== closed.ticket && !(upper.pr !== null && closedPrs.has(upper.pr.number)))
    .map((upper) =>
      upper.pr === null
        ? { upper, base: null, stackedOn: closed.stackedOn, dropOid: null }
        : { upper, base: closedBase, stackedOn: closed.stackedOn, dropOid: upper.stackDropOid ?? upper.stackBaseOid ?? pull?.headRefOid ?? null },
    )
}

function depthOf(tickets: readonly Ticket[], ticket: Ticket): number {
  const byNumber = new Map(tickets.map((candidate) => [candidate.ticket, candidate]))
  let depth = 0
  let below = ticket.stackedOn
  while (below !== null && depth < tickets.length) {
    depth += 1
    below = byNumber.get(below)?.stackedOn ?? null
  }
  return depth
}

/** The closed tickets highest in the stack first, so a ticket stacked on two closed ones walks down one layer at a time. */
export function closeOrder(tickets: readonly Ticket[], closed: readonly Ticket[]): readonly Ticket[] {
  return [...closed].sort((a, b) => depthOf(tickets, b) - depthOf(tickets, a))
}
