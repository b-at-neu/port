// Pure: a Linear issue as the shapes the pipeline already reads, so no decision learns about Linear.
import type { LinearIssueNode } from '@/main/linear/tracker/query'
import type { BlockerRead, ClaimPreflightItem, GatePreflightItem, ItemStateName, ResolvedItem } from '@/types/github'
import { STATE_MAP_KEYS, type DisplayVocabulary } from '@/utils/labels/display'

export function isFinished(stateType: string): boolean {
  return stateType === 'completed' || stateType === 'canceled'
}

export function itemState(node: LinearIssueNode): ItemStateName {
  return isFinished(node.state.type) ? 'CLOSED' : 'OPEN'
}

/** The configured stage-state names, lowercased for case-insensitive matching. */
export function stateNamesOf(vocabulary: DisplayVocabulary): readonly string[] {
  return vocabulary.labels.filter((label) => STATE_MAP_KEYS.includes(label.key)).map((label) => label.name.toLowerCase())
}

/** Why the issue cannot be trusted, or `null`. A truncated list is unverified, never empty. */
export function truncation(node: LinearIssueNode): string | null {
  if (node.labels.pageInfo.hasNextPage) return `${node.identifier} has more labels than port reads`
  if (node.inverseRelations.pageInfo.hasNextPage) return `${node.identifier} has more relations than port reads`
  return null
}

/** The Linear labels, plus the workflow state's name when it is one of the configured stage states. */
export function labelsOf(node: LinearIssueNode, stateNames: readonly string[]): readonly string[] {
  const names = node.labels.nodes.map((label) => label.name)
  return stateNames.includes(node.state.name.toLowerCase()) ? [...names, node.state.name] : names
}

/** Identity stays the GitHub login: the viewer is reported as that login, anyone else as `linear:<displayName>`. */
export function assigneesOf(node: LinearIssueNode, viewerLogin: string | null): readonly string[] {
  if (node.assignee === null) return []
  return node.assignee.isMe && viewerLogin !== null ? [viewerLogin] : [`linear:${node.assignee.displayName}`]
}

export function needsViewer(nodes: readonly LinearIssueNode[]): boolean {
  return nodes.some((node) => node.assignee?.isMe === true)
}

export function blockersOf(node: LinearIssueNode): BlockerRead {
  const blockers = node.inverseRelations.nodes.filter((relation) => relation.type === 'blocks')
  const open = blockers.map((relation) => ({
    number: relation.issue.number,
    title: relation.issue.title,
    url: relation.issue.url,
    state: isFinished(relation.issue.state.type) ? 'CLOSED' : 'OPEN',
  }))
  return { ok: true, open, shown: open.length, total: open.length }
}

export interface MapContext {
  readonly stateNames: readonly string[]
  readonly viewerLogin: string | null
}

export function toResolvedItem(node: LinearIssueNode, ctx: MapContext): ResolvedItem {
  return {
    number: node.number,
    kind: 'issue',
    state: itemState(node),
    mergedAt: null,
    closedAt: node.completedAt ?? node.canceledAt,
    title: node.title,
    url: node.url,
    labels: labelsOf(node, ctx.stateNames),
    assignees: assigneesOf(node, ctx.viewerLogin),
    headRefName: null,
    author: null,
  }
}

export function toClaimItem(node: LinearIssueNode, ctx: MapContext): ClaimPreflightItem {
  return {
    kind: 'issue',
    number: node.number,
    title: node.title,
    url: node.url,
    state: itemState(node),
    labels: labelsOf(node, ctx.stateNames),
    assignees: assigneesOf(node, ctx.viewerLogin),
    blockers: blockersOf(node),
  }
}

export function toGateItem(node: LinearIssueNode, ctx: MapContext): GatePreflightItem {
  return { kind: 'issue', number: node.number, title: node.title, url: node.url, state: itemState(node), body: node.description ?? '', assignees: assigneesOf(node, ctx.viewerLogin) }
}
