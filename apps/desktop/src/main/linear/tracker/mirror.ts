// The display mirror on Linear: the stage as a workflow state, `port` and `needs you` as labels, the viewer as assignee.
import { runLinear } from '@/main/linear/client'
import { labelId, stateFor, terminalState, type Catalogue, type CatalogueCache } from '@/main/linear/tracker/catalogue'
import { stateNamesOf } from '@/main/linear/tracker/map'
import { writeFailureOf } from '@/main/linear/tracker/outcome'
import { ISSUE_UPDATE, issueUpdateSchema, type LinearIssueNode } from '@/main/linear/tracker/query'
import { readNodes, type LinearReadContext } from '@/main/linear/tracker/reads'
import type { LinearSetupSubject } from '@/types/linear'
import type { MirrorIssueParams } from '@/types/tracker'
import type { WriteOutcome } from '@/types/writes'
import { LABEL_MAP_KEYS, type DisplayVocabulary } from '@/utils/labels/display'

export interface MirrorPlan {
  readonly stateId?: string
  readonly addedLabelIds: readonly string[]
  readonly removedLabelIds: readonly string[]
  /** `null` clears the assignee. */
  readonly assigneeId?: string | null
}

export type MirrorPlanResult = { readonly kind: 'plan'; readonly plan: MirrorPlan } | { readonly kind: 'no-op' } | { readonly kind: 'unresolvable'; readonly keys: readonly string[] }

type MirrorWant = Pick<MirrorIssueParams, 'addNames' | 'removeNames' | 'addAssignees' | 'removeAssignees' | 'done'>

const lower = (names: readonly string[]): string[] => names.map((name) => name.toLowerCase())

function markerNamesOf(vocabulary: DisplayVocabulary): readonly string[] {
  return vocabulary.labels.filter((label) => LABEL_MAP_KEYS.includes(label.key)).map((label) => label.name.toLowerCase())
}

/** Pure: the one update that makes `node` show what `want` asks, or why it cannot. A held ticket names no state, so its state is left alone. */
export function planMirror(node: LinearIssueNode, want: MirrorWant, catalogue: Catalogue, vocabulary: DisplayVocabulary, viewerLogin: string | null): MirrorPlanResult {
  const missing: string[] = []
  let stateId: string | undefined

  if (want.done) {
    const terminal = terminalState(catalogue)
    if (terminal === undefined) missing.push('completed state')
    else if (node.state.type !== 'completed') stateId = terminal.id
  } else {
    const stateNames = stateNamesOf(vocabulary)
    const named = want.addNames.find((name) => stateNames.includes(name.toLowerCase()))
    const target = named === undefined ? undefined : stateFor(catalogue, named)
    if (named !== undefined && target === undefined) missing.push(named)
    else if (target !== undefined && target.id !== node.state.id) stateId = target.id
  }

  const markers = markerNamesOf(vocabulary)
  const present = new Set(node.labels.nodes.map((label) => label.id))
  const addedLabelIds: string[] = []
  for (const name of want.addNames.filter((candidate) => markers.includes(candidate.toLowerCase()))) {
    const id = labelId(catalogue, name)
    if (id === undefined) missing.push(name)
    else if (!present.has(id)) addedLabelIds.push(id)
  }
  const removedLabelIds = lower(want.removeNames)
    .filter((name) => markers.includes(name))
    .flatMap((name) => labelId(catalogue, name) ?? [])
    .filter((id) => present.has(id) && !addedLabelIds.includes(id))

  const mine = viewerLogin === null ? [] : [viewerLogin]
  const isMine = node.assignee?.isMe === true
  let assigneeId: string | null | undefined
  if (want.addAssignees.some((login) => mine.includes(login)) && !isMine) assigneeId = catalogue.viewerId
  else if (want.removeAssignees.some((login) => mine.includes(login)) && isMine) assigneeId = null

  if (missing.length > 0) return { kind: 'unresolvable', keys: missing }
  if (stateId === undefined && addedLabelIds.length === 0 && removedLabelIds.length === 0 && assigneeId === undefined) return { kind: 'no-op' }
  return { kind: 'plan', plan: { ...(stateId === undefined ? {} : { stateId }), addedLabelIds, removedLabelIds, ...(assigneeId === undefined ? {} : { assigneeId }) } }
}

function inputOf(plan: MirrorPlan): Record<string, unknown> {
  return {
    ...(plan.stateId === undefined ? {} : { stateId: plan.stateId }),
    ...(plan.addedLabelIds.length === 0 ? {} : { addedLabelIds: plan.addedLabelIds }),
    ...(plan.removedLabelIds.length === 0 ? {} : { removedLabelIds: plan.removedLabelIds }),
    ...(plan.assigneeId === undefined ? {} : { assigneeId: plan.assigneeId }),
  }
}

/** Reads the issue, diffs it against what the ticket shows and sends one `issueUpdate`, then checks the reply. */
export async function applyMirror(ctx: LinearReadContext, subject: LinearSetupSubject, catalogues: CatalogueCache, params: MirrorIssueParams): Promise<WriteOutcome> {
  const read = await readNodes(ctx, subject, [params.number])
  if (!read.ok) return writeFailureOf(read)
  const node = read.value.find((candidate) => candidate.number === params.number)
  if (node === undefined) return { kind: 'item-unavailable' }
  if (node.labels.pageInfo.hasNextPage) return { kind: 'verify-failed', message: `${node.identifier} has more labels than port reads` }

  const catalogue = await catalogues.get(subject)
  if (!catalogue.ok) return writeFailureOf(catalogue)

  let viewerLogin: string | null = null
  if (params.addAssignees.length > 0 || params.removeAssignees.length > 0) {
    const viewer = await ctx.githubViewer()
    if (!viewer.ok) return { kind: 'verify-failed', message: viewer.message }
    viewerLogin = viewer.login
  }

  const planned = planMirror(node, params, catalogue.value, subject.displayVocabulary, viewerLogin)
  if (planned.kind === 'no-op') return planned
  if (planned.kind === 'unresolvable') {
    catalogues.drop(subject)
    return { kind: 'unresolvable-label', keys: planned.keys }
  }

  const { plan } = planned
  const sent = await runLinear(ctx, ISSUE_UPDATE, { id: node.id, input: inputOf(plan) }, issueUpdateSchema)
  if (!sent.ok) return writeFailureOf(sent)
  const issue = sent.value.issueUpdate.issue
  if (!sent.value.issueUpdate.success || issue === null) return { kind: 'verify-failed', message: `Linear did not apply the update to ${node.identifier}` }

  const labelIds = new Set(issue.labels.nodes.map((label) => label.id))
  const landed =
    !issue.labels.pageInfo.hasNextPage &&
    (plan.stateId === undefined || issue.state.id === plan.stateId) &&
    plan.addedLabelIds.every((id) => labelIds.has(id)) &&
    plan.removedLabelIds.every((id) => !labelIds.has(id)) &&
    (plan.assigneeId === undefined || (issue.assignee?.id ?? null) === plan.assigneeId)
  return landed ? { kind: 'applied', argv: ['linear', 'issueUpdate', node.identifier] } : { kind: 'verify-failed', message: `Linear's reply for ${node.identifier} does not show the update` }
}
