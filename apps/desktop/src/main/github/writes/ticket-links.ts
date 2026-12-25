// Parent and blocked-by links between two issues, each one GraphQL mutation through `gh api graphql`.
import { hostFs } from '@/main/platform'
import type { GitHubWriteContext } from '@/main/github/context'
import { describeGhFailure } from '@/main/github/writes/apply'
import { auditedTicketWrite } from '@/main/github/writes/ticket-audit'
import type { BlockedByParams, LinkParentParams, TicketWriteResult, TicketWriteTarget, VendorTicketWrite } from '@/types/ticket-writes'
import type { GhWriteFailureKind } from '@/types/writes'

/** Resolves issue numbers to node ids; supplied by the tracker, since `writes/` never reads. */
export type ReadNodeIds = (numbers: readonly number[]) => Promise<
  | { readonly ok: true; readonly ids: ReadonlyMap<number, string> }
  | { readonly ok: false; readonly kind: 'not-found'; readonly number: number }
  | { readonly ok: false; readonly kind: 'failed'; readonly classification: GhWriteFailureKind; readonly message: string }
>

const SUB_ISSUE = 'mutation($issueId: ID!, $subIssueId: ID!) { addSubIssue(input: { issueId: $issueId, subIssueId: $subIssueId }) { issue { id } } }'
const BLOCKED_BY = 'mutation($issueId: ID!, $blockingIssueId: ID!) { addBlockedBy(input: { issueId: $issueId, blockingIssueId: $blockingIssueId }) { clientMutationId } }'

/** The failure in a mutation's envelope, or `null`. stdout is read whatever gh's exit status, since errors arrive beside a non-zero exit. */
function envelopeFailure(stdout: string, field: string): string | null {
  let body: unknown
  try {
    body = JSON.parse(stdout)
  } catch {
    return 'unparsable response'
  }
  const record = (typeof body === 'object' && body !== null ? body : {}) as { errors?: { message?: unknown }[]; data?: Record<string, unknown> | null }
  const first = record.errors?.[0]?.message
  if (typeof first === 'string' && first !== '') return first
  if (record.errors !== undefined && record.errors.length > 0) return 'GitHub reported an error'
  return record.data?.[field] === undefined || record.data[field] === null ? 'no data' : null
}

async function link(
  ctx: GitHubWriteContext,
  readNodeIds: ReadNodeIds,
  input: { readonly target: TicketWriteTarget; readonly action: 'ticket-link-parent' | 'ticket-block'; readonly number: number; readonly related: number; readonly mutation: string; readonly field: string; readonly subject: readonly [string, number]; readonly object: readonly [string, number] },
): Promise<TicketWriteResult> {
  const { target } = input
  const repo = `${target.repo.owner}/${target.repo.name}`
  const base = { repo, repoId: target.repoId, action: input.action, number: input.number, related: input.related, bodyBytes: null, titleChanged: false } as const
  return auditedTicketWrite({ git: ctx.git, fs: hostFs, clock: ctx.clock }, { repoRoot: target.repoRoot, auditDir: target.auditDir, prefix: '#' }, base, async (): Promise<VendorTicketWrite> => {
    if (input.subject[1] === input.object[1]) return { result: { ok: false, kind: 'invalid', message: `#${String(input.number)} cannot be linked to itself` }, call: null }
    const nodes = await readNodeIds([input.subject[1], input.object[1]])
    if (!nodes.ok) return { result: nodes.kind === 'not-found' ? { ok: false, kind: 'not-found', number: nodes.number } : { ok: false, kind: 'failed', classification: nodes.classification, message: nodes.message }, call: null }
    const argv = ['api', 'graphql', '-f', `query=${input.mutation}`, '-f', `issueId=${nodes.ids.get(input.subject[1]) ?? ''}`, '-f', `${input.object[0]}=${nodes.ids.get(input.object[1]) ?? ''}`]
    const sent = await ctx.ghWrite(target.repo, argv)
    const call = ['api', 'graphql', input.field, String(input.subject[1]), String(input.object[1])]
    const stdout = 'stdout' in sent ? sent.stdout : ''
    const problem = envelopeFailure(stdout, input.field)
    if (problem === null) return { result: { ok: true, number: input.number, url: null }, call }
    return { result: { ok: false, kind: 'failed', classification: sent.ok ? 'unknown' : sent.kind, message: sent.ok ? problem : `${describeGhFailure(sent)} ${problem}`.trim() }, call }
  })
}

export function linkParent(ctx: GitHubWriteContext, readNodeIds: ReadNodeIds, params: LinkParentParams): Promise<TicketWriteResult> {
  return link(ctx, readNodeIds, { target: params.target, action: 'ticket-link-parent', number: params.child, related: params.parent, mutation: SUB_ISSUE, field: 'addSubIssue', subject: ['issueId', params.parent], object: ['subIssueId', params.child] })
}

export function addBlockedBy(ctx: GitHubWriteContext, readNodeIds: ReadNodeIds, params: BlockedByParams): Promise<TicketWriteResult> {
  return link(ctx, readNodeIds, { target: params.target, action: 'ticket-block', number: params.blocked, related: params.by, mutation: BLOCKED_BY, field: 'addBlockedBy', subject: ['issueId', params.blocked], object: ['blockingIssueId', params.by] })
}
