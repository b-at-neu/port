// One Linear ticket in any state with its labels, newest comments and links, for a flow session's reads.
import { runLinear } from '@/main/linear/client'
import { claimBlockerOf, isFinished, labelsOf, linkListOf, personOf, stateNamesOf } from '@/main/linear/tracker/map'
import { readFailureOf } from '@/main/linear/tracker/outcome'
import { TICKET_CONTEXT, ticketContextSchema } from '@/main/linear/tracker/query'
import type { LinearReadContext } from '@/main/linear/tracker/reads'
import type { BacklogLinkList } from '@/types/backlog'
import type { LinearSetupSubject } from '@/types/linear'
import type { ItemNumberParams } from '@/types/tracker'
import type { TicketCommentsRead, TicketContextResponse } from '@/types/ticket-read'

/** A truncated labels, comments or children page is a failed field, never a short list. */
export async function readTicketContext(ctx: LinearReadContext, subject: LinearSetupSubject, params: ItemNumberParams): Promise<TicketContextResponse> {
  const fetchedAt = ctx.clock.now().toISOString()
  const key = `${subject.ticketPrefix}-${String(params.number)}`
  const read = await runLinear(ctx, TICKET_CONTEXT, { key: subject.ticketPrefix, number: params.number }, ticketContextSchema)
  if (!read.ok) return readFailureOf(read, fetchedAt)
  const node = read.value.issues.nodes.find((candidate) => candidate.number === params.number)
  if (node === undefined) return { ok: false, kind: 'issue-missing', message: `${key} does not exist`, fetchedAt }
  if (node.labels.pageInfo.hasNextPage) return { ok: false, kind: 'unparseable', message: `${key} has more labels than port reads`, fetchedAt }

  const viewer = node.comments.nodes.some((comment) => comment.user?.isMe === true) ? await ctx.githubViewer() : null
  const viewerLogin = viewer?.ok === true ? viewer.login : null
  const comments: TicketCommentsRead = node.comments.pageInfo.hasPreviousPage
    ? { ok: false, reason: 'Linear has more comments than port reads' }
    : { ok: true, items: node.comments.nodes.map((comment) => ({ author: personOf(comment.user, viewerLogin), createdAt: comment.createdAt, body: comment.body })), total: node.comments.nodes.length }
  const children: BacklogLinkList = node.children.pageInfo.hasNextPage
    ? { ok: false, reason: 'Linear has more children than port reads' }
    : { ok: true, items: node.children.nodes.map(claimBlockerOf), total: node.children.nodes.length }

  return {
    ok: true,
    ticket: {
      number: node.number,
      title: node.title,
      url: node.url,
      state: isFinished(node.state.type) ? 'CLOSED' : 'OPEN',
      body: node.description ?? '',
      labels: labelsOf(node, stateNamesOf(subject.displayVocabulary)),
      comments,
      parent: { ok: true, parent: node.parent === null ? null : claimBlockerOf(node.parent) },
      children,
      blockedBy: linkListOf(node.inverseRelations, 'issue', 'blockers'),
      blocking: linkListOf(node.relations, 'relatedIssue', 'blocked issues'),
    },
    fetchedAt,
  }
}
