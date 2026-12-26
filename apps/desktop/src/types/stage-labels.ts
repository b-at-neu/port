// Renderer-safe shapes for the state writes the app makes on a stage session's behalf: claim, rollback, hand-back and the next turn after a block.
import type { OperatorMove } from '@/types/actions'
import type { SessionKey } from '@/types/hosting'
import type { StageHandback, StageOutcome, StageOutcomeKind } from '@/types/stage-session'
import type { HandoffRefusal, StageAgent } from '@/types/tick'
import type { InterruptedReason, Run, RunAsking, Stage, StagePlanFile, Ticket } from '@/utils/pipeline/ticket'

/** `revise` split by its trigger: a refresh runs the same agent against a different set of labels and tokens. */
export type StageMode = StageAgent | 'refresh'

/** The ticket stage a mode works on. */
export function stageOfMode(mode: StageMode): Stage {
  return mode === 'impl' ? 'implement' : mode
}

/** The mode an agent works in at a stage: only a refresh runs the revise agent under its own mode. */
export function modeOfStage(agent: StageAgent, stage: Stage): StageMode {
  return stage === 'refresh' ? 'refresh' : agent
}

export type StageEvent =
  /** `stackedOn` is written onto an implement claim: the ticket it stacks on, or `null` to start from the integration branch. */
  | { readonly kind: 'claim'; readonly stackedOn?: number | null }
  | { readonly kind: 'rollback' }
  | { readonly kind: 'resumed-turn' }
  /** A plan session opened its review card: the ticket waits on the operator while the session stays live. */
  | { readonly kind: 'plan-presented' }
  /** The operator kept editing on the card: the plan session carries on. */
  | { readonly kind: 'plan-reopened' }
  /** The operator replaced the plan under review with a new session on `models.plan`. */
  | { readonly kind: 'plan-replanned'; readonly reason: string; readonly actor: string | null }
  /** A hand-back the finished work already implies, read from GitHub rather than from a session. */
  | { readonly kind: 'adopt'; readonly handback: StageHandback }
  /** `plan` is `null` for every outcome except a completed `plan-written`. */
  | { readonly kind: 'outcome'; readonly outcome: StageOutcomeKind; readonly handback: StageHandback | null; readonly plan: StagePlanFile | null }

/** One change to a run the table applies to the ticket that holds it; none of them writes a history row. */
export type RunChange =
  | { readonly kind: 'session'; readonly claudeSessionId: string }
  | { readonly kind: 'joined'; readonly at: string }
  | { readonly kind: 'handback'; readonly outcome: StageOutcome }
  | { readonly kind: 'ended'; readonly outcome: StageOutcome | null }
  | { readonly kind: 'interrupted'; readonly reason: InterruptedReason; readonly detail: string | null; readonly resetsAt: string | null; readonly costUsd: number | null; readonly outcome: StageOutcome | null }
  | { readonly kind: 'resumed'; readonly sessionKey: SessionKey }
  | { readonly kind: 'asking'; readonly asking: RunAsking | null }
  | { readonly kind: 'plan'; readonly plan: StagePlanFile }
  | { readonly kind: 'cleared' }
  | { readonly kind: 'leftover-discarded' }
  | { readonly kind: 'quit' }

/** A change to one of a ticket's runs. It writes no history row and never moves the ticket. */
export type RunEvent = { readonly kind: 'run-start'; readonly run: Run } | { readonly kind: 'run'; readonly runId: string; readonly change: RunChange }

/** One typed change to a ticket's own state; the transition table turns it into a new ticket and a history row. */
export type StateEvent =
  | { readonly kind: 'claim'; readonly stage: Stage; readonly stackedOn?: number | null }
  | { readonly kind: 'rollback'; readonly stage: Stage }
  | { readonly kind: 'error-reset'; readonly stage: Stage }
  | { readonly kind: 'blocked'; readonly stage: 'implement' }
  | { readonly kind: 'resumed-turn'; readonly stage: 'implement' }
  | { readonly kind: 'plan-presented' }
  | { readonly kind: 'plan-reopened' }
  | { readonly kind: 'plan-replanned'; readonly reason: string; readonly actor: string | null }
  | { readonly kind: 'handback'; readonly stage: Stage; readonly token: string; readonly arg: string | null; readonly pr: number | null; readonly via: 'session' | 'adopt' }
  | { readonly kind: 'merged' }
  /** The newest base head the board saw inside the pull request's history; bookkeeping, so no history row. */
  | { readonly kind: 'stack-base'; readonly oid: string }
  /** The ticket below merged or closed: `stackedOn` becomes its own base, or `null`. A close also records `dropOid`, the closed tip the next refresh drops. The stage doesn't move. */
  | { readonly kind: 'restacked'; readonly stackedOn: number | null; readonly dropOid?: string | null }
  /** An operator's typed move; `moves.ts` says what it makes of the ticket. */
  | { readonly kind: 'operator'; readonly move: OperatorMove; readonly actor: string | null }
  /** The claim of an untracked issue: it enters the pipeline queued for planning. */
  | { readonly kind: 'track'; readonly autoPlan: boolean }
  /** An untracked pull request taken into the pipeline, held at review; `issue` is the ticket its branch names. */
  | { readonly kind: 'gate'; readonly issue: number | null }

export type TicketEvent = StateEvent | RunEvent

export type TableResult = { readonly ok: true; readonly ticket: Ticket; readonly changed: boolean } | { readonly ok: false; readonly reason: 'moved' | 'unknown-handback' }

/** What a stage write came to. `retryable` is true only for a failure a later attempt can plausibly clear. */
export type StageLabelResult = { readonly kind: 'applied' } | { readonly kind: 'refused'; readonly reason: HandoffRefusal; readonly detail: string | null }

export type StageTransitionResult = { readonly kind: 'applied' } | { readonly kind: 'refused'; readonly reason: HandoffRefusal; readonly retryable: boolean; readonly detail: string | null }
