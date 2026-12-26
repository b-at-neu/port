import type { BoardSnapshot } from '@/types/board'
import type { ReadyEntry } from '@/types/actions'
import type { EndedStage, TickObservation } from '@/types/tick'
import type { StagePlanFile } from '@/utils/pipeline/ticket'
import type { StageMode } from '@/utils/stage/prompt'
import type { ReconciledItem } from '@/types/state'

export type BudgetGateFailure = { readonly ok: false; readonly kind: 'unavailable' | 'failed'; readonly message: string }

export type OwnershipWriteFailureKind = 'io'

// Renderer-safe contract for operator control over dispatch: per-repository run state (run/drain/pause) and halt everything. No import here may reach a Node builtin.
import type { PipelineItemKind } from '@/types/github'
import type { ItemActionResult } from '@/types/actions'
import type { RepoId } from '@/utils/repos'
import type { HoldCause } from '@/utils/repo-hold'
import type { StackLinkFailure, StageAgent, TickObservationKind } from '@/types/tick'
import type { WriteOutcome } from '@/types/writes'
import type { StageOutcome } from '@/types/stage-session'
import type { SessionKey } from '@/types/hosting'
import type { InterruptedStage } from '@/types/stage'
import type { StageWorktreeTarget } from '@/types/workspace'
import type { ReviewDispatchFacts } from '@/utils/pipeline/gates'
import type { Stage } from '@/utils/pipeline/ticket'

/** The per-repository run state the pipeline state file's `dispatch` section holds — `dispatching`, `draining` (scoped to one repository), or `paused` (the hard stop: the transition into it also stops every in-flight agent). */
export const RUN_STATES = ['dispatching', 'draining', 'paused'] as const
export type RunState = (typeof RUN_STATES)[number]

/** The three per-repository operator commands — map onto `RUN_TARGET` 1:1, which is what `resolveDispatchControl` writes. */
export const RUN_COMMANDS = ['run', 'drain', 'pause', 'take-over'] as const
export type RunCommand = (typeof RUN_COMMANDS)[number]

export const RUN_TARGET: Readonly<Record<RunCommand, RunState>> = {
  run: 'dispatching',
  'take-over': 'dispatching',
  drain: 'draining',
  pause: 'paused',
}

/** There is no `halt` command: `HaltReport`/`haltDispatch` are scoped to one repository by `pause`. */
export const DISPATCH_COMMANDS = RUN_COMMANDS
export type DispatchCommand = (typeof DISPATCH_COMMANDS)[number]

/** The run-state store's own read status — `unread` before the file has ever been read, so a not-yet-loaded store answers every repository as paused, never silently as open. */
export type RunStateStoreStatus = { readonly kind: 'unread' } | { readonly kind: 'loaded' } | { readonly kind: 'unreadable'; readonly message: string; readonly path: string }

/** One repository's own persisted run state — `since: null` means no saved entry at all, which reads as paused the same as an explicit `paused` entry. */
export interface RepoRunState {
  readonly repoId: RepoId
  readonly state: RunState
  readonly since: string | null
}

export interface RunStatesSnapshot {
  readonly store: RunStateStoreStatus
  readonly repositories: readonly RepoRunState[]
  /** Repositories in `repositories` that only read as paused because no entry was ever saved. */
  readonly unrecorded: readonly RepoId[]
}

/** One in-flight item's own halt outcome. `stopped` mirrors `stopPlan`'s own `applied` write. `skipped` never reached `applyItemAction` at all. `refused` is any other `ItemActionResult` the write chokepoint returned. */
export type HaltItemOutcome =
  | {
      readonly kind: 'stopped'
      readonly number: number
      readonly itemKind: PipelineItemKind
      readonly repoId: RepoId
      readonly removedLabel: string
      readonly attachedAgent: string | null
      /** `true` when this halt also closed an app-launched stage session for this item — `false` otherwise, never omitted. */
      readonly stoppedTask: boolean
    }
  | {
      readonly kind: 'skipped'
      readonly number: number
      readonly itemKind: PipelineItemKind
      readonly repoId: RepoId
      readonly reason: 'session-required' | 'not-owned' | 'viewer-unknown'
      readonly owner: string | null
    }
  | { readonly kind: 'refused'; readonly number: number; readonly itemKind: PipelineItemKind; readonly repoId: RepoId; readonly result: ItemActionResult }

/** `haltDispatch`'s own report. `aborted` is the one outcome that never touched a single item's labels — the run-state write itself failed. `completed` always ran, even with an empty `items` list. */
export type HaltReport =
  | { readonly kind: 'aborted'; readonly reason: 'run-state-unwritable'; readonly message: string; readonly path: string }
  | { readonly kind: 'completed'; readonly items: readonly HaltItemOutcome[] }

