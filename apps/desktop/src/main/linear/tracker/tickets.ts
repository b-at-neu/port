// The ticket writes on Linear. Every id comes from a fresh read, never from a number a caller typed, and each write sends exactly one mutation.
import { runLinear, type LinearContext, type LinearFailure } from '@/main/linear/client'
import { writeFailureOf } from '@/main/linear/tracker/outcome'
import { ISSUE_CREATE, ISSUE_UPDATE, issueCreateSchema, issueUpdateSchema, RELATION_CREATE, relationCreateSchema, TEAM_ID, TEAM_ID_AND_VIEWER, teamIdAndViewerSchema, teamIdSchema } from '@/main/linear/tracker/query'
import { readNodes } from '@/main/linear/tracker/reads'
import type { LinearSetupSubject } from '@/types/linear'
import type { BlockedByParams, CreateTicketParams, LinkParentParams, TicketWriteResult, UpdateTicketParams, VendorTicketWrite } from '@/types/ticket-writes'

/** After the mutation left, these say nothing about whether Linear created the issue. */
const UNCERTAIN: readonly LinearFailure['kind'][] = ['network', 'timeout', 'unparseable', 'output-too-large']

const refused = (result: TicketWriteResult): VendorTicketWrite => ({ result, call: null })

function failedWrite(failure: LinearFailure, call: readonly string[] | null): VendorTicketWrite {
  const outcome = writeFailureOf(failure)
  return { result: { ok: false, kind: 'failed', classification: outcome.classification, message: outcome.stderr }, call }
}

type Ids = { readonly ok: true; readonly ids: ReadonlyMap<number, { readonly id: string; readonly identifier: string }> } | { readonly ok: false; readonly write: VendorTicketWrite }

async function idsOf(ctx: LinearContext, subject: LinearSetupSubject, numbers: readonly number[]): Promise<Ids> {
  const read = await readNodes(ctx, subject, numbers)
  if (!read.ok) return { ok: false, write: failedWrite(read, null) }
  const ids = new Map(read.value.map((node) => [node.number, { id: node.id, identifier: node.identifier }] as const))
  const missing = numbers.find((number) => !ids.has(number))
  return missing === undefined ? { ok: true, ids } : { ok: false, write: refused({ ok: false, kind: 'not-found', number: missing }) }
}

type TeamRead = { readonly ok: true; readonly nodes: readonly { readonly id: string }[]; readonly viewerId: string | null } | LinearFailure

async function teamWithViewer(ctx: LinearContext, variables: { readonly key: string }): Promise<TeamRead> {
  const read = await runLinear(ctx, TEAM_ID_AND_VIEWER, variables, teamIdAndViewerSchema)
  return read.ok ? { ok: true, nodes: read.value.teams.nodes, viewerId: read.value.viewer.id } : read
}

async function teamOnly(ctx: LinearContext, variables: { readonly key: string }): Promise<TeamRead> {
  const read = await runLinear(ctx, TEAM_ID, variables, teamIdSchema)
  return read.ok ? { ok: true, nodes: read.value.teams.nodes, viewerId: null } : read
}

export async function createTicket(ctx: LinearContext, subject: LinearSetupSubject, params: CreateTicketParams): Promise<VendorTicketWrite> {
  if (params.title.trim() === '') return refused({ ok: false, kind: 'invalid', message: 'a ticket needs a title' })
  const variables = { key: subject.ticketPrefix }
  const team = params.assignSelf === true ? await teamWithViewer(ctx, variables) : await teamOnly(ctx, variables)
  if (!team.ok) return failedWrite(team, null)
  const assignee = team.viewerId === null ? {} : { assigneeId: team.viewerId }
  const [only, ...rest] = team.nodes
  if (only === undefined || rest.length > 0) return { result: { ok: false, kind: 'failed', classification: 'unknown', message: `team ${subject.ticketPrefix} did not resolve to exactly one Linear team` }, call: null }
  const call = ['linear', 'issueCreate', subject.ticketPrefix]
  const sent = await runLinear(ctx, ISSUE_CREATE, { input: { teamId: only.id, title: params.title, description: params.body, ...assignee } }, issueCreateSchema)
  if (!sent.ok) {
    if (UNCERTAIN.includes(sent.kind)) return { result: { ok: false, kind: 'may-exist', message: `Linear's reply to the create was lost (${sent.kind}), so the ticket may exist` }, call }
    return failedWrite(sent, call)
  }
  const { success, issue } = sent.value.issueCreate
  if (!success) return { result: { ok: false, kind: 'failed', classification: 'unknown', message: 'Linear did not create the ticket' }, call }
  if (issue === null) return { result: { ok: false, kind: 'may-exist', message: 'Linear reported success but returned no issue, so the key could not be read' }, call }
  return { result: { ok: true, number: issue.number, url: issue.url }, call: ['linear', 'issueCreate', issue.identifier] }
}

