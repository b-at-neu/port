import { createCatalogueCache } from '@/main/linear/tracker/catalogue'
import { postComment, postPlanBody } from '@/main/linear/tracker/comments'
import { applyMirror } from '@/main/linear/tracker/mirror'
import { readClaimPreflight, readGatePreflight, readItemsByNumber, readItemStates, type LinearReadContext } from '@/main/linear/tracker/reads'
import type { ClaimPreflightFetch, GatePreflightFetch, ItemsByNumberFetch, ItemStatesRead } from '@/types/github'
import type { LinearSetupSubject } from '@/types/linear'
import type { ItemNumberParams, ItemRefsParams, MirrorIssueParams } from '@/types/tracker'
import type { PostCommentParams, WriteOutcome } from '@/types/writes'

/** The issue-side members of a tracker, on Linear. Every call names the repository's config, since the team and the stage-state names come from it. */
export interface LinearTracker {
  readonly readItemsByNumber: (subject: LinearSetupSubject, params: ItemRefsParams) => Promise<ItemsByNumberFetch>
  readonly readItemStates: (subject: LinearSetupSubject, params: ItemRefsParams) => Promise<ItemStatesRead>
  readonly readClaimPreflight: (subject: LinearSetupSubject, params: ItemNumberParams) => Promise<ClaimPreflightFetch>
  readonly readGatePreflight: (subject: LinearSetupSubject, params: ItemNumberParams) => Promise<GatePreflightFetch>
  readonly postComment: (subject: LinearSetupSubject, params: PostCommentParams) => Promise<WriteOutcome>
  readonly postPlanBody: (subject: LinearSetupSubject, params: PostCommentParams) => Promise<WriteOutcome>
  readonly mirrorIssue: (subject: LinearSetupSubject, params: MirrorIssueParams) => Promise<WriteOutcome>
}

export function createLinearTracker(ctx: LinearReadContext): LinearTracker {
  const catalogues = createCatalogueCache(ctx)
  return {
    readItemsByNumber: (subject, params) => readItemsByNumber(ctx, subject, params),
    readItemStates: (subject, params) => readItemStates(ctx, subject, params),
    readClaimPreflight: (subject, params) => readClaimPreflight(ctx, subject, params),
    readGatePreflight: (subject, params) => readGatePreflight(ctx, subject, params),
    postComment: (subject, params) => postComment(ctx, subject, params),
    postPlanBody: (subject, params) => postPlanBody(ctx, subject, params),
    mirrorIssue: (subject, params) => applyMirror(ctx, subject, catalogues, params),
  }
}
