// Every string the plan gate dialog renders lives here, one function per
// union — a new variant is a compile error rather than a silently blank
// line, the same rule `claim/copy.ts`'s and `board/copy.ts`'s own headers
// state. Pure string functions; no DOM here.
import type { GateAnswerResponse, GateDecision, GateVerdict } from '@/types/gate'
import { TERMINAL_OWNS_COPY } from '@/utils/pipeline/terminal-owns'
import type { OwnershipSummary } from '@/types/writes'
import { mirrorReason } from '@/renderer/lib/mirror-reason'

export const PREFLIGHT_UNREACHABLE = 'Failed to reach the main process.'

/** #331: the Reviewing step's own disabled-controls reason — `null` while
 *  `ownership` is `'app'` or `'absent'`, since Approve/Request changes work
 *  directly then (the app answers the gate without a claim either way). */
export function gateDisabledReason(ownership: OwnershipSummary): string | null {
  if (ownership.kind === 'unreadable') {
    return `${ownership.path} can't be read (${ownership.message}). Until it's valid or removed, this app stands down from the plan gate — nothing will answer this issue. Fix or delete the file.`
  }
  return null
}

export const FEEDBACK_LABEL = 'Feedback'
export const FEEDBACK_PLACEHOLDER = 'What should change in this plan?'

export function approveDisabledReason(ownership: OwnershipSummary, text: string): string | null {
  const blocked = gateDisabledReason(ownership)
  if (blocked !== null) return blocked
  return text.trim() !== '' ? 'Clear the feedback to approve, or send it with Request changes.' : null
}

export function requestChangesDisabledReason(ownership: OwnershipSummary, text: string): string | null {
  const blocked = gateDisabledReason(ownership)
  if (blocked !== null) return blocked
  return text.trim() === '' ? 'Write feedback first.' : null
}

/** #313, #331: the app makes the `autoPlan` swap itself while it owns the
 *  repository — the note no longer reads a claim. */
export function autoPlanNoteCopy(ownership: OwnershipSummary): string {
  if (ownership.kind === 'unreadable') return "Opted in with auto-approve, but nothing approves it until the ownership record is fixed or removed."
  if (ownership.kind === 'app') {
    return 'Opted in with auto-approve. port approves it on its next poll, unless dispatch is drained. You can still answer it now.'
  }
  return 'Opted in with auto-approve. The cockpit approves it on its next tick.'
}

export function assigneeNoteCopy(login: string): string {
  return `Assigned to @${login}. The claim covers this checkout, so answering here is still yours to make.`
}

export function noPlanNoteCopy(): string {
  return "No plan section in this issue's body — showing the whole body."
}

interface SessionRequiredCopy {
  readonly banner: string
  readonly note: string
  readonly launchLine: string | null
}

