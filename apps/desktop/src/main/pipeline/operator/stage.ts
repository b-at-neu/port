// Every state write a stage session needs — claim, rollback, hand-back, next turn — as one typed ticket event through `writeEvent` and nowhere else.
import { accepts, actionOf, handbackRefusal, ticketEventOf } from '@/main/pipeline/transitions'
import { TERMINAL_OWNS_COPY } from '@/utils/pipeline/terminal-owns'
import { pullRequestNumberOf } from '@/utils/stage/handback-tokens'
import type { ReadyEntry } from '@/types/actions'
import type { ResolvedItem } from '@/types/github'
import { modeOfStage } from '@/types/stage-labels'
import type { StageEvent, StageTransitionResult, StateEvent } from '@/types/stage-labels'
import type { HandoffRefusal, TickActionable } from '@/types/tick'
import { stageHandbackIntent } from '@/main/pipeline/incidents/raise'
import type { StageSnapshot } from '@/types/dispatch'
import type { IncidentIntent } from '@/types/incidents'
import type { EventWriteRequest, WriteOutcome } from '@/types/writes'
import { stateMoved } from '@/types/writes'
import type { ItemRef } from '@/types/tracker'
import { mirrorVocabularyOf } from '@/utils/labels/display'
import { refKey, sameRef } from '@/utils/pipeline/item-ref'
import type { Ticket } from '@/utils/pipeline/ticket'
import { branchTicket } from '@/utils/tickets/pull-request'
import type { StateWriteContext } from '@/main/pipeline/context'
import { writeEvent } from '@/main/pipeline/state/writer'

type StageSubject = Pick<TickActionable, 'number' | 'kind' | 'agent' | 'stage'>

interface ApplyStageClaimParams {
  readonly entry: ReadyEntry
  readonly candidate: StageSubject & Pick<TickActionable, 'stackedOn'>
  /** The dispatcher's own pre-launch re-read of this item. */
  readonly resolved: ResolvedItem
  readonly auditDir: string
}

interface ApplyStageTransitionParams {
  readonly entry: ReadyEntry
  readonly record: StageSubject
  readonly event: StageEvent
  readonly auditDir: string
  /** Where a posted plan body's scratch `--body-file` is written. */
  readonly scratchDir: string
  /** The tick's view of the ticket, for the incident a `blocked` or `needsHuman` hand-back raises. */
  readonly snapshot?: StageSnapshot
}

function refused(reason: HandoffRefusal, retryable: boolean, detail: string | null = null): StageTransitionResult {
  return { kind: 'refused', reason, retryable, detail }
}

/** A `WriteOutcome` that is not `applied`/`no-op`, as the one refusal a hand-back reports; the four transient kinds are the only retryable ones. */
export function refusalOf(outcome: WriteOutcome): StageTransitionResult {
  switch (outcome.kind) {
    case 'precondition-failed':
      return refused('moved', false)
    case 'unresolvable-label':
      return refused('unresolvable-label', false, outcome.keys.join(', '))
    case 'write-failed':
      return refused('write-failed', true, outcome.stderr)
    case 'verify-failed':
      return refused('write-failed', true, outcome.message)
    case 'state-unsaved':
      return refused('write-failed', true, outcome.message)
    case 'ownership-unreadable':
      return refused('write-failed', true, outcome.message)
    case 'owned-by-terminal':
      return refused('write-failed', true, TERMINAL_OWNS_COPY)
    case 'item-unavailable':
      return refused('write-failed', true, 'the item could not be read')
    case 'applied':
    case 'no-op':
    case 'mirror-failed':
      return { kind: 'applied' }
  }
}

/** The label an event that lands on a human leaves the ticket under, for the incident it raises. */
function landedOn(event: StateEvent): 'blocked' | 'needsHuman' | null {
  if (event.kind === 'blocked') return 'blocked'
  return event.kind === 'handback' && (event.token === 'checks-pending' || event.token === 'escalated') ? 'needsHuman' : null
}

function requestFor(entry: ReadyEntry, subject: StageSubject, event: StateEvent, ticket: Ticket | null, resolved: ResolvedItem, incident: IncidentIntent | null): EventWriteRequest {
  return {
    ...(incident === null ? {} : { incident }),
    repoId: entry.id,
    repo: entry.config.repo,
    kind: subject.kind,
    number: subject.number,
    mirror: mirrorVocabularyOf(entry.config),
    event,
    expectedRev: ticket?.rev ?? null,
    assignees: { kind: 'exactly', logins: resolved.assignees },
    addAssignees: [],
    removeAssignees: [],
    action: actionOf(event),
  }
}

