import { gateSchema, queueReasonSchema, STAGES, STATUS_KINDS } from '@/utils/pipeline/ticket'
import type { Gate, QueueReason, Stage, Status, StatusKind, Ticket } from '@/utils/pipeline/ticket'
import { PHASE_KEYS } from '@/types/board'
import type { BoardColumnKey, Palette, PhaseKey, PhaseSegment, RowNeedsYouKind } from '@/types/board'
import type { StageAgent } from '@/types/tick'
import type { AssertEqual } from '@/types/assert-type'

export type StageStatus =
  | { readonly kind: 'queued'; readonly reason: QueueReason }
  | { readonly kind: 'waiting-on-you'; readonly gate: Gate }
  | { readonly kind: Exclude<StatusKind, 'queued' | 'waiting-on-you'> }

export interface TicketView {
  readonly stage: Stage
  readonly status: StageStatus
}

export interface StageRow {
  readonly name: string
  readonly phase: PhaseKey | null
  readonly needsYou: RowNeedsYouKind | null
  readonly palette: Palette | null
  readonly agent: StageAgent | null
  readonly attention: boolean
}

export const _statusAssignableToStageStatus: AssertEqual<[Status] extends [StageStatus] ? true : false, true> = true

function row(name: string, phase: PhaseKey, needsYou: RowNeedsYouKind | null, palette: Palette, agent: StageAgent | null, attention = false): StageRow {
  return { name, phase, needsYou, palette, agent, attention }
}

interface StageCells {
  readonly queued: StageRow
  readonly running: StageRow
  readonly waiting: StageRow
  readonly blocked: StageRow
}

function cellsOf({ queued, running, waiting, blocked }: StageCells): Record<StatusKind, StageRow> {
  return { queued, held: { ...queued, name: 'Held', agent: null }, running, 'waiting-on-you': waiting, blocked, done: row('Merged', 'merge', null, 'done', null) }
}

export const STAGE_TABLE: Readonly<Record<Stage, Readonly<Record<StatusKind, StageRow>>>> = {
  plan: cellsOf({
    queued: row('Queued', 'plan', null, 'plan', 'plan'),
    running: row('Planning', 'plan', null, 'plan', 'plan'),
    waiting: row('Plan review', 'plan', 'plan-review', 'plan', null),
    blocked: row('Blocked', 'plan', 'blocked', 'needs-you', null, true),
  }),
  implement: cellsOf({
    queued: row('Plan approved', 'implement', null, 'implement', 'impl'),
    running: row('Implementing', 'implement', null, 'implement', 'impl'),
    waiting: row('Needs you', 'implement', 'needs-human', 'needs-you', null, true),
    blocked: row('Blocked', 'implement', 'blocked', 'needs-you', null, true),
  }),
  review: cellsOf({
    queued: row('Waiting for review', 'review', null, 'review', 'review'),
    running: row('Reviewing', 'review', null, 'review', 'review'),
    waiting: row('Needs you', 'review', 'needs-human', 'needs-you', null, true),
    blocked: row('Blocked', 'review', 'blocked', 'needs-you', null, true),
  }),
  revise: cellsOf({
    queued: row('Ready to revise', 'revision', null, 'revise', 'revise'),
    running: row('Revising', 'revision', null, 'revise', 'revise'),
    waiting: row('Needs you', 'revision', 'needs-human', 'needs-you', null, true),
    blocked: row('Blocked', 'revision', 'blocked', 'needs-you', null, true),
  }),
  refresh: cellsOf({
    queued: row('Ready to refresh', 'revision', null, 'refresh', 'revise'),
    running: row('Refreshing', 'revision', null, 'refresh', 'revise'),
    waiting: row('Needs you', 'revision', 'needs-human', 'needs-you', null, true),
    blocked: row('Blocked', 'revision', 'blocked', 'needs-you', null, true),
  }),
  merge: cellsOf({
    queued: row('Ready to merge', 'merge', null, 'done', null),
    running: row('Ready to merge', 'merge', null, 'done', null),
    waiting: row('Ready to merge', 'merge', 'ready-to-merge', 'done', null),
    blocked: row('Blocked', 'merge', 'blocked', 'needs-you', null, true),
  }),
}

export const STAGE_COLUMN: Readonly<Record<Stage, BoardColumnKey>> = { plan: 'plan', implement: 'implement', review: 'review', revise: 'revise', refresh: 'revise', merge: 'merge' }

const QUEUE_REFINE: Readonly<Partial<Record<Stage, Readonly<Partial<Record<QueueReason, Partial<StageRow>>>>>>> = {
  plan: { 'changes-requested': { name: 'Replanning' } },
}

const GATE_REFINE: Readonly<Record<Gate, Partial<StageRow>>> = {
  'plan-approval': { needsYou: 'plan-review' },
  merge: { needsYou: 'ready-to-merge' },
  escalation: { name: 'Needs you', needsYou: 'needs-human', palette: 'needs-you', attention: true },
  question: { name: 'Needs you', needsYou: null, palette: 'needs-you', attention: true },
  permission: { name: 'Needs you', needsYou: null, palette: 'needs-you', attention: true },
  interrupted: { name: 'Needs you', needsYou: null, palette: 'needs-you', attention: true },
}

export const PHASE_TABLE: Readonly<Record<PhaseKey, { readonly name: string; readonly palette: Palette }>> = {
  plan: { name: 'Planning', palette: 'plan' },
  implement: { name: 'Implementing', palette: 'implement' },
  review: { name: 'Reviewing', palette: 'review' },
  revision: { name: 'Revising', palette: 'revise' },
  merge: { name: 'Ready to merge', palette: 'done' },
}

