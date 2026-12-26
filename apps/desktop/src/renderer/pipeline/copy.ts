// The pipeline's strings that more than one page or component reads. A union's copy is an exhaustive record or switch, so a new variant is a compile error rather than a blank row.
import type { ItemStatus, RepositoryFreshness } from '@/types/state'
import { TERMINAL_OWNS_COPY } from '@/utils/pipeline/terminal-owns'
import type { BlockedOnTag, BoardColumnKey, SourceHealth, SourceKind, TicketSessionLink } from '@/types/board'
import type { Event, Stage } from '@/utils/pipeline/ticket'
import { STAGE_TABLE } from '@/utils/pipeline/stages'
import type { ActionRefusal, ItemActionResult, OperatorAction, OperatorDecision } from '@/types/actions'
import { stateMoved } from '@/types/writes'
import type { Conflict } from '@/types/writes'
import type { DispatchOwner, HaltItemOutcome, HaltReport } from '@/types/dispatch'
import type { StageAgent, TickHeld } from '@/types/tick'
import { mirrorReason } from '@/renderer/lib/mirror-reason'
import { formatAgoSeconds, formatAgoSince, formatDuration, formatShortTime } from '@/renderer/lib/time'
import { sessionTiming } from '@/renderer/pipeline/session-timing'
import type { TicketTotals } from '@/renderer/pipeline/session-timing'
import { formatCost } from '@/utils/hosting/usage'

export const REFRESH_LABEL = 'Refresh'

export const OPERATOR_JOINED_TAG_LABEL = 'Operator joined'
export const OPERATOR_JOINED_TAG_TITLE = "A person typed into this ticket's stage session"
export const DISPATCHED_TAG_LABEL = 'Dispatched'
export const DISPATCHED_TAG_TITLE = 'port started this stage. The label updates when the agent claims it.'
export const AUTO_PLAN_TAG_LABEL = 'Auto-plan'
export const AUTO_PLAN_TAG_TITLE = 'Opted in with auto-approve: its plan is approved without a review.'
export const AUTO_APPROVING_PHASE_LABEL = 'Plan auto-approving'
export const NO_TICKET_TAG_LABEL = 'No ticket'
export const NO_TICKET_TAG_TITLE = "This PR doesn't close a ticket. Add `Closes #N` to its description to link it."

const COLUMN_NAMES: Readonly<Record<BoardColumnKey, string>> = { plan: 'Plan', implement: 'Implement', review: 'Review', revise: 'Revise', merge: 'Ready to merge' }

export function columnName(key: BoardColumnKey): string {
  return COLUMN_NAMES[key]
}

export const STATUS_WORDS: Readonly<Record<ItemStatus, string>> = { waiting: 'Waiting', 'in-flight': 'In flight', stalled: 'Stalled', gated: 'Awaiting human', terminal: 'Terminal', unstaged: 'Unstaged', interrupted: 'Interrupted' }

// --- Source health ------------------------------------------------------------

const SOURCE_NAMES: Readonly<Record<SourceKind, string>> = { github: 'GitHub', sessions: 'Sessions', worktrees: 'Worktrees', denials: 'Denials' }

function ageCopy(at: string | null, now: Date): string {
  return at === null ? 'never read' : formatAgoSeconds(now.getTime() - Date.parse(at))
}

export function sourceHealthCopy(kind: SourceKind, health: SourceHealth, now: Date): string {
  const name = SOURCE_NAMES[kind]
  if (health.lastSuccessAt === null && health.consecutiveFailures === 0) return `${name} — reading…`
  if (health.consecutiveFailures === 0) return `${name} ${ageCopy(health.lastSuccessAt, now)}`
  if (health.lastSuccessAt === null) return `${name} — never read. ${health.lastError ?? ''}`.trim()
  return `${name} — retrying. Showing what was read ${ageCopy(health.lastSuccessAt, now)}.`
}

export function rateLimitCopy(freshness: RepositoryFreshness | null, remaining: number | null, resetAt: string | null): string | null {
  void freshness
  if (remaining === null || resetAt === null) return null
  return `${remaining.toLocaleString()} API points left, resets ${formatShortTime(resetAt)}`
}

// --- Phase history ----------------------------------------------------------

