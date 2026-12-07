// The one "held on" derivation: the row tag and the item pane all read `row.blockedOn`, never a second one.
import type { BlockedOn, BlockedOnTag } from '@/types/board'
import type { HostedSessionSnapshot } from '@/types/hosting'
import type { IssueCommentNode } from '@/types/github'
import type { ReconciledItem } from '@/types/state'
import type { Ticket } from '@/types/ticket'
import type { RepoId } from '@/utils/repos'
import { openHandbackOf } from '@/utils/stage/live'
import { blockedReasonOf, capHandbackText, questionsReasonOf } from '@/utils/stage/handback-text'

interface BlockedOnParams {
  readonly ticket: Ticket
  readonly blocked: boolean
  readonly sessions: readonly HostedSessionSnapshot[]
  readonly repoId: RepoId
}

/** The newest stage session on any ticket member with an open `BLOCKED:` or questions hand-back. */
function sessionReasonOf(members: readonly ReconciledItem[], sessions: readonly HostedSessionSnapshot[], repoId: RepoId): BlockedOn['session'] {
  const numbers = new Set(members.map((member) => member.number))
  let newest: { readonly startedAt: number; readonly reason: NonNullable<BlockedOn['session']> } | null = null
  for (const session of sessions) {
    if (session.stage === null || session.repoId !== repoId || !numbers.has(session.stage.number)) continue
    const handback = openHandbackOf(session)
    if (handback?.kind !== 'blocked' && handback?.kind !== 'questions') continue
    const startedAt = Date.parse(session.startedAt)
    if (newest !== null && startedAt <= newest.startedAt) continue
    const text = handback.kind === 'blocked' ? blockedReasonOf(handback.line) : questionsReasonOf(session.lastResult?.text ?? '')
    newest = { startedAt, reason: { kind: handback.kind, text, sessionKey: session.sessionKey } }
  }
  return newest === null ? null : newest.reason
}

/** The newest live run waiting on an `ask_human` call, shown as the questions tag with its first question. */
function askingReasonOf(members: readonly ReconciledItem[]): BlockedOn['session'] {
  const waiting = members
    .flatMap((member) => member.ticket?.runs ?? [])
    .filter((run) => run.endedAt === null && run.interruption === null && run.asking !== null && run.sessionKey !== null)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0]
  const first = waiting?.asking?.questions[0]
  if (waiting === undefined || first === undefined || waiting.sessionKey === null) return null
  return { kind: 'questions', text: capHandbackText(first.question), sessionKey: waiting.sessionKey }
}

const DECISION_LABEL = /^\**Decision needed\b/i
const DECISION_PREFIX = /^\**Decision needed:\**\s*|^\**Decision needed\**:\s*/i

/** The decision line when the comment has one, else its first non-heading line, capped. */
function reasonLineOf(body: string): string | null {
  const lines = body
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'))
  const decision = lines.find((line) => DECISION_LABEL.test(line))
  if (decision === undefined) return lines[0] === undefined ? null : capHandbackText(lines[0])
  const stripped = decision.replace(DECISION_PREFIX, '')
  return capHandbackText(stripped === '' ? decision : stripped)
}

/** The newest issue comment at or before the ticket's latest move into `blocked` — no such move means no comment, never an unrelated one. */
function commentReasonOf(issue: ReconciledItem | null): BlockedOn['comment'] {
  const blockedAt = issue?.ticket?.history.filter((event) => event.to?.status === 'blocked').map((event) => Date.parse(event.at)).sort((a, b) => b - a)[0]
  if (issue === null || blockedAt === undefined || issue.blockerComments === null) return null
  let picked: { readonly node: IssueCommentNode; readonly at: number } | null = null
  for (const node of issue.blockerComments) {
    const at = Date.parse(node.createdAt)
    if (Number.isNaN(at) || at > blockedAt) continue
    if (picked === null || at > picked.at) picked = { node, at }
  }
  if (picked === null) return null
  const text = reasonLineOf(picked.node.body)
  return text === null ? null : { text, url: picked.node.url }
}

/** `null` unless the ticket is `blocked` or an idle session's open hand-back is `BLOCKED:` or questions — open `blockedBy` links alone never make a ticket blocked. */
export function blockedOnOf(params: BlockedOnParams): BlockedOn | null {
  const members = [params.ticket.issue, params.ticket.pullRequest].filter((member): member is ReconciledItem => member !== null)
  const session = sessionReasonOf(members, params.sessions, params.repoId) ?? askingReasonOf(members)
  if (!params.blocked && session === null) return null
  return { dependencies: params.ticket.issue?.blockers ?? null, session, comment: commentReasonOf(params.ticket.issue) }
}

/** The most specific thing a row is held on: an open dependency, then the agent's reason, the ticket's comment, an unreadable dependency read, a fallback. */
export function blockedOnTag(blockedOn: BlockedOn): BlockedOnTag {
  const { dependencies, session, comment } = blockedOn
  if (dependencies?.ok === true && dependencies.open.length > 0) return { kind: 'dependency', open: dependencies.open, shown: dependencies.shown, total: dependencies.total }
  if (session !== null) return { kind: 'session', handback: session.kind, text: session.text }
  if (comment !== null) return { kind: 'comment', text: comment.text }
  if (dependencies?.ok === false) return { kind: 'unreadable', reason: dependencies.reason }
  return { kind: 'fallback' }
}
