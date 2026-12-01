// Nodes → PipelineItem. matchedKeys is bucketed here, client-side, against the resolved vocabulary.
import type { DisplayVocabulary } from '@/utils/labels/display'
import { integrationChecksOf } from '@/utils/pipeline/checks'
import type { CheckContext, ClosingPullRequest, IntegrationChecks, IssueCommentNode, ItemDetail, LabelEventNode, Mergeable, ParentLink, PipelineItem, PipelineItemKind, PullRequestCommentNode, ReviewNode, StackBase } from '@/types/github'
import type { BacklogLabel } from '@/types/backlog'
import { isHexColor } from '@/utils/hex-color'
import { matchedKeysOf } from '@/utils/labels/vocabulary'
import { toBlockerRead } from '@/main/github/blockers'

interface ConnectionLike {
  readonly totalCount?: unknown
  readonly nodes?: unknown
}

function asConnection(value: unknown): ConnectionLike | undefined {
  return typeof value === 'object' && value !== null ? value : undefined
}

interface RawNode {
  readonly number?: unknown
  readonly title?: unknown
  readonly url?: unknown
  readonly body?: unknown
  readonly state?: unknown
  readonly mergedAt?: unknown
  readonly updatedAt?: unknown
  readonly assignees?: unknown
  readonly labels?: unknown
  readonly headRefOid?: unknown
  readonly baseRefName?: unknown
  readonly headRefName?: unknown
  readonly baseRef?: unknown
  readonly mergeable?: unknown
  readonly reviews?: unknown
  readonly comments?: unknown
  readonly commits?: unknown
  readonly timelineItems?: unknown
  readonly blockedBy?: unknown
  readonly parent?: unknown
  readonly closedByPullRequestsReferences?: unknown
}

function isRawNode(value: unknown): value is RawNode {
  return typeof value === 'object' && value !== null
}

