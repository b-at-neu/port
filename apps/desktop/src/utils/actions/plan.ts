// Pure action derivation — decides whether an action applies and the move it makes; `main/pipeline/operator/apply.ts` turns the move into a ticket event and writes.
import type { ReconciledItem } from '@/types/state'
import { OVERRIDE_STAGES } from '@/types/actions'
import type { ActionAvailability, ActionPlan, ActionRefusal, OperatorAction, OperatorMove, OverrideAvailability } from '@/types/actions'
import { overrideNext } from '@/utils/actions/override'
import type { TicketView } from '@/utils/pipeline/stages'
import { heldVerdictOf } from '@/utils/pipeline/verdict'

function notApplicable(): ActionAvailability {
  return { available: false, reason: 'not-applicable' }
}

function available(move: OperatorMove | null, addAssignees: readonly string[]): ActionAvailability {
  const plan: ActionPlan = { move, addAssignees }
  return { available: true, plan }
}

/** Called only after ownership has already passed, so `item.assignees` is always `[]` or exactly `[viewer]`. */
export function addAssigneesOf(item: Pick<ReconciledItem, 'assignees'>, viewer: string): readonly string[] {
  return item.assignees.length === 0 ? [viewer] : []
}

/** Anything in flight or waiting its turn can be held, except a ticket already held by a pause. */
function holdPlan(view: TicketView | null, paused: boolean, assign: readonly string[]): ActionAvailability {
  const kind = view?.status.kind
  return kind === 'queued' || kind === 'running' || kind === 'blocked' || (kind === 'held' && !paused) ? available({ kind: 'hold' }, assign) : notApplicable()
}

/** Only a paused ticket offers resume; the view's `held` cannot tell a pause from another hold, so the item's record says. */
function resumePlan(view: TicketView | null, paused: boolean, assign: readonly string[]): ActionAvailability {
  return view?.status.kind === 'held' && paused ? available({ kind: 'resume' }, assign) : notApplicable()
}

/** Deliberately not ownership-gated: gate is protective and convergent, and refusing it on ownership would leave a pull request merging ungated. */
function gatePlan(item: ReconciledItem, approvalGate: boolean): ActionAvailability {
  if (!approvalGate) return notApplicable()
  if (item.kind !== 'pull-request') return notApplicable()
  if (item.ticket !== null) return notApplicable()
  return available(null, [])
}

/** A pull request waiting its turn at review or revise, or an approved one waiting on the merge. */
function refreshPlan(view: TicketView | null, item: ReconciledItem, assign: readonly string[]): ActionAvailability {
  if (item.kind !== 'pull-request' || view === null) return notApplicable()
  const { stage, status } = view
  const waits = (stage === 'review' || stage === 'revise') && status.kind === 'queued'
  const approved = stage === 'merge' && status.kind === 'waiting-on-you' && status.gate === 'merge'
  return waits || approved ? available({ kind: 'refresh' }, assign) : notApplicable()
}

export interface ActionsForParams {
  readonly view: TicketView | null
  readonly item: ReconciledItem
  readonly viewer: string | null
  readonly approvalGate: boolean
}

/** The ownership prelude every operator write shares: an unknown viewer, or an assignee set that is not empty or exactly `[viewer]`, refuses. */
export function ownershipRefusal(item: Pick<ReconciledItem, 'assignees'>, viewer: string | null): ActionRefusal | null {
  if (viewer === null) return 'viewer-unknown'
  return item.assignees.length === 0 || (item.assignees.length === 1 && item.assignees[0] === viewer) ? null : 'not-owned'
}

/** Every action's availability for one item. `gate` runs its own ownership-free check; the rest refuse by `ownershipRefusal`. */
function refusedRecovery(reason: ActionRefusal, item: ReconciledItem, approvalGate: boolean): Readonly<Record<OperatorAction, ActionAvailability>> {
  const refused: ActionAvailability = { available: false, reason }
  return { hold: refused, resume: refused, gate: gatePlan(item, approvalGate), refresh: refused }
}

export function actionsFor(params: ActionsForParams): Readonly<Record<OperatorAction, ActionAvailability>> {
  const { view, item, viewer, approvalGate } = params
  const refusal = ownershipRefusal(item, viewer)
  if (refusal !== null || viewer === null) return refusedRecovery(refusal ?? 'viewer-unknown', item, approvalGate)
  const assign = addAssigneesOf(item, viewer)
  const paused = item.ticket?.status.kind === 'held' && item.ticket.status.on === 'paused'
  return {
    hold: holdPlan(view, paused, assign),
    resume: resumePlan(view, paused, assign),
    gate: gatePlan(item, approvalGate),
    refresh: refreshPlan(view, item, assign),
  }
}

export interface OverrideForParams {
  readonly view: TicketView | null
  readonly item: Pick<ReconciledItem, 'assignees' | 'ticket' | 'reviews' | 'headRefOid'>
  readonly viewer: string | null
}

/** `overrideNext` only reads the instant to stamp a queue entry, which availability never uses. */
const AVAILABILITY_AT = new Date(0).toISOString()

/** The stages an override may move this item to. An untracked or finished ticket has none, so it is `not-applicable`. */
export function overrideFor(params: OverrideForParams): OverrideAvailability {
  const { view, item, viewer } = params
  const refusal = ownershipRefusal(item, viewer)
  if (refusal !== null || viewer === null) return { available: false, reason: refusal ?? 'viewer-unknown' }
  const ticket = item.ticket
  if (ticket === null || view === null || view.status.kind === 'done') return { available: false, reason: 'not-applicable' }
  const targets = OVERRIDE_STAGES.filter((to) => overrideNext(ticket, to, AVAILABILITY_AT) !== null)
  return targets.length === 0 ? { available: false, reason: 'not-applicable' } : { available: true, targets, addAssignees: addAssigneesOf(item, viewer), approvedHead: heldVerdictOf(item) !== null }
}
