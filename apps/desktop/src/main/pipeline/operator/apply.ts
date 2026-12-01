import { mirrorVocabularyOf } from '@/utils/labels/display'
import type { StateWriteContext } from '@/main/pipeline/context'
import { writeEvent } from '@/main/pipeline/state/writer'
import { actionsFor, addAssigneesOf, ownershipRefusal } from '@/utils/actions/plan'
import type { ActionRefusal, ItemActionRefusal, ItemActionResult, OperatorMove } from '@/types/actions'
import type { Dispatcher } from '@/types/dispatch'
import { stageNameOf, ticketViewOf } from '@/utils/pipeline/stages'
import type { TicketView } from '@/utils/pipeline/stages'
import type { Ticket } from '@/utils/pipeline/ticket'
import type { RepoId } from '@/utils/repos'
import type { BoardSnapshot } from '@/types/board'
import type { IncidentIntent } from '@/types/incidents'
import type { ReconciledItem, RepositoryState } from '@/types/state'
import type { AssigneeExpectation, WriteOutcome } from '@/types/writes'
import type { ApplyItemActionParams, ItemActionRequest, ReadyEntry } from '@/types/actions'

export function findRepoState(snapshot: BoardSnapshot, repoId: RepoId): Extract<RepositoryState, { readonly ok: true }> | null {
  const state = snapshot.state.repositories.find((repository) => repository.repoId === repoId)
  return state !== undefined && state.ok ? state : null
}

function findItem(repoState: Extract<RepositoryState, { readonly ok: true }>, kind: ItemActionRequest['kind'], number: number): ReconciledItem | null {
  return repoState.items.find((item) => item.kind === kind && item.number === number) ?? null
}

/** The ticket as the store holds it right now, which a snapshot may already trail. */
export function liveTicketOf(ctx: StateWriteContext, repoId: RepoId, kind: ItemActionRequest['kind'], number: number): Ticket | null {
  return ctx.stores.pipelineState.ticket(repoId, { kind, number })
}

/** Whether a request's view still names where the ticket stands: stage, status kind, and the reason or gate that tells two statuses of one kind apart. */
export function viewMatches(expected: TicketView | null, ticket: Ticket | null): boolean {
  if (expected === null || ticket === null) return expected === null && ticket === null
  const observed = ticketViewOf(ticket)
  if (expected.stage !== observed.stage || expected.status.kind !== observed.status.kind) return false
  if (expected.status.kind === 'queued' && observed.status.kind === 'queued') return expected.status.reason === observed.status.reason
  if (expected.status.kind === 'waiting-on-you' && observed.status.kind === 'waiting-on-you') return expected.status.gate === observed.status.gate
  return true
}

export function movedResult(expected: TicketView | null, observed: TicketView | null | 'gone'): { readonly ok: false; readonly reason: 'moved'; readonly expected: string; readonly observed: string } {
  return {
    ok: false,
    reason: 'moved',
    expected: expected === null ? 'no stage' : stageNameOf(expected),
    observed: observed === 'gone' ? 'no longer tracked' : observed === null ? 'no stage' : stageNameOf(observed),
  }
}

/** Called only after ownership has passed, so `item.assignees` is always `[]` or exactly `[viewer]`. */
export function assigneesOf(item: Pick<ReconciledItem, 'assignees'>, viewer: string): AssigneeExpectation {
  return item.assignees.length === 0 ? { kind: 'unassigned' } : { kind: 'exactly', logins: [viewer] }
}

export interface MoveWrite {
  readonly entry: ReadyEntry
  readonly kind: ItemActionRequest['kind']
  readonly number: number
  readonly ticket: Ticket
  readonly move: OperatorMove
  readonly actor: string | null
  readonly assignees: AssigneeExpectation
  readonly addAssignees: readonly string[]
  readonly auditDir: string
  /** The audit action when it is not the move's own name. */
  readonly action?: string
  readonly incident?: IncidentIntent
}

/** One operator move through the writer: the table commit under the ticket's `rev`, then the display mirror. */
export function writeMove(ctx: StateWriteContext, p: MoveWrite): Promise<WriteOutcome> {
  return writeEvent(ctx, {
    request: {
      ...(p.incident === undefined ? {} : { incident: p.incident }),
      repoId: p.entry.id,
      repo: p.entry.config.repo,
      kind: p.kind,
      number: p.number,
      mirror: mirrorVocabularyOf(p.entry.config),
      event: { kind: 'operator', move: p.move, actor: p.actor },
      expectedRev: p.ticket.rev,
      assignees: p.assignees,
      addAssignees: p.addAssignees,
      removeAssignees: [],
      action: p.action ?? p.move.kind,
    },
    repoRoot: p.entry.path,
    ticketPrefix: p.entry.config.ticketPrefix,
    auditDir: p.auditDir,
  })
}

