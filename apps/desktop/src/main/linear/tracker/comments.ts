// The two issue-text writes. Both resolve the issue id from a fresh read, never from the number a caller typed.
import { runLinear, type LinearContext } from '@/main/linear/client'
import { writeFailureOf } from '@/main/linear/tracker/outcome'
import { COMMENT_CREATE, commentCreateSchema, ISSUE_UPDATE, issueUpdateSchema } from '@/main/linear/tracker/query'
import { readNodes } from '@/main/linear/tracker/reads'
import type { LinearSetupSubject } from '@/types/linear'
import type { PostCommentParams, WriteOutcome } from '@/types/writes'

const PULL_REQUEST_REFUSAL = 'a Linear write never targets a pull request'

async function issueIdOf(ctx: LinearContext, subject: LinearSetupSubject, params: PostCommentParams): Promise<{ readonly id: string; readonly identifier: string } | WriteOutcome> {
  if (params.request.kind === 'pull-request') return { kind: 'write-failed', classification: 'unknown', stderr: PULL_REQUEST_REFUSAL, reread: null }
  const read = await readNodes(ctx, subject, [params.request.number])
  if (!read.ok) return writeFailureOf(read)
  const node = read.value.find((candidate) => candidate.number === params.request.number)
  return node === undefined ? { kind: 'item-unavailable' } : { id: node.id, identifier: node.identifier }
}

export async function postComment(ctx: LinearContext, subject: LinearSetupSubject, params: PostCommentParams): Promise<WriteOutcome> {
  const issue = await issueIdOf(ctx, subject, params)
  if (!('id' in issue)) return issue
  const sent = await runLinear(ctx, COMMENT_CREATE, { input: { issueId: issue.id, body: params.request.body } }, commentCreateSchema)
  if (!sent.ok) return writeFailureOf(sent)
  if (!sent.value.commentCreate.success) return { kind: 'verify-failed', message: `Linear did not create the comment on ${issue.identifier}` }
  return { kind: 'applied', argv: ['linear', 'commentCreate', issue.identifier] }
}

/** The plan lives in the issue description; this replaces it whole. */
export async function postPlanBody(ctx: LinearContext, subject: LinearSetupSubject, params: PostCommentParams): Promise<WriteOutcome> {
  const issue = await issueIdOf(ctx, subject, params)
  if (!('id' in issue)) return issue
  const sent = await runLinear(ctx, ISSUE_UPDATE, { id: issue.id, input: { description: params.request.body } }, issueUpdateSchema)
  if (!sent.ok) return writeFailureOf(sent)
  if (!sent.value.issueUpdate.success) return { kind: 'verify-failed', message: `Linear did not update the description of ${issue.identifier}` }
  return { kind: 'applied', argv: ['linear', 'issueUpdate', issue.identifier] }
}
