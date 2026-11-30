// Issue reads by number. Every call goes through `runLinear`, so redaction, classification and the setup-gate report are inherited.
import { runLinear, type LinearContext, type LinearResult } from '@/main/linear/client'
import { itemState, needsViewer, stateNamesOf, toClaimItem, toGateItem, toResolvedItem, truncation, type MapContext } from '@/main/linear/tracker/map'
import { readFailureOf } from '@/main/linear/tracker/outcome'
import { ISSUES_BY_NUMBER, issuesSchema, type LinearIssueNode } from '@/main/linear/tracker/query'
import type { Platform } from '@/main/platform'
import type { ClaimPreflightFetch, GatePreflightFetch, ItemsByNumberFetch, ItemStateName, ItemStatesRead } from '@/types/github'
import type { LinearSetupSubject } from '@/types/linear'
import type { ItemNumberParams, ItemRefsParams, ViewerLoginRead } from '@/types/tracker'
import { refKey } from '@/utils/pipeline/item-ref'

export type LinearReadContext = LinearContext & Pick<Platform, 'clock'> & { readonly githubViewer: () => Promise<ViewerLoginRead> }

const BATCH = 50

export async function readNodes(ctx: LinearContext, subject: LinearSetupSubject, numbers: readonly number[]): Promise<LinearResult<readonly LinearIssueNode[]>> {
  const nodes: LinearIssueNode[] = []
  for (let from = 0; from < numbers.length; from += BATCH) {
    const read = await runLinear(ctx, ISSUES_BY_NUMBER, { key: subject.ticketPrefix, numbers: numbers.slice(from, from + BATCH) }, issuesSchema)
    if (!read.ok) return read
    if (read.value.issues.pageInfo.hasNextPage) return { ok: false, kind: 'unparseable', message: 'a Linear issue read returned more issues than were asked for' }
    nodes.push(...read.value.issues.nodes)
  }
  return { ok: true, value: nodes }
}

/** The viewer is read only when an assignee needs translating, unless the caller always needs it. */
async function mapContextOf(ctx: LinearReadContext, subject: LinearSetupSubject, nodes: readonly LinearIssueNode[], always: boolean): Promise<{ readonly ok: true; readonly value: MapContext } | Extract<ViewerLoginRead, { readonly ok: false }>> {
  const stateNames = stateNamesOf(subject.displayVocabulary)
  if (!always && !needsViewer(nodes)) return { ok: true, value: { stateNames, viewerLogin: null } }
  const viewer = await ctx.githubViewer()
  return viewer.ok ? { ok: true, value: { stateNames, viewerLogin: viewer.login } } : viewer
}

export async function readItemsByNumber(ctx: LinearReadContext, subject: LinearSetupSubject, params: ItemRefsParams): Promise<ItemsByNumberFetch> {
  const fetchedAt = ctx.clock.now().toISOString()
  const read = await readNodes(ctx, subject, params.refs.map((ref) => ref.number))
  if (!read.ok) return readFailureOf(read, fetchedAt)
  const trusted = read.value.filter((node) => truncation(node) === null)
  const mapped = await mapContextOf(ctx, subject, trusted, false)
  if (!mapped.ok) return { ...mapped, fetchedAt }
  const resolved = trusted.map((node) => toResolvedItem(node, mapped.value))
  return { ok: true, resolved, unavailable: params.refs.filter((ref) => !resolved.some((item) => item.number === ref.number)), fetchedAt }
}

export async function readItemStates(ctx: LinearReadContext, subject: LinearSetupSubject, params: ItemRefsParams): Promise<ItemStatesRead> {
  const read = await readNodes(ctx, subject, params.refs.map((ref) => ref.number))
  if (!read.ok) {
    const { kind, message } = readFailureOf(read, '')
    return { ok: false, kind, message }
  }
  const states = new Map<string, ItemStateName | null>(params.refs.map((ref) => [refKey(ref), null]))
  for (const node of read.value) {
    if (truncation(node) === null) states.set(refKey({ kind: 'issue', number: node.number }), itemState(node))
  }
  return { ok: true, states }
}

async function readOne<T>(ctx: LinearReadContext, subject: LinearSetupSubject, params: ItemNumberParams, build: (node: LinearIssueNode, mapContext: MapContext) => T): Promise<{ readonly ok: true; readonly item: T | null; readonly viewer: string; readonly fetchedAt: string } | ReturnType<typeof readFailureOf>> {
  const fetchedAt = ctx.clock.now().toISOString()
  const read = await readNodes(ctx, subject, [params.number])
  if (!read.ok) return readFailureOf(read, fetchedAt)
  const node = read.value.find((candidate) => candidate.number === params.number && truncation(candidate) === null)
  const mapped = await mapContextOf(ctx, subject, node === undefined ? [] : [node], true)
  if (!mapped.ok) return { ...mapped, fetchedAt }
  return { ok: true, item: node === undefined ? null : build(node, mapped.value), viewer: mapped.value.viewerLogin ?? '', fetchedAt }
}

export function readClaimPreflight(ctx: LinearReadContext, subject: LinearSetupSubject, params: ItemNumberParams): Promise<ClaimPreflightFetch> {
  return readOne(ctx, subject, params, toClaimItem)
}

export function readGatePreflight(ctx: LinearReadContext, subject: LinearSetupSubject, params: ItemNumberParams): Promise<GatePreflightFetch> {
  return readOne(ctx, subject, params, toGateItem)
}
