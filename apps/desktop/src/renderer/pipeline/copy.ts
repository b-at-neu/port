// The pipeline's strings that more than one page or component reads. A union's copy is an exhaustive record or switch, so a new variant is a compile error rather than a blank row.
import type { ItemStatus, RepositoryFreshness, RepositoryState } from '@/types/state'
import type { BlockedOnTag, BoardColumnKey, BoardSnapshot, SourceHealth, SourceKind, TicketSessionLink } from '@/types/board'
import { SOURCE_KINDS, isDeferred } from '@/types/board'
import { defaultNameOf } from '@/utils/labels/display'
import type { Event, Stage } from '@/utils/pipeline/ticket'
import { STAGE_TABLE } from '@/utils/pipeline/stages'
import type { ActionRefusal, ItemActionResult, OperatorAction, OperatorDecision } from '@/types/actions'
import type { Conflict } from '@/types/writes'
import type { DispatchOwner, HaltItemOutcome, HaltReport } from '@/types/dispatch'
import type { StageAgent, TickHeld } from '@/types/tick'
import { worstHealth } from '@/renderer/pipeline/project'
import { mirrorReason } from '@/renderer/lib/mirror-reason'
import { formatAgoSeconds, formatAgoSince, formatShortTime } from '@/renderer/lib/time'
import { formatCost } from '@/utils/hosting/usage'

export const REFRESH_LABEL = 'Refresh'

const MARKER_NAME = defaultNameOf('port')

export const UNGATED_TAG_LABEL = 'Ungated'
export const UNGATED_TAG_TITLE = `Not tracked by port and without "${MARKER_NAME}", so CI can't tell it from a human PR and the merge gate is inactive.`

export const OPERATOR_JOINED_TAG_LABEL = 'Operator joined'
export const OPERATOR_JOINED_TAG_TITLE = "A person typed into this ticket's stage session"
export const DISPATCHED_TAG_LABEL = 'Dispatched'
export const DISPATCHED_TAG_TITLE = 'port started this stage. The label updates when the agent claims it.'
export const AUTO_PLAN_TAG_LABEL = 'Auto-plan'
export const AUTO_PLAN_TAG_TITLE = 'Opted in with auto-approve: its plan is approved without a review.'
export const AUTO_APPROVING_PHASE_LABEL = 'Plan auto-approving'
export const NO_TICKET_TAG_LABEL = 'No ticket'
export const NO_TICKET_TAG_TITLE = "This PR doesn't close a ticket. Add `Closes #N` to its description to link it."

const COLUMN_NAMES: Readonly<Record<BoardColumnKey, string>> = { queued: 'Queued', plan: 'Plan', implement: 'Implement', review: 'Review', revise: 'Revise', 'needs-you': 'Needs you' }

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

/** The earliest rate-limit deferral still in the future across every repository, `null` when none. */
function earliestDeferral(snapshot: BoardSnapshot, now: Date): string | null {
  const pending = snapshot.health.flatMap((h) => (isDeferred(h.github, now) && h.github.deferredUntil !== null ? [h.github.deferredUntil] : []))
  if (pending.length === 0) return null
  return pending.reduce((a, b) => (Date.parse(a) <= Date.parse(b) ? a : b))
}

type IndicatorTone = 'muted' | 'attention'

/** The head of the Board header's label: GitHub's own state, first matching rule wins. A rate-limited read also counts as a failure, so the deferral is checked first. */
function githubClause(snapshot: BoardSnapshot, github: SourceHealth, now: Date): { readonly text: string; readonly tone: IndicatorTone } {
  const lastSuccessAt = github.lastSuccessAt
  if (lastSuccessAt === null && github.consecutiveFailures === 0) return { text: 'Checking GitHub…', tone: 'muted' }

  const deferredUntil = earliestDeferral(snapshot, now)
  if (deferredUntil !== null) {
    const wait = `waiting for GitHub's rate limit until ${formatShortTime(deferredUntil)}`
    return { text: lastSuccessAt !== null ? `Checked GitHub ${ageCopy(lastSuccessAt, now)} · ${wait}` : `Checking GitHub — ${wait}`, tone: 'muted' }
  }

  if (github.consecutiveFailures > 0) {
    const lastGood = lastSuccessAt !== null ? `last good ${ageCopy(lastSuccessAt, now)}` : 'never read'
    return { text: `GitHub check failing — ${lastGood}`, tone: 'attention' }
  }

  if (lastSuccessAt === null) return { text: 'Checking GitHub…', tone: 'muted' }
  const stale = now.getTime() - Date.parse(lastSuccessAt) > github.intervalMs * 2
  return { text: `Checked GitHub ${ageCopy(lastSuccessAt, now)}`, tone: stale ? 'attention' : 'muted' }
}

