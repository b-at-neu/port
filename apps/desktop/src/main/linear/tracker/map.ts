// Pure: a Linear issue as the shapes the pipeline already reads, so no decision learns about Linear.
import type { LinearBoardNode, LinearIssueNode, LinearPerson } from '@/main/linear/tracker/query'
import type { BacklogLabel, BacklogLinkList, ChildBlockerRead } from '@/types/backlog'
import type { BlockerRead, ClaimBlocker, ClaimPreflightItem, GatePreflightItem, ItemStateName, PipelineItem, ResolvedItem } from '@/types/github'
import { isHexColor } from '@/utils/hex-color'
import { STATE_MAP_KEYS, type DisplayVocabulary } from '@/utils/labels/display'
import { matchedKeysOf } from '@/utils/labels/vocabulary'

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
export function labelsOf(node: { readonly labels: { readonly nodes: readonly { readonly name: string }[] }; readonly state: { readonly name: string } }, stateNames: readonly string[]): readonly string[] {
  const names = node.labels.nodes.map((label) => label.name)
  return stateNames.includes(node.state.name.toLowerCase()) ? [...names, node.state.name] : names
}

/** Identity stays the GitHub login: the viewer is reported as that login, anyone else as `linear:<displayName>`. */
export function assigneesOf(node: { readonly assignee: LinearPerson | null }, viewerLogin: string | null): readonly string[] {
  const login = personOf(node.assignee, viewerLogin)
  return login === null ? [] : [login]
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

interface LinkedIssue {
  readonly number: number
  readonly title: string
  readonly url: string
  readonly state: { readonly type: string }
}

interface Relations<K extends string> {
  readonly nodes: readonly ({ readonly type: string } & { readonly [P in K]: LinkedIssue })[]
  readonly pageInfo: { readonly hasNextPage: boolean }
}

export function claimBlockerOf(issue: LinkedIssue): ClaimBlocker {
  return { number: issue.number, title: issue.title, url: issue.url, state: isFinished(issue.state.type) ? 'CLOSED' : 'OPEN' }
}

/** Every `blocks` link of a relation list, or why the list cannot be trusted. A truncated list is unverified, never short. */
function blockLinks<K extends string>(relations: Relations<K>, key: K, noun: string): { readonly ok: true; readonly links: readonly ClaimBlocker[] } | { readonly ok: false; readonly reason: string } {
  if (relations.pageInfo.hasNextPage) return { ok: false, reason: `Linear has more ${noun} than port reads` }
  return { ok: true, links: relations.nodes.filter((relation) => relation.type === 'blocks').map((relation) => claimBlockerOf(relation[key])) }
}

/** The open blockers of an issue, from the relations that block it. */
export function openBlockersOf(node: { readonly inverseRelations: Relations<'issue'> }): BlockerRead {
  const read = blockLinks(node.inverseRelations, 'issue', 'blockers')
  return read.ok ? { ok: true, open: read.links.filter((link) => link.state === 'OPEN'), shown: read.links.length, total: read.links.length } : read
}

/** The open issues this one blocks. */
export function blockingOf(node: { readonly relations: Relations<'relatedIssue'> }): BlockerRead {
  const read = blockLinks(node.relations, 'relatedIssue', 'blocked issues')
  return read.ok ? { ok: true, open: read.links.filter((link) => link.state === 'OPEN'), shown: read.links.length, total: read.links.length } : read
}

/** Like `openBlockersOf`, but keeps the closed blockers too, so a layering over the whole child graph sees closed edges. */
export function childBlockersOf(node: { readonly inverseRelations: Relations<'issue'> }): ChildBlockerRead {
  const read = blockLinks(node.inverseRelations, 'issue', 'blockers')
  if (!read.ok) return read
  return { ok: true, open: read.links.filter((link) => link.state === 'OPEN'), closed: read.links.filter((link) => link.state === 'CLOSED'), shown: read.links.length, total: read.links.length }
}

/** Every link of either direction, for the ticket detail: all states, with the truncation as a failure. */
export function linkListOf<K extends string>(relations: Relations<K>, key: K, noun: string): BacklogLinkList {
  const read = blockLinks(relations, key, noun)
  return read.ok ? { ok: true, items: read.links, total: read.links.length } : read
}

/** Linear's `#rrggbb` colour as the six-digit lowercase hex the Backlog expects, or `null`. */
export function backlogLabelOf(label: { readonly name: string; readonly color: string | null }): BacklogLabel {
  const hex = label.color?.replace(/^#/, '').toLowerCase() ?? null
  return { name: label.name, color: hex !== null && isHexColor(hex) ? hex : null }
}

/** Identity stays the GitHub login: the viewer is that login, anyone else `linear:<displayName>`. */
export function personOf(person: LinearPerson | null, viewerLogin: string | null): string | null {
  if (person === null) return null
  return person.isMe && viewerLogin !== null ? viewerLogin : `linear:${person.displayName}`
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

/** A board item. The pull request fields are `null`: the pull request link belongs to GitHub. */
export function toPipelineItem(node: LinearBoardNode, ctx: MapContext, vocabulary: DisplayVocabulary, repo: string): PipelineItem {
  const labels = labelsOf(node, ctx.stateNames)
  const matchedKeys = matchedKeysOf(labels, vocabulary)
  return {
    repo,
    kind: 'issue',
    number: node.number,
    title: node.title,
    url: node.url,
    body: node.description ?? '',
    state: itemState(node),
    mergedAt: null,
    updatedAt: node.updatedAt,
    assignees: assigneesOf(node, ctx.viewerLogin),
    labels,
    matchedKeys,
    labelEvents: [],
    headRefOid: null,
    baseRefName: null,
    headRefName: null,
    stackBase: null,
    mergeable: null,
    reviews: null,
    comments: null,
    checkRollup: null,
    blockers: openBlockersOf(node),
    parent: { ok: true, number: node.parent?.number ?? null },
    blockerComments: matchedKeys.includes('needsYou') ? node.comments.nodes : null,
    closingPullRequests: null,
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