const RUNNING_VERB: Readonly<Record<Stage, string>> = {
  plan: 'Planning started',
  implement: 'Implementation started',
  review: 'Review started',
  revise: 'Revision started',
  refresh: 'Branch refresh started',
  merge: 'Merge started',
}

/** One phase history line's leading verb: a stage entered running reads as its start, any other status as its stage-table name. */
export function phaseEventVerb(event: Event): string {
  if (event.to === null) return event.action
  return event.to.status === 'running' ? RUNNING_VERB[event.to.stage] : STAGE_TABLE[event.to.stage][event.to.status].name
}

/** `you` when `actor` is the signed-in viewer (case-insensitive), else `@login`. */
export function actorName(actor: string, viewer: string | null): string {
  return viewer !== null && actor.toLowerCase() === viewer.toLowerCase() ? 'you' : `@${actor}`
}

export const agentSwitchNote = (reason: string): string => `Moved to a stronger model: ${reason}`
export const operatorSwitchNote = (who: string | null, reason: string): string => `Replanned${who === null ? '' : ` by ${who}`}: ${reason}`

export const OPEN_PR_LABEL = 'Open PR'
export const OPEN_TICKET_LABEL = 'Open ticket'

/** `Open PR #<n>` beside a ticket link, bare `Open PR` for a pull request that is the whole item. */
export function openPrLinkLabel(number: number | null): string {
  return number === null ? OPEN_PR_LABEL : `${OPEN_PR_LABEL} #${String(number)}`
}

export const DECISION_BUTTON_LABELS: Readonly<Record<OperatorDecision, string>> = { unblock: 'Unblock', revise: 'Request changes', grant: 'Grant one more cycle' }

/** The row's note for a `rebase-decisions` or `agent-live` refusal; every other refusal is silent. */
export function decisionRefusalNote(reason: string, number: number): string | null {
  const n = String(number)
  if (reason === 'agent-live') return `#${n}'s agent is still waiting in its session. Answer it there and it clears the block itself.`
  if (reason === 'rebase-decisions') return `PR #${n} is waiting on rebase decisions port couldn't read — answer them with unblock #${n} in the cockpit.`
  return null
}

export const ACTION_BUTTON_LABELS: Readonly<Record<OperatorAction, string>> = { hold: 'Hold', resume: 'Resume', gate: 'Add gate label', refresh: REFRESH_LABEL }
export const ACTION_PENDING_LABELS: Readonly<Record<OperatorAction, string>> = { hold: 'Holding…', resume: 'Resuming…', gate: 'Adding…', refresh: 'Refreshing…' }

export function actionInProgressTooltip(number: number): string {
  return `Another action on #${String(number)} is already in progress.`
}

/** The row's ownership note before anything has been clicked; `null` for `not-applicable`, which has nothing to say. */
export function actionRefusalNote(reason: ActionRefusal, item: { readonly number: number; readonly assignees: readonly string[] }): string | null {
  if (reason === 'viewer-unknown') return "Can't tell which account you're signed in as, so ownership can't be checked."
  if (reason === 'not-owned') {
    const owner = item.assignees[0] ?? 'someone else'
    return `@${owner} owns #${String(item.number)}. Take it over in the cockpit (work on #${String(item.number)}) before acting on it here.`
  }
  return null
}

/** `currentStageName` is the stage the row showed when the action was taken. */
function appliedCopy(action: OperatorAction, number: number, currentStageName: string | null): string {
  const n = String(number)
  const stage = currentStageName ?? 'its stage'
  switch (action) {
    case 'hold':
      return `Held #${n} at "${stage}". Resume queues it again.`
    case 'resume':
      return `Resumed #${n} — back to "${stage}".`
    case 'gate':
      return `Gate label added to #${n}. The "labeled" event re-runs the approval check, so the gate is live on that run.`
    case 'refresh':
      return `Refreshing #${n} — queued to rebase onto its base and force-push on the next tick.`
  }
}

function preconditionFailedCopy(number: number, conflict: Conflict, now: Date): string {
  const n = String(number)
  if (conflict.kind === 'precondition-failed') {
    const ageS = Math.max(0, Math.round((now.getTime() - Date.parse(conflict.readAt)) / 1000))
    return `#${n} moved while you were deciding. Expected ${conflict.expected.join(', ') || 'nothing'}; GitHub has ${conflict.observed.join(', ') || 'nothing'}, read ${String(ageS)}s ago. Nothing was written.`
  }
  return `#${n} moved while you were deciding. Nothing was written.`
}

