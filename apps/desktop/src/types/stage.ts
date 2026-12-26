import type { PlanApprover, StageLauncher, StageLaunchResult, StageRecord } from '@/types/dispatch'
import type { CardDecision } from '@/utils/flow/cards'
import type { CardAnswerResult } from '@/utils/hosting/controls'
import type { HostedSessionSnapshot, SessionKey } from '@/types/hosting'
import type { StageOutcome } from '@/types/stage-session'
import type { InterruptedReason, Run, RunAsking, Stage, StagePlanFile } from '@/utils/pipeline/ticket'
import type { GitHubRepoRef } from '@/types/github'
import type { BranchHead } from '@/types/release'

// Renderer-safe types for stage-session "needs you" attention: a stage session interrupted before it reached a hand-back.
import type { PipelineItemKind } from '@/types/github'
import type { StageAgent } from '@/types/tick'
import type { RepoId, ResolvedRepoConfig } from '@/utils/repos'

export type { InterruptedReason }

/** A stage session that ended without reaching a `completed`/`questions`/`blocked` hand-back — its run is kept until it is resumed, restarted, or the operator clears its label by hand. Also kept, as `cleanup-failed`, when a `completed` session's worktree could not be removed. */
export interface InterruptedStage {
  readonly id: string
  readonly repoId: RepoId
  readonly agent: StageAgent
  readonly number: number
  readonly kind: PipelineItemKind
  readonly stage: Stage
  readonly model: string
  /** The dispatcher's `#<n> <title>` label; absent on entries written before it was recorded. */
  readonly title?: string
  /** `null` when the session died before the SDK ever minted one — Resume has nothing to resume. */
  readonly claudeSessionId: string | null
  /** `branch` is `null` for a detached worktree. */
  readonly worktree: { readonly path: string; readonly branch: string | null; readonly baseSha: string }
  readonly startedAt: string
  /** When this entry last left `running` — the sweeper compares it against newer dispatch records. */
  readonly interruptedAt: string
  readonly reason: InterruptedReason
  readonly detail: string | null
  /** The instant a `usage-limit` clears or the next automatic retry of a `network` entry is due. */
  readonly resetsAt: string | null
  readonly costUsd: number | null
  /** How many times this entry was resumed after a network failure — `0` for any other reason, and for an entry written before the field existed. */
  readonly networkRetries: number
}

export type AllowBaseRead =
  | { readonly ok: true; readonly head: BranchHead; readonly settingsText: string | null; readonly configText: string; readonly openPr: { readonly number: number; readonly url: string } | null }
  | { readonly ok: false; readonly message: string }

export interface ReadAllowBaseParams {
  readonly repo: GitHubRepoRef
  readonly integration: string
  readonly branch: string
}

export type StageResumeResult =
  | { readonly kind: 'ok'; readonly sessionKey: string }
  | { readonly kind: 'at-capacity'; readonly limit: number }
  | { readonly kind: 'no-session-id' }
  | { readonly kind: 'start-failed'; readonly message: string }
  | { readonly kind: 'unknown-stage' }

export type StageRestartResult =
  | { readonly kind: 'ok' }
  | { readonly kind: 'worktree-dirty' }
  | { readonly kind: 'worktree-remove-failed'; readonly message: string }
  | { readonly kind: 'label-refused'; readonly reason: string }
  | { readonly kind: 'unknown-stage' }

export type StageDiscardResult =
  | { readonly kind: 'ok' }
  | { readonly kind: 'unknown-stage' }
  | { readonly kind: 'not-leftover' }
  | { readonly kind: 'live' }
  | { readonly kind: 'foreign' }
  | { readonly kind: 'worktree-remove-failed'; readonly detail: string }

export type StageInstructionsResult = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly message: string }

/** The bundled agent file's `description`, body and tool lists — structurally the SDK's `AgentDefinition` minus `model`, which the stage's own config supplies. */
export interface StageAgentDefinition {
  readonly description: string
  readonly prompt: string
  readonly tools?: string[]
  readonly disallowedTools?: string[]
}

export interface StageBundleRootInput {
  readonly isPackaged: boolean
  /** `__dirname` of the running main bundle — `out/main` in both dev and packaged builds. */
  readonly mainDir: string
  readonly resourcesPath: string
}

/** The inline agent a stage session runs as. */
export interface StageAgentLaunch {
  readonly name: string
  readonly definition: StageAgentDefinition
  /** True when `definition.prompt` holds the full instructions and stage context, which makes the session safe to compact. */
  readonly selfContained: boolean
}

export type StageLoadedInstructions = { readonly ok: true; readonly text: string; readonly agent: StageAgentLaunch } | { readonly ok: false; readonly message: string }

export interface StageResumeRequest {
  readonly entry: InterruptedStage
  readonly root: ResolvedStageRoot
  readonly prompt: string
}

