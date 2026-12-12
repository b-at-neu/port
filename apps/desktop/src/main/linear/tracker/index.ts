import { listBacklog } from '@/main/linear/tracker/backlog'
import { readTicket } from '@/main/linear/tracker/backlog-detail'
import { readBoardIssues } from '@/main/linear/tracker/board'
import { createCatalogueCache } from '@/main/linear/tracker/catalogue'
import { postComment, postPlanBody } from '@/main/linear/tracker/comments'
import { readLedger, writeLedger } from '@/main/linear/tracker/ledger'
import { applyMirror } from '@/main/linear/tracker/mirror'
import { createPrecheck } from '@/main/linear/tracker/precheck'
import { searchTickets } from '@/main/linear/tracker/search'
import { readTicketContext } from '@/main/linear/tracker/ticket-context'
import { addBlockedBy, createTicket, linkParent, updateTicket } from '@/main/linear/tracker/tickets'
import type { BlockedByParams, CreateTicketParams, LinkParentParams, UpdateTicketParams, VendorTicketWrite } from '@/types/ticket-writes'
import type { TicketContextResponse, TicketSearchParams, TicketSearchResponse } from '@/types/ticket-read'
import { readClaimPreflight, readGatePreflight, readItemsByNumber, readItemStates, type LinearReadContext } from '@/main/linear/tracker/reads'
import type { BacklogDetailResponse, BacklogResponse } from '@/types/backlog'
import type { ClaimPreflightFetch, GatePreflightFetch, ItemsByNumberFetch, ItemStatesRead } from '@/types/github'
import type { LinearSetupSubject } from '@/types/linear'
import type { GithubPrecheckOutcome } from '@/types/state'
import type { BacklogListParams, BoardIssuesFetch, BoardIssuesParams, ItemNumberParams, ItemRefsParams, LedgerParams, LedgerRead, LedgerWrite, LedgerWriteParams, MirrorIssueParams, TrackerPrecheckParams } from '@/types/tracker'
import type { PostCommentParams, WriteOutcome } from '@/types/writes'
import type { RepoId } from '@/utils/repos'

/** The issue-side members of a tracker, on Linear. Every call names the repository's config, since the team and the stage-state names come from it. */
export interface LinearTracker {
  readonly readBoardIssues: (subject: LinearSetupSubject, params: BoardIssuesParams) => Promise<BoardIssuesFetch>
  readonly readItemsByNumber: (subject: LinearSetupSubject, params: ItemRefsParams) => Promise<ItemsByNumberFetch>
  readonly readItemStates: (subject: LinearSetupSubject, params: ItemRefsParams) => Promise<ItemStatesRead>
  readonly readClaimPreflight: (subject: LinearSetupSubject, params: ItemNumberParams) => Promise<ClaimPreflightFetch>
  readonly readGatePreflight: (subject: LinearSetupSubject, params: ItemNumberParams) => Promise<GatePreflightFetch>
  readonly listBacklog: (subject: LinearSetupSubject, params: BacklogListParams) => Promise<BacklogResponse>
  readonly readTicket: (subject: LinearSetupSubject, params: ItemNumberParams) => Promise<BacklogDetailResponse>
  readonly searchTickets: (subject: LinearSetupSubject, params: TicketSearchParams) => Promise<TicketSearchResponse>
  readonly readTicketContext: (subject: LinearSetupSubject, params: ItemNumberParams) => Promise<TicketContextResponse>
  readonly readLedger: (subject: LinearSetupSubject, params: LedgerParams) => Promise<LedgerRead>
  readonly writeLedger: (subject: LinearSetupSubject, params: LedgerWriteParams) => Promise<LedgerWrite>
  readonly precheck: (subject: LinearSetupSubject, params: TrackerPrecheckParams) => Promise<GithubPrecheckOutcome>
  readonly forget: (repoId: RepoId) => void
  readonly postComment: (subject: LinearSetupSubject, params: PostCommentParams) => Promise<WriteOutcome>
  readonly postPlanBody: (subject: LinearSetupSubject, params: PostCommentParams) => Promise<WriteOutcome>
  readonly mirrorIssue: (subject: LinearSetupSubject, params: MirrorIssueParams) => Promise<WriteOutcome>
  readonly createTicket: (subject: LinearSetupSubject, params: CreateTicketParams) => Promise<VendorTicketWrite>
  readonly updateTicket: (subject: LinearSetupSubject, params: UpdateTicketParams) => Promise<VendorTicketWrite>
  readonly linkParent: (subject: LinearSetupSubject, params: LinkParentParams) => Promise<VendorTicketWrite>
  readonly addBlockedBy: (subject: LinearSetupSubject, params: BlockedByParams) => Promise<VendorTicketWrite>
}

export function createLinearTracker(ctx: LinearReadContext): LinearTracker {
  const catalogues = createCatalogueCache(ctx)
  const changes = createPrecheck(ctx)
  return {
    readBoardIssues: (subject, params) => readBoardIssues(ctx, subject, params),
    readItemsByNumber: (subject, params) => readItemsByNumber(ctx, subject, params),
    readItemStates: (subject, params) => readItemStates(ctx, subject, params),
    readClaimPreflight: (subject, params) => readClaimPreflight(ctx, subject, params),
    readGatePreflight: (subject, params) => readGatePreflight(ctx, subject, params),
    listBacklog: (subject, params) => listBacklog(ctx, subject, params),
    readTicket: (subject, params) => readTicket(ctx, subject, params),
    searchTickets: (subject, params) => searchTickets(ctx, subject, params),
    readTicketContext: (subject, params) => readTicketContext(ctx, subject, params),
    readLedger: (subject, params) => readLedger(ctx, subject, params),
    writeLedger: (subject, params) => writeLedger(ctx, subject, params),
    precheck: changes.precheck,
    forget: changes.forget,
    postComment: (subject, params) => postComment(ctx, subject, params),
    postPlanBody: (subject, params) => postPlanBody(ctx, subject, params),
    mirrorIssue: (subject, params) => applyMirror(ctx, subject, catalogues, params),
    createTicket: (subject, params) => createTicket(ctx, subject, params),
    updateTicket: (subject, params) => updateTicket(ctx, subject, params),
    linkParent: (subject, params) => linkParent(ctx, subject, params),
    addBlockedBy: (subject, params) => addBlockedBy(ctx, subject, params),
  }
}