/** The Board header's always-on timing label; `null` only when there is no repository health to read. */
export function freshnessIndicator(snapshot: BoardSnapshot, now: Date): { readonly label: string; readonly tone: IndicatorTone; readonly lines: readonly string[] } | null {
  const github = worstHealth(snapshot.health, 'github')
  if (github === null) return null

  const head = githubClause(snapshot, github, now)
  const failing = SOURCE_KINDS.filter((kind) => kind !== 'github' && (worstHealth(snapshot.health, kind)?.consecutiveFailures ?? 0) > 0)
  const label = failing.length > 0 ? `${head.text} · ${failing.map((kind) => SOURCE_NAMES[kind]).join(', ')} failing` : head.text
  const tone = failing.length > 0 ? 'attention' : head.tone

  const sourceLines = SOURCE_KINDS.map((kind) => {
    const worst = worstHealth(snapshot.health, kind)
    return worst !== null ? sourceHealthCopy(kind, worst, now) : null
  }).filter((line): line is string => line !== null)
  const rateLimit = snapshot.state.repositories.find((r): r is Extract<RepositoryState, { readonly ok: true }> => r.ok)?.rateLimit ?? null
  const rateLimitText = rateLimit !== null ? rateLimitCopy(null, rateLimit.remaining, rateLimit.resetAt) : null

  return { label, tone, lines: rateLimitText !== null ? [...sourceLines, rateLimitText] : sourceLines }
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

// --- The plan gate ------------------------------------------------------------

export const REVIEW_PLAN_LABEL = 'Review plan'
export const OPEN_PR_LABEL = 'Open PR'
export const OPEN_TICKET_LABEL = 'Open ticket'

/** `Open PR #<n>` beside a ticket link, bare `Open PR` for a pull request that is the whole item. */
export function openPrLinkLabel(number: number | null): string {
  return number === null ? OPEN_PR_LABEL : `${OPEN_PR_LABEL} #${String(number)}`
}

export const DECISION_BUTTON_LABELS: Readonly<Record<OperatorDecision, string>> = { unblock: 'Unblock', revise: 'Request changes', grant: 'Grant one more cycle' }

/** The row's note for a `cycle-cap`, `rebase-decisions` or `agent-live` refusal; every other refusal is silent. */
export function decisionRefusalNote(reason: string, number: number): string | null {
  const n = String(number)
  if (reason === 'agent-live') return `#${n}'s agent is still waiting in its session. Answer it there and it clears the block itself.`
  if (reason === 'cycle-cap') return `PR #${n} has used all its review cycles. Sending it back would escalate straight to "${defaultNameOf('needsYou')}". Merge it and open a follow-up, or raise reviewCycleCap.`
  if (reason === 'rebase-decisions') return `PR #${n} is waiting on rebase decisions port couldn't read — answer them with unblock #${n} in the cockpit.`
  return null
}

export const ACTION_BUTTON_LABELS: Readonly<Record<OperatorAction, string>> = { pause: 'Pause', resume: 'Resume', retry: 'Retry', stop: 'Stop', gate: 'Add gate label', refresh: REFRESH_LABEL }
export const ACTION_PENDING_LABELS: Readonly<Record<OperatorAction, string>> = { pause: 'Pausing…', resume: 'Resuming…', retry: 'Retrying…', stop: 'Stopping…', gate: 'Adding…', refresh: 'Refreshing…' }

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
    case 'pause':
      return `Paused #${n} at "${stage}". No agent will pick it up now.`
    case 'retry':
      return `Retrying #${n} — queued at "${stage}" again. The next tick picks it up.`
    case 'resume':
      return `Resumed #${n} — back to "${stage}".`
    case 'stop':
      return `Stopped #${n} at "${stage}". Nothing will dispatch it now; Resume puts it back.`
    case 'gate':
      return `Gate label added to #${n}. The "labeled" event re-runs the approval check, so the gate is live on that run.`
    case 'refresh':
      return `Refreshing #${n} — queued to rebase onto its base and force-push on the next tick.`
  }
}