function stringField(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function numberField(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined
}

/** A `parent` selection: `null` is no parent, an object with a numeric `number` is the epic, and a missing key, an errored field or a malformed node is unread. */
export function parentLinkOf(node: RawNode, errored: boolean): ParentLink {
  if (errored || !('parent' in node)) return { ok: false }
  const { parent } = node
  if (parent === null) return { ok: true, number: null }
  if (typeof parent !== 'object') return { ok: false }
  const number = numberField('number' in parent ? parent.number : undefined)
  return number === undefined ? { ok: false } : { ok: true, number }
}

/** Reads `{ nodes: [{ <field>: string }] }`, filtering out non-strings — an unassigned item
 *  legitimately has an empty `assignees.nodes` and must map to `[]`, not be dropped. */
export function fieldListOf(value: unknown, field: 'login' | 'name'): readonly string[] {
  const connection = asConnection(value)
  const nodes = connection?.nodes
  if (!Array.isArray(nodes)) return []
  const out: string[] = []
  for (const node of nodes) {
    if (typeof node !== 'object' || node === null) continue
    const raw = (node as Record<string, unknown>)[field]
    if (typeof raw === 'string') out.push(raw)
  }
  return out
}

export function labelsOf(value: unknown): readonly BacklogLabel[] {
  const nodes = (value as { nodes?: unknown } | null | undefined)?.nodes
  if (!Array.isArray(nodes)) return []
  const out: BacklogLabel[] = []
  for (const node of nodes) {
    if (typeof node !== 'object' || node === null) continue
    const { name, color } = node as Record<string, unknown>
    if (typeof name !== 'string') continue
    out.push({ name, color: typeof color === 'string' && isHexColor(color) ? color.toLowerCase() : null })
  }
  return out
}

/** Maps GitHub's own mergeability enum to `Mergeable` verbatim — anything else reads as `null`. */
function mergeableOf(value: unknown): Mergeable {
  if (value === 'MERGEABLE' || value === 'CONFLICTING' || value === 'UNKNOWN') return value
  return null
}

/** The `baseRef` alias's head oid and compare status. `null` when the base is deleted, the path errored or was never selected, or the status is unknown. */
function stackBaseOf(node: RawNode, errored: boolean): StackBase | null {
  if (errored || typeof node.baseRef !== 'object' || node.baseRef === null) return null
  const { target, compare } = node.baseRef as Record<string, unknown>
  const oid = typeof target === 'object' && target !== null ? (target as Record<string, unknown>).oid : undefined
  const status = typeof compare === 'object' && compare !== null ? (compare as Record<string, unknown>).status : undefined
  if (typeof oid !== 'string') return null
  return status === 'AHEAD' || status === 'IDENTICAL' || status === 'BEHIND' || status === 'DIVERGED' ? { oid, status } : null
}

/** `commit.oid` is flattened to `commitOid` here so nothing downstream reaches into a nested
 *  GraphQL shape. */
function reviewNodesOf(value: unknown): readonly ReviewNode[] {
  const connection = asConnection(value)
  const nodes = connection?.nodes
  if (!Array.isArray(nodes)) return []
  const out: ReviewNode[] = []
  for (const node of nodes) {
    if (typeof node !== 'object' || node === null) continue
    const raw = node as Record<string, unknown>
    if (typeof raw.body !== 'string' || typeof raw.submittedAt !== 'string') continue
    const commit = typeof raw.commit === 'object' && raw.commit !== null ? (raw.commit as Record<string, unknown>) : undefined
    const commitOid = typeof commit?.oid === 'string' ? commit.oid : null
    out.push({ body: raw.body, submittedAt: raw.submittedAt, commitOid })
  }
  return out
}

/** Reads the `CheckRollupFields` selection. `undefined` — commits was never selected on this
 *  alias — reads as `null`; selected but empty reads as `[]`, never conflated with "not selected". */
function checkRollupOf(node: RawNode): readonly CheckContext[] | null {
  if (!('commits' in node)) return null
  const commits = asConnection(node.commits)
  const commitNodes: readonly unknown[] = Array.isArray(commits?.nodes) ? commits.nodes : []
  const firstCommit = commitNodes[0]
  const commit = typeof firstCommit === 'object' && firstCommit !== null ? (firstCommit as Record<string, unknown>).commit : undefined
  const rollup = typeof commit === 'object' && commit !== null ? (commit as Record<string, unknown>).statusCheckRollup : undefined
  return contextsOf(rollup)
}

/** One `statusCheckRollup`'s flattened contexts; `[]` when it carries none. */
function contextsOf(rollup: unknown): readonly CheckContext[] {
  const rollupObj = typeof rollup === 'object' && rollup !== null ? (rollup as Record<string, unknown>) : undefined
  const contexts = asConnection(rollupObj?.contexts)
  const contextNodes = contexts?.nodes
  if (!Array.isArray(contextNodes)) return []
  const out: CheckContext[] = []
  for (const raw of contextNodes) {
    if (typeof raw !== 'object' || raw === null) continue
    const c = raw as Record<string, unknown>
    const typename = c.__typename === 'CheckRun' || c.__typename === 'StatusContext' ? c.__typename : null
    out.push({
      __typename: typename,
      name: typeof c.name === 'string' ? c.name : typeof c.context === 'string' ? c.context : null,
      conclusion: typeof c.conclusion === 'string' ? c.conclusion : null,
      status: typeof c.status === 'string' ? c.status : null,
      state: typeof c.state === 'string' ? c.state : null,
      startedAt: typeof c.startedAt === 'string' ? c.startedAt : null,
      completedAt: typeof c.completedAt === 'string' ? c.completedAt : null,
      createdAt: typeof c.createdAt === 'string' ? c.createdAt : null,
      url: typeof c.detailsUrl === 'string' ? c.detailsUrl : typeof c.targetUrl === 'string' ? c.targetUrl : null,
    })
  }
  return out
}

/** The `integrationHistory` ref alias, reduced to each check's latest concluded status newest commit first. `null` when the ref is absent or has no history, so an unreadable read is never an empty one. */
export function toIntegrationChecks(ref: unknown): IntegrationChecks | null {
  const target = typeof ref === 'object' && ref !== null ? (ref as Record<string, unknown>).target : undefined
  const history = typeof target === 'object' && target !== null ? asConnection((target as Record<string, unknown>).history) : undefined
  if (!Array.isArray(history?.nodes)) return null
  const commits = (history.nodes as readonly unknown[]).map((node) => {
    const rollup = typeof node === 'object' && node !== null ? (node as Record<string, unknown>).statusCheckRollup : undefined
    return { statusCheckRollup: { contexts: { nodes: contextsOf(rollup) } } }
  })
  const statuses = integrationChecksOf(commits)
  return statuses === undefined ? null : Object.fromEntries(statuses)
}

/** The `## Gate cleared` carve-out's own evidence, the same shape `reviewNodesOf` establishes. */
function commentNodesOf(value: unknown): readonly PullRequestCommentNode[] {
  const connection = asConnection(value)
  const nodes = connection?.nodes
  if (!Array.isArray(nodes)) return []
  const out: PullRequestCommentNode[] = []
  for (const node of nodes) {
    if (typeof node !== 'object' || node === null) continue
    const raw = node as Record<string, unknown>
    if (typeof raw.body !== 'string' || typeof raw.createdAt !== 'string') continue
    out.push({ body: raw.body, createdAt: raw.createdAt })
  }
  return out
}

/** A node missing `body`, `createdAt` or `url` is dropped, never defaulted. */
function issueCommentsOf(value: unknown): readonly IssueCommentNode[] {
  const nodes = asConnection(value)?.nodes
  if (!Array.isArray(nodes)) return []
  const out: IssueCommentNode[] = []
  for (const node of nodes) {
    if (typeof node !== 'object' || node === null) continue
    const raw = node as Record<string, unknown>
    if (typeof raw.body !== 'string' || typeof raw.createdAt !== 'string' || typeof raw.url !== 'string') continue
    out.push({ body: raw.body, createdAt: raw.createdAt, url: raw.url })
  }
  return out
}

/** `null` when the field errored or was never selected — an unreadable list is never an empty one; a node with a bad number or state is dropped. */
function closingPullRequestsOf(value: unknown, errored: boolean): readonly ClosingPullRequest[] | null {
  const nodes = asConnection(value)?.nodes
  if (errored || !Array.isArray(nodes)) return null
  const out: ClosingPullRequest[] = []
  for (const node of nodes) {
    if (typeof node !== 'object' || node === null) continue
    const raw = node as Record<string, unknown>
    if (typeof raw.number !== 'number' || (raw.state !== 'OPEN' && raw.state !== 'CLOSED' && raw.state !== 'MERGED')) continue
    out.push({ number: raw.number, state: raw.state, headRefName: typeof raw.headRefName === 'string' ? raw.headRefName : null })
  }
  return out
}

/** `LabeledEvent` nodes, raw label name unresolved — a node missing `createdAt`/`label.name` is
 *  dropped; a ghost/deleted `actor` reads as `null`, never dropped. Absent `timelineItems` → `[]`. */
function labelEventsOf(value: unknown): readonly LabelEventNode[] {
  const connection = asConnection(value)
  const nodes = connection?.nodes
  if (!Array.isArray(nodes)) return []
  const out: LabelEventNode[] = []
  for (const node of nodes) {
    if (typeof node !== 'object' || node === null) continue
    const raw = node as Record<string, unknown>
    if (typeof raw.createdAt !== 'string') continue
    const label = typeof raw.label === 'object' && raw.label !== null ? (raw.label as Record<string, unknown>) : undefined
    const labelName = typeof label?.name === 'string' ? label.name : undefined
    if (labelName === undefined) continue
    const actor = typeof raw.actor === 'object' && raw.actor !== null ? (raw.actor as Record<string, unknown>) : undefined
    const login = typeof actor?.login === 'string' ? actor.login : null
    out.push({ label: labelName, actor: login, at: raw.createdAt })
  }
  return out
}

/** `tracked` keeps the item whatever labels it still has; the sweep drops one that matches no vocabulary label. */
function nodeToItem(node: RawNode, kind: PipelineItemKind, repo: string, vocabulary: DisplayVocabulary, tracked: boolean): PipelineItem | undefined {
  const number = numberField(node.number)
  if (number === undefined) return undefined
  const labels = fieldListOf(node.labels, 'name')
  const matchedKeys = matchedKeysOf(labels, vocabulary)
  if (!tracked && matchedKeys.length === 0) return undefined
  const isPullRequest = kind === 'pull-request'
  return {
    repo,
    kind,
    number,
    title: stringField(node.title),
    url: stringField(node.url),
    body: stringField(node.body),
    state: stringField(node.state),
    mergedAt: typeof node.mergedAt === 'string' ? node.mergedAt : null,
    updatedAt: typeof node.updatedAt === 'string' ? node.updatedAt : null,
    assignees: fieldListOf(node.assignees, 'login'),
    labels,
    matchedKeys,
    labelEvents: [],
    headRefOid: isPullRequest && typeof node.headRefOid === 'string' ? node.headRefOid : null,
    baseRefName: isPullRequest && typeof node.baseRefName === 'string' ? node.baseRefName : null,
    headRefName: isPullRequest && typeof node.headRefName === 'string' ? node.headRefName : null,
    stackBase: null,
    mergeable: isPullRequest ? mergeableOf(node.mergeable) : null,
    reviews: isPullRequest ? [] : null,
    comments: isPullRequest ? [] : null,
    checkRollup: null,
    blockers: null,
    parent: null,
    blockerComments: null,
    closingPullRequests: null,
  }
}

/** Sweep nodes of one surface → light items; an item seen on two pages is kept once, and a node
 *  matching no vocabulary label is dropped. */
export function mapPipelineItems(nodes: readonly unknown[], kind: PipelineItemKind, vocabulary: DisplayVocabulary, repo: string): readonly PipelineItem[] {
  const byNumber = new Map<number, PipelineItem>()
  for (const raw of nodes) {
    if (!isRawNode(raw)) continue
    const item = nodeToItem(raw, kind, repo, vocabulary, false)
    if (item) byNumber.set(item.number, item)
  }
  return [...byNumber.values()]
}

/** One node read by number for a tracked item: it is kept whatever labels it still has. */
export function mapTrackedItem(node: unknown, kind: PipelineItemKind, vocabulary: DisplayVocabulary, repo: string): PipelineItem | undefined {
  return isRawNode(node) ? nodeToItem(node, kind, repo, vocabulary, true) : undefined
}

/** Overlays the detail read onto the swept items. An item with no detail keeps its placeholders —
 *  `readBoard` fails the whole read before that can reach a caller. */
export function applyItemDetails(items: readonly PipelineItem[], details: readonly ItemDetail[]): readonly PipelineItem[] {
  const byKey = new Map(details.map((detail) => [`${detail.kind}:${detail.number}`, detail]))
  return items.map((item) => {
    const detail = byKey.get(`${item.kind}:${item.number}`)
    const node = detail?.node
    if (detail === undefined || !isRawNode(node)) return item
    const isPullRequest = item.kind === 'pull-request'
    const commentsRead = !isPullRequest && 'comments' in node && !detail.erroredFields.includes('comments')
    return {
      ...item,
      stackBase: isPullRequest ? stackBaseOf(node, detail.erroredFields.includes('baseRef')) : null,
      labelEvents: labelEventsOf(node.timelineItems),
      reviews: isPullRequest ? reviewNodesOf(node.reviews) : null,
      comments: isPullRequest ? commentNodesOf(node.comments) : null,
      checkRollup: isPullRequest ? checkRollupOf(node) : null,
      blockers: isPullRequest ? null : toBlockerRead(node.blockedBy, detail.erroredFields.includes('blockedBy')),
      parent: isPullRequest ? null : parentLinkOf(node, detail.erroredFields.includes('parent')),
      blockerComments: commentsRead ? issueCommentsOf(node.comments) : null,
      closingPullRequests: isPullRequest ? null : closingPullRequestsOf(node.closedByPullRequestsReferences, detail.erroredFields.includes('closedByPullRequestsReferences')),
    }
  })
}
