// Renderer-safe types for a stage session — a hosted session the app itself launched to run a pipeline stage, never an operator's own.
import type { PipelineItemKind } from '@/types/github'
import type { StageAgent } from '@/types/tick'
import type { Stage } from '@/utils/pipeline/ticket'

/** Carried on a stage session's snapshot so the renderer can tell it apart from an operator session without a second lookup. */
export interface StageTag {
  readonly agent: StageAgent
  readonly number: number
  readonly kind: PipelineItemKind
  /** The stage the session runs; absent on a tag persisted before it was recorded. */
  readonly stage?: Stage
}

/** A structural read of the SDK's final `result` message. `text` is capped at `SESSION_RESULT_TEXT_CAP` chars, keeping the tail. It is display text only; the hand-back comes from the agent's tool calls. */
export interface SessionResult {
  readonly subtype: string
  readonly isError: boolean
  readonly text: string | null
  readonly at: string
  /** Attached by the host (an operator Stop), not read from the SDK message — `readResult` stays a pure structural read and needs no change. */
  readonly stoppedByOperator?: boolean
}

export const SESSION_RESULT_TEXT_CAP = 8000

/** Every hand-back a stage session can end in — `classifyHandback` is the one place that produces one. `'questions'` is a legacy persisted value that is no longer produced; questions now go through `ask_human`. */
export const STAGE_OUTCOME_KINDS = ['completed', 'questions', 'blocked', 'error', 'usage-limit', 'interrupted'] as const

export type StageOutcomeKind = (typeof STAGE_OUTCOME_KINDS)[number]

/** What happened to the session's worktree once the outcome was classified — `'removed'` only on `completed`. */
export type StageWorktreeOutcome = 'removed' | 'kept' | 'kept-dirty' | 'remove-failed'

export interface StageOutcome {
  readonly kind: StageOutcomeKind
  readonly detail: string | null
  readonly costUsd: number | null
  readonly resetsAt: string | null
  readonly worktree: StageWorktreeOutcome
  /** `true` when an operator sent a message into this stage session before it reached this outcome. */
  readonly operatorJoined: boolean
  /** The agent's `handback` tool call — set only on `completed`, and `null` when the stage ended without one. */
  readonly handback: StageHandback | null
}

export interface StageHandback {
  readonly token: string
  readonly arg: string | null
}

/** What the agent reported through the app's own tools — the last call of a turn wins, and `runId` ties it to the run that recorded it. */
export type RecordedHandback =
  | { readonly kind: 'handback'; readonly token: string; readonly arg: string | null; readonly runId: string; readonly at: number }
  | { readonly kind: 'blocked'; readonly reason: string; readonly command: string | null; readonly runId: string; readonly at: number }
