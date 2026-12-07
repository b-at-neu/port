// searchTickets on Linear: a team-scoped keyword search over open and finished issues.
import { runLinear } from '@/main/linear/client'
import { isFinished, labelsOf, stateNamesOf } from '@/main/linear/tracker/map'
import { readFailureOf } from '@/main/linear/tracker/outcome'
import { SEARCH, searchSchema } from '@/main/linear/tracker/query'
import type { LinearReadContext } from '@/main/linear/tracker/reads'
import type { LinearSetupSubject } from '@/types/linear'
import type { TicketSearchParams, TicketSearchResponse, TicketSearchState } from '@/types/ticket-read'

const FINISHED_TYPES = ['completed', 'canceled']

function filterOf(teamKey: string, state: TicketSearchState): Record<string, unknown> {
  const team = { key: { eq: teamKey } }
  if (state === 'all') return { team }
  return { team, state: { type: { [state === 'closed' ? 'in' : 'nin']: FINISHED_TYPES } } }
}

export async function searchTickets(ctx: LinearReadContext, subject: LinearSetupSubject, params: TicketSearchParams): Promise<TicketSearchResponse> {
  const fetchedAt = ctx.clock.now().toISOString()
  const read = await runLinear(ctx, SEARCH, { term: params.query, filter: filterOf(subject.ticketPrefix, params.state), first: params.first }, searchSchema)
  if (!read.ok) return readFailureOf(read, fetchedAt)
  const stateNames = stateNamesOf(subject.displayVocabulary)
  const { totalCount, nodes } = read.value.searchIssues
  return {
    ok: true,
    hits: nodes.map((node) => ({ number: node.number, title: node.title, url: node.url, state: isFinished(node.state.type) ? 'CLOSED' : 'OPEN', labels: labelsOf(node, stateNames) })),
    total: totalCount,
    fetchedAt,
  }
}
