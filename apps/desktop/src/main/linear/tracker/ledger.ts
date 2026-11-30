// A ticket's `## Pipeline Cost` comment on Linear. Cost bookkeeping, not a pipeline write: no audit entry, the same rule the GitHub ledger writer states.
import { runLinear, type LinearContext } from '@/main/linear/client'
import { COMMENT_CREATE, COMMENT_UPDATE, LEDGER_COMMENTS, commentCreateSchema, commentUpdateSchema, ledgerCommentsSchema } from '@/main/linear/tracker/query'
import { readNodes } from '@/main/linear/tracker/reads'
import type { LinearSetupSubject } from '@/types/linear'
import type { LedgerParams, LedgerRead, LedgerWrite, LedgerWriteParams } from '@/types/tracker'
import { parseLedger } from '@/utils/tickets/budget-ledger'

const LEDGER_HEADING = '## Pipeline Cost'

/** An unreadable or truncated comment list is `ok: false`, which holds dispatch: it must never start a second ledger. */
export async function readLedger(ctx: LinearContext, subject: LinearSetupSubject, params: LedgerParams): Promise<LedgerRead> {
  const read = await runLinear(ctx, LEDGER_COMMENTS, { key: subject.ticketPrefix, number: params.issue }, ledgerCommentsSchema)
  if (!read.ok) return { ok: false, why: read.message }
  const issue = read.value.issues.nodes[0]
  if (issue === undefined) return { ok: false, why: `Linear returned no issue #${String(params.issue)}` }
  if (issue.comments.pageInfo.hasNextPage) return { ok: false, why: `#${String(params.issue)} has more comments than port reads — an unread page may hold the ledger` }

  const mine = issue.comments.nodes.find((comment) => comment.body.startsWith(LEDGER_HEADING) && comment.user?.isMe === true)
  if (mine === undefined) return { ok: true, rows: [], seconds: 0, ref: null }
  const parsed = parseLedger(mine.body)
  if (parsed === null) return { ok: false, why: "its comment doesn't parse as a '## Pipeline Cost' table" }
  return { ok: true, rows: parsed.rows, seconds: parsed.rows.reduce((total, row) => total + row.seconds, 0), ref: mine.id }
}

/** Updates the comment `readLedger` returned, or creates it on the issue resolved from a fresh read. */
export async function writeLedger(ctx: LinearContext, subject: LinearSetupSubject, params: LedgerWriteParams): Promise<LedgerWrite> {
  if (params.ref !== null) {
    const updated = await runLinear(ctx, COMMENT_UPDATE, { id: params.ref, input: { body: params.body } }, commentUpdateSchema)
    if (!updated.ok) return { ok: false, error: updated.message }
    return updated.value.commentUpdate.success ? { ok: true } : { ok: false, error: 'Linear did not update the ledger comment' }
  }
  const nodes = await readNodes(ctx, subject, [params.issue])
  if (!nodes.ok) return { ok: false, error: nodes.message }
  const issue = nodes.value.find((node) => node.number === params.issue)
  if (issue === undefined) return { ok: false, error: `Linear returned no issue #${String(params.issue)}` }
  const created = await runLinear(ctx, COMMENT_CREATE, { input: { issueId: issue.id, body: params.body } }, commentCreateSchema)
  if (!created.ok) return { ok: false, error: created.message }
  return created.value.commentCreate.success ? { ok: true } : { ok: false, error: 'Linear did not create the ledger comment' }
}