/** Trigger → in-flight, from the dispatcher's own re-read so the claim never makes a second read. */
export async function applyStageClaim(ctx: StateWriteContext, params: ApplyStageClaimParams): Promise<StageTransitionResult> {
  const { entry, candidate, resolved } = params
  const event = ticketEventOf(candidate.agent === 'impl' ? { kind: 'claim', stackedOn: candidate.stackedOn } : { kind: 'claim' }, modeOfStage(candidate.agent, candidate.stage))
  if (event === null) return { kind: 'applied' }
  const ticket = ctx.stores.pipelineState.ticket(entry.id, { kind: candidate.kind, number: candidate.number })
  const outcome = await writeEvent(ctx, { request: requestFor(entry, candidate, event, ticket, resolved, null), repoRoot: entry.path, ticketPrefix: entry.config.ticketPrefix, auditDir: params.auditDir })
  return stateMoved(outcome) ? { kind: 'applied' } : refusalOf(outcome)
}

function isOpenPullRequestOn(resolved: ResolvedItem | undefined, issueNumber: number, prefix: string): resolved is ResolvedItem {
  return resolved !== undefined && resolved.kind === 'pull-request' && resolved.state === 'OPEN' && branchTicket(prefix, resolved.headRefName) === issueNumber
}

/** Rollback, hand-back and next-turn writes: a fresh read first, then the table. A `pr-opened` hand-back is verified against the pull request it names before anything is written. */
export async function applyStageTransition(ctx: StateWriteContext, params: ApplyStageTransitionParams): Promise<StageTransitionResult> {
  const { entry, record, event } = params
  const mode = modeOfStage(record.agent, record.stage)
  const unusable = handbackRefusal(event, mode)
  if (unusable !== null) return refused(unusable, false, event.kind === 'outcome' && event.plan?.kind === 'missing' ? event.plan.detail : null)
  const handback = event.kind === 'outcome' || event.kind === 'adopt' ? event.handback : null
  const prNumber = mode === 'impl' && handback?.token === 'pr-opened' ? pullRequestNumberOf(handback.arg) : null

  const recordRef: ItemRef = { kind: record.kind, number: record.number }
  const prRef: ItemRef | null = prNumber === null ? null : { kind: 'pull-request', number: prNumber }
  const refs = prRef === null ? [recordRef] : [recordRef, prRef]
  const fetched = await ctx.tracker.readItemsByNumber({ repo: { owner: entry.config.owner, name: entry.config.name }, refs })
  if (!fetched.ok) return refused('write-failed', true, fetched.message)
  const itemsByRef = new Map(fetched.resolved.filter((r) => !fetched.unavailable.some((missing) => sameRef(missing, r))).map((r) => [refKey(r), r] as const))
  const resolved = itemsByRef.get(refKey(recordRef))
  if (resolved === undefined) return refused('write-failed', true, 'the item could not be read')

  if (prRef !== null && !isOpenPullRequestOn(itemsByRef.get(refKey(prRef)), record.number, entry.config.ticketPrefix)) return refused('pr-unverified', false)

  const ticketEvent = ticketEventOf(event, mode)
  if (ticketEvent === null) return { kind: 'applied' }
  const ticket = ctx.stores.pipelineState.ticket(entry.id, { kind: record.kind, number: record.number })
  if (ticket !== null && event.kind === 'outcome' && event.plan?.kind === 'read' && accepts(ticket, ticketEvent, { kind: record.kind, number: record.number }, entry.id)) {
    const posted = await ctx.tracker.postPlanBody({
      request: { repoId: entry.id, repo: entry.config.repo, kind: 'issue', number: record.number, body: event.plan.body, action: 'stage-handback-plan-body', scratchDir: params.scratchDir },
      repoRoot: entry.path,
      auditDir: params.auditDir,
    })
    if (!stateMoved(posted)) return refusalOf(posted)
  }

  const landed = landedOn(ticketEvent)
  const incident = params.snapshot === undefined || landed === null ? null : stageHandbackIntent({ key: landed, action: actionOf(ticketEvent) }, record.agent, record.number, params.snapshot.item, params.snapshot.at, entry.config.ticketPrefix)
  const write = (current: Ticket | null) => writeEvent(ctx, { request: requestFor(entry, record, ticketEvent, current, resolved, incident), repoRoot: entry.path, ticketPrefix: entry.config.ticketPrefix, auditDir: params.auditDir })
  let outcome = await write(ticket)
  if (outcome.kind === 'precondition-failed') {
    // The rev was read before two awaited GitHub reads, and a run change in between bumps it. One retry on the fresh rev, only when the table still accepts the event.
    const fresh = ctx.stores.pipelineState.ticket(entry.id, { kind: record.kind, number: record.number })
    if (fresh !== null && fresh.rev !== ticket?.rev && accepts(fresh, ticketEvent, { kind: record.kind, number: record.number }, entry.id)) outcome = await write(fresh)
  }
  return stateMoved(outcome) ? { kind: 'applied' } : refusalOf(outcome)
}
