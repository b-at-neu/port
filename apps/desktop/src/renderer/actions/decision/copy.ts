// Every string the decision dialog renders — one function per union, pure.
import { defaultNameOf } from '@/utils/labels/display'
import { mirrorReason } from '@/renderer/lib/mirror-reason'
import type { GrantContext, ItemDecisionResult, OperatorDecision, RebaseDecision, RebaseOption, RebasePick, ReviseContext, UnblockContext, UnblockRoute } from '@/types/actions'

const NEEDS_YOU = defaultNameOf('needsYou')

const UNBLOCK_TARGET: Readonly<Record<UnblockRoute, string>> = { revision: 'revision', review: 'review', implementation: 'implementation', refresh: 'refresh', plan: 'plan' }

export function dialogTitle(decision: OperatorDecision, number: number, target: UnblockContext['target'] = 'pull-request'): string {
  if (target === 'issue') return `Unblock #${String(number)}`
  if (decision === 'grant') return `Grant PR #${String(number)} one more review cycle?`
  return decision === 'unblock' ? `Unblock PR #${String(number)}` : `Request changes on PR #${String(number)}`
}

export function grantConsequence(context: GrantContext, number: number): string {
  const cap = String(context.cap)
  return `PR #${String(number)} has used all ${cap} review cycles. This posts "## Gate cleared" with a cycle grant, and the next tick sends it to revision. Only this PR changes; reviewCycleCap stays ${cap}.`
}

export function unblockReasonLine(context: UnblockContext): string {
  if (context.target === 'issue' && context.routes.includes('plan')) {
    if (context.reason !== null) return `Why it stopped: ${context.reason}`
    return 'Port has no reason on record for this one: it was flagged needs you before Port saw it. Open the issue to see any comment.'
  }
  if (context.target === 'issue') return "The agent's reason is in the ## Blocker comment on the ticket."
  return context.reason !== null ? `Why it stopped: ${context.reason}` : "Port hasn't read an escalation comment on this PR yet, so it can't say why this stopped. Open the PR to see the reason."
}

export function unblockConsequence(context: UnblockContext): string {
  if (context.target === 'issue' && !context.routes.includes('plan')) {
    return `Unblocking posts "## Gate cleared" on the ticket and puts it back in the queue for implementation. Implementation starts again on the next tick and picks up the branch the last run pushed. A fresh run reads the plan, not comments, so put any answer it needs into the plan first.`
  }
  if (context.decisions.length > 0) {
    return `Unblocking records your choices on the PR as "## Gate cleared", removes "${NEEDS_YOU}", and sends it to revision. Revision redoes the rebase with them on the next tick.`
  }
  return `Unblocking removes "${NEEDS_YOU}" and the next tick picks it up. Pick where it goes.`
}

export const UNBLOCK_OPTIONS_HEADING = 'What each option does:'

/** One consequence per offered route, for an escalation with no rebase decisions to pick. */
export function unblockRouteLines(context: UnblockContext): readonly string[] {
  const lines: Partial<Record<UnblockRoute, string>> = {
    plan: 'Send to planning — a fresh plan run starts. Use this when the plan is missing or wrong.',
    implementation: 'Send to implementation — implementation starts from the approved plan and the branch the last run pushed.',
    refresh: 'Refresh branch — rebases it onto `dev` to pick up a fix there, then reviews it again. If it is already up to date, nothing changes and it comes back here.',
    review: `Send to review — reviews this head once more without changes. Use this after you fixed the cause outside the PR.${context.shaCap ? ' This head has had its two reviews; this grants one more.' : ''}`,
    revision: 'Send to revision — Claude works on it again, following your instruction below.',
  }
  return context.routes.flatMap((route) => lines[route] ?? [])
}

export function unblockRevisionWarning(context: UnblockContext): string | null {
  return context.revisionWarning ? "Revision already couldn't fix this on this head. Without an instruction it will likely stop here again." : null
}

export const UNBLOCK_NOTE_LABEL = 'Instruction for revision (optional)'

export function rebaseLegend(decision: RebaseDecision): string {
  return `${decision.id} · \`${decision.path}\``
}

export function rebaseOptionLabel(option: RebaseOption): string {
  return `${option.letter} — ${option.label}`
}

export function picksHint(decisions: readonly RebaseDecision[], chosen: Readonly<Record<string, string>>): string | null {
  const missing = decisions.find((d) => chosen[d.id] === undefined)
  return missing === undefined ? null : `Pick an option for ${missing.id}.`
}

export function picksChosenLine(picks: readonly RebasePick[]): string {
  return picks.map((pick) => `${pick.id} ${pick.letter}`).join(', ')
}

export function unblockCapNote(context: UnblockContext): string | null {
  if (context.target === 'issue' || context.cyclesUsed < context.cap) return null
  return `This PR has used all ${String(context.cap)} review cycles. Send to revision grants it one more — only this PR; the cap elsewhere is unchanged.`
}

export function reviseConsequence(context: ReviseContext): string {
  return `This takes the approval back, posts your note as "## Changes requested", and sends the PR to revision. ${String(context.cyclesUsed)} of ${String(context.cap)} review cycles used.${context.grantsCycle ? ' This grants one more cycle, which still counts toward the cap.' : ''}`
}

export function reviseNoteHint(problem: 'empty' | 'too-long' | 'only-sha' | null): string | null {
  if (problem === 'empty') return 'Say what should change. port posts it word for word.'
  if (problem === 'only-sha') return 'Add the change itself — a note that only names the commit gives revision nothing to do.'
  if (problem === 'too-long') return 'Keep it under 10,000 characters.'
  return null
}