/** Where an operator write landed: the state moved, the state moved but its label is stale, or nothing moved. */
export function moveResultOf(result: ItemActionResult): 'moved' | 'label-stale' | 'refused' {
  if (!result.ok || !stateMoved(result.outcome)) return 'refused'
  return result.outcome.kind === 'mirror-failed' ? 'label-stale' : 'moved'
}

/** One line per refusal reason and per `WriteOutcome` kind. `currentStageName` is only read by `resume`'s `applied` copy. */
export function actionResultCopy(params: {
  readonly action: OperatorAction
  readonly number: number
  readonly currentStageName: string | null
  readonly result: ItemActionResult
  readonly now: Date
}): string {
  const { action, number, currentStageName, result, now } = params
  const n = String(number)

  if (!result.ok) {
    switch (result.reason) {
      case 'moved':
        return `#${n} is at "${result.observed}" now, not "${result.expected}". Nothing was written — the board will catch up.`
      case 'not-owned':
        return `@${result.owners[0] ?? 'someone else'} owns #${n}. Take it over in the cockpit (work on #${n}) before acting on it here.`
      case 'viewer-unknown':
        return "Can't tell which account you're signed in as, so ownership can't be checked."
      case 'repo-unavailable':
        return "Can't read this repository right now. Nothing was written."
    }
  }

  const { outcome } = result
  switch (outcome.kind) {
    case 'applied':
      return appliedCopy(action, number, currentStageName)
    case 'no-op':
      return `#${n} already reads that way on GitHub, so no label was written.`
    case 'precondition-failed':
      return preconditionFailedCopy(number, outcome.conflict, now)
    case 'ownership-unreadable':
      return `${outcome.path} can't be read — ${outcome.message}. Until it is valid or removed, this app stands down here — nothing will act on #${n}. Fix or delete the file.`
    case 'owned-by-terminal':
      return `${TERMINAL_OWNS_COPY} Nothing was written for #${n}.`
    case 'unresolvable-label':
      return `This repository's label vocabulary doesn't resolve: ${outcome.keys.join(', ')}. Nothing was written.`
    case 'item-unavailable':
      return `#${n} is no longer available. Nothing was written.`
    case 'verify-failed':
      return `Couldn't re-read #${n} before writing — ${outcome.message}. Nothing was written.`
    case 'write-failed': {
      const base = `GitHub refused the write: ${outcome.stderr}.`
      const suffix = outcome.reread !== null ? ` #${n} now reads ${outcome.reread.labels.join(', ') || 'no labels'}.` : ` This app couldn't re-read #${n} afterwards, so what landed is unknown.`
      return base + suffix
    }
    case 'state-unsaved':
      return `port couldn't save its pipeline state for #${n}, so nothing changed — ${outcome.message}. Try again.`
    case 'mirror-failed':
      return `#${n} moved, but its GitHub label couldn't be updated — ${mirrorReason(outcome.mirror)}. The next write will correct it.`
  }
}

// --- The stop report ----------------------------------------------------------

function skippedLine(outcome: Extract<HaltItemOutcome, { readonly kind: 'skipped' }>): string {
  const n = String(outcome.number)
  switch (outcome.reason) {
    case 'session-required':
      return `#${n} skipped — session required; your own implementation session owns it.`
    case 'not-owned':
      return `#${n} skipped — @${outcome.owner ?? 'someone else'} owns it.`
    case 'viewer-unknown':
      return `#${n} skipped — can't tell which account you're signed in as.`
  }
}

/** A stage name (`review-agent`) shortens to `review`; an operator's `implementation session` is left as is. */
function agentLabel(attachedAgent: string | null): string {
  if (attachedAgent === null) return ''
  return attachedAgent.endsWith('-agent') ? attachedAgent.slice(0, -'-agent'.length) : attachedAgent
}