/** The one operator write with no ticket to move: it takes an untracked pull request into the pipeline. */
function writeGate(ctx: StateWriteContext, entry: ReadyEntry, request: ItemActionRequest, auditDir: string): Promise<WriteOutcome> {
  return writeEvent(ctx, {
    request: {
      repoId: entry.id,
      repo: entry.config.repo,
      kind: request.kind,
      number: request.number,
      mirror: mirrorVocabularyOf(entry.config),
      event: { kind: 'gate', issue: null },
      expectedRev: null,
      assignees: { kind: 'any' },
      addAssignees: [],
      removeAssignees: [],
      action: 'gate',
    },
    repoRoot: entry.path,
    ticketPrefix: entry.config.ticketPrefix,
    auditDir,
  })
}

/** The ctx the operator writes need beyond the state writer: the dispatcher's way to end a live session, and its status for whether a queued ticket starts now. */
export type OperatorWriteContext = StateWriteContext & { readonly live: { readonly dispatcher: Pick<Dispatcher, 'stopFor' | 'status'> } }

export interface OperatorTarget {
  readonly repoState: Extract<RepositoryState, { readonly ok: true }>
  readonly item: ReconciledItem
  /** The live store ticket, which the request's view already matched. */
  readonly ticket: Ticket | null
  readonly view: TicketView | null
}

/** The prelude every operator write shares: repository, item, then the live ticket checked against what the renderer saw — all before any session is touched. */
export function resolveOperatorTarget(ctx: StateWriteContext, params: { readonly request: Pick<ItemActionRequest, 'kind' | 'number' | 'expected'>; readonly snapshot: BoardSnapshot; readonly entry: ReadyEntry }): OperatorTarget | ItemActionRefusal {
  const { request, snapshot, entry } = params
  const repoState = findRepoState(snapshot, entry.id)
  if (repoState === null) return { ok: false, reason: 'repo-unavailable' }

  const item = findItem(repoState, request.kind, request.number)
  if (item === null) return movedResult(request.expected, 'gone')

  const ticket = liveTicketOf(ctx, entry.id, request.kind, request.number)
  if (!viewMatches(request.expected, ticket)) return movedResult(request.expected, ticket === null ? null : ticketViewOf(ticket))
  return { repoState, item, ticket, view: ticket === null ? null : ticketViewOf(ticket) }
}

/** Maps an unavailable plan to the typed refusal; `not-applicable` after the view matched is a client bug, not a race. */
export function refusalOf(reason: ActionRefusal, item: ReconciledItem, what: string): ItemActionRefusal {
  if (reason === 'viewer-unknown') return { ok: false, reason: 'viewer-unknown' }
  if (reason === 'not-owned') return { ok: false, reason: 'not-owned', owners: item.assignees }
  throw new Error(what)
}

/** Internal recovery's re-queue of a running ticket whose session already ended. Not an operator action, so it never closes a session and offers no availability. */
export async function applyRetry(ctx: StateWriteContext, params: { readonly request: Pick<ItemActionRequest, 'kind' | 'number' | 'expected'> & { readonly repoId: RepoId }; readonly snapshot: BoardSnapshot; readonly entry: ReadyEntry; readonly auditDir: string }): Promise<ItemActionResult> {
  const { request, snapshot, entry, auditDir } = params
  const target = resolveOperatorTarget(ctx, { request, snapshot, entry })
  if ('ok' in target) return target
  const { repoState, item, ticket } = target
  const refusal = ownershipRefusal(item, repoState.viewer)
  if (refusal !== null) return refusalOf(refusal, item, 'unreachable')
  if (ticket === null || ticket.status.kind !== 'running' || repoState.viewer === null) throw new Error(`'retry' is not applicable to ${request.kind} #${String(request.number)}`)

  const outcome = await writeMove(ctx, { entry, kind: request.kind, number: request.number, ticket, move: { kind: 'retry' }, actor: repoState.viewer, assignees: assigneesOf(item, repoState.viewer), addAssignees: addAssigneesOf(item, repoState.viewer), auditDir })
  return { ok: true, outcome, ended: false }
}

export async function applyItemAction(ctx: OperatorWriteContext, params: ApplyItemActionParams): Promise<ItemActionResult> {
  const { request, snapshot, entry, auditDir } = params
  const target = resolveOperatorTarget(ctx, { request, snapshot, entry })
  if ('ok' in target) return target
  const { repoState, item, ticket, view } = target

  const availability = actionsFor({ view, item: { ...item, ticket }, viewer: repoState.viewer, approvalGate: repoState.approvalGate })[request.action]
  if (!availability.available) return refusalOf(availability.reason, item, `'${request.action}' is not applicable to ${request.kind} #${String(request.number)}`)

  const { move, addAssignees } = availability.plan
  if (move === null) return { ok: true, outcome: await writeGate(ctx, entry, request, auditDir), ended: false }
  if (ticket === null || repoState.viewer === null) throw new Error(`'${request.action}' needs a tracked ticket for ${request.kind} #${String(request.number)}`)

  const ended = move.kind === 'hold' ? await ctx.live.dispatcher.stopFor(entry.id, request.number) : false
  const outcome = await writeMove(ctx, { entry, kind: request.kind, number: request.number, ticket, move, actor: repoState.viewer, assignees: assigneesOf(item, repoState.viewer), addAssignees, auditDir })
  return { ok: true, outcome, ended }
}
