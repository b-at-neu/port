import type { BacklogDetailResponse, BacklogResponse } from '@/types/backlog'
import type { BoardHalf, BoardHalfFailure, ClaimPreflightFetch, GatePreflightFetch, GitHubRepoRef, ItemsByNumberFetch, ItemStatesRead, PipelineItemKind } from '@/types/github'
import type { TrackedRef } from '@/types/pipeline-state'
import type { GithubPrecheckOutcome } from '@/types/state'
import type { ApplyLabelsParams, PostCommentParams, WriteOutcome } from '@/types/writes'
import type { DisplayVocabulary } from '@/utils/labels/display'
import type { RepoLabels } from '@/utils/labels/vocabulary'
import type { RepoId } from '@/utils/repos'

/** An issue or pull request by kind and number. */
export interface ItemRef {
  readonly kind: PipelineItemKind
  readonly number: number
}

/** One line of a ticket's `## Pipeline Cost` comment. */
export interface LedgerRow {
  readonly stage: string
  readonly model: string
  readonly startedAt: string
  readonly seconds: number
  readonly outcome: string
}

export type LedgerRead = { readonly ok: true; readonly rows: readonly LedgerRow[]; readonly seconds: number; readonly ref: number | null } | { readonly ok: false; readonly why: string }

export interface BoardIssuesParams {
  readonly repo: GitHubRepoRef
  readonly vocabulary: DisplayVocabulary
  /** The store's issue refs: non-null makes them, not the swept labels, the set of issues read. `null` is the label path. */
  readonly tracked: readonly TrackedRef[] | null
}

/** The issue half of the board read, plus the repository's real label list and the signed-in login — labels and assignment belong to the tracker. */
export type BoardIssuesFetch = (BoardHalf & { readonly repoLabels: RepoLabels; readonly viewer: string | null }) | BoardHalfFailure

export interface ItemNumberParams {
  readonly repo: GitHubRepoRef
  readonly number: number
}

export interface ItemRefsParams {
  readonly repo: GitHubRepoRef
  readonly refs: readonly ItemRef[]
}

export interface BacklogListParams {
  readonly repo: GitHubRepoRef
  /** The store's tracked issue numbers; empty for an unseeded repository until the first poll seeds it. */
  readonly tracked: ReadonlySet<number>
}

export interface LedgerParams {
  readonly owner: string
  readonly name: string
  readonly issue: number
}

export interface TrackerPrecheckParams {
  readonly repoId: RepoId
  readonly repo: GitHubRepoRef
}

export type MirrorIssueParams = Omit<ApplyLabelsParams, 'kind'>

/**
 * The vendor-neutral issue tracker. Params carry no transport: an implementation binds its own context when it is built.
 * On a vendor whose issues and pull requests share one number space, a by-number read may resolve a ref to the other kind, and `resolved[].kind` is always the item's own; a vendor without one resolves only refs of its own kind.
 * `postComment` accepts both kinds, `mirrorIssue` only issues.
 */
export interface Tracker {
  readonly readBoardIssues: (params: BoardIssuesParams) => Promise<BoardIssuesFetch>
  readonly readItemsByNumber: (params: ItemRefsParams) => Promise<ItemsByNumberFetch>
  readonly readItemStates: (params: ItemRefsParams) => Promise<ItemStatesRead>
  readonly readClaimPreflight: (params: ItemNumberParams) => Promise<ClaimPreflightFetch>
  readonly readGatePreflight: (params: ItemNumberParams) => Promise<GatePreflightFetch>
  readonly listBacklog: (params: BacklogListParams) => Promise<BacklogResponse>
  readonly readTicket: (params: ItemNumberParams) => Promise<BacklogDetailResponse>
  readonly readLedger: (params: LedgerParams) => Promise<LedgerRead>
  readonly precheck: (params: TrackerPrecheckParams) => Promise<GithubPrecheckOutcome>
  readonly forget: (repoId: RepoId) => void
  readonly postPlanBody: (params: PostCommentParams) => Promise<WriteOutcome>
  readonly postComment: (params: PostCommentParams) => Promise<WriteOutcome>
  readonly mirrorIssue: (params: MirrorIssueParams) => Promise<WriteOutcome>
}