/** `pause`'s absent-key guard reads back as `not <name>` in the conflict's `expected` list. */
function preconditionFailedCopy(action: OperatorAction, number: number, conflict: Conflict, now: Date): string {
  const n = String(number)
  if (conflict.kind === 'precondition-failed') {
    const guard = action === 'pause' ? conflict.expected.find((entry) => entry.startsWith('not ')) : undefined
    if (guard !== undefined) {
      const claimed = guard.slice('not '.length)
      return `"${claimed}" is already on it — a stage claimed #${n}, so pausing would only remove a trigger that already did its job. Stop it from the cockpit: stop #${n}.`
    }
    const ageS = Math.max(0, Math.round((now.getTime() - Date.parse(conflict.readAt)) / 1000))
    return `#${n} moved while you were deciding. Expected ${conflict.expected.join(', ') || 'nothing'}; GitHub has ${conflict.observed.join(', ') || 'nothing'}, read ${String(ageS)}s ago. Nothing was written.`
  }
  return `#${n} moved while you were deciding. Nothing was written.`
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
      return `#${n} already reads that way. Nothing was written.`
    case 'precondition-failed':
      return preconditionFailedCopy(action, number, outcome.conflict, now)
    case 'ownership-unreadable':
      return `${outcome.path} can't be read — ${outcome.message}. Until it is valid or removed, this app stands down here — nothing will act on #${n}. Fix or delete the file.`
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
      return `#${n} skipped — session required; your own /port:implement session owns it.`
    case 'not-owned':
      return `#${n} skipped — @${outcome.owner ?? 'someone else'} owns it.`
    case 'viewer-unknown':
      return `#${n} skipped — can't tell which account you're signed in as.`
  }
}

/** A stage name (`review-agent`) shortens to `review`; an operator's `/port:implement session` is left as is. */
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
      return `#${n} not stopped — ${actionResultCopy({ action: 'stop', number: outcome.number, currentStageName: null, result: outcome.result, now })}`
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

/** The row tag's visible text. */
export function blockedTagLabel(tag: BlockedOnTag): string {
  switch (tag.kind) {
    case 'dependency': {
      const first = tag.open[0]
      const more = tag.open.length - 1
      return `Waiting on #${String(first?.number ?? 0)}${more > 0 ? ` +${String(more)}` : ''}`
    }
    case 'session':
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
    case 'comment':
      return `Blocked: ${tag.text}`
    case 'unreadable':
      return blockedUnreadableCopy(tag.reason)
    case 'fallback':
      return BLOCKED_FALLBACK_COPY
  }
}

// --- Session links ------------------------------------------------------------

const SESSION_LINK_NAME: Readonly<Record<StageAgent, string>> = { plan: 'Plan agent', impl: 'Implement agent', review: 'Review agent', revise: 'Revise agent' }

/** A session link's own name: its agent, or `Your session`. */
export function sessionLinkName(who: TicketSessionLink['who']): string {
  return who.kind === 'stage' ? SESSION_LINK_NAME[who.agent] : 'Your session'
}

function stateSegment(link: TicketSessionLink, now: Date): string {
  switch (link.state) {
    case 'live':
      return `Live · started ${formatAgoSince(link.at, now)}`
    case 'ended':
      return `Ended ${formatAgoSince(link.endedAt ?? link.at, now)}`
    case 'started':
      return `Started ${formatAgoSince(link.at, now)}`
    case 'seen':
      return `Last active ${formatAgoSince(link.at, now)}`
  }
}

/** `Live · started 12m ago · $0.42`, `Ended 2h ago · $1.18`; the cost segment is omitted when unknown, never `$0.00`. */
export function sessionLinkMeta(link: TicketSessionLink, now: Date): string {
  const segments = [stateSegment(link, now)]
  if (link.costUsd !== null) segments.push(formatCost(link.costUsd))
  if (link.operatorJoined) segments.push('you joined')
  return segments.join(' · ')
}

export function sessionLinkAccessibleName(link: TicketSessionLink, now: Date): string {
  return `Open ${sessionLinkName(link.who)}, ${sessionLinkMeta(link, now)}`
}

// --- Tick holds ---------------------------------------------------------------

