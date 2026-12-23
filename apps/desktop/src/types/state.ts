import type { AgentRecord, SessionRecord } from '@/types/sessions'
import type { ClosedPull, PipelineFetch, ItemsByNumberFetch } from '@/types/github'
import type { WorktreesRead } from '@/types/local'
import type { ItemRef } from '@/types/tracker'
import type { BoardSnapshot, SourceKind } from '@/types/board'

// Renderer-safe reconciled shapes for the unified state model. No import here may reach a Node builtin — only `main/pipeline/board/` joins the four adapters. A condition a human or the environment could cause is a value, never a throw.
import type { VocabularyReport } from '@/utils/labels/vocabulary'
import type { MirrorFailure } from '@/types/pipeline-state'
import type { BlockerRead, CheckContext, ClosingPullRequest, IntegrationChecks, IssueCommentNode, Mergeable, ParentLink, PipelineFailureKind, PipelineItemKind, PullRequestCommentNode, RateLimitInfo, ReviewNode, StackBase, TruncatedSet, UnavailableAlias } from '@/types/github'
import type { RepoDiagnostic, RepoId, RepoProblem } from '@/utils/repos'
import type { DenialsRead, UnresolvedReason } from '@/types/local'
import type { PortStageAgent, SessionScan } from '@/types/sessions'
import type { Ticket } from '@/utils/pipeline/ticket'

/** From the ticket's status plus the attachment ladder. `stalled` is a report, never a proof — a session scan that could not run is absence of evidence and never produces this verdict. */
export type ItemStatus = 'waiting' | 'in-flight' | 'stalled' | 'gated' | 'terminal' | 'unstaged' | 'interrupted'

/** Why `status` reads the way it does — distinguishes "nothing claims this" from "the transcript hasn't moved" from "the app couldn't even check". `awaiting-scan` means claimed on GitHub, and no session scan has run since then that could have seen the claimant. */
export type StatusEvidence = 'sessions-unavailable' | 'agent-active' | 'session-active' | 'all-dormant' | 'no-claimant' | 'awaiting-scan'

/** Accompanies `status: 'waiting'`, first hit wins: `nobody` is unassigned; `operator-session` means the `SESSION REQUIRED` marker holds; `cockpit` is the ordinary case. */
export type WaitingOn = 'cockpit' | 'operator-session' | 'nobody'

/** Why `linked` is `null` — `counterpart-merged` is an issue at `pr opened` whose closing pull request merged before GitHub closed the issue; `counterpart-not-open` is one whose pull request is closed unmerged, unknown or unreadable. Neither is ever rendered as "awaiting merge". */
export type LinkReason = 'no-closing-keyword' | 'counterpart-not-open' | 'counterpart-merged'

export type AgentAttachMatch = 'direct' | 'linked'

/** An `AgentRecord` matched to this item, directly or via its linked counterpart. */
export interface AttachedAgent {
  readonly agentId: string
  readonly agentType: string
  readonly stage: PortStageAgent | null
  readonly model: string | null
  readonly activity: 'active' | 'idle' | 'dormant'
  readonly idleMs: number
  readonly lastActivityAt: string
  readonly match: AgentAttachMatch
  /** The parent session whose transcript holds this subagent. */
  readonly sessionId: string
}

/** A `SessionRecord` matched to this item — carries `role`/`roleEvidence` so an operator-session claim is visibly a session, never indistinguishable from a dispatched subagent. */
export interface AttachedSession {
  readonly sessionId: string
  readonly role: 'cockpit' | 'implement' | 'other'
  readonly roleEvidence: 'worktree-name' | 'stage-agent' | 'first-prompt' | null
  readonly activity: 'active' | 'idle' | 'dormant'
  readonly idleMs: number
  readonly lastActivityAt: string
  readonly match: AgentAttachMatch
}

/** A `SessionRecord` that worked on this item, matched by worktree, branch or ticket-label title — display only, never read by `statusOf`. */
export interface WorkSession {
  readonly sessionId: string
  readonly title: string | null
  readonly lastActivityAt: string
  readonly activity: 'active' | 'idle' | 'dormant'
  readonly match: 'worktree' | 'branch' | 'title'
}