function refusalNote(response: Extract<ItemDecisionResult, { readonly reason: 'refused' }>): string | null {
  if (response.refusal === 'note-invalid') return reviseNoteHint(response.problem as Parameters<typeof reviseNoteHint>[0])
  if (response.refusal === 'picks-invalid') return 'The escalation changed since you opened this. Close and reopen to see the current decisions.'
  if (response.refusal === 'route-unavailable') return 'The escalation changed since you opened this. Close and reopen to see the current options.'
  return null
}

interface DecisionResultParams {
  readonly number: number
  readonly decision: OperatorDecision
  readonly route: UnblockRoute | null
  readonly picks: readonly RebasePick[] | null
  readonly response: ItemDecisionResult
  /** The effective cap the grant was opened against; only a `grant` reads it. */
  readonly cap?: number
}

interface DecisionResultLines {
  readonly line: string
  readonly note: string | null
  readonly offerLabelOnly: boolean
}

interface DecisionResultCopy extends DecisionResultLines {
  readonly tone: 'success' | 'error'
}

/** The result toast (the plan's own **UX states**): `applied` is a success, every other outcome an error. */
export function decisionResultCopy(params: DecisionResultParams): DecisionResultCopy {
  const applied = params.response.ok && (params.response.labels.kind === 'applied' || params.response.labels.kind === 'mirror-failed' || (params.decision === 'grant' && params.response.labels.kind === 'no-op'))
  return { ...decisionResultLines(params), tone: applied ? 'success' : 'error' }
}

/** Exhaustive over `ItemDecisionResult`. `route` disambiguates `unblock`'s own two lines. */
function decisionResultLines(params: DecisionResultParams): DecisionResultLines {
  const { number, decision, route, picks, response, cap } = params
  const isIssueRoute = route === 'implementation' || route === 'plan'
  const n = isIssueRoute ? `#${String(number)}` : `PR #${String(number)}`

  if (decision === 'grant' && response.ok && (response.labels.kind === 'applied' || response.labels.kind === 'no-op')) {
    const cycles = cap === undefined ? '' : ` (${String(cap + 1)})`
    return { line: `${n} has one more review cycle${cycles}. The next tick sends it to revision.`, note: null, offerLabelOnly: false }
  }
  if (decision === 'grant' && !response.ok && response.reason === 'comment-failed') {
    return { line: `Couldn't post the cycle grant on ${n}, so nothing changed.`, note: null, offerLabelOnly: false }
  }

  if (!response.ok) {
    switch (response.reason) {
      case 'moved':
        return { line: `${n} is at "${response.observed}" now, not "${response.expected}". Nothing was written — the board will catch up.`, note: null, offerLabelOnly: false }
      case 'not-owned':
        return { line: `@${response.owners[0] ?? 'someone else'} owns ${n}. port only acts on your own items.`, note: null, offerLabelOnly: false }
      case 'viewer-unknown':
        return { line: "Can't tell which account you're signed in as, so ownership can't be checked.", note: null, offerLabelOnly: false }
      case 'repo-unavailable':
        return { line: "Can't read this repository right now. Nothing was written.", note: null, offerLabelOnly: false }
      case 'refused':
        return {
          line: `${n} can no longer be ${decision === 'unblock' ? 'unblocked' : decision === 'grant' ? 'granted a cycle' : 'sent back'} that way.`,
          note: refusalNote(response),
          offerLabelOnly: false,
        }
      case 'verify-failed':
        return { line: `Couldn't re-read ${n} before writing — ${response.message}. Nothing was written.`, note: null, offerLabelOnly: false }
      case 'comment-failed':
        return {
          line: `Couldn't post the comment on ${n} — ${response.comment.kind === 'write-failed' ? response.comment.stderr : 'the write failed'}. Nothing was changed.`,
          note: null,
          offerLabelOnly: false,
        }
    }
  }

  const { comment, labels } = response
  if (labels.kind === 'applied') {
    if (decision === 'unblock') {
      const target = `the ${UNBLOCK_TARGET[route ?? 'review']} queue`
      const verb = `dispatches ${route ?? 'review'}`
      const chosen = picks !== null && picks.length > 0 ? ` with ${picksChosenLine(picks)}` : ''
      const line = comment === null ? `${n} is unblocked and at ${target}${chosen}. The next tick ${verb}.` : `${n} is unblocked and at ${target}${chosen}. "## Gate cleared" is posted; the next tick ${verb}.`
      return { line, note: null, offerLabelOnly: false }
    }
    return {
      line: `${n} is back in the revision queue. Your note is posted as "## Changes requested" and the approval is off. The next tick dispatches revision.`,
      note: null,
      offerLabelOnly: false,
    }
  }

  if (labels.kind === 'mirror-failed') return { line: `Decision recorded for ${n}.`, note: `The GitHub label couldn't be updated — ${mirrorReason(labels.mirror)}.`, offerLabelOnly: false }
  if (labels.kind === 'state-unsaved') return { line: `Couldn't save the decision for ${n}.`, note: `${labels.message} Nothing was written.`, offerLabelOnly: false }

  if (comment !== null && comment.kind === 'applied') {
    const detail = labels.kind === 'precondition-failed' && labels.conflict.kind === 'precondition-failed' ? `now: ${labels.conflict.observed.join(', ') || 'nothing'}` : null
    if (labels.kind === 'precondition-failed') {
      return {
        line: `Posted "## Gate cleared" on ${n}, but its labels moved before the swap${detail !== null ? ` (${detail})` : ''}. Nothing else changed — the comment stays as the record.`,
        note: null,
        offerLabelOnly: false,
      }
    }
    return { line: `Posted the comment on ${n}, but the label didn't move.`, note: 'Nothing else was written.', offerLabelOnly: true }
  }

  return { line: `Couldn't write ${n}'s labels.`, note: 'Nothing was changed.', offerLabelOnly: false }
}
