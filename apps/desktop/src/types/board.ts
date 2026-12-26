// Pure types and constants for the board projection. No import here may reach a Node builtin or `src/main/`, so this file compiles under `typecheck:web`.
import type { RepoId } from '@/utils/repos'
import type { RegistryFailureKind } from '@/types/ipc'
import type { ItemStatus, PipelineState, ReconciledItem, RepositoryState } from '@/types/state'
import type { ActionAvailability, DecisionAvailability, ItemActionResult, OperatorAction, OperatorDecision, OverrideAvailability } from '@/types/actions'
import type { StackLinkFailure, StageAgent, TickClaim, TickHeld, TickLabelRepair, TickReport } from '@/types/tick'
import type { BudgetNote, DispatchOwner, DispatchRecord, RepoDispatchStatus, RunStatesSnapshot } from '@/types/dispatch'
import type { PendingPermission, SessionKey } from '@/types/hosting'
import type { AskQuestion, PendingInteraction } from '@/utils/hosting/controls'
import type { InterruptedStage } from '@/types/stage'
import type { Ticket, TicketRef } from '@/types/ticket'
import type { PhaseTone } from '@/types/components'
import type { BlockerRead, ClaimBlocker, PipelineItemKind } from '@/types/github'
import type { TicketView } from '@/utils/pipeline/stages'
import type { StuckRepoCause } from '@/utils/pipeline/stuck'

/** The four sources the watcher polls independently; `itemStates` is a dependent re-check fired internally, never independently schedulable. */
export const SOURCE_KINDS = ['github', 'sessions', 'worktrees', 'denials'] as const

export type SourceKind = (typeof SOURCE_KINDS)[number]

/** GitHub is expensive; the three local reads are cheap and run far more often. `github` is the full-sweep cadence — CI checks and reviews ride only this tier — while change-triggered sweeps use `GITHUB_PRECHECK_INTERVAL_MS` as their floor. Shared by the scheduler and the staleness rule so the two agree on "one interval old". */
export const SOURCE_BASE_INTERVAL_MS: Readonly<Record<SourceKind, number>> = {
  github: 60_000,
  sessions: 15_000,
  worktrees: 15_000,
  denials: 15_000,
}

/** The issues-list ETag pre-check's cadence, and the floor under the sweeps it triggers — a 304 costs no rate limit. */
export const GITHUB_PRECHECK_INTERVAL_MS = 10_000

/** How long after an in-flight label is added an unclaimed item stays in flight, absorbing scan lag and GitHub/local clock skew. */
export const CLAIM_SCAN_GRACE_MS = SOURCE_BASE_INTERVAL_MS.sessions

/** Backoff doubles from a source's base interval up to this ceiling. */
export const BACKOFF_CEILING_MS = 15 * 60 * 1000

/** Below this many points remaining, the GitHub source defers to the window's own `resetAt` instead of a doubled guess. */
export const RATE_LIMIT_FLOOR = 200

/** The share of the hourly GraphQL limit the app's own polling may use, across every registered repository. */
export const BUDGET_SHARE = 0.5

/** Used when a read reports no `limit`; 5,000 is the smallest standard hourly budget. */
export const DEFAULT_GRAPHQL_LIMIT = 5000

/** A `stalled` verdict renders as `stalled` only when the GitHub read behind it is within `githubIntervalMs + STALE_GRACE_MS`, wide enough to absorb ordinary poll jitter. */
export const STALE_GRACE_MS = 30_000

export interface SourceHealth {
  readonly lastSuccessAt: string | null
  readonly lastAttemptAt: string | null
  readonly consecutiveFailures: number
  readonly lastError: string | null
  /** Base until a failure doubles it, reset to base on the next success. */
  readonly intervalMs: number
  /** Set only by a rate-limited GitHub failure — overrides the doubled-interval guess with the known reset instant. */
  readonly deferredUntil: string | null
}