/** A `WorktreeEntry` whose `correlation.number` matches this item. An entry with `unresolved` set is never guessed onto an item — it lands in `uncorrelatedWorktrees` instead. */
export interface AttachedWorktree {
  readonly path: string
  readonly branch: string | null
  readonly producer: 'operator' | 'dispatched' | 'other'
  readonly rung: 'upstream-branch' | 'branch-name' | 'directory-basename' | 'head-subject'
  readonly locked: boolean
  readonly prunable: boolean
}

/** Why a number named by a worktree or an agent record never appeared in the open-only sweep — resolved through `tracker.readItemsByNumber`, never inferred. `recheck-unavailable` is never collapsed into `number-not-found`. */
export type OrphanReason = 'item-merged' | 'item-closed' | 'item-open-unlabelled' | 'number-not-found' | 'recheck-unavailable'

export interface OrphanItem {
  readonly number: number
  readonly kind: PipelineItemKind | null
  readonly from: 'worktree' | 'agent'
  readonly reason: OrphanReason
}

/** Every shape one reconciled item carries. `sources` names which adapters actually contributed a fact to this item — freshness lives once per repository, not copied per item. */
export interface ReconciledItem {
  readonly repoId: RepoId
  readonly repo: string
  readonly kind: PipelineItemKind
  readonly number: number
  readonly title: string
  readonly url: string
  readonly assignees: readonly string[]
  /** Wears the repository's resolved marker label, matched case-insensitively. Board display only; the tick never reads it. */
  readonly marked: boolean
  /** The ticket record this item belongs to; `null` while the repository is unseeded or the item is untracked. Every decision reads it. */
  readonly ticket: Ticket | null
  readonly status: ItemStatus
  readonly statusEvidence: StatusEvidence | null
  readonly waitingOn: WaitingOn | null
  readonly sessionRequired: boolean
  readonly linked: number | null
  readonly linkReason: LinkReason | null
  readonly agents: readonly AttachedAgent[]
  readonly sessions: readonly AttachedSession[]
  readonly worktrees: readonly AttachedWorktree[]
  /** Every session on this item's worktree or branch, or titled with its ticket label — the Board pane's "Your sessions" source. */
  readonly workSessions: readonly WorkSession[]
  readonly state: string
  readonly mergedAt: string | null
  /** Copied straight off `PipelineItem.updatedAt` — Needs you's own newest-first sort key. */
  readonly updatedAt: string | null
  readonly sources: readonly ('github' | 'itemStates' | 'sessions' | 'worktrees' | 'denials')[]
  /** The plan's own ` ```files ` fence, parsed for issues only. `null` is "no file list" (dispatches unchecked); `[]` is a fence that parsed to nothing — the two are never collapsed. */
  readonly claimedFiles: readonly string[] | null
  /** Copied straight off `PipelineItem`, pull-request only — `null` for an issue. Feeds `utils/pipeline/gates.ts`'s `effectiveCycleCap`/`zeroDiffGate`. */
  readonly headRefOid: string | null
  /** Copied straight off `PipelineItem`, pull-request only — `null` for an issue. The branch a stack refresh rebases onto. */
  readonly baseRefName: string | null
  /** Copied straight off `PipelineItem`, pull-request only — `null` for an issue. The branch a pull request stacked on this one targets. */
  readonly headRefName: string | null
  /** Copied straight off `PipelineItem`, pull-request only — `null` for an issue or an unreadable base. Feeds `main/pipeline/tick/stack.ts`. */
  readonly stackBase: StackBase | null
  /** Copied straight off `PipelineItem`, pull-request only — `null` for an issue. Feeds `utils/pipeline/gates.ts`'s `mergeabilityRoute`. */
  readonly mergeable: Mergeable
  readonly reviews: readonly ReviewNode[] | null
  readonly comments: readonly PullRequestCommentNode[] | null
  /** `codeReviewCount(reviews)` (verdictless reviews excluded, floored by the stored cycle count), precomputed here so the renderer never re-derives it from raw review bodies — `null` for an issue. */
  readonly reviewCycleCount: number | null
  /** Copied straight off `PipelineItem`, pull-request only — `null` for an issue. Feeds `utils/pipeline/checks.ts`'s `rollupVerdict` for the approval-withdrawal observation, and `zeroDiffChecksOf` for the zero-diff gate on `readyForReview`. */
  readonly checkRollup: readonly CheckContext[] | null
  /** Whether this issue's body carries `link.ts`'s own `IMPLEMENTATION_PLAN_HEADING`, trimmed-line exact — `null` for a pull request, never a second copy of the heading. Feeds `main/pipeline/tick/repair.ts`'s `plan-missing-approved` shape. */
  readonly planPresent: boolean | null
  /** Copied straight off `PipelineItem` — the Board's "held on" dependency read, `null` for a pull request. */
  readonly blockers: BlockerRead | null
  /** Copied straight off `PipelineItem` — the parent epic, `null` for a pull request and when not read. */
  readonly parent: ParentLink | null
  /** Copied straight off `PipelineItem` — the newest comments of a blocked issue, `null` when not read. */
  readonly blockerComments: readonly IssueCommentNode[] | null
  /** Copied straight off `PipelineItem` — the pull requests closing this issue, `null` when unread or errored and for a pull request. Feeds `main/pipeline/tick/adopt.ts`. */
  readonly closingPullRequests: readonly ClosingPullRequest[] | null
  /** The store's failed label mirror for this item — set only under a store view. */
  readonly mirrorFailure?: MirrorFailure | null
}