async function sendUpdate(ctx: LinearContext, issue: { readonly id: string; readonly identifier: string }, number: number, input: Record<string, unknown>): Promise<VendorTicketWrite> {
  const call = ['linear', 'issueUpdate', issue.identifier]
  const sent = await runLinear(ctx, ISSUE_UPDATE, { id: issue.id, input }, issueUpdateSchema)
  if (!sent.ok) return failedWrite(sent, call)
  if (!sent.value.issueUpdate.success) return { result: { ok: false, kind: 'failed', classification: 'unknown', message: `Linear did not update ${issue.identifier}` }, call }
  return { result: { ok: true, number, url: null }, call }
}

export async function updateTicket(ctx: LinearContext, subject: LinearSetupSubject, params: UpdateTicketParams): Promise<VendorTicketWrite> {
  if (params.title === null && params.body === null) return refused({ ok: false, kind: 'invalid', message: 'an update needs a title or a body' })
  if (params.title !== null && params.title.trim() === '') return refused({ ok: false, kind: 'invalid', message: 'a ticket needs a title' })
  const read = await idsOf(ctx, subject, [params.number])
  const issue = read.ok ? read.ids.get(params.number) : undefined
  if (!read.ok) return read.write
  if (issue === undefined) return refused({ ok: false, kind: 'not-found', number: params.number })
  return sendUpdate(ctx, issue, params.number, { ...(params.title === null ? {} : { title: params.title }), ...(params.body === null ? {} : { description: params.body }) })
}

export async function linkParent(ctx: LinearContext, subject: LinearSetupSubject, params: LinkParentParams): Promise<VendorTicketWrite> {
  if (params.parent === params.child) return refused({ ok: false, kind: 'invalid', message: 'a ticket cannot be its own parent' })
  const read = await idsOf(ctx, subject, [params.parent, params.child])
  if (!read.ok) return read.write
  const parent = read.ids.get(params.parent)
  const child = read.ids.get(params.child)
  if (parent === undefined || child === undefined) return refused({ ok: false, kind: 'not-found', number: parent === undefined ? params.parent : params.child })
  return sendUpdate(ctx, child, params.child, { parentId: parent.id })
}

/** The blocking issue is `issueId` and the blocked one `relatedIssueId`, as `tracker.mjs` sends them. */
export async function addBlockedBy(ctx: LinearContext, subject: LinearSetupSubject, params: BlockedByParams): Promise<VendorTicketWrite> {
  if (params.blocked === params.by) return refused({ ok: false, kind: 'invalid', message: 'a ticket cannot block itself' })
  const read = await idsOf(ctx, subject, [params.blocked, params.by])
  if (!read.ok) return read.write
  const blocked = read.ids.get(params.blocked)
  const by = read.ids.get(params.by)
  if (blocked === undefined || by === undefined) return refused({ ok: false, kind: 'not-found', number: blocked === undefined ? params.blocked : params.by })
  const call = ['linear', 'issueRelationCreate', by.identifier, blocked.identifier]
  const sent = await runLinear(ctx, RELATION_CREATE, { input: { issueId: by.id, relatedIssueId: blocked.id, type: 'blocks' } }, relationCreateSchema)
  if (!sent.ok) return failedWrite(sent, call)
  if (!sent.value.issueRelationCreate.success) return { result: { ok: false, kind: 'failed', classification: 'unknown', message: 'Linear did not create the relation' }, call }
  return { result: { ok: true, number: params.blocked, url: null }, call }
}