/** `'dispatch:control'`'s response. `run`/`drain` take ownership first; `drain`'s own write failure surfaces as `persisted: false`. `pause` is never refused outright — a failed write surfaces inside `report` instead. */
export type DispatchControlResult =
  | { readonly ok: true; readonly command: 'run'; readonly repoId: RepoId; readonly runState: RepoRunState }
  | { readonly ok: false; readonly command: 'run'; readonly repoId: RepoId; readonly reason: 'ownership-unreadable' | 'unwritable' | 'unreadable'; readonly message?: string; readonly path?: string }
  | { readonly ok: false; readonly command: 'run'; readonly repoId: RepoId; readonly reason: 'terminal-owns'; readonly since: string }
  | { readonly ok: true; readonly command: 'drain'; readonly repoId: RepoId; readonly runState: RepoRunState; readonly persisted: boolean }
  | { readonly ok: false; readonly command: 'drain'; readonly repoId: RepoId; readonly reason: 'ownership-unreadable' | 'unwritable' | 'unreadable'; readonly message?: string; readonly path?: string }
  | { readonly ok: false; readonly command: 'drain'; readonly repoId: RepoId; readonly reason: 'terminal-owns'; readonly since: string }
  | { readonly ok: true; readonly command: 'take-over'; readonly repoId: RepoId; readonly runState: RepoRunState }
  | { readonly ok: false; readonly command: 'take-over'; readonly repoId: RepoId; readonly reason: 'ownership-unreadable' | 'unwritable' | 'not-terminal'; readonly message?: string; readonly path?: string }
  | { readonly ok: true; readonly command: 'pause'; readonly repoId: RepoId; readonly runState: RepoRunState; readonly report: HaltReport; readonly released: boolean }

/** Who runs the pipeline for one ready repository, read fresh off `.port/cockpit.json` every pass, never cached. `absent` → `none`; `terminal` and `unreadable` stand on their own. */
export type DispatchOwner = 'app' | 'none' | 'terminal' | 'unreadable'

/** The worktree a failed launch could not reclaim because of uncommitted changes; `discarded` once the operator removed it. */
export interface LaunchLeftover {
  readonly path: string
  readonly discarded: boolean
}

/** One stage-session launch this app's loop attempted, tracked from `started` through `ended` or `failed`. `detail` is set only on `failed`. Bounded to the newest 20 per repository. */
export interface DispatchRecord {
  readonly agent: StageAgent
  readonly number: number
  readonly kind: PipelineItemKind
  readonly state: 'started' | 'ended' | 'failed'
  readonly at: string
  readonly detail: string | null
  /** `null` until the launcher classifies a hand-back for this record's session; never set for a `failed` record. */
  readonly outcome: StageOutcome | null
  /** `null` for a `failed` record — no session was ever created to key. */
  readonly sessionKey: SessionKey | null
  readonly claudeSessionId: string | null
  readonly operatorJoinedAt: string | null
  readonly leftover: LaunchLeftover | null
}

/** This app's own dispatch state for one ready repository, rendered only while `owner === 'app'`. `idle` covers both "nothing launched yet" and "nothing to report". */
export type DispatcherState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'active'; readonly recent: readonly DispatchRecord[] }
  /** `budget.wallClockMinutes` is set, but the budget gate can't run (its ceiling or session log is unreadable). Nothing dispatches while this holds — the gate that can't run must fail closed. */
  | { readonly kind: 'budget-unavailable'; readonly message: string }
  | { readonly kind: 'at-capacity'; readonly limit: number; readonly waiting: number }
  /** The repository's Linear team fails the setup check. Nothing dispatches while this holds. */
  | { readonly kind: 'linear-setup-failed'; readonly team: string; readonly problems: readonly string[] }
  /** The setup check couldn't complete. Nothing dispatches while this holds. */
  | { readonly kind: 'linear-setup-unavailable'; readonly team: string; readonly message: string }
  /** The repository's config version holds dispatch. Sessions already running finish; nothing new launches. */
  | { readonly kind: 'held'; readonly cause: HoldCause }

/** One candidate the budget gate acted on this pass, rendered as its own line, never folded into `DispatcherState` since several notes can coexist with one state. */
export type BudgetNote =
  | { readonly kind: 'held'; readonly number: number; readonly line: string }
  | { readonly kind: 'held-dispatched'; readonly number: number }
  | { readonly kind: 'escalated'; readonly number: number; readonly needsHumanLabel: string; readonly commentFailedMessage: string | null }
  | { readonly kind: 'escalation-failed'; readonly number: number; readonly needsHumanLabel: string; readonly outcome: WriteOutcome }
  | { readonly kind: 'gate-failed'; readonly number: number; readonly message: string }

