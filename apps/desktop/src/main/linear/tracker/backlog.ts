// The Backlog on Linear: every open issue the store does not track, with each epic's sub-issues read in batches.
import { runLinear } from '@/main/linear/client'
import { assigneesOf, backlogLabelOf, blockingOf, childBlockersOf, isFinished, openBlockersOf } from '@/main/linear/tracker/map'
import { readFailureOf } from '@/main/linear/tracker/outcome'
import { BACKLOG, CHILDREN, backlogSchema, childrenSchema, type LinearBacklogNode } from '@/main/linear/tracker/query'
import type { LinearReadContext } from '@/main/linear/tracker/reads'
import type { BacklogChild, BacklogItem, BacklogResponse, ChildrenRead, ParentRead } from '@/types/backlog'
import type { LinearSetupSubject } from '@/types/linear'
import type { BacklogListParams } from '@/types/tracker'

const EPIC_BATCH = 25
/** `children(first: 50)`: past it the count is only known to be larger. */
const CHILDREN_PAGE = 50

const EMPTY_CHILDREN: ChildrenRead = { ok: true, children: [], shown: 0, total: 0 }

const stateOf = (stateType: string): 'OPEN' | 'CLOSED' => (isFinished(stateType) ? 'CLOSED' : 'OPEN')

function subIssueCountOf(node: LinearBacklogNode): number {
  return node.children.pageInfo.hasNextPage ? CHILDREN_PAGE + 1 : node.children.nodes.length
}

function parentOf(node: LinearBacklogNode): ParentRead {
  return { ok: true, parent: node.parent === null ? null : { number: node.parent.number, title: node.parent.title, state: stateOf(node.parent.state.type) } }
}

function failedAll(ids: readonly string[], reason: string): ReadonlyMap<string, ChildrenRead> {
  return new Map(ids.map((id) => [id, { ok: false, reason } satisfies ChildrenRead]))
}

/** One batch of epics, keyed by the epic's id. A failed or truncated batch fails only its own epics. */
async function readChildrenBatch(ctx: LinearReadContext, ids: readonly string[], claimed: ReadonlySet<number>): Promise<ReadonlyMap<string, ChildrenRead>> {
  const read = await runLinear(ctx, CHILDREN, { ids }, childrenSchema)
  if (!read.ok) return failedAll(ids, `Couldn't read this epic's sub-issues: ${read.message}`)
  if (read.value.issues.pageInfo.hasNextPage) return failedAll(ids, "Couldn't read this epic's sub-issues: Linear has more sub-issues than port reads")
  const byParent = new Map<string, BacklogChild[]>()
  for (const node of read.value.issues.nodes) {
    if (node.parent === null) continue
    const child: BacklogChild = { number: node.number, title: node.title, state: stateOf(node.state.type), claimed: claimed.has(node.number), blockers: childBlockersOf(node) }
    byParent.set(node.parent.id, [...(byParent.get(node.parent.id) ?? []), child])
  }
  return new Map(ids.map((id) => [id, { ok: true, children: byParent.get(id) ?? [], shown: byParent.get(id)?.length ?? 0, total: byParent.get(id)?.length ?? 0 } satisfies ChildrenRead]))
}

async function readChildren(ctx: LinearReadContext, ids: readonly string[], claimed: ReadonlySet<number>): Promise<ReadonlyMap<string, ChildrenRead>> {
  const batches: (readonly string[])[] = []
  for (let from = 0; from < ids.length; from += EPIC_BATCH) batches.push(ids.slice(from, from + EPIC_BATCH))
  const reads = await Promise.all(batches.map((batch) => readChildrenBatch(ctx, batch, claimed)))
  return new Map(reads.flatMap((read) => [...read]))
}

/** `scanned`/`total` diverging means the page was truncated. A viewer that cannot be read only leaves `viewer` null. */
export async function listBacklog(ctx: LinearReadContext, subject: LinearSetupSubject, params: BacklogListParams): Promise<BacklogResponse> {
  const fetchedAt = ctx.clock.now().toISOString()
  const [read, viewerRead] = await Promise.all([runLinear(ctx, BACKLOG, { key: subject.ticketPrefix }, backlogSchema), ctx.githubViewer()])
  if (!read.ok) return readFailureOf(read, fetchedAt)
  const viewer = viewerRead.ok ? viewerRead.login : null

  const { nodes, pageInfo } = read.value.issues
  const kept = nodes.filter((node) => !params.tracked.has(node.number))
  const children = await readChildren(
    ctx,
    kept.filter((node) => subIssueCountOf(node) > 0).map((node) => node.id),
    params.tracked,
  )

  const items = kept.map(
    (node): BacklogItem => ({
      number: node.number,
      title: node.title,
      url: node.url,
      createdAt: node.createdAt,
      assignees: assigneesOf(node, viewer),
      labels: node.labels.nodes.map(backlogLabelOf),
      subIssueCount: subIssueCountOf(node),
      blockers: openBlockersOf(node),
      blocking: blockingOf(node),
      parent: parentOf(node),
      children: children.get(node.id) ?? EMPTY_CHILDREN,
      stackOn: null,
    }),
  )
  return { ok: true, items, scanned: nodes.length, total: pageInfo.hasNextPage ? nodes.length + 1 : nodes.length, viewer, fetchedAt }
}