const UNSTAGED_ROW: StageRow = { name: 'Unstaged', phase: null, needsYou: null, palette: null, agent: null, attention: false }

export type StagedRow = StageRow & { readonly palette: Palette }

export function stageRowOf(view: TicketView): StagedRow
export function stageRowOf(view: TicketView | null): StageRow
export function stageRowOf(view: TicketView | null): StageRow {
  if (view === null) return UNSTAGED_ROW
  const { stage, status } = view
  const cell = STAGE_TABLE[stage][status.kind]
  if (status.kind === 'queued') return { ...cell, ...QUEUE_REFINE[stage]?.[status.reason] }
  if (status.kind === 'waiting-on-you') return { ...cell, ...GATE_REFINE[status.gate] }
  return cell
}

export function stageNameOf(view: TicketView | null): string {
  return stageRowOf(view).name
}

export function phaseOf(view: TicketView | null): PhaseKey | null {
  return stageRowOf(view).phase
}

/** The phase a history event moved the ticket into, `null` for an event that did not move it. */
export function phaseOfEvent(event: { readonly to: { readonly stage: Stage; readonly status: StatusKind } | null }): PhaseKey | null {
  return event.to === null ? null : STAGE_TABLE[event.to.stage][event.to.status].phase
}

export function waitsOnYou(view: TicketView | null, autoApproving: boolean): boolean {
  return view?.status.kind === 'waiting-on-you' && !autoApproving
}

/** A ticket's kanban column is its stage's alone: no status, gate, block or session moves it. */
export function columnOf(view: TicketView): BoardColumnKey {
  return STAGE_COLUMN[view.stage]
}

export function needsYouKindOf(view: TicketView | null, autoApproving: boolean): RowNeedsYouKind | null {
  return autoApproving ? null : stageRowOf(view).needsYou
}

export function phaseSegmentsOf(view: TicketView | null): readonly PhaseSegment[] {
  if (view?.status.kind === 'done') return PHASE_KEYS.map((phase) => ({ phase, state: 'complete' as const, palette: 'done' as const }))

  const { phase: current, palette, attention } = stageRowOf(view)
  const currentPos = current !== null ? PHASE_KEYS.indexOf(current) : -1

  return PHASE_KEYS.map((phase, index): PhaseSegment => {
    if (current === null || index > currentPos) return { phase, state: 'pending', palette: null }
    if (index < currentPos) return { phase, state: 'finished', palette: PHASE_TABLE[phase].palette }
    return { phase, state: attention ? 'current-attention' : 'current-working', palette }
  })
}

const UNSTAGED_RANK = Number.MAX_SAFE_INTEGER

export function stageGroupOf(view: TicketView | null): { readonly key: string; readonly rank: number } {
  if (view === null) return { key: 'unstaged', rank: UNSTAGED_RANK }
  const { stage, status } = view
  const detail = status.kind === 'queued' ? status.reason : status.kind === 'waiting-on-you' ? status.gate : null
  const detailRank = status.kind === 'queued' ? queueReasonSchema.options.indexOf(status.reason) : status.kind === 'waiting-on-you' ? gateSchema.options.indexOf(status.gate) : 0
  return {
    key: detail === null ? `${stage}:${status.kind}` : `${stage}:${status.kind}:${detail}`,
    rank: STAGES.indexOf(stage) * 10_000 + STATUS_KINDS.indexOf(status.kind) * 100 + detailRank,
  }
}

/** The view of a ticket — its stage and the identifying part of its status, which is all an operator action's `expected` compares. */
export function ticketViewOf(ticket: { readonly stage: Stage; readonly status: Status }): TicketView {
  const { stage, status } = ticket
  if (status.kind === 'queued') return { stage, status: { kind: 'queued', reason: status.reason } }
  if (status.kind === 'waiting-on-you') return { stage, status: { kind: 'waiting-on-you', gate: status.gate } }
  return { stage, status: { kind: status.kind } }
}

/** Where an item's ticket stands, `null` for an untracked one. A merged item still reads `done` while its ticket has not yet caught up. */
export function ticketViewOfItem(item: { readonly ticket: Ticket | null; readonly mergedAt: string | null }): TicketView | null {
  if (item.mergedAt !== null) return { stage: 'merge', status: { kind: 'done' } }
  return item.ticket === null ? null : ticketViewOf(item.ticket)
}

export function agentStage(agent: StageAgent): Stage {
  return STAGES.find((stage) => STAGE_TABLE[stage].running.agent === agent) ?? 'plan'
}

export function stageRunsAgent(stage: Stage, agent: StageAgent): boolean {
  return STAGE_TABLE[stage].running.agent === agent
}

/** The stage a live agent is running: the ticket's own when it runs that agent (a refresh runs on the revise agent), else the agent's first stage. */
export function liveStageOf(agent: StageAgent, ticketStage: Stage | null): Stage {
  return ticketStage !== null && stageRunsAgent(ticketStage, agent) ? ticketStage : agentStage(agent)
}

export function liveStageName(agent: StageAgent, ticketStage: Stage | null): string {
  return STAGE_TABLE[liveStageOf(agent, ticketStage)].running.name
}

/** A dispatched row's name always comes from the ticket's own stage, the table its colour and column read; the live agent only says whether that stage is already running. */
export function dispatchedStageName(view: TicketView, agent: StageAgent): string {
  return stageRunsAgent(view.stage, agent) ? STAGE_TABLE[view.stage].running.name : stageNameOf(view)
}

export function agentStageName(agent: StageAgent): string {
  return STAGE_TABLE[agentStage(agent)].running.name
}

export function agentPhase(agent: StageAgent): PhaseKey {
  return STAGE_TABLE[agentStage(agent)].running.phase ?? 'plan'
}
