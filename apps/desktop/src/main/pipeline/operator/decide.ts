import { decisionPlan, decisionsFor, escalationOf, isCycleCapEscalation, picksProblem, reviseNoteProblem } from '@/utils/actions/decide'
import { changesRequestedBody, gateClearedBody } from '@/utils/actions/bodies'
import type { ApplyItemDecisionParams, ItemDecisionResult, RebaseDecision, RebasePick } from '@/types/actions'
import { ticketViewOf } from '@/utils/pipeline/stages'
import type { ReconciledItem } from '@/types/state'
import type { WriteOutcome } from '@/types/writes'
import type { StateWriteContext } from '@/main/pipeline/context'
import { findRepoState, liveTicketOf, movedResult, viewMatches, writeMove } from '@/main/pipeline/operator/apply'

function findItem(repoState: ReturnType<typeof findRepoState>, number: number): ReconciledItem | null {
  if (repoState === null) return null
  return repoState.items.find((item) => item.number === number) ?? null
}

// Fixed order: find the item, refuse moved, check availability, validate a
// revise note, post the comment, then write the move.
export async function applyItemDecision(ctx: StateWriteContext, params: ApplyItemDecisionParams): Promise<ItemDecisionResult> {
  const { request, snapshot, entry, auditDir, scratchDir, liveStage } = params
  const repoState = findRepoState(snapshot, entry.id)
  if (repoState === null) return { ok: false, reason: 'repo-unavailable' }

  const found = findItem(repoState, request.number)
  if (found === null) return movedResult(request.expected, 'gone')

  const ticket = liveTicketOf(ctx, entry.id, found.kind, request.number)
  if (ticket === null || !viewMatches(request.expected, ticket)) return movedResult(request.expected, ticket === null ? null : ticketViewOf(ticket))
  const item: ReconciledItem = { ...found, ticket }

  const availability = decisionsFor({ view: ticketViewOf(ticket), item, viewer: repoState.viewer, reviewCycleCap: repoState.reviewCycleCap, liveStage })[request.decision]
  if (!availability.available) {
    if (availability.reason === 'viewer-unknown') return { ok: false, reason: 'viewer-unknown' }
    if (availability.reason === 'not-owned') return { ok: false, reason: 'not-owned', owners: item.assignees }
    if (availability.reason === 'not-applicable') {
      throw new Error(`'${request.decision}' is not applicable to item #${String(request.number)}`)
    }
    return { ok: false, reason: 'refused', refusal: availability.reason }
  }
  if (request.decision === 'unblock') {
    const isIssueRoute = request.route === 'plan' || request.route === 'implementation'
    if (isIssueRoute !== (item.kind === 'issue')) {
      throw new Error(`unblock route '${String(request.route)}' does not fit ${item.kind} #${String(request.number)}`)
    }
  }

  if (request.decision === 'unblock' && 'routes' in availability.context && (request.route === null || !availability.context.routes.includes(request.route))) {
    return { ok: false, reason: 'refused', refusal: 'route-unavailable' }
  }

  const headRefOid = 'headRefOid' in availability.context ? availability.context.headRefOid : null
  if (request.decision === 'revise') {
    if (request.note === null || headRefOid === null) throw new Error(`'revise' requires a note and a head SHA for #${String(request.number)}`)
    const problem = reviseNoteProblem(request.note, headRefOid)
    if (problem !== null) return { ok: false, reason: 'refused', refusal: 'note-invalid', problem }
  }
  const unblockNote = request.decision === 'unblock' && request.note !== null && request.note.trim() !== '' ? request.note : null
  if (unblockNote !== null) {
    const problem = headRefOid === null ? 'no-head' : reviseNoteProblem(unblockNote, headRefOid)
    if (problem !== null) return { ok: false, reason: 'refused', refusal: 'note-invalid', problem }
  }

  const decisions = 'decisions' in availability.context ? availability.context.decisions : []
  const picks = request.picks ?? []
  const picksIssue = picksRefusal(decisions, picks)
  if (picksIssue !== null) return { ok: false, reason: 'refused', refusal: 'picks-invalid', problem: picksIssue }

  const viewer = repoState.viewer
  if (viewer === null) return { ok: false, reason: 'viewer-unknown' }

  let comment: WriteOutcome | null = null
  if (!request.skipComment) {
    const capped = 'cyclesUsed' in availability.context && availability.context.cyclesUsed >= availability.context.cap
    const noteBody = unblockNote === null ? null : changesRequestedBody(headRefOid ?? '', viewer, unblockNote, 'escalation')
    // The grant goes last: the cap lifts only for a grant newer than the last review cycle.
    const reviseGrant = request.decision === 'revise' && 'grantsCycle' in availability.context && availability.context.grantsCycle ? gateClearedBody('revision', viewer, { cycleGrant: true }) : null
    const bodies = [noteBody, commentBody(request, item, decisions, picks, headRefOid, capped, viewer), reviseGrant].filter((body) => body !== null)
    for (const body of bodies) {
      comment = await ctx.tracker.postComment({
        request: { repoId: entry.id, repo: entry.config.repo, kind: item.kind, number: request.number, body, action: request.decision, scratchDir },
        repoRoot: entry.path,
        auditDir,
      })
      if (comment.kind !== 'applied') return { ok: false, reason: 'comment-failed', comment }
    }
  }

  const labels = await writeMove(ctx, {
    entry,
    kind: item.kind,
    number: request.number,
    ticket,
    move: decisionPlan(request.decision, request.route),
    actor: viewer,
    assignees: { kind: 'exactly', logins: [viewer] },
    addAssignees: [],
    auditDir,
  })
  return { ok: true, comment, labels }
}

function commentBody(request: ApplyItemDecisionParams['request'], item: ReconciledItem, decisions: readonly RebaseDecision[], picks: readonly RebasePick[], headRefOid: string | null, capped: boolean, by: string): string | null {
  if (request.decision === 'grant') return gateClearedBody('revision', by, { cycleGrant: true })
  if (request.decision === 'unblock') {
    if (request.route === 'refresh') return null
    if (request.route === 'plan' || request.route === 'implementation') return gateClearedBody(request.route, by)
    const cycleGrant = request.route === 'revision' && (capped || isCycleCapEscalation(item.comments))
    const reviewGrant = request.route === 'review' && escalationOf(item.comments).cause === 'sha-cap'
    return gateClearedBody(request.route ?? 'review', by, { cycleGrant, reviewGrant, rebaseDecisions: chosenOptions(decisions, picks) })
  }
  return changesRequestedBody(headRefOid ?? '', by, request.note ?? '', 'approval')
}

function picksRefusal(decisions: readonly RebaseDecision[], picks: readonly RebasePick[]): string | null {
  if (decisions.length === 0) return picks.length === 0 ? null : 'unexpected'
  return picksProblem(decisions, picks)
}

// Path and label come from main's own parse; the renderer only ever chose letters.
function chosenOptions(decisions: readonly RebaseDecision[], picks: readonly RebasePick[]) {
  return decisions.map((decision) => {
    const letter = picks.find((pick) => pick.id === decision.id)?.letter ?? ''
    return { id: decision.id, path: decision.path, letter, label: decision.options.find((option) => option.letter === letter)?.label ?? '' }
  })
}