export interface StageLauncherHandle extends StageLauncher {
  /** Wired from `main/ipc.ts`'s own `onStatus` — classifies a hand-back once per new `lastResult`/`end`, serialized per session key. */
  observe(snapshot: HostedSessionSnapshot): void
  /** Resumes an interrupted entry's kept worktree as a tracked session — its hand-back settles the same run, which opens again in place. */
  resume(request: StageResumeRequest): Promise<StageLaunchResult>
  /** Ends a run whose ticket merged under it, with no incident, hand-back or resume. */
  supersede(repoId: RepoId, runId: string): Promise<void>
  /** Answers a live plan session's open review card. Approve posts the plan and moves the ticket on before it ends the session; keep editing reopens the ticket. `null` when the card is not one this launcher tracks, so the caller answers it as any other card. */
  answerPlan(sessionKey: SessionKey, permissionId: string, decision: CardDecision, by: PlanApprover): Promise<CardAnswerResult | null>
  /** The open `plan-review` card of the ticket's live plan session, or `null`. */
  planCardOf(repoId: RepoId, number: number): { readonly sessionKey: SessionKey; readonly permissionId: string } | null
  /** `true` while a live plan session holds this ticket, even before its card opens. */
  holdsPlanSession(repoId: RepoId, number: number): boolean
}

export interface ResolvedStageRoot {
  readonly path: string
  readonly sessionRequiredPaths: readonly string[]
  readonly ticketPrefix: string
  readonly models: ResolvedRepoConfig['models']
}

/** An ended run whose ticket still runs it: its hand-back never settled. */
export interface UnsettledStage {
  readonly record: StageRecord & { readonly sessionKey: SessionKey }
  readonly outcome: StageOutcome
  readonly plan: StagePlanFile | null
  readonly endedAt: string
}

/** What a launch that never produced a session records, so the attempt still shows as a run. */
export interface LaunchFailure {
  readonly stage: Stage
  readonly kind: PipelineItemKind
  readonly number: number
  readonly agent: StageAgent
  readonly model: string
  readonly title: string | null
  readonly message: string
  /** The worktree whose uncommitted changes blocked the launch, when only a discard clears it. */
  readonly leftover: string | null
}

/** Every stage-session run a ticket carries. A write is one `RunChange` on the pipeline state, resolved once it is on disk and never rejecting; a read is a projection of `Ticket.runs`. */
export interface RunStore {
  start(repoId: RepoId, run: Run): Promise<void>
  launchFailed(repoId: RepoId, failure: LaunchFailure): Promise<void>
  /** Flips an interrupted run back to open under a new session; resuming a `network` interruption counts one retry. */
  resumed(repoId: RepoId, runId: string, sessionKey: SessionKey): Promise<void>
  session(repoId: RepoId, runId: string, claudeSessionId: string): Promise<void>
  joined(repoId: RepoId, runId: string, at: string): Promise<void>
  /** A hand-back that leaves the session open: questions or a block. */
  handback(repoId: RepoId, runId: string, outcome: StageOutcome): Promise<void>
  ended(repoId: RepoId, runId: string, outcome: StageOutcome | null): Promise<void>
  /** A `network` reason sets `resetsAt` to the next backoff instant itself and keeps the retry count; any other reason resets the count. */
  interrupt(repoId: RepoId, runId: string, interruption: { readonly reason: InterruptedReason; readonly detail: string | null; readonly resetsAt: string | null; readonly costUsd: number | null; readonly outcome: StageOutcome | null }): Promise<void>
  /** The row leaves Needs you; the run stays as history. */
  cleared(repoId: RepoId, runId: string): Promise<void>
  /** Stamps the discard on a failed launch's leftover worktree, so its retry floor no longer holds. */
  leftoverDiscarded(repoId: RepoId, runId: string): Promise<void>
  /** The `ask_human` questions the session waits on, or `null` once none are pending. */
  asking(repoId: RepoId, runId: string, asking: RunAsking | null): Promise<void>
  /** Marks every open run `quit` — awaited at the quit path with a timeout the caller applies, since a hung write must never block quitting. */
  quitAll(): Promise<void>
  /** Interrupted runs, every repository unless one is named. */
  list(repoId?: RepoId): readonly InterruptedStage[]
  /** Runs whose session may still be going. */
  running(): readonly InterruptedStage[]
  /** Every run of the repository as a dispatch record, oldest first. */
  records(repoId: RepoId): readonly StageRecord[]
  runsOf(repoId: RepoId, kind: PipelineItemKind, number: number): readonly Run[]
  /** Ended runs whose ticket still runs them, read from the stored tickets on every call. */
  unsettled(repoId: RepoId): readonly UnsettledStage[]
  /** The plan file a completed `plan-written` run left, stored before the run ends. */
  plan(repoId: RepoId, runId: string, plan: StagePlanFile): Promise<void>
}