/** One line per outcome. A refused item reuses the row action's own result copy. */
export function haltItemLine(outcome: HaltItemOutcome, now: Date): string {
  const n = String(outcome.number)
  switch (outcome.kind) {
    case 'stopped': {
      if (outcome.stoppedTask) {
        const agent = agentLabel(outcome.attachedAgent)
        return `#${n} ${outcome.removedLabel} → no stage. Stopped${agent ? ` ${agent}` : ''} #${n}.`
      }
      const attached = outcome.attachedAgent !== null ? ` ${outcome.attachedAgent} still attached — this app can't stop it.` : ''
      return `#${n} ${outcome.removedLabel} → no stage.${attached}`
    }
    case 'skipped':
      return skippedLine(outcome)
    case 'refused':
      return `#${n} not stopped — ${actionResultCopy({ action: 'hold', number: outcome.number, currentStageName: null, result: outcome.result, now })}`
  }
}

/** `N stopped, M skipped`, plus a `, K not stopped` clause only when a refusal happened. */
export function haltHeadingCopy(report: Extract<HaltReport, { readonly kind: 'completed' }>, leadingWord = 'Halted'): string {
  const stopped = report.items.filter((item) => item.kind === 'stopped').length
  const skipped = report.items.filter((item) => item.kind === 'skipped').length
  const refused = report.items.filter((item) => item.kind === 'refused').length
  const refusedPart = refused > 0 ? `, ${String(refused)} not stopped` : ''
  return `${leadingWord} · ${String(stopped)} stopped, ${String(skipped)} skipped${refusedPart}`
}

// --- Blocked tickets ----------------------------------------------------------

export const BLOCKED_DEPENDENCY_HEADING = 'Blocked by:'
export const BLOCKED_FALLBACK_COPY = 'An agent marked this blocked. Its reason is on the ticket.'

export function blockedDependencyLine(blocker: { readonly number: number; readonly title: string }): string {
  return `#${String(blocker.number)} ${blocker.title}`
}

export function blockedTruncatedCopy(shown: number, total: number): string {
  return `Showing ${String(shown)} of ${String(total)} blockers.`
}

export function blockedUnreadableCopy(reason: string): string {
  return `Couldn't read this ticket's blocked-by links: ${reason}.`
}

/** The pill text for a questions hand-back with no question line. */
export const QUESTIONS_TAG_FALLBACK = 'Has questions'

/** The row tag's visible text. */
export function blockedTagLabel(tag: BlockedOnTag): string {
  switch (tag.kind) {
    case 'dependency': {
      const first = tag.open[0]
      const more = tag.open.length - 1
      return `Waiting on #${String(first?.number ?? 0)}${more > 0 ? ` +${String(more)}` : ''}`
    }
    case 'session':
      return tag.text ?? QUESTIONS_TAG_FALLBACK
    case 'comment':
      return tag.text
    case 'unreadable':
      return 'Blockers unknown'
    case 'fallback':
      return 'Reason on ticket'
  }
}

/** The tag's tooltip and accessible name as one string; a dependency tag's tooltip also lists each blocker. */
export function blockedTagSummary(tag: BlockedOnTag): string {
  switch (tag.kind) {
    case 'dependency':
      return `${BLOCKED_DEPENDENCY_HEADING} ${tag.open.map(blockedDependencyLine).join(', ')}`
    case 'session':
      return tag.handback === 'questions' ? `Asking: ${tag.text ?? 'the agent has questions.'}` : `Blocked: ${tag.text ?? ''}`
    case 'comment':
      return `Blocked: ${tag.text}`
    case 'unreadable':
      return blockedUnreadableCopy(tag.reason)
    case 'fallback':
      return BLOCKED_FALLBACK_COPY
  }
}

// --- Session links ------------------------------------------------------------

export const SESSIONS_HEADING = 'Sessions'
export const NO_SESSIONS = 'No sessions yet.'
export const PAST_SESSIONS_UNREADABLE = "Couldn't load past sessions. Live sessions still show."

/** `Run time 1h 4m · 4 sessions · $4.15`; an unknown run time or cost is omitted, never zero. */
export function sessionTotalsLine(totals: TicketTotals): string {
  const segments: string[] = []
  if (totals.runTimeMs !== null) segments.push(`Run time ${formatDuration(totals.runTimeMs)}`)
  segments.push(totals.sessions === 1 ? '1 session' : `${String(totals.sessions)} sessions`)
  if (totals.costUsd !== null) segments.push(formatCost(totals.costUsd))
  return segments.join(' · ')
}