/** Truncates a contended path list to the first three, naming the remainder as a count rather than overflowing the hover detail. */
function contendedPathList(paths: readonly string[]): string {
  const shown = paths.slice(0, 3)
  const more = paths.length - shown.length
  return more > 0 ? `${shown.join(', ')} and ${String(more)} more` : shown.join(', ')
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
      return byApp ? `#${n} is marked session-required — port runs it and asks you in Needs you before each protected edit.` : `#${n} session required — run /port:implement.`
    case 'contended': {
      const c = held.contention
      // Defensive: `planTick` never emits `reason: 'contended'` without a populated `contention`.
      if (c === null) return `#${n} held — contended, with no detail reported.`
      const count = c.paths.length
      return `#${n} held behind #${String(c.blocker)} — ${String(count)} contended file${count === 1 ? '' : 's'}: ${contendedPathList(c.paths)}.`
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
      if (e === null || e.kind !== 'check-hold') return `#${n} held — waiting on a check.`
      const names = e.checks.map((name) => `\`${name}\``).join(', ')
      if (e.state === 'pending') return `#${n} held — waiting for ${names} to finish. It's reviewed again once it does.`
      const at = e.escalateAt === null ? null : new Date(e.escalateAt)
      const many = e.checks.length > 1
      const time = at === null || Number.isNaN(at.getTime()) ? null : at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      if (byApp) {
        const later = time === null ? '' : `, or at ${time} if ${many ? 'they stay' : 'it stays'} red`
        return `#${n} held — ${names} ${many ? 'are' : 'is'} still red on the reviewed head. It's reviewed again once ${many ? 'they pass' : 'it passes'}${later}.`
      }
      const rerun = `Re-run ${many ? 'them' : 'it'} on GitHub, or post a \`## Gate cleared\` comment on the PR to authorise one review.`
      const escalation = time === null ? '' : ` It escalates to needs human at ${time} if ${many ? 'they stay' : 'it stays'} red.`
      return `#${n} held — ${names} ${many ? 'are' : 'is'} still red on the reviewed head. ${rerun}${escalation}`
    }
    case 'integration-red': {
      const e = held.escalation
      // Defensive: `planTick` never emits `reason: 'integration-red'` without a populated `escalation` of the same kind.
      if (e === null || e.kind !== 'integration-red') return `#${n} held — the integration branch is red.`
      const names = e.checks.map((name) => `\`${name}\``).join(', ')
      if (e.expired) return `#${n} ${byApp ? 'escalating' : 'would escalate'} to needs human — the integration branch stayed red on ${names} past the hold window.`
      const at = e.escalateAt === null ? null : new Date(e.escalateAt)
      const escalation = at === null || Number.isNaN(at.getTime()) ? '' : `; it escalates to needs human at ${at.toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })} if it stays red`
      const reason = e.state === 'unreadable' ? "the integration branch's checks couldn't be read" : `the integration branch is red on ${names}`
      return `#${n} held — ${reason}, so review would only repeat it. It's refreshed once the integration branch is green${escalation}.`
    }
    case 'integration-green':
      return byApp
        ? `#${n} held — the integration branch is green again, so this app is refreshing it (rebase + force-push) to resume review.`
        : `#${n} held — the integration branch is green again. The cockpit's refresh sweep rebases it; this app doesn't.`
    case 'conflicting':
      return byApp
        ? `#${n} conflicts — this app is refreshing it (rebase + force-push).`
        : `#${n} held — GitHub reports merge conflicts. The cockpit's refresh sweep rebases it; this app doesn't.`
    case 'mergeability-unknown':
      return `#${n} held one poll — GitHub hasn't worked out mergeability yet.`
  }
}

/** The short inline label a held card carries; the full line stays `heldDetailCopy`'s. */
export function heldTagLabel(held: TickHeld): string {
  switch (held.reason) {
    case 'check-hold':
      return held.escalation?.kind === 'check-hold' && held.escalation.state === 'red' ? 'Held · check red' : 'Held · check pending'
    case 'unowned':
      return 'Held · unassigned'
    case 'other-operator':
      return "Held · someone else's"
    case 'session-required':
      return 'Held · session required'
    case 'contended':
      return held.contention === null ? 'Held · contended' : `Held · behind #${String(held.contention.blocker)}`
    case 'cycle-cap':
      return 'Held · cycle cap'
    case 'zero-diff':
      return 'Held · reviewed twice'
    case 'integration-red':
      return 'Held · integration red'
    case 'integration-green':
      return 'Held · refreshing'
    case 'conflicting':
      return 'Held · conflicts'
    case 'mergeability-unknown':
      return 'Held · checking mergeable'
  }
}