/** One machine-observation write this app attempted this pass, bounded to the newest 20 per repository. `outcome` maps a raw `WriteOutcome`: `written`/`already`/`moved`/`refused`/`failed`. */
export interface ObservationRecord {
  readonly kind: TickObservationKind
  readonly number: number
  readonly itemKind: PipelineItemKind
  readonly at: string
  readonly outcome: 'written' | 'already' | 'moved' | 'refused' | 'failed'
  readonly comment: 'posted' | 'failed' | 'none'
}

/** One ready repository's own budget-gate status — `line` is the sweep's own session clause verbatim; `problem` is set only while the most recent sweep failed; `notes` is bounded to 20. */
export interface BudgetStatus {
  readonly line: string | null
  readonly problem: string | null
  readonly notes: readonly BudgetNote[]
  /** The sum of every tracked outcome's `costUsd` this app run — `null` when none is known yet. Accounting only; the shipped ceiling stays wall-clock. */
  readonly costUsd: number | null
}

/** `BoardSnapshot.dispatch`'s own one-row-per-ready-repository shape — `state` is always `{ kind: 'idle' }` when `owner !== 'app'`. */
export interface RepoDispatchStatus {
  readonly repoId: RepoId
  readonly owner: DispatchOwner
  readonly state: DispatcherState
  /** This repository's own persisted run state — the owner line appends " · draining"/" · paused" for the two non-dispatching values. */
  readonly runState: RunState
  /** The ownership record's own `since` — `null` unless `owner` is `'app'` or `'terminal'`. */
  readonly ownedSince: string | null
  /** Set only while `owner === 'unreadable'` — the read failure, for the "can't be read (<reason>)" copy. */
  readonly unreadableMessage: string | null
  /** `null` iff `budget.wallClockMinutes` is unset — otherwise populated regardless of `owner`. */
  readonly budget: BudgetStatus | null
  /** The machine-observation writes this app has made for this repository, newest last — `[]` while `owner !== 'app'`, or before the first observation pass runs. */
  readonly observed: readonly ObservationRecord[]
  /** Stage sessions that ended without reaching a hand-back — they survive a relaunch on their runs, cleared once the item no longer carries the in-flight label. */
  readonly interrupted: readonly InterruptedStage[]
  /** The `gh stack link` attempts that did not apply, kept until the operator retries or the pull request closes — `[]` while `owner !== 'app'`. */
  readonly stackLinks: readonly StackLinkFailure[]
}

export interface AutoPlanner {
  consider(snapshot: BoardSnapshot): Promise<void>
  /** The issue numbers whose last swap was refused or threw and that still carry the trigger. */
  refused(repoId: RepoId): ReadonlySet<number>
}

export type BudgetReportResult = { readonly ok: true; readonly markdown: string; readonly verdict: Exclude<BudgetVerdict, 'hold'> } | BudgetGateFailure

/** Never a `BudgetGateFailure` — a sweep failure must never block dispatch, only report it. */
export interface BudgetSweepResult {
  readonly line: string | null
  readonly problem: string | null
}

export type BudgetCheckResult = { readonly ok: true; readonly verdict: BudgetVerdict; readonly line: string } | BudgetGateFailure

export type BudgetResetResult = { readonly ok: true } | BudgetGateFailure

export type BudgetVerdict = 'allow' | 'exceeded' | 'hold'

/** Live and interrupted stage-session descriptions for one owned repository. */
export type StageLiveness = { readonly live: readonly string[]; readonly interrupted: readonly string[] }

/** `StageLiveness` once ownership has been read; `'unknown'` for the one startup tick before the first read; `null` once confirmed not owned by this app. */
export type StageLivenessRead = StageLiveness | 'unknown' | null