export const STAGE_AGENT_NAMES: Readonly<Record<StageAgent, string>> = { plan: 'Plan', impl: 'Implement', review: 'Review', revise: 'Revise' }

/** A session link's type chip label: its agent's stage, or `Your session`. */
export function sessionLinkName(who: TicketSessionLink['who']): string {
  return who.kind === 'stage' ? STAGE_AGENT_NAMES[who.agent] : 'Your session'
}

/** `12m so far · last active just now · $0.42`, `14m · last active 2h ago · $1.18`; an unknown segment is omitted, never zero. A live row carries its Live badge separately. */
export function sessionLinkMeta(link: TicketSessionLink, now: Date): string {
  const timing = sessionTiming(link, now)
  const segments: string[] = []
  if (timing.durationMs !== null) segments.push(timing.live ? `${formatDuration(timing.durationMs)} so far` : formatDuration(timing.durationMs))
  if (timing.lastActiveAt !== null) segments.push(`last active ${formatAgoSince(timing.lastActiveAt, now)}`)
  if (link.costUsd !== null) segments.push(formatCost(link.costUsd))
  if (link.operatorJoined) segments.push('you joined')
  const [first, ...rest] = segments
  if (first === undefined) return 'No activity recorded'
  return `${first.charAt(0).toUpperCase()}${first.slice(1)}${rest.map((segment) => ` · ${segment}`).join('')}`
}

export function sessionLinkAccessibleName(link: TicketSessionLink, now: Date): string {
  const name = link.who.kind === 'stage' ? `${sessionLinkName(link.who).toLowerCase()} session` : 'your session'
  return `Open ${name}, ${link.state === 'live' ? 'live, ' : ''}${sessionLinkMeta(link, now)}`
}

// --- Tick holds ---------------------------------------------------------------

export const WAITING_PHASE_LABEL = 'Waiting'
export const REFRESHING_PHASE_LABEL = 'Refreshing'
export const NEEDS_YOU_PHASE_LABEL = 'Needs you'

/** Ticket tags as a sentence list: one is returned as-is, two joined by "and", more by commas then "and". */
function joinTags(numbers: readonly number[]): string {
  const tags = numbers.map((n) => `#${String(n)}`)
  if (tags.length === 1) return tags[0] ?? ''
  return `${tags.slice(0, -1).join(', ')} and ${tags[tags.length - 1] ?? ''}`
}

