// Renderer-safe contract for the Backlog screen's list; no import here may reach a Node builtin.
import type { ReactNode } from 'react'
import type { BlockerRead, ClaimBlocker, PipelineFailureKind } from '@/types/github'
import type { RepoId } from '@/utils/repos'

// `color` is GitHub's own six-digit lowercase hex without the `#`, or `null` when missing or malformed.
export interface BacklogLabel {
  readonly name: string
  readonly color: string | null
}

export interface BacklogIssueRef {
  readonly number: number
  readonly title: string
  readonly state: 'OPEN' | 'CLOSED'
}

// `parent: null` is a real "no parent"; only `ok: false` is a failed read.
export type ParentRead =
  | { readonly ok: true; readonly parent: BacklogIssueRef | null }
  | { readonly ok: false; readonly reason: string }

// `closed` holds the `CLOSED` blocker nodes; `shown`/`total` mean the same as in `BlockerRead`.
export type ChildBlockerRead =
  | { readonly ok: true; readonly open: readonly ClaimBlocker[]; readonly closed: readonly ClaimBlocker[]; readonly shown: number; readonly total: number }
  | { readonly ok: false; readonly reason: string }

// `claimed` means the child carries a vocabulary label.
export interface BacklogChild extends BacklogIssueRef {
  readonly claimed: boolean
  readonly blockers: ChildBlockerRead
}

// `shown`/`total` mean the same as in `BlockerRead`.
export type ChildrenRead =
  | { readonly ok: true; readonly children: readonly BacklogChild[]; readonly shown: number; readonly total: number }
  | { readonly ok: false; readonly reason: string }

// An open issue carrying no vocabulary label — genuinely unclaimed.
export interface BacklogItem {
  readonly number: number
  readonly title: string
  readonly url: string
  readonly createdAt: string
  readonly assignees: readonly string[]
  readonly labels: readonly BacklogLabel[]
  readonly subIssueCount: number
  readonly blockers: BlockerRead
  readonly blocking: BlockerRead
  readonly parent: ParentRead
  readonly children: ChildrenRead
  // The ticket this row would stack on at dispatch; trackers always set `null` and the `backlog.list` action fills it in.
  readonly stackOn: number | null
}

// `exclude` wins over `include`; a non-empty `include` keeps an item carrying any one of its names.
export interface BacklogLabelFilter {
  readonly include: readonly string[]
  readonly exclude: readonly string[]
}

export interface LabelOption {
  readonly label: BacklogLabel
  readonly count: number
  readonly state: 'any' | 'only' | 'hidden'
}

// `total > scanned` renders as truncated; `viewer: null` is a viewer-query error only.
export type BacklogResponse =
  | { readonly ok: true; readonly items: readonly BacklogItem[]; readonly scanned: number; readonly total: number; readonly viewer: string | null; readonly fetchedAt: string }
  | { readonly ok: false; readonly kind: PipelineFailureKind; readonly message: string; readonly fetchedAt: string }

// `total > items.length` means the page held fewer links than exist.
export type BacklogLinkList =
  | { readonly ok: true; readonly items: readonly ClaimBlocker[]; readonly total: number }
  | { readonly ok: false; readonly reason: string }

// `parent: null` is a real "no parent"; only `ok: false` is a failed read.
export type BacklogParentRead =
  | { readonly ok: true; readonly parent: ClaimBlocker | null }
  | { readonly ok: false; readonly reason: string }

export interface BacklogDetail {
  readonly number: number
  readonly title: string
  readonly url: string
  readonly body: string
  readonly author: string | null
  readonly createdAt: string | null
  readonly updatedAt: string
  readonly assignees: readonly string[]
  readonly parent: BacklogParentRead
  readonly blockedBy: BacklogLinkList
  readonly blocking: BacklogLinkList
}

export type BacklogDetailFailureKind = PipelineFailureKind | 'issue-missing' | 'issue-closed'

export type BacklogDetailResponse =
  | { readonly ok: true; readonly detail: BacklogDetail; readonly fetchedAt: string }
  | { readonly ok: false; readonly kind: BacklogDetailFailureKind; readonly message: string; readonly fetchedAt: string }

export interface BacklogRowView {
  readonly repoId: RepoId
  readonly repo: string
  readonly number: number
  readonly title: string
  readonly url: string
  readonly assignee: string | null
  readonly createdAt: string
  readonly labels: readonly BacklogLabel[]
  readonly subIssueCount: number
  readonly blockers: BlockerRead
  readonly blocking: BlockerRead
  readonly parent: ParentRead
  readonly children: ChildrenRead
  readonly stackOn: number | null
}