export interface Dispatcher {
  /** Considers every ready repository, at most one pass each at a time. Never throws: a failure
   *  in one repository's pass is reported on its own status, never allowed to stop the others. */
  consider(snapshot: BoardSnapshot): Promise<void>
  status(): readonly RepoDispatchStatus[]
  /** `true` only when this loop found a `started` record for `(repoId, number)` and closing it did not throw. */
  stopFor(repoId: RepoId, number: number): Promise<boolean>
  /** Closes every remaining live stage session in a repository. */
  standDown(repoId: RepoId): Promise<boolean>
  liveStages(repoId: RepoId): readonly string[]
  /** `null` once confirmed not owned; `'unknown'` for the one startup tick before ownership has been read; `StageLiveness` once owned. `main/pipeline/tick/plan.ts`'s own `stageLiveness` input. */
  stageLiveness(repoId: RepoId): StageLivenessRead
  /** This repository's own ended stage-session records — `main/pipeline/tick/plan.ts`'s own `endedStages` input. */
  endedStages(repoId: RepoId): readonly EndedStage[]
  /** Every live stage session across every repository, for the quit guard. */
  liveStageSessions(): readonly StageSessionSummary[]
  /** Stops new launches — called before `closeAll()` on quit. */
  shutdown(): void
  /** Records a stage launcher's hand-back classification against its matching record, by run id, and plans the label move it implies. A no-op if the run id is not tracked. */
  recordOutcome(repoId: RepoId, runId: string, outcome: StageOutcome, plan: StagePlanFile | null, pushedHead?: string | null): void
  /** A blocked stage session's next turn began — the app clears the block. A no-op if the run id is not tracked. */
  recordResumedTurn(repoId: RepoId, runId: string): void
  /** `true` unless this app currently owns `repoId` — an unread repository (`'none'`) holds, the fail direction for `SESSION REQUIRED`. */
  holdsSessionRequired(repoId: RepoId): boolean
  /** The plan session opened its review card: stores the plan file and moves the ticket to plan approval. */
  presentPlan(repoId: RepoId, runId: string, plan: string): Promise<PlanWriteResult>
  /** The operator kept editing: the ticket returns to running with its session. */
  reopenPlan(repoId: RepoId, runId: string): Promise<PlanWriteResult>
  /** Posts the plan as the issue body and approves it, in that order; any failure leaves the ticket at plan approval. */
  approvePlan(repoId: RepoId, runId: string, plan: string, by: PlanApprover): Promise<PlanWriteResult>
  /** The operator discards the plan under review: the ticket queues for planning again on `models.plan`. */
  replanPlan(repoId: RepoId, runId: string, reason: string): Promise<PlanWriteResult>
}

/** What a plan-review write came to; a failure's message is shown to the operator or the agent. `autoPlan` and `replanModel` are set only on `presentPlan`: auto-plan approves at once, `replanModel` names the model the operator may switch to. */
export type PlanWriteResult = { readonly ok: true; readonly autoPlan?: boolean; readonly replanModel?: string } | { readonly ok: false; readonly message: string }

/** Who approves: the operator's click, or the ticket's own `auto plan`. */
export type PlanApprover = 'operator' | 'auto'

/** The tick's own view of a ticket when a hand-back decision was made, kept for the incident it may raise. */
export interface StageSnapshot {
  readonly item: ReconciledItem | null
  readonly at: string | null
}

/** A run as the dispatch loop reads it: one stage-session launch attempt, projected from `Ticket.runs`. */
export interface StageRecord {
  readonly runId: string
  // `null` for a `failed` record — no session was ever created to key.
  readonly sessionKey: SessionKey | null
  readonly agent: StageAgent
  readonly stage: Stage
  readonly number: number
  readonly kind: PipelineItemKind
  readonly state: 'started' | 'ended' | 'failed'
  readonly at: string
  /** The first refresh that saw the session ended — `null` while started and for a `failed` record. */
  readonly endedAt: string | null
  readonly detail: string | null
  /** `null` until the launcher classifies a hand-back for this record's session; never set for a `failed` record. */
  readonly outcome: StageOutcome | null
  readonly claudeSessionId: string | null
  readonly operatorJoinedAt: string | null
  readonly leftover: LaunchLeftover | null
}

export interface StageLauncher {
  launch(request: StageLaunchRequest): Promise<StageLaunchResult>
}

/** Which step of a launch failed — the incident log's condition for it. */
export type StageLaunchFailureCause = 'worktree' | 'instructions' | 'start' | 'prompt' | 'resume' | 'stack-base' | 'threw'

// `ok: true` promises the store holds a non-`ended` handle for `sessionKey`.
export type StageLaunchResult = { readonly ok: true; readonly sessionKey: SessionKey } | { readonly ok: false; readonly kind: 'at-capacity'; readonly limit: number } | { readonly ok: false; readonly kind: 'failed'; readonly message: string; readonly cause: StageLaunchFailureCause; readonly leftover?: string }