export function initialHealth(kind: SourceKind): SourceHealth {
  return {
    lastSuccessAt: null,
    lastAttemptAt: null,
    consecutiveFailures: 0,
    lastError: null,
    intervalMs: SOURCE_BASE_INTERVAL_MS[kind],
    deferredUntil: null,
  }
}

/** An unparseable instant reads as not deferred, so a read that is really limited fails cleanly and sets a fresh `deferredUntil`. */
export function isDeferred(health: SourceHealth, now: Date): boolean {
  return health.deferredUntil !== null && Date.parse(health.deferredUntil) > now.getTime()
}

/** One repository's own health across all four sources; `sessions` is the one machine-wide scan's health, copied onto every repository. */
export interface RepositoryHealth {
  readonly repoId: RepoId
  readonly github: SourceHealth
  readonly sessions: SourceHealth
  readonly worktrees: SourceHealth
  readonly denials: SourceHealth
}

export interface PollPolicy {
  readonly baseIntervalMs: Readonly<Record<SourceKind, number>>
  readonly backoffCeilingMs: number
  readonly rateLimitFloor: number
  readonly staleGraceMs: number
}

export const DEFAULT_POLL_POLICY: PollPolicy = {
  baseIntervalMs: SOURCE_BASE_INTERVAL_MS,
  backoffCeilingMs: BACKOFF_CEILING_MS,
  rateLimitFloor: RATE_LIMIT_FLOOR,
  staleGraceMs: STALE_GRACE_MS,
}

/** The issue numbers one ready repository's auto-plan swap will act on, so the renderer reads the planner's own answer instead of deriving a second one. */
export interface AutoPlanStatus {
  readonly repoId: RepoId
  readonly approving: readonly number[]
}

/** What the watcher knows about its registry read; `unread` means no snapshot has been built from a registry list yet. */
export type SnapshotRead =
  | { readonly kind: 'unread' }
  | { readonly kind: 'read' }
  | { readonly kind: 'registry-failed'; readonly failure: RegistryFailureKind; readonly message: string }

/** The one payload the watcher pushes and the renderer ever reads; `health` and `policy` are carried alongside `state` rather than folded into it. */
export interface BoardSnapshot {
  readonly read: SnapshotRead
  readonly state: PipelineState
  readonly health: readonly RepositoryHealth[]
  readonly policy: PollPolicy
  /** One `TickReport` per ready repository, computed inside `buildSnapshot()` from the same `PipelineState` above, never a second poll. */
  readonly tick: readonly TickReport[]
  /** Every registered repository's own run state, stamped onto every snapshot; defaults to an empty, paused run-state set when the watcher has no source wired. */
  readonly runStates: RunStatesSnapshot
  /** The watcher's one timer's next due instant — `null` once `stop()` has run, the honest rendering of "no wakeup scheduled". */
  readonly nextWakeupAt: string | null
  readonly emittedAt: string
  /** One row per ready repository, this app's own dispatcher state, computed inside `buildSnapshot()` from `dispatcher.status()`. `[]` when no dispatcher is wired. */
  readonly dispatch: readonly RepoDispatchStatus[]
  /** One entry per ready repository; a missing owner, a blind read or a refused swap leaves an issue out, so it stays with the operator. */
  readonly autoPlan: readonly AutoPlanStatus[]
}

/** A presentation verdict — the only value it may change is `stalled` → `in-flight`; it never rewrites `ReconciledItem.status` itself. */
export interface DisplayStatus {
  readonly status: ItemStatus
  readonly staleGithub: boolean
  readonly githubAgeMs: number | null
}

/** A live hosted stage session for this row's item — the app's own dispatch evidence, independent of whether the agent has swapped a label yet. */
export interface LiveStage {
  readonly agent: StageAgent
  readonly sessionKey: SessionKey
}

