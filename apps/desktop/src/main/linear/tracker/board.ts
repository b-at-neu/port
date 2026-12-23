// The issue half of the board read, on Linear. Read in main, since the worker has no secret store and cannot call Linear.
import type { z } from 'zod'
import { runLinear, type LinearResult } from '@/main/linear/client'
import { isFinished, stateNamesOf, toPipelineItem, type MapContext } from '@/main/linear/tracker/map'
import { readFailureOf } from '@/main/linear/tracker/outcome'
import { BOARD_BY_NUMBER, BOARD_LABELS, BOARD_SWEEP, boardByNumberSchema, boardLabelsSchema, boardSweepSchema, type LinearBoardNode } from '@/main/linear/tracker/query'
import type { LinearReadContext } from '@/main/linear/tracker/reads'
import type { BoardHalfFailure, PipelineItem, TruncatedSet } from '@/types/github'
import type { LinearSetupSubject } from '@/types/linear'
import type { TrackedRef } from '@/types/pipeline-state'
import type { BoardIssuesFetch, BoardIssuesParams } from '@/types/tracker'
import type { DisplayVocabulary } from '@/utils/labels/display'
import type { RepoLabels } from '@/utils/labels/vocabulary'

const BATCH = 50
const MAX_PAGES = 10

/** No rate-limit budget is read from Linear; zeros give way to the pull-request half's real window. */
const NO_RATE_LIMIT = { cost: 0, remaining: 0, resetAt: '', limit: 0 }

interface NodeRead {
  readonly nodes: readonly LinearBoardNode[]
  readonly truncated: readonly TruncatedSet[]
}

/** Why a node's label set cannot be trusted. An unverified label set is never treated as complete. */
function labelTruncation(node: LinearBoardNode): string | null {
  return node.labels.pageInfo.hasNextPage ? `${node.identifier} has more labels than port reads` : null
}

async function readTracked(ctx: LinearReadContext, subject: LinearSetupSubject, tracked: readonly TrackedRef[]): Promise<({ readonly ok: true } & NodeRead) | BoardHalfFailure> {
  const nodes: LinearBoardNode[] = []
  for (let from = 0; from < tracked.length; from += BATCH) {
    const read = await runLinear(ctx, BOARD_BY_NUMBER, { key: subject.ticketPrefix, numbers: tracked.slice(from, from + BATCH).map((ref) => ref.number) }, boardByNumberSchema)
    if (!read.ok) return failureOf(read)
    if (read.value.issues.pageInfo.hasNextPage) return { ok: false, kind: 'unparseable', message: 'a Linear board read returned more issues than were asked for' }
    nodes.push(...read.value.issues.nodes)
  }
  return { ok: true, nodes, truncated: [] }
}

function failureOf(read: Parameters<typeof readFailureOf>[0]): BoardHalfFailure {
  const { kind, message } = readFailureOf(read, '')
  return { ok: false, kind, message }
}

/** The seed read: every open issue carrying a vocabulary label or sitting in a stage state. */
function sweepFilter(subject: LinearSetupSubject, vocabulary: DisplayVocabulary): Record<string, unknown> {
  const labelMatches = vocabulary.labels.map((label) => ({ labels: { some: { name: { eqIgnoreCase: label.name } } } }))
  const stateMatches = stateNamesOf(vocabulary).map((name) => ({ state: { name: { eqIgnoreCase: name } } }))
  return { team: { key: { eq: subject.ticketPrefix } }, state: { type: { nin: ['completed', 'canceled'] } }, or: [...labelMatches, ...stateMatches] }
}