/** `owner` defaults to `'none'`. While this app itself owns dispatch, the held reasons it actually writes (cycle-cap, zero-diff, integration-red, conflicting) read in the present tense rather than "would …". */
export function heldDetailCopy(held: TickHeld, owner: DispatchOwner = 'none'): string {
  const n = String(held.number)
  const byApp = owner === 'app'
  switch (held.reason) {
    case 'unowned':
      return `#${n} unassigned — no cockpit will pick this up.`
    case 'other-operator':
      return `#${n} assigned to someone else.`
    case 'session-required':
      return byApp ? `#${n} is marked session-required — port runs it and asks you in Needs you before each protected edit.` : `#${n} session required — you run this one in your own session.`
    case 'stackable': {
      const r = held.recommend
      // Defensive: `planTick` never emits `reason: 'stackable'` without a populated `recommend`.
      if (r === null) return `#${n} held — would stack on another ticket, with no recommendation available.`
      return `#${n} held — it could stack on #${String(r.base)} once you approve it, so it isn't dispatched on #${String(r.base)}'s branch on its own.`
    }
    case 'contended': {
      const c = held.contention
      // Defensive: `planTick` never emits `reason: 'contended'` without a populated `contention`.
      if (c === null) return `#${n} is contended, with no detail reported.`
      const blockers = c.blockers.length > 0 ? c.blockers : [c.blocker]
      const count = c.paths.length
      return `#${n} is behind ${joinTags(blockers)} — ${String(count)} contended file${count === 1 ? '' : 's'}.`
    }
    case 'cycle-cap': {
      const e = held.escalation
      const verb = byApp ? 'escalating' : 'would escalate'
      // Defensive: `planTick` never emits `reason: 'cycle-cap'` without a populated `escalation` of the same kind.
      if (e === null || e.kind !== 'cycle-cap') return `#${n} ${verb} to needs human — the review cycle cap was reached.`
      return `#${n} ${verb} to needs human — cycle ${String(e.count)} reached the cap of ${String(e.cap)}.`
    }
    case 'zero-diff': {
      const verb = byApp ? 'escalating' : 'would escalate'
      return `#${n} ${verb} to needs human — this head has had its two reviews, so only a new head gets another.`
    }
    case 'check-hold': {
      const e = held.escalation
      // Defensive: `planTick` never emits `reason: 'check-hold'` without a populated `escalation` of the same kind.
      if (e === null || e.kind !== 'check-hold') return `#${n} is waiting on a check.`
      const names = e.checks.map((name) => `\`${name}\``).join(', ')
      if (e.state === 'pending') return `#${n} is waiting for ${names} to finish. It's reviewed again once it does.`
      const at = e.escalateAt === null ? null : new Date(e.escalateAt)
      const many = e.checks.length > 1
      const time = at === null || Number.isNaN(at.getTime()) ? null : at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      if (byApp) {
        const later = time === null ? '' : `, or at ${time} if ${many ? 'they stay' : 'it stays'} red`
        return `#${n}: ${names} ${many ? 'are' : 'is'} still red on the reviewed head. It's reviewed again once ${many ? 'they pass' : 'it passes'}${later}.`
      }
      const rerun = `Re-run ${many ? 'them' : 'it'} on GitHub, or post a \`## Gate cleared\` comment on the PR to authorise one review.`
      const escalation = time === null ? '' : ` It escalates to needs human at ${time} if ${many ? 'they stay' : 'it stays'} red.`
      return `#${n}: ${names} ${many ? 'are' : 'is'} still red on the reviewed head. ${rerun}${escalation}`
    }
    case 'integration-red': {
      const e = held.escalation
      // Defensive: `planTick` never emits `reason: 'integration-red'` without a populated `escalation` of the same kind.
      if (e === null || e.kind !== 'integration-red') return `#${n}: the integration branch is red.`
      const names = e.checks.map((name) => `\`${name}\``).join(', ')
      if (e.expired) return `#${n} ${byApp ? 'escalating' : 'would escalate'} to needs human — the integration branch stayed red on ${names} past the hold window.`
      const at = e.escalateAt === null ? null : new Date(e.escalateAt)
      const escalation = at === null || Number.isNaN(at.getTime()) ? '' : `; it escalates to needs human at ${at.toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })} if it stays red`
      const reason = e.state === 'unreadable' ? "the integration branch's checks couldn't be read" : `the integration branch is red on ${names}`
      return `#${n}: ${reason}, so review would only repeat it. It's refreshed once the integration branch is green${escalation}.`
    }
    case 'integration-green':
      return byApp
        ? `#${n}: the integration branch is green again, so this app is refreshing it (rebase + force-push) to resume review.`
        : `#${n}: the integration branch is green again. The cockpit's refresh sweep rebases it; this app doesn't.`
    case 'conflicting':
      return byApp
        ? `#${n} conflicts — this app is refreshing it (rebase + force-push).`
        : `#${n}: GitHub reports merge conflicts. The cockpit's refresh sweep rebases it; this app doesn't.`
    case 'mergeability-unknown':
      return `#${n} is waiting one poll — GitHub hasn't worked out mergeability yet.`
  }
}

/** The short muted beside text a held card carries; `null` for reasons that show no beside text. The full tooltip line stays `heldDetailCopy`'s. */
export function heldDetailLabel(held: TickHeld): string | null {
  switch (held.reason) {
    case 'check-hold':
      return held.escalation?.kind === 'check-hold' && held.escalation.state === 'red' ? 'Check red' : 'Check pending'
    case 'unowned':
      return 'Unassigned'
    case 'other-operator':
      return "Someone else's"
    case 'session-required':
      return 'Session required'
    case 'stackable':
      return held.recommend === null ? 'Could stack' : `Could stack on #${String(held.recommend.base)}`
    case 'contended':
      return held.contention === null ? null : `Behind #${String(held.contention.blocker)}`
    case 'cycle-cap':
      return 'Cycle cap'
    case 'zero-diff':
      return 'Reviewed twice'
    case 'integration-red':
      return 'Integration red'
    case 'integration-green':
      return null
    case 'conflicting':
      return null
    case 'mergeability-unknown':
      return 'Checking mergeable'
  }
}
