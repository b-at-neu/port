// One ticket's description, people and dependency links, for the Backlog's detail pane.
import { runLinear } from '@/main/linear/client'
import { assigneesOf, isFinished, linkListOf, personOf } from '@/main/linear/tracker/map'
import { readFailureOf } from '@/main/linear/tracker/outcome'
import { TICKET, ticketSchema } from '@/main/linear/tracker/query'
import type { LinearReadContext } from '@/main/linear/tracker/reads'
import type { BacklogDetailResponse } from '@/types/backlog'
import type { LinearSetupSubject } from '@/types/linear'
import type { ItemNumberParams } from '@/types/tracker'

/** An unreadable ticket is a failed read, never `issue-missing`; only a read that returned no such ticket is missing. */
export async function readTicket(ctx: LinearReadContext, subject: LinearSetupSubject, params: ItemNumberParams): Promise<BacklogDetailResponse> {
  const fetchedAt = ctx.clock.now().toISOString()
  const read = await runLinear(ctx, TICKET, { key: subject.ticketPrefix, number: params.number }, ticketSchema)
  if (!read.ok) return readFailureOf(read, fetchedAt)
  const node = read.value.issues.nodes.find((candidate) => candidate.number === params.number)
  if (node === undefined) return { ok: false, kind: 'issue-missing', message: `#${String(params.number)} does not exist in ${subject.ticketPrefix}`, fetchedAt }
  if (isFinished(node.state.type)) return { ok: false, kind: 'issue-closed', message: `#${String(params.number)} is closed`, fetchedAt }

  const viewer = await ctx.githubViewer()
  const viewerLogin = viewer.ok ? viewer.login : null
  return {
    ok: true,
    detail: {
      number: node.number,
      title: node.title,
      url: node.url,
      body: node.description ?? '',
      author: personOf(node.creator, viewerLogin),
      createdAt: node.createdAt,
      updatedAt: node.updatedAt,
      assignees: assigneesOf(node, viewerLogin),
      parent: { ok: true, parent: node.parent === null ? null : { number: node.parent.number, title: node.parent.title, url: node.parent.url, state: isFinished(node.parent.state.type) ? 'CLOSED' : 'OPEN' } },
      blockedBy: linkListOf(node.inverseRelations, 'issue', 'blockers'),
      blocking: linkListOf(node.relations, 'relatedIssue', 'blocked issues'),
    },
    fetchedAt,
  }
}