async function sweep(ctx: LinearReadContext, subject: LinearSetupSubject, vocabulary: DisplayVocabulary): Promise<({ readonly ok: true } & NodeRead) | BoardHalfFailure> {
  if (vocabulary.labels.length === 0) return { ok: true, nodes: [], truncated: [] }
  const nodes = new Map<number, LinearBoardNode>()
  const filter = sweepFilter(subject, vocabulary)
  let after: string | null = null
  for (let page = 0; page < MAX_PAGES; page++) {
    const read: LinearResult<z.infer<typeof boardSweepSchema>> = await runLinear(ctx, BOARD_SWEEP, { filter, after }, boardSweepSchema)
    if (!read.ok) return failureOf(read)
    for (const node of read.value.issues.nodes) nodes.set(node.number, node)
    const { hasNextPage, endCursor }: { hasNextPage: boolean; endCursor: string | null } = read.value.issues.pageInfo
    if (!hasNextPage || endCursor === null) return { ok: true, nodes: [...nodes.values()], truncated: [] }
    after = endCursor
  }
  return { ok: true, nodes: [...nodes.values()], truncated: [{ alias: 'issues', surface: 'issue', received: nodes.size, totalCount: nodes.size + 1 }] }
}

/** A failed or truncated read is `unverified`, never a confidently short list; the board still renders. */
async function readRepoLabels(ctx: LinearReadContext, subject: LinearSetupSubject, vocabulary: DisplayVocabulary): Promise<RepoLabels> {
  if (vocabulary.labels.length === 0) return { ok: true, names: [] }
  const filter = { or: vocabulary.labels.map((label) => ({ name: { eqIgnoreCase: label.name } })) }
  const read = await runLinear(ctx, BOARD_LABELS, { key: subject.ticketPrefix, filter }, boardLabelsSchema)
  if (!read.ok) return { ok: false, reason: read.message }
  const states = read.value.teams.nodes.flatMap((team) => team.states)
  if (states.some((connection) => connection.pageInfo.hasNextPage) || read.value.issueLabels.pageInfo.hasNextPage) return { ok: false, reason: 'the Linear label or state list is longer than port reads' }
  return { ok: true, names: [...states.flatMap((connection) => connection.nodes.map((state) => state.name)), ...read.value.issueLabels.nodes.filter((label) => !label.isGroup).map((label) => label.name)] }
}

/** Never fails the board: an unreadable viewer only leaves the assignee untranslated. */
async function viewerLoginOf(ctx: LinearReadContext): Promise<string | null> {
  const viewer = await ctx.githubViewer()
  return viewer.ok ? viewer.login : null
}

export async function readBoardIssues(ctx: LinearReadContext, subject: LinearSetupSubject, params: BoardIssuesParams): Promise<BoardIssuesFetch> {
  const { vocabulary, tracked } = params
  const nodes = tracked === null ? await sweep(ctx, subject, vocabulary) : await readTracked(ctx, subject, tracked)
  if (!nodes.ok) return nodes
  const unverified = nodes.nodes.map(labelTruncation).find((reason) => reason !== null)
  if (unverified !== undefined && unverified !== null) return { ok: false, kind: 'no-data', message: unverified }

  const [viewer, repoLabels] = await Promise.all([viewerLoginOf(ctx), readRepoLabels(ctx, subject, vocabulary)])
  const mapContext: MapContext = { stateNames: stateNamesOf(vocabulary), viewerLogin: viewer }
  const repo = `${params.repo.owner}/${params.repo.name}`
  const items = (list: readonly LinearBoardNode[]): readonly PipelineItem[] => list.map((node) => toPipelineItem(node, mapContext, vocabulary, repo))

  if (tracked === null) {
    return { ok: true, swept: items(nodes.nodes).filter((item) => item.matchedKeys.length > 0), read: [], closed: [], unavailable: [], truncated: nodes.truncated, rateLimit: NO_RATE_LIMIT, repoLabels, viewer, writer: viewer }
  }
  const byNumber = new Map(nodes.nodes.map((node) => [node.number, node]))
  const open: LinearBoardNode[] = []
  const closed: number[] = []
  for (const ref of tracked) {
    const node = byNumber.get(ref.number)
    if (node === undefined || isFinished(node.state.type)) closed.push(ref.number)
    else open.push(node)
  }
  return { ok: true, swept: [], read: items(open), closed, unavailable: [], truncated: [], rateLimit: NO_RATE_LIMIT, repoLabels, viewer, writer: viewer }
}