export interface BoardItemRow {
  /** The ticket's status source — the pull request once it carries a stage label, else the issue. Every action and decision acts on this item; every display reads `ticket`. */
  readonly item: ReconciledItem
  readonly ticket: Ticket
  readonly view: TicketView
  readonly displayStatus: DisplayStatus
  /** `null` when no live stage session matches this item's repository, kind and number. */
  readonly liveStage: LiveStage | null
  /** `actionsFor`'s own result for this item, so the row renders from one already-computed value, never a second derivation client-side. */
  readonly actions: Readonly<Record<OperatorAction, ActionAvailability>>
  readonly override: OverrideAvailability
  /** `decisionsFor`'s own result for this item, same rule as `actions` above. */
  readonly decisions: Readonly<Record<OperatorDecision, DecisionAvailability>>
  /** This item's repository's own `RepositoryState.viewer`, copied onto the row so `phase-history.ts`'s "you" resolution never needs a second repository lookup. */
  readonly viewer: string | null
  /** The auto-plan swap will approve this ticket's plan on its own, so it is not waiting on the operator. */
  readonly autoApproving: boolean
  /** What a blocked ticket is held on, `null` when it is not blocked. */
  readonly blockedOn: BlockedOn | null
  /** The ticket this row is stacked on and what that means for merging; `null` when unstacked. */
  readonly stack: RowStack | null
  /** This row's own tick holds, `null` when not held or the report is blind. */
  readonly held: RowHeld | null
}

/** A stacked row's base ticket; `mergeOrder` is set only for an approved row whose base has not merged. */
export interface RowStack {
  readonly on: number
  readonly key: string
  readonly title: string | null
  readonly url: string | null
  readonly mergeOrder: 'base-open' | 'base-needs-you' | null
}

/** A held row's tick entries and its repository's dispatch owner — the two inputs `heldDetailCopy` reads, so the card and the pane print the same sentence. */
export interface RowHeld {
  readonly entries: readonly TickHeld[]
  readonly owner: DispatchOwner
}

/** Every source for what a ticket is held on: a blocked status or an open agent hand-back; the row tag shows the most specific, the pane shows all. */
export interface BlockedOn {
  readonly dependencies: BlockerRead | null
  /** `text` is `null` only for a questions hand-back with no line after the prefix. */
  readonly session: { readonly kind: 'blocked' | 'questions'; readonly text: string | null; readonly sessionKey: SessionKey } | null
  readonly comment: { readonly text: string; readonly url: string } | null
}

/** The one thing a blocked row's tag names, resolved from a `BlockedOn` by `blockedOnTag`. */
export type BlockedOnTag =
  | { readonly kind: 'dependency'; readonly open: readonly ClaimBlocker[]; readonly shown: number; readonly total: number }
  | { readonly kind: 'session'; readonly handback: 'blocked' | 'questions'; readonly text: string | null }
  | { readonly kind: 'comment'; readonly text: string }
  | { readonly kind: 'unreadable'; readonly reason: string }
  | { readonly kind: 'fallback' }

export interface BoardRepositorySummary {
  readonly repoId: RepoId
  readonly displayName: string
  readonly waiting: number
  readonly inFlight: number
  readonly stalled: number
  /** `null` only when the worktree source has never returned a good read for this repository — never `0` standing in for "did not run". */
  readonly worktreeTotal: number | null
  /** The inspector's own burst copy, verbatim — `null` when nothing on this repository's denial log currently qualifies. */
  readonly denialBurst: string | null
}

export interface BoardProjection {
  /** Every row, sorted by repo display name then number, including rows whose `stageLabel` matches no `LABEL_DEFAULTS` entry. */
  readonly rows: readonly BoardItemRow[]
  readonly notReady: readonly Extract<RepositoryState, { readonly ok: false }>[]
  readonly repositorySummaries: readonly BoardRepositorySummary[]
  readonly totalItems: number
  readonly emittedAt: string
  /** A compact string over every rendered field, deliberately excluding `emittedAt`, so a poll that changed nothing never triggers a rebuild. */
  readonly signature: string
}

export type BoardColumnKey = 'plan' | 'implement' | 'review' | 'revise' | 'merge'

/** The row-level kinds a ticket's own stage can put in Needs you. */
export type RowNeedsYouKind = 'plan-review' | 'ready-to-merge' | 'needs-human' | 'blocked'