const CANT_EDIT_CLAUSE = /\b(?:can't|can’t|cannot|can not)\s+edit\b/i

function sessionReason(reason: string, ownership: OwnershipSummary): string {
  const trimmed = reason.trim().replace(/\.+$/, '')
  if (ownership.kind !== 'app') return trimmed
  const kept = trimmed.split(/\s+—\s+|\.\s+/).filter((clause) => !CANT_EDIT_CLAUSE.test(clause))
  return kept.join('. ').trim().replace(/\.+$/, '')
}

/** The `SESSION REQUIRED` banner — names the fact that
 *  no agent picks it up and that the operator implements it in their own session. An app-owned repository runs the plan itself and asks per edit, so its note drops the terminal-only "can't edit" clause. */
export function sessionRequiredCopy(number: number, title: string, reason: string, ownership: OwnershipSummary): SessionRequiredCopy {
  const cleaned = sessionReason(reason, ownership)
  if (ownership.kind === 'app') {
    const ask = 'port runs it as usual and asks you in Needs you before each protected edit.'
    return {
      banner: 'This plan edits protected paths.',
      note: cleaned === '' ? ask : `${cleaned}. ${ask}`,
      launchLine: null,
    }
  }
  return {
    banner: "⚠️ You'll run this one yourself.",
    note: `The plan is marked session-required: ${cleaned}. Approving labels it \`plan approved\`, but no agent will ever pick it up — open a named session and implement #${String(number)} there.`,
    launchLine: `claude -n "#${String(number)}: ${title}"`,
  }
}

export function primaryApproveLabel(sessionRequired: boolean, ownership: OwnershipSummary): string {
  return sessionRequired && ownership.kind !== 'app' ? "Approve — I'll run it myself" : 'Approve'
}

export function feedbackHint(number: number): string {
  return `Posted as a comment on #${String(number)}, then the issue moves to \`plan changes requested\`. plan-agent reads your comment as the change request.`
}

interface ResultLines {
  readonly line: string
  readonly note: string | null
  readonly actions: readonly ('retry-label' | 'show-state' | 'try-again' | 'dismiss')[]
}

interface ResultCopy extends ResultLines {
  readonly tone: 'success' | 'error'
}

interface ResultParams {
  readonly number: number
  readonly decision: GateDecision
  readonly response: GateAnswerResponse
  readonly sessionRequired: boolean
  readonly ownership: OwnershipSummary
}

/** The result toast: `applied` is a success, every other outcome an error. */
export function resultCopy(params: ResultParams): ResultCopy {
  const { response } = params
  const applied = response.kind === 'answered' && (response.labels.kind === 'applied' || response.labels.kind === 'mirror-failed')
  return { ...resultLines(params), tone: applied ? 'success' : 'error' }
}

/** One line plus a note, exhaustive over `GateAnswerResponse` (the plan's
 *  own **Result step** table). `sessionRequired` only changes the `approve`/
 *  `applied` line's own wording — announce-instead-of-dispatch, rather than
 *  "a cockpit dispatches next". */
function resultLines(params: ResultParams): ResultLines {
  const { number, decision, response, sessionRequired, ownership } = params
  const n = String(number)

  switch (response.kind) {
    case 'refused': {
      const refusal = refusedVerdictCopy(number, response.verdict)
      return { line: refusal.line, note: refusal.note, actions: ['dismiss'] }
    }
    case 'preflight-failed':
      return { line: `Couldn't reach GitHub.`, note: response.message, actions: ['dismiss'] }
    case 'comment-failed':
      return {
        line: `Your feedback wasn't posted.`,
        note: response.comment.kind === 'write-failed' ? `${response.comment.stderr} Nothing was changed.` : 'Nothing was changed.',
        actions: ['try-again'],
      }
    case 'answered':
      return answeredCopy(n, decision, response, sessionRequired, ownership)
  }
}

/** The refusal line — reused both by an answer attempt's own `refused` arm
 *  and by the standalone Refused step (a preflight whose verdict was never
 *  `answerable` to begin with), so the two present identically. */
export function refusedVerdictCopy(number: number, verdict: Exclude<GateVerdict, { kind: 'answerable' }>): { readonly line: string; readonly note: string | null } {
  const n = String(number)
  switch (verdict.kind) {
    case 'not-found':
      return { line: `#${n} doesn't exist.`, note: 'The issue no longer exists.' }
    case 'not-an-issue':
      return { line: `#${n} is a pull request now.`, note: null }
    case 'not-at-plan-review':
      return { line: `#${n} is no longer at \`plan review\`.`, note: verdict.observed === null ? 'The ticket is not tracked.' : `It is at ${verdict.observed}.` }
  }
}

function answeredCopy(n: string, decision: GateDecision, response: Extract<GateAnswerResponse, { kind: 'answered' }>, sessionRequired: boolean, ownership: OwnershipSummary): ResultLines {
  const { comment, labels } = response

  if (labels.kind === 'applied') {
    if (decision === 'approve') {
      const line = `#${n} approved.`
      return { line, note: approvedNote(sessionRequired, ownership), actions: ['dismiss'] }
    }
    return { line: `#${n} moved to \`plan changes requested\`.`, note: 'Your feedback is on the issue.', actions: ['dismiss'] }
  }

  if (labels.kind === 'mirror-failed') return { line: `Plan answered for #${n}.`, note: `The GitHub label couldn't be updated — ${mirrorReason(labels.mirror)}.`, actions: ['dismiss'] }

  if (comment !== null && comment.kind === 'applied') {
    // The comment landed but the label swap itself aborted — presented
    // exactly as that, per the plan's own "fails toward saying precisely
    // what landed" rule.
    const detail = labelAbortDetail(labels)
    return { line: `Your feedback is posted on #${n}, but the label didn't move.`, note: `${detail} Nothing else was written.`, actions: ['retry-label', 'show-state'] }
  }

  return labelOnlyCopy(n, labels)
}

function approvedNote(sessionRequired: boolean, ownership: OwnershipSummary): string {
  if (sessionRequired && ownership.kind === 'app') return 'port dispatches implementation on its next poll and asks you in Needs you before each protected edit.'
  if (sessionRequired) return 'Session-required — you run implementation yourself instead of a dispatched agent.'
  return 'A cockpit assigned to you dispatches implementation on its next tick.'
}

function labelAbortDetail(labels: Extract<GateAnswerResponse, { kind: 'answered' }>['labels']): string {
  switch (labels.kind) {
    case 'precondition-failed':
      return labels.conflict.kind === 'precondition-failed'
        ? `Expected ${labels.conflict.expected.join(', ') || 'nothing'}; GitHub has ${labels.conflict.observed.join(', ') || 'nothing'}, read at ${labels.conflict.readAt}.`
        : ''
    case 'write-failed':
      return labels.stderr
    case 'ownership-unreadable':
      return 'This app no longer owns the repository.'
    case 'owned-by-terminal':
      return TERMINAL_OWNS_COPY
    case 'unresolvable-label':
      return `Check the following keys in .claude/port.config.json's labels: ${labels.keys.join(', ')}.`
    case 'verify-failed':
    case 'state-unsaved':
      return labels.message
    case 'item-unavailable':
      return 'The item is no longer available.'
    case 'mirror-failed':
      return mirrorReason(labels.mirror)
    case 'no-op':
    case 'applied':
      return ''
  }
}

function labelOnlyCopy(n: string, labels: Extract<GateAnswerResponse, { kind: 'answered' }>['labels']): ResultLines {
  switch (labels.kind) {
    case 'precondition-failed': {
      const detail =
        labels.conflict.kind === 'precondition-failed'
          ? `Expected ${labels.conflict.expected.join(', ') || 'nothing'}; GitHub has ${labels.conflict.observed.join(', ') || 'nothing'}, read at ${labels.conflict.readAt}.`
          : ''
      return { line: `#${n} moved while you were deciding.`, note: `${detail} Nothing was written.`.trim(), actions: ['show-state'] }
    }
    case 'no-op':
      return { line: `#${n} already carries that label.`, note: 'Nothing was written.', actions: ['dismiss'] }
    case 'ownership-unreadable':
      return { line: 'This app no longer owns the repository.', note: `${labels.path} can't be read (${labels.message}). Nothing was written.`, actions: ['dismiss'] }
    case 'owned-by-terminal':
      return { line: TERMINAL_OWNS_COPY, note: 'Nothing was written.', actions: ['dismiss'] }
    case 'write-failed':
      return { line: 'GitHub refused the write.', note: `${labels.stderr} Nothing else was changed.`, actions: ['dismiss'] }
    case 'verify-failed':
      return { line: `Couldn't re-read #${n} before writing.`, note: `${labels.message} Nothing was written.`, actions: ['dismiss'] }
    case 'item-unavailable':
      return { line: `Couldn't re-read #${n} before writing.`, note: 'The item is no longer available. Nothing was written.', actions: ['dismiss'] }
    case 'unresolvable-label':
      return { line: "This repository's label vocabulary doesn't resolve.", note: `Check the following keys in .claude/port.config.json's labels: ${labels.keys.join(', ')}.`, actions: ['dismiss'] }
    case 'state-unsaved':
      return { line: `Couldn't save the decision for #${n}.`, note: `${labels.message} Nothing was written.`, actions: ['dismiss'] }
    case 'applied':
    case 'mirror-failed':
      // Unreachable from this branch (handled above) — exhaustive for the
      // type checker only.
      return { line: '', note: null, actions: ['dismiss'] }
  }
}
