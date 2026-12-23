import type { BacklogDetailResponse, BacklogResponse } from '@/types/backlog'
import type { BoardHalf, BoardHalfFailure, ClaimPreflightFetch, GatePreflightFetch, GitHubRepoRef, ItemsByNumberFetch, ItemStatesRead, PipelineFailureKind, PipelineItemKind } from '@/types/github'
import type { TrackedRef } from '@/types/pipeline-state'
import type { GithubPrecheckOutcome } from '@/types/state'
import type { TicketContextResponse, TicketSearchParams, TicketSearchResponse } from '@/types/ticket-read'
import type { BlockedByParams, CreateTicketParams, LinkParentParams, TicketWriteResult, UpdateTicketParams } from '@/types/ticket-writes'
import type { ApplyLabelsParams, PostCommentParams, WriteOutcome } from '@/types/writes'
import type { DisplayVocabulary } from '@/utils/labels/display'
import type { RepoLabels } from '@/utils/labels/vocabulary'
import type { RepoId } from '@/utils/repos'

/** An issue or pull request by kind and number. */
export interface ItemRef {
  readonly kind: PipelineItemKind
  readonly number: number
}

/** The signed-in GitHub login, the one identity every assignee comparison uses. */
export type ViewerLoginRead = { readonly ok: true; readonly login: string } | { readonly ok: false; readonly kind: PipelineFailureKind; readonly message: string }

/** One line of a ticket's `## Pipeline Cost` comment. */
export interface LedgerRow {
  readonly stage: string
  readonly model: string
  readonly startedAt: string
  readonly seconds: number
  readonly outcome: string
}

/** `ref` is the vendor's opaque id for the ledger comment, or `null` when there is none yet. */
export type LedgerRead = { readonly ok: true; readonly rows: readonly LedgerRow[]; readonly seconds: number; readonly ref: string | null } | { readonly ok: false; readonly why: string }

export type LedgerWrite = { readonly ok: true } | { readonly ok: false; readonly error: string }

export interface LedgerWriteParams {
  readonly owner: string
  readonly name: string
  readonly issue: number
  readonly ref: string | null
  readonly body: string
  readonly scratchDir: string
}

export interface BoardIssuesParams {
  readonly repo: GitHubRepoRef
  readonly vocabulary: DisplayVocabulary
  /** The store's issue refs: non-null makes them, not the swept labels, the set of issues read. `null` is the label path. */
  readonly tracked: readonly TrackedRef[] | null
}

/** The issue half of the board read, plus the repository's real label list, the operator login, and the writing identity. */
export type BoardIssuesFetch = (BoardHalf & { readonly repoLabels: RepoLabels; readonly viewer: string | null; readonly writer: string | null }) | BoardHalfFailure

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

export type MirrorIssueParams = Omit<ApplyLabelsParams, 'kind'> & {
  /** The ticket is finished: a tracker with workflow states moves the issue to its terminal one. */
  readonly done: boolean
}

/** Where issues and pull requests share one number space, a by-number read may resolve to the other kind; `resolved[].kind` is always the item's own. */
export interface Tracker {
  readonly readBoardIssues: (params: BoardIssuesParams) => Promise<BoardIssuesFetch>
  readonly readItemsByNumber: (params: ItemRefsParams) => Promise<ItemsByNumberFetch>
  readonly readItemStates: (params: ItemRefsParams) => Promise<ItemStatesRead>
  readonly readClaimPreflight: (params: ItemNumberParams) => Promise<ClaimPreflightFetch>
  readonly readGatePreflight: (params: ItemNumberParams) => Promise<GatePreflightFetch>
  readonly listBacklog: (params: BacklogListParams) => Promise<BacklogResponse>
  readonly readTicket: (params: ItemNumberParams) => Promise<BacklogDetailResponse>
  readonly searchTickets: (params: TicketSearchParams) => Promise<TicketSearchResponse>
  readonly readTicketContext: (params: ItemNumberParams) => Promise<TicketContextResponse>
  readonly readLedger: (params: LedgerParams) => Promise<LedgerRead>
  readonly writeLedger: (params: LedgerWriteParams) => Promise<LedgerWrite>
  readonly precheck: (params: TrackerPrecheckParams) => Promise<GithubPrecheckOutcome>
  readonly forget: (repoId: RepoId) => void
  readonly postPlanBody: (params: PostCommentParams) => Promise<WriteOutcome>
  readonly postComment: (params: PostCommentParams) => Promise<WriteOutcome>
  readonly mirrorIssue: (params: MirrorIssueParams) => Promise<WriteOutcome>
  readonly createTicket: (params: CreateTicketParams) => Promise<TicketWriteResult>
  readonly linkParent: (params: LinkParentParams) => Promise<TicketWriteResult>
  readonly addBlockedBy: (params: BlockedByParams) => Promise<TicketWriteResult>
  /** Refused with `taken-up` when port has already taken the ticket up. */
  readonly updateTicket: (params: UpdateTicketParams) => Promise<TicketWriteResult>
}