export interface BoardColumnCard {
  readonly row: BoardItemRow
}

export interface BoardColumn {
  readonly key: BoardColumnKey
  readonly name: string
  /** The column header's dot, never pulsing. */
  readonly tone: PhaseTone
  readonly cards: readonly BoardColumnCard[]
}

export type ItemActionState = {readonly kind: 'pending'; readonly action: OperatorAction } | { readonly kind: 'result'; readonly action: OperatorAction; readonly result: ItemActionResult }

interface NeedsYouItemBase {
  readonly repoId: RepoId | null
  readonly repo: string | null
  /** The action target — the pull request or issue this row writes to, never the ticket's number. */
  readonly number: number | null
  readonly title: string | null
  readonly url: string | null
  /** The ticket this row belongs to, for display; `null` when no board row matches `number`. */
  readonly ticket: TicketRef | null
  /** The event's own time where the kind has one, else the matched row's `updatedAt`; `null` when neither is known. */
  readonly at: string | null
  /** The board row at this (repoId, number), when one exists — lets `held`/`stalled` reuse its `decisions.unblock` too. */
  readonly matchedRow: BoardItemRow | null
}

/** One row per (repo, number, kind) — an item with two reasons appears twice, each with its own action. */
export type NeedsYouItem =
  | (NeedsYouItemBase & { readonly kind: 'plan-review'; readonly row: BoardItemRow; readonly sessionKey?: SessionKey; readonly permissionId?: string })
  | (NeedsYouItemBase & { readonly kind: 'ready-to-merge'; readonly row: BoardItemRow })
  | (NeedsYouItemBase & { readonly kind: 'needs-human'; readonly row: BoardItemRow })
  | (NeedsYouItemBase & { readonly kind: 'blocked'; readonly row: BoardItemRow })
  | (NeedsYouItemBase & { readonly kind: 'budget'; readonly note: BudgetNote })
  | (NeedsYouItemBase & { readonly kind: 'held'; readonly held: TickHeld })
  | (NeedsYouItemBase & { readonly kind: 'stalled'; readonly claim: TickClaim })
  | (NeedsYouItemBase & { readonly kind: 'stage-question'; readonly sessionKey: SessionKey; readonly permissionId: string; readonly questions: readonly AskQuestion[] })
  | (NeedsYouItemBase & { readonly kind: 'stage-approval'; readonly sessionKey: SessionKey; readonly permissionId: string; readonly agent: StageAgent; readonly toolName: string; readonly path: string; readonly agentReason: string | null; readonly counts: { readonly additions: number; readonly deletions: number } | null })
  /** One row per non-stage session, for its oldest plain permission; `waiting` counts that session's plain permissions and `root` is its worktree root (else folder). */
  | (NeedsYouItemBase & { readonly kind: 'session-permission'; readonly sessionKey: SessionKey; readonly permissionId: string; readonly session: string; readonly permission: PendingPermission; readonly root: string; readonly waiting: number })
  /** `question` is the first question's text, `null` for a plan approval. */
  | (NeedsYouItemBase & { readonly kind: 'flow-waiting'; readonly sessionKey: SessionKey; readonly permissionId: string; readonly flowLabel: string; readonly subject: string; readonly waitingOn: PendingInteraction['kind']; readonly question: string | null })
  /** `live` is true while the denial's own session is still open and idle after it; otherwise the session has ended and Allow applies to future runs. */
  | (NeedsYouItemBase & { readonly kind: 'stage-interrupted'; readonly interrupted: InterruptedStage })
  | (NeedsYouItemBase & { readonly kind: 'worktree-leftover'; readonly interrupted: InterruptedStage })
  /** Every usage-limit interruption across all repositories, collapsed into one row — `resetsAt` is the latest known reset, `null` when none is. */
  | (NeedsYouItemBase & { readonly kind: 'usage-limit'; readonly entries: readonly InterruptedStage[]; readonly resetsAt: string | null; readonly repoNames: ReadonlyMap<RepoId, string> })
  | (NeedsYouItemBase & { readonly kind: 'half-labelled'; readonly repair: TickLabelRepair })
  /** `attempts` counts the consecutive failed launches at the tail of this ticket's own records. */
  | (NeedsYouItemBase & { readonly kind: 'dispatch-failed'; readonly record: DispatchRecord; readonly attempts: number })
  | (NeedsYouItemBase & { readonly kind: 'stack-unlinked'; readonly failure: StackLinkFailure })
  /** A `needs-human` escalation with no recorded reason — its only exit is a manual unblock, but port can't say why. Reclassified out of `needs-human` so the Escalated group only shows escalations that have a reason. */
  | (NeedsYouItemBase & { readonly kind: 'stuck-ticket' })
  /** A repository that is effectively paused (no run-state entry, explicitly paused, or unreadable store) while ≥1 ticket is queued behind it. */
  | (NeedsYouItemBase & { readonly kind: 'stuck-repo'; readonly cause: StuckRepoCause; readonly since: string | null; readonly queued: number })

