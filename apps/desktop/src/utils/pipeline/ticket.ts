import { z } from 'zod'
import { repoId, sessionKey } from '@/utils/schemas'
import { STAGE_OUTCOME_KINDS } from '@/types/stage-session'
import type { AssertEqual } from '@/types/assert-type'
import type { WriteOutcome } from '@/types/writes'

const timestamp = z.iso.datetime()

export const STAGES = ['plan', 'implement', 'review', 'revise', 'refresh', 'merge'] as const
export const stageSchema = z.enum(STAGES)
export type Stage = z.infer<typeof stageSchema>

export const queueReasonSchema = z.enum(['new', 'changes-requested', 'retry'])
export type QueueReason = z.infer<typeof queueReasonSchema>

export const holdSchema = z.enum(['budget', 'capacity', 'contention', 'paused', 'checks', 'mergeability'])
export type Hold = z.infer<typeof holdSchema>

export const gateSchema = z.enum(['plan-approval', 'merge', 'question', 'permission', 'escalation', 'interrupted'])
export type Gate = z.infer<typeof gateSchema>

export const statusSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('queued'), reason: queueReasonSchema, since: timestamp }),
  z.object({ kind: z.literal('held'), on: holdSchema, detail: z.string() }),
  z.object({ kind: z.literal('running'), runId: z.string().min(1).nullable() }),
  z.object({ kind: z.literal('waiting-on-you'), gate: gateSchema, detail: z.string() }),
  z.object({ kind: z.literal('blocked'), on: z.array(z.int().positive()), reason: z.string() }),
  z.object({ kind: z.literal('done'), at: timestamp }),
])
export type Status = z.infer<typeof statusSchema>
export type StatusKind = Status['kind']

export const STATUS_KINDS = ['queued', 'held', 'running', 'waiting-on-you', 'blocked', 'done'] as const
export const _statusKindsCoverStatus: AssertEqual<(typeof STATUS_KINDS)[number], StatusKind> = true

const WRITE_OUTCOME_KINDS = [
  'applied',
  'no-op',
  'precondition-failed',
  'ownership-unreadable',
  'owned-by-terminal',
  'unresolvable-label',
  'item-unavailable',
  'verify-failed',
  'write-failed',
  'state-unsaved',
  'mirror-failed',
] as const
export const _writeOutcomeKindsCoverWriteOutcome: AssertEqual<(typeof WRITE_OUTCOME_KINDS)[number], WriteOutcome['kind']> = true

export const mirrorFailureSchema = z.object({
  at: timestamp,
  outcome: z.custom<WriteOutcome>(
    (value) =>
      typeof value === 'object' &&
      value !== null &&
      'kind' in value &&
      (WRITE_OUTCOME_KINDS as readonly unknown[]).includes(value.kind),
    { message: 'must be a write outcome' },
  ),
})

/** The newest runs a ticket keeps; an open run is never dropped. */
export const RUN_CAP = 20

/** Wait before the next automatic resume of a network failure, indexed by retries already made. */
export const NETWORK_BACKOFF_MS: readonly number[] = [60_000, 300_000, 900_000]

export const INTERRUPTED_REASONS = ['quit', 'crash', 'usage-limit', 'error', 'cleanup-failed', 'network', 'superseded-by-merge', 'no-handback', 'stopped'] as const
export type InterruptedReason = (typeof INTERRUPTED_REASONS)[number]

export const STAGE_AGENTS = ['plan', 'impl', 'review', 'revise'] as const

const askingSchema = z.object({ questions: z.array(z.object({ header: z.string(), question: z.string() })).min(1), at: timestamp })

/** The plan file a completed `plan-written` hand-back left behind, kept on the run because it is read after the worktree is gone. */
export const planFileSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('read'), body: z.string() }),
  z.object({ kind: z.literal('missing'), detail: z.string().nullable() }),
  z.object({ kind: z.literal('empty') }),
])
export type StagePlanFile = z.infer<typeof planFileSchema>

export const runSchema = z.object({
  id: z.string().min(1),
  stage: stageSchema,
  item: z.object({ kind: z.enum(['issue', 'pull-request']), number: z.int().positive() }),
  agent: z.enum(STAGE_AGENTS),
  model: z.string(),
  title: z.string().nullable(),
  sessionKey: sessionKey.nullable(),
  claudeSessionId: z.string().min(1).nullable(),
  worktree: z.object({ path: z.string().min(1), branch: z.string().nullable(), baseSha: z.string() }).nullable(),
  startedAt: timestamp,
  endedAt: timestamp.nullable(),
  outcome: z.enum(STAGE_OUTCOME_KINDS).nullable(),
  handback: z.object({ token: z.string().min(1), arg: z.string().nullable() }).nullable(),
  costUsd: z.number().min(0).nullable(),
  operatorJoinedAt: timestamp.nullable(),
  failure: z.string().nullable(),
  interruption: z.object({ reason: z.enum(INTERRUPTED_REASONS), detail: z.string().nullable(), at: timestamp, resetsAt: timestamp.nullable() }).nullable(),
  /** How many times a network interruption was resumed; survives the resume that clears `interruption`. */
  networkRetries: z.int().min(0),
  /** The `ask_human` questions the live session is waiting on; never answers. */
  asking: askingSchema.nullable().default(null),
  /** Written before the run ends, so a `plan-written` hand-back can settle later without the transcript. */
  plan: planFileSchema.nullable().default(null),
  /** The worktree a failed launch could not reclaim for its uncommitted changes, and when the operator discarded it. */
  leftover: z.object({ path: z.string().min(1), discardedAt: timestamp.nullable() }).nullable().default(null),
})
export type Run = z.infer<typeof runSchema>
export type RunAsking = z.infer<typeof askingSchema>

/** A run whose session may still be going: launched, not interrupted, and not past a final outcome. */
export function isOpen(run: Run): boolean {
  return run.worktree !== null && run.interruption === null && (run.outcome === null || run.outcome === 'questions' || run.outcome === 'blocked')
}

export const eventSchema = z.object({
  at: timestamp,
  action: z.string().min(1),
  actor: z.string().nullable(),
  to: z.object({ stage: stageSchema, status: z.enum(STATUS_KINDS) }).nullable(),
  legacy: z.object({ add: z.array(z.string()), remove: z.array(z.string()) }).nullable(),
  reason: z.string().optional(),
})
export type Event = z.infer<typeof eventSchema>

/** Set once: the ticket plans on `models.plan` from here on and is never offered the switch again. */
export const replanSchema = z.object({ by: z.enum(['agent', 'operator']), reason: z.string(), at: timestamp })

export const ticketSchema = z.object({
  rev: z.int().min(0),
  repo: repoId,
  ticket: z.int().positive(),
  pr: z.object({ number: z.int().positive(), approvedAt: timestamp.nullable() }).nullable(),
  /** The ticket whose pull request this one's impl branches from and targets. */
  stackedOn: z.int().positive().nullable().default(null),
  /** The newest base head the board saw inside this pull request's history; the upstream of a `--onto` rebase while the base is stale. */
  stackBaseOid: z.string().nullable().default(null),
  /** A closed lower branch's tip still in this branch's history; the next refresh rebases past it. */
  stackDropOid: z.string().nullable().default(null),
  stage: stageSchema,
  status: statusSchema,
  autoPlan: z.boolean(),
  replan: replanSchema.nullable().default(null),
  reviewCycles: z.int().min(0),
  runs: z.array(runSchema),
  history: z.array(eventSchema),
  mirror: z.object({ written: z.array(z.string()), failure: mirrorFailureSchema.nullable() }),
})
export type Ticket = z.infer<typeof ticketSchema>