export interface StageLaunchRequest {
  readonly entry: ReadyEntry
  readonly agent: StageAgent
  readonly stage: Stage
  readonly number: number
  readonly kind: PipelineItemKind
  readonly mode: StageMode
  readonly model: string
  readonly prompt: string
  /** The ticket label (`#<issue> <issue title>`) the session is titled with. */
  readonly title: string
  /** Built by the dispatcher from its own fresh re-read, never from the renderer. */
  readonly target: StageWorktreeTarget
  /** Set only for a review stage; becomes the `review.*` stage-context lines. */
  readonly review: ReviewDispatchFacts | null
  /** The operator's GitHub login, an implement stage's assignee of last resort; `null` for every other stage. */
  readonly operator: string | null
  /** The head branch of the stacked-on pull request; `null` starts from the integration branch. */
  readonly stackBase: string | null
  /** The old base tip a stack refresh rebases past with `--onto`; `null` for every other stage and when none is recorded. */
  readonly stackUpstream: string | null
  /** Body of a plan file written by a previous session, seeded into `.temp/plan-<number>.md` before the new session starts so research is preserved on Restart. `undefined` for every agent and stage that is not a plan Restart. */
  readonly seedPlan?: string
  /** Why an earlier plan session handed the ticket to this model; set only on a plan launch after the switch. */
  readonly replanReason?: string
}

/** Every `TickObservation` kind this module writes — excludes the one report-only kind, `refresh-deferred`. */
export type WriteObservation = Exclude<TickObservation, { readonly kind: 'refresh-deferred' | 'adopt' | 'rerun-checks' | 'stack-base' | 'stack-link' }>

export type TakeOwnershipResult = OwnershipWriteResult | { readonly ok: false; readonly kind: 'refused'; readonly verdict: Extract<OwnershipRead, { kind: 'unreadable' | 'terminal' }>; readonly path: string }

/** `overwrite: 'terminal'` lets a take-over replace a terminal cockpit's record; an unreadable one is never overwritten. */
export interface TakeOwnershipOptions {
  readonly overwrite?: 'terminal'
}

export interface OwnershipParams {
  readonly repoRoot: string
  readonly repo: string
}

export type OwnershipWriteResult = { readonly ok: true; readonly path: string } | { readonly ok: false; readonly kind: OwnershipWriteFailureKind; readonly message: string; readonly path: string }

export type OwnershipRead =
  | { readonly kind: 'absent'; readonly path: string; readonly readAt: string }
  | { readonly kind: 'app'; readonly since: string; readonly path: string; readonly readAt: string }
  | { readonly kind: 'terminal'; readonly since: string; readonly path: string; readonly readAt: string }
  | { readonly kind: 'unreadable'; readonly message: string; readonly path: string; readonly readAt: string }

export interface QuitWarningCopy {
  readonly message: string
  readonly detail: string
  readonly confirmLabel: string
  readonly cancelLabel: string
}

// One live stage session, as the quit guard needs it — `repoName` is the
// display name (`owner/name`), printed verbatim by the copy below.
export interface StageSessionSummary {
  readonly stage: Stage
  readonly number: number
  readonly repoName: string
}

export interface RunStateStore {
  /** Synchronous, always answerable — a repository with no entry reads paused with `since: null`. */
  readonly current: (repoId: RepoId) => RepoRunState
  readonly status: () => RunStateStoreStatus
  readonly snapshot: (repoIds: readonly RepoId[]) => RunStatesSnapshot
  /** A failed `set(..., 'paused' | 'draining', ...)` still applies in memory; a failed
   *  `set(..., RUN_TARGET.run, ...)` changes nothing at all. */
  readonly set: (repoIds: readonly RepoId[], state: RunState, at: string) => Promise<SetRunStateResult>
  readonly forget: (repoId: RepoId) => Promise<SetRunStateResult>
  readonly path: string
}

export type SetRunStateResult = { readonly ok: true } | { readonly ok: false; readonly reason: 'unwritable' | 'unreadable'; readonly message: string }

/** `'held:force-dispatch'`'s own result. `not-held` covers both "never held" and "held for a
 *  reason other than `contended`" — the renderer never needs to tell the two apart. */
export type HeldForceDispatchResult = { readonly kind: 'ok' } | { readonly kind: 'not-held' } | { readonly kind: 'not-owned' }

/** `not-held`: not held as stackable on that base. `base-taken`: another ticket is approved for, or
 *  launching on, that base. */
export type HeldApproveStackResult = { readonly kind: 'ok' } | { readonly kind: 'not-held' } | { readonly kind: 'not-owned' } | { readonly kind: 'base-taken' }

export type StackRetryLinkResult = { readonly kind: 'ok' } | { readonly kind: 'not-failed' } | { readonly kind: 'not-owned' }