/** The Needs you item keys last seen, by repository — `''` for an item with no repository. */
export type NeedsYouBaseline = Readonly<Record<string, readonly string[]>>

/** The groups Needs you renders — `stage-question`/`stage-questions` share `questions`, `stage-approval` is `approvals`, and `session-permission` is `permissions`. */
export type NeedsYouGroupKey = 'stuck' | 'plan-review' | 'ready-to-merge' | 'needs-human' | 'blocked' | 'questions' | 'approvals' | 'permissions' | 'interrupted' | 'usage-limit' | 'held' | 'stalled' | 'budget' | 'half-labelled' | 'launch-failed' | 'stack-unlinked' | 'leftover'

export const PHASE_KEYS = ['plan', 'implement', 'review', 'revision', 'merge'] as const

export type PhaseKey = (typeof PHASE_KEYS)[number]

/** The colour family a stage row or phase segment paints with. */
export type Palette = 'plan' | 'implement' | 'review' | 'revise' | 'refresh' | 'needs-you' | 'done' | 'flow'

export type PhaseSegmentState = 'finished' | 'current-working' | 'current-attention' | 'complete' | 'pending'

/** One of the five phases as `PhaseBar`/`PhaseList` paint it; `palette` is `null` for a pending phase, which has no colour yet. */
export interface PhaseSegment {
  readonly phase: PhaseKey
  readonly state: PhaseSegmentState
  readonly palette: Palette | null
}

/** One phase's "who and when" line — `phase-history.ts`'s own result shape, `null` `at` for a current phase whose only line is a cost reading with no entry behind it. */
export interface PhaseDetail {
  readonly line: string
  readonly at: string | null
  /** A second line under the plan phase: why it moved to a stronger model. */
  readonly note?: string
}

/** One (number, kind) a ticket answers to — its issue or its pull request. */
export interface StageLinkTarget {
  readonly number: number
  readonly kind: PipelineItemKind
}

/** One session that worked on a ticket. `state` is `seen` for a link known only from a transcript scan or a terminal-dispatched agent — recency, never called live. */
export interface TicketSessionLink {
  readonly key: string
  readonly who: { readonly kind: 'stage'; readonly agent: StageAgent } | { readonly kind: 'you' }
  /** The phase the session ran in; null for a manual session no phase claims. */
  readonly phase: PhaseKey | null
  readonly state: 'live' | 'ended' | 'started' | 'seen'
  readonly at: string
  readonly endedAt: string | null
  readonly lastActiveAt: string | null
  readonly costUsd: number | null
  readonly operatorJoined: boolean
  readonly title: string | null
  readonly open: { readonly kind: 'session'; readonly sessionKey: SessionKey } | { readonly kind: 'transcript'; readonly sessionId: string; readonly agentId: string | null }
}

/** Every session the ticket ran, in start order. */
export interface TicketSessions {
  readonly links: readonly TicketSessionLink[]
}