/** `{ at }` when the source answered, `{ unavailable: <reason> }` when it did not — never a stale-looking timestamp standing in for "did not run". */
export type FreshnessEntry = { readonly at: string } | { readonly unavailable: string }

export interface RepositoryFreshness {
  readonly github: FreshnessEntry
  readonly itemStates: FreshnessEntry
  readonly sessions: FreshnessEntry
  readonly worktrees: FreshnessEntry
  readonly denials: FreshnessEntry
}

/** A worktree correlated to a number the open sweep never returned would otherwise vanish entirely. `registered` is every entry `readWorktrees` returned; `null`, never `0`, when the worktree source itself failed. */
export interface WorktreeTotals {
  readonly registered: number
  readonly attached: number
  readonly uncorrelated: number
}

/** One repository's reconciled view. A non-`ready` entry is a `RepositoryState` too, never a dropped row — it carries `RepoProblem` verbatim rather than silently omitting a misconfigured repository. */
export type RepositoryState =
  | {
      readonly ok: true
      readonly repoId: RepoId
      readonly repo: string
      readonly displayName: string
      readonly items: readonly ReconciledItem[]
      readonly orphans: readonly OrphanItem[]
      readonly uncorrelatedWorktrees: readonly { readonly path: string; readonly reason: UnresolvedReason }[]
      readonly denials: DenialsRead
      readonly diagnostics: readonly RepoDiagnostic[]
      readonly vocabulary: VocabularyReport
      readonly unavailable: readonly UnavailableAlias[]
      readonly truncated: readonly TruncatedSet[]
      readonly rateLimit: RateLimitInfo
      readonly freshness: RepositoryFreshness
      readonly worktreeTotals: WorktreeTotals | null
      /** The operator's signed-in login, carried straight off `PipelineFetch.viewer` — `null`, never a guess, when unresolvable. */
      readonly viewer: string | null
      /** The account the transport writes as, carried from `PipelineFetch.writer` — equals `viewer` until the transport switches. `null` when the sweep's `viewer { login }` was unresolvable. */
      readonly writer: string | null
      /** The integration branch's check statuses off `PipelineFetch.integrationChecks` — `null` when its history was unreadable, which the integration-red gate holds on rather than refreshing. */
      readonly integrationChecks: IntegrationChecks | null
      /** Whether GitHub deletes a merged pull request's head branch, off `PipelineFetch.deleteBranchOnMerge` — `null` when unread, which raises no warning. */
      readonly deleteBranchOnMerge: boolean | null
      /** `entry.config.modules.approvalGate`, copied onto every item read so the ungated selection and `actionsFor` never need a second config read. */
      readonly approvalGate: boolean
      /** `entry.config.concurrency`, copied the same way `approvalGate` is, so `planTick`'s file-contention gate never needs a second config read. */
      readonly concurrency: { readonly sharedFiles: readonly string[]; readonly overlapThreshold: number; readonly stacking: boolean }
      /** `entry.config.reviewCycleCap`, copied the same way `approvalGate` is, so `decisionsFor` never needs a second config read. */
      readonly reviewCycleCap: number
      /** `entry.config.ticketPrefix`, copied the same way, so every ticket key is built from the state it is shown with. */
      readonly ticketPrefix: string
    }
  | {
      readonly ok: false
      readonly repoId: RepoId
      readonly displayName: string
      readonly reason: 'not-ready'
      readonly problem: RepoProblem
    }
  | {
      readonly ok: false
      readonly repoId: RepoId
      readonly repo: string
      readonly displayName: string
      readonly reason: 'github-unavailable'
      readonly kind: PipelineFailureKind
      readonly message: string
      readonly freshness: RepositoryFreshness
    }

