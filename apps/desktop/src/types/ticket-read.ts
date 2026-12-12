// What a flow session's tracker reads return: a keyword search and one ticket in any state.
import type { BacklogLinkList, BacklogParentRead } from '@/types/backlog'
import type { GitHubRepoRef, ItemStateName, PipelineFailureKind } from '@/types/github'

export type TicketSearchState = 'open' | 'closed' | 'all'

export interface TicketSearchParams {
  readonly repo: GitHubRepoRef
  readonly query: string
  readonly state: TicketSearchState
  readonly first: number
}

export interface TicketSearchHit {
  readonly number: number
  readonly title: string
  readonly url: string
  readonly state: ItemStateName
  readonly labels: readonly string[]
}

/** `total` is the vendor's match count, which can exceed `hits.length`. */
export type TicketSearchResponse =
  | { readonly ok: true; readonly hits: readonly TicketSearchHit[]; readonly total: number; readonly fetchedAt: string }
  | { readonly ok: false; readonly kind: PipelineFailureKind; readonly message: string; readonly fetchedAt: string }

export interface TicketComment {
  readonly author: string | null
  readonly createdAt: string
  readonly body: string
}

/** `total` is the vendor's comment count; `items` holds only the newest page. */
export type TicketCommentsRead =
  | { readonly ok: true; readonly items: readonly TicketComment[]; readonly total: number }
  | { readonly ok: false; readonly reason: string }

export interface TicketContext {
  readonly number: number
  readonly title: string
  readonly url: string
  readonly state: ItemStateName
  readonly body: string
  readonly labels: readonly string[]
  readonly comments: TicketCommentsRead
  readonly parent: BacklogParentRead
  readonly children: BacklogLinkList
  readonly blockedBy: BacklogLinkList
  readonly blocking: BacklogLinkList
}

export type TicketContextFailureKind = PipelineFailureKind | 'issue-missing'

export type TicketContextResponse =
  | { readonly ok: true; readonly ticket: TicketContext; readonly fetchedAt: string }
  | { readonly ok: false; readonly kind: TicketContextFailureKind; readonly message: string; readonly fetchedAt: string }