// A wave exists only when it lists at least one row.
export interface BacklogWave {
  readonly number: number
  readonly rows: readonly BacklogRowView[]
}

// Wave numbers come from the whole child graph, closed children included; `wavesMayShift` is set when that graph was read incompletely.
// `uncertain` members have an incomplete order and `cycles` members block each other; a child epic counts once and is never in `canStart`.
export type BacklogEpicSummary =
  | {
      readonly ok: true
      readonly wavesMayShift: boolean
      readonly done: number
      readonly inProgress: number
      readonly open: number
      readonly total: number
      readonly canStart: readonly BacklogChild[]
      readonly truncated: { readonly shown: number; readonly total: number } | null
      readonly uncertain: readonly number[]
      readonly cycles: readonly number[]
    }
  | { readonly ok: false; readonly reason: string }

// `unplaced` rows name the epic as parent but are not in its children read.
// `start` is the first wave number the epic occupies (1 for a root); `epics` are its nested child epics.
export interface BacklogEpicGroup {
  readonly epic: BacklogRowView
  readonly start: number
  readonly waves: readonly BacklogWave[]
  readonly epics: readonly BacklogEpicGroup[]
  readonly unplaced: readonly BacklogRowView[]
  readonly summary: BacklogEpicSummary
}

export type BacklogEpicBodyEntry =
  | { readonly kind: 'wave'; readonly wave: BacklogWave }
  | { readonly kind: 'epic'; readonly group: BacklogEpicGroup }

export interface BacklogLinkView {
  readonly number: number
  readonly title: string
  readonly url: string
  readonly closed: boolean
}

export type BacklogLinkListView =
  | { readonly kind: 'failed'; readonly reason: string }
  | { readonly kind: 'none' }
  | { readonly kind: 'links'; readonly items: readonly BacklogLinkView[]; readonly more: number }

export type BacklogAssigneeView = { readonly kind: 'unassigned' } | { readonly kind: 'people'; readonly text: string }

export type BacklogEpicSummaryView =
  | {
      readonly ok: true
      readonly done: number
      readonly total: number
      readonly inProgress: number
      readonly canStart: readonly { readonly number: number; readonly title: string; readonly url: string }[]
      readonly truncated: { readonly shown: number; readonly total: number } | null
    }
  | { readonly ok: false; readonly reason: string }

export interface BacklogRowExtras {
  readonly slot?: string
  readonly leading?: ReactNode
  readonly afterTitle?: ReactNode
}

export type RenderBacklogRow = (row: BacklogRowView, extras?: BacklogRowExtras) => ReactNode

// One timeline slot: an epic group or a loose row, ordered by its own created time.
export type BacklogLayoutEntry =
  | { readonly kind: 'epic'; readonly group: BacklogEpicGroup }
  | { readonly kind: 'row'; readonly row: BacklogRowView }

export interface BacklogEpicLayout {
  readonly entries: readonly BacklogLayoutEntry[]
}

// What Work on must confirm before claiming; `truncation` is set when the blocker page held fewer than exist.
// Empty `blockers` with a set `truncation` means the blocker state is not fully known.
export interface WorkOnReasons {
  readonly blockers: readonly ClaimBlocker[]
  readonly truncation: { readonly shown: number; readonly total: number } | null
}

// `null` is plainly unblocked; `unknown` is a truncated read with no open blocker visible; `stackable` is blocked but port would stack it on `base`.
export type BacklogBlockedState =
  | { readonly kind: 'blocked'; readonly blockers: readonly ClaimBlocker[]; readonly truncation: WorkOnReasons['truncation'] }
  | { readonly kind: 'stackable'; readonly base: ClaimBlocker }
  | { readonly kind: 'unknown'; readonly shown: number; readonly total: number }
  | null

export type BacklogGroupView =
  | { readonly kind: 'loading'; readonly repoId: RepoId; readonly repo: string }
  | { readonly kind: 'invoke-error'; readonly repoId: RepoId; readonly repo: string; readonly message: string }
  | { readonly kind: 'read-error'; readonly repoId: RepoId; readonly repo: string; readonly message: string }
  | {
      readonly kind: 'loaded'
      readonly repoId: RepoId
      readonly repo: string
      readonly items: readonly BacklogRowView[]
      readonly totalCount: number
      readonly labelOptions: readonly LabelOption[]
      readonly truncatedNote: string | null
      readonly layout: BacklogEpicLayout
    }

// `status` stays `'success'` on a refetch over previously-good data, so `isError`/`dataUpdatedAt` carry that fact separately.
export interface BacklogQueryLike {
  readonly status: 'pending' | 'error' | 'success'
  readonly data: BacklogResponse | undefined
  readonly isError: boolean
  readonly dataUpdatedAt: number
}