/** The top-level result `readPipelineState` returns — `sessions` is the whole `SessionScan` at this level, never per repository: one machine-wide call, machine-level facts. */
export interface PipelineState {
  readonly repositories: readonly RepositoryState[]
  readonly sessions: SessionScan
  readonly readAt: string
}

/** The repository-scoped slice of the whole-machine `SessionScan`, never a second scan. `available` is `false` only when the scan itself failed. */
export interface RepoSessionSlice {
  readonly agents: readonly AgentRecord[]
  readonly sessions: readonly SessionRecord[]
  readonly available: boolean
  readonly freshness: FreshnessEntry
}

/** What every refresh primitive reports back for health bookkeeping — `schedule.ts` reads this, never the cache directly. */
export interface RefreshOutcome {
  readonly ok: boolean
  readonly at: string
  readonly error?: string
  /** GitHub-only — the window this attempt read, so `schedule.ts`'s `deferredUntil` can defer even a successful-but-low-headroom read. */
  readonly rateLimit?: RateLimitInfo | null
  /** GitHub-only — tracked items the read found closed, merged or gone. */
  readonly closed?: readonly ItemRef[]
  /** GitHub-only — set only when the issue half was handed in: the orphan issue numbers the caller must re-read and record, since the worker cannot reach that tracker. */
  readonly orphans?: readonly number[]
  /** GitHub-only — the pull requests among the tracked items that merged. */
  readonly merged?: readonly number[]
  /** GitHub-only — the pull requests among the tracked items that closed unmerged. */
  readonly closedPulls?: readonly ClosedPull[]
  /** GitHub-only — so a `rate-limited` failure can defer to `resetAt` rather than double the interval like any other failure. */
  readonly failureKind?: PipelineFailureKind | null
}

/** `changed` is false for a 304 and for the first, cache-priming 200. */
export type GithubPrecheckOutcome =
  | { readonly ok: true; readonly at: string; readonly changed: boolean }
  | { readonly ok: false; readonly at: string; readonly error: string }

export interface SourceCache {
  readonly github: Map<RepoId, PipelineFetch>
  /** Keyed with the fetch it belongs to, never independently schedulable — `SOURCE_KINDS` deliberately excludes `itemStates`. */
  readonly itemStates: Map<RepoId, ItemsByNumberFetch | null>
  readonly worktrees: Map<RepoId, WorktreesRead>
  readonly denials: Map<RepoId, DenialsRead>
  /** One machine-wide scan, never per repository. */
  sessions: SessionScan | null
}

export interface PipelineWatcher {
  readonly refresh: (request?: RefreshRequest) => Promise<BoardSnapshot>
  readonly snapshot: () => BoardSnapshot
  readonly stop: () => void
  /** Re-reads `dispatchStatus()` onto the existing snapshot — never a second `buildSnapshot()` call, so it never produces a duplicate trajectory-record line or re-runs a poll. */
  readonly republish: () => void
}

export interface RefreshRequest {
  readonly repoId?: RepoId
  readonly source?: SourceKind
}

export interface TimerHandle {
  readonly clear: () => void
}

export type TimerFactory = (callback: () => void, ms: number) => TimerHandle
