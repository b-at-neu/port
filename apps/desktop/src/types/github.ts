import type { GitHubHttpResult } from '@/types/platform'
import type { ItemRef } from '@/types/tracker'

// Renderer-safe result and item shapes for the GitHub adapter. No import here may reach a Node builtin — only `main/github/` spawns `gh`.
import type { DisplayKey } from '@/utils/labels/display'
import type { LabelSource, VocabularyReport } from '@/utils/labels/vocabulary'
import type { RepoId } from '@/utils/repos'
import type { IntegrationStatus } from '@/utils/pipeline/gates'

/** The integration branch's latest concluded status by check name, a plain record so it survives the offload worker's structured clone and any JSON hop. */
export type IntegrationChecks = Readonly<Record<string, IntegrationStatus>>

/** A remote GitHub locator — `github/adapter.ts`'s original `RepoRef` shape. */
export interface GitHubRepoRef {
  readonly owner: string
  readonly name: string
}

/** A local, already-registered repository — `sessions/classify.ts`'s original `RepoRef` shape. */
export interface LocalRepoRef {
  readonly id: RepoId
  readonly root: string
  readonly ticketPrefix: string
}

/** Per-repo ETags keyed by request shape. `forget` bumps the repo's generation, so a `store` from a request that began before it is dropped. */
export interface EtagCache {
  lookup(repoId: RepoId, key: string): { readonly etag: string | null; readonly generation: number }
  /** `etag: null` deletes. Ignored when `forget(repoId)` ran after the matching `lookup`. */
  store(repoId: RepoId, key: string, etag: string | null, generation: number): void
  forget(repoId: RepoId): void
}

export type ConditionalGetResult =
  | { readonly ok: true; readonly outcome: 'modified'; readonly status: number; readonly headers: Readonly<Record<string, string>>; readonly body: string; readonly etag: string | null }
  | { readonly ok: true; readonly outcome: 'not-modified'; readonly headers: Readonly<Record<string, string>>; readonly etag: string }
  | Exclude<GitHubHttpResult, { ok: true }>

export type PipelineItemKind = 'issue' | 'pull-request'

/** One `reviews` connection node — `commitOid` is flattened at read time so nothing under `main/pipeline/tick/` ever reaches into a nested GraphQL shape. */
export interface ReviewNode {
  readonly body: string
  readonly submittedAt: string
  readonly commitOid: string | null
}

/** One `comments` connection node — the `## Gate cleared` carve-out's own evidence, alongside `reviews`. */
export interface PullRequestCommentNode {
  readonly body: string
  readonly createdAt: string
}

/** One issue `comments` node, selected only for a blocked issue — the ticket's own blocker comment. */
export interface IssueCommentNode {
  readonly body: string
  readonly createdAt: string
  readonly url: string
}

/** One `timelineItems` `LabeledEvent` node — the raw label name, unresolved. */
export interface LabelEventNode {
  readonly label: string
  readonly actor: string | null
  readonly at: string
}

/** GitHub's own mergeability enum, mapped verbatim — `null` for an issue. `UNKNOWN` never blocks the caller: reading it is what triggers GitHub to compute it. */
export type Mergeable = 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN' | null

/** One reduced `statusCheckRollup` context — a CheckRun or a StatusContext, flattened to the shape `rollupVerdict` reads. Timestamps stay distinct since `reduceRollup` needs all three to pick the latest entry per name. */
export interface CheckContext {
  readonly __typename: 'CheckRun' | 'StatusContext' | null
  readonly name: string | null
  readonly conclusion: string | null
  readonly status: string | null
  readonly state: string | null
  readonly startedAt: string | null
  readonly completedAt: string | null
  readonly createdAt: string | null
  /** A CheckRun's `detailsUrl` or a StatusContext's `targetUrl` — never read by `rollupVerdict`, only by the approval-withdrawal observation's own comment link. */
  readonly url: string | null
}

/** `status` is GitHub's comparison of the pull request's head to its base head: `AHEAD` and `IDENTICAL` mean the base head is in the pull request's history. */
export interface StackBase {
  readonly oid: string
  readonly status: 'AHEAD' | 'IDENTICAL' | 'BEHIND' | 'DIVERGED'
}

/** `headRefOid`/`mergeable`/`reviews`/`comments` are `null` for an issue — only a pull request carries any of the four. */
export interface PipelineItem {
  readonly repo: string
  readonly kind: PipelineItemKind
  readonly number: number
  readonly title: string
  readonly url: string
  readonly body: string
  readonly state: string
  readonly mergedAt: string | null
  /** `null` when GitHub's own value is missing or non-string — never a guess. */
  readonly updatedAt: string | null
  readonly assignees: readonly string[]
  readonly labels: readonly string[]
  readonly matchedKeys: readonly DisplayKey[]
  /** Raw `LABELED_EVENT` timeline nodes, newest-truncated at 20. */
  readonly labelEvents: readonly LabelEventNode[]
  readonly headRefOid: string | null
  /** The branch the pull request targets; `null` for an issue. */
  readonly baseRefName: string | null
  readonly headRefName: string | null
  /** The base head and how the pull request's head compares to it. `null` covers a deleted base, an unread or errored `baseRef`, an unknown status and an issue — never a guess. */
  readonly stackBase: StackBase | null
  readonly mergeable: Mergeable
  readonly reviews: readonly ReviewNode[] | null
  readonly comments: readonly PullRequestCommentNode[] | null
  /** The `approved` and `readyForReview` aliases' own `statusCheckRollup` selection — `null` means this alias did not select it; `[]` means it was selected but GitHub returned no rollup at all. */
  readonly checkRollup: readonly CheckContext[] | null
  /** Open `blockedBy` links, `null` for a pull request. An unreadable connection is `{ ok: false }`, never an empty list. */
  readonly blockers: BlockerRead | null
  /** The parent epic, `null` for a pull request and before the detail read. */
  readonly parent: ParentLink | null
  /** The newest issue comments, selected only for a `blocked` issue — `null` when not selected, unreadable, or a pull request. */
  readonly blockerComments: readonly IssueCommentNode[] | null
  /** Pull requests closing this issue, selected only for a `planApproved`, `inProgress`, `blocked` or `prOpened` issue — `null` when not selected or unreadable, never collapsed into `[]`. */
  readonly closingPullRequests: readonly ClosingPullRequest[] | null
}

/** One entry per enabled label, reported beside the results so an empty `items` is attributable rather than ambiguous with a wrong query. */
export interface QueriedLabel {
  readonly key: DisplayKey
  readonly name: string
  readonly source: LabelSource
}

/** The two connections the pipeline sweep reads. */
export type SweepAlias = 'issues' | 'pullRequests'

/** One page of a one-surface sweep: whether its connection is asked at all, and where it resumes. The first page is the one with `after === null`. */
export interface SweepPage {
  readonly connection: boolean
  readonly after: string | null
}

/** One detail-read alias's reply node, keyed by the item it was asked about. */
export interface ItemDetail {
  readonly kind: PipelineItemKind
  readonly number: number
  readonly node: unknown
  /** Issue fields (`blockedBy`, `comments`, `closedByPullRequestsReferences`) GitHub reported an error for — read as unavailable, never as empty. */
  readonly erroredFields: readonly string[]
}

/** One pull request that GitHub reports as closing an issue, whatever its state. */
export interface ClosingPullRequest {
  readonly number: number
  readonly state: ItemStateName
  /** `null` when GitHub's value is missing — a pull request on an unknown branch is never adopted. */
  readonly headRefName: string | null
}

/** One open pull request's head branch, read to derive a Linear ticket's closers. */
export interface OpenHead {
  readonly number: number
  readonly headRefName: string
}

/** One entry per sweep connection named in a partial response's `errors[].path`. Never read as empty — excluded from any "nothing at this stage" claim. */
export interface UnavailableAlias {
  readonly alias: SweepAlias
  readonly surface: PipelineItemKind
}

/** One entry per sweep connection that still had pages left when the page cap stopped the read. */
export interface TruncatedSet {
  readonly alias: SweepAlias
  readonly surface: PipelineItemKind
  readonly totalCount: number
  readonly received: number
}

export interface RateLimitInfo {
  readonly cost: number
  readonly remaining: number
  readonly resetAt: string
  /** The account's hourly point budget; `0` when unreadable, like the other fields. */
  readonly limit: number
}

/** Every failure kind these fetches can report — hand-maintained, pinned against the real platform-layer type so a new kind there breaks `pnpm typecheck` here rather than landing in `unknown`. */
export type PipelineFailureKind =
  | 'not-found'
  | 'cwd-missing'
  | 'signalled'
  | 'timeout'
  | 'output-too-large'
  | 'spawn-failed'
  | 'unauthenticated'
  | 'rate-limited'
  | 'forbidden'
  | 'http-not-found'
  | 'network'
  | 'unknown'
  | 'unparseable'
  | 'no-data'
  | 'repo-not-found'

/** A tracked pull request that closed without merging, with the facts a stack above it needs to move off it. */
export interface ClosedPull {
  readonly number: number
  readonly baseRefName: string | null
  readonly headRefOid: string | null
}

/** Fails closed on the answer, open on reporting: no path returns `items: []` for a request that did not succeed. A partial response is `ok: true` with missing aliases named in `unavailable`. */
export type PipelineFetch =
  | {
      readonly ok: true
      readonly items: readonly PipelineItem[]
      /** Tracked items the read found closed, merged or gone — empty on the label path. */
      readonly closed: readonly ItemRef[]
      /** The pull requests among `closed` that merged — empty on the label path. */
      readonly merged: readonly number[]
      /** The pull requests among `closed` that closed unmerged — empty on the label path. */
      readonly closedPulls: readonly ClosedPull[]
      readonly queried: readonly QueriedLabel[]
      readonly vocabulary: VocabularyReport
      readonly unavailable: readonly UnavailableAlias[]
      readonly truncated: readonly TruncatedSet[]
      readonly rateLimit: RateLimitInfo
      /** The operator's signed-in login — `null`, never a guess, when unresolvable. */
      readonly viewer: string | null
      /** The account the transport writes as — the operator now, `port-agent[bot]` once the transport switches. `null` when the sweep's own `viewer { login }` was absent or dropped. */
      readonly writer: string | null
      /** The integration branch's latest concluded status per check name — `null`, never an empty record, when its history could not be read. */
      readonly integrationChecks: IntegrationChecks | null
      /** Whether GitHub deletes a head branch once its pull request merges — `null` when it could not be read. */
      readonly deleteBranchOnMerge: boolean | null
      /** Open pull request heads, read only on a Linear repository — `null` when not requested, unreadable or truncated. */
      readonly openHeads: readonly OpenHead[] | null
      readonly fetchedAt: string
    }
  | {
      readonly ok: false
      readonly kind: PipelineFailureKind
      readonly message: string
      readonly fetchedAt: string
    }

/** One half of the board read (the issues or the pull requests), its details already applied. `swept` holds the items the sweep found, `read` the tracked items read by number, in tracked-ref order. */
export interface BoardHalf {
  readonly ok: true
  readonly swept: readonly PipelineItem[]
  readonly read: readonly PipelineItem[]
  readonly closed: readonly number[]
  readonly unavailable: readonly UnavailableAlias[]
  readonly truncated: readonly TruncatedSet[]
  readonly rateLimit: RateLimitInfo
}

export interface BoardHalfFailure {
  readonly ok: false
  readonly kind: PipelineFailureKind
  readonly message: string
}

export type BoardPullsFetch =
  | (BoardHalf & {
      /** The pull requests among `closed` that merged. */
      readonly merged: readonly number[]
      /** The pull requests among `closed` that closed unmerged. */
      readonly closedPulls: readonly ClosedPull[]
      readonly integrationChecks: IntegrationChecks | null
      readonly deleteBranchOnMerge: boolean | null
      readonly openHeads: readonly OpenHead[] | null
    })
  | BoardHalfFailure

/** `fetchItemsByNumber`'s per-number result — `kind` comes from the response's own `__typename`, never assumed. `assignees` is the second fact the write chokepoint needs beside `labels`; one round trip covers both. */
export interface ResolvedItem {
  readonly number: number
  readonly kind: PipelineItemKind
  readonly state: string
  readonly mergedAt: string | null
  readonly closedAt: string | null
  readonly title: string
  readonly url: string
  readonly labels: readonly string[]
  readonly assignees: readonly string[]
  /** A pull request's head branch; `null` for an issue. */
  readonly headRefName: string | null
  /** A pull request's head commit as this read saw it; `null` for an issue, absent on a read that never selected it. */
  readonly headRefOid?: string | null
  /** A pull request's author login; `null` for an issue or a deleted account. */
  readonly author: string | null
}

/** `fetchItemsByNumber`'s result — a number resolving to neither an issue nor a pull request lands in `unavailable`, never inferred as any particular state. */
export type ItemsByNumberFetch =
  | {
      readonly ok: true
      readonly resolved: readonly ResolvedItem[]
      /** The requested refs that resolved to nothing, echoed as the caller asked for them. */
      readonly unavailable: readonly ItemRef[]
      readonly fetchedAt: string
    }
  | {
      readonly ok: false
      readonly kind: PipelineFailureKind
      readonly message: string
      readonly fetchedAt: string
    }

/** One open-or-closed node off a `blockedBy` connection — the claim dialog reports every one it fetched; `classifyPreflight` filters to the open ones, so the adapter never decides what counts as "still blocking". */
export interface ClaimBlocker {
  readonly number: number
  readonly title: string
  readonly url: string
  readonly state: string
}

/** A `blockedBy` read that failed is a distinct value, never an empty list — "no blockers" and "couldn't tell" must not collapse into one state. `shown`/`total` differing is the connection's own truncation signal. */
export type BlockerRead =
  | { readonly ok: true; readonly open: readonly ClaimBlocker[]; readonly shown: number; readonly total: number }
  | { readonly ok: false; readonly reason: string }

/** An issue's parent epic. `number: null` is a real "no parent"; `ok: false` is an unread one, never collapsed into none. */
export type ParentLink = { readonly ok: true; readonly number: number | null } | { readonly ok: false }

/** `fetchClaimPreflight`'s resolved node — a pull request carries only its identity fields, since `classifyPreflight` refuses it before `labels`/`assignees`/`blockers` would ever matter. */
export interface ClaimPreflightItem {
  readonly kind: PipelineItemKind
  readonly number: number
  readonly title: string
  readonly url: string
  readonly state: string
  readonly labels: readonly string[]
  readonly assignees: readonly string[]
  readonly blockers: BlockerRead
}

/** `fetchClaimPreflight`'s result. `item: null` covers both "doesn't exist" and "alias errored" — neither is a failure. An unresolvable `viewer.login` does fail the whole preflight: the take-over decision needs to know who "me" is. */
export type ClaimPreflightFetch =
  | { readonly ok: true; readonly item: ClaimPreflightItem | null; readonly viewer: string; readonly fetchedAt: string }
  | { readonly ok: false; readonly kind: PipelineFailureKind; readonly message: string; readonly fetchedAt: string }

/** `fetchGatePreflight`'s resolved node — a pull request carries only its identity fields, since `classifyGate` refuses it first. `body` is the raw issue body, unsplit — `main/actions/gate.ts` divides it, never this adapter. */
export interface GatePreflightItem {
  readonly kind: PipelineItemKind
  readonly number: number
  readonly title: string
  readonly url: string
  readonly state: string
  readonly body: string
  readonly assignees: readonly string[]
}

/** `fetchGatePreflight`'s result. `item: null` covers both "doesn't exist" and "alias errored", same rule as `ClaimPreflightFetch`. An unresolvable `viewer.login` fails the whole preflight. */
export type GatePreflightFetch =
  | { readonly ok: true; readonly item: GatePreflightItem | null; readonly viewer: string; readonly fetchedAt: string }
  | { readonly ok: false; readonly kind: PipelineFailureKind; readonly message: string; readonly fetchedAt: string }

export type ItemStateName = 'OPEN' | 'CLOSED' | 'MERGED'

/** A `null` state is an alias that errored, was not found, or carried no state — never read as done. `states` is keyed by `refKey` of the requested ref. */
export type ItemStatesRead =
  | { readonly ok: true; readonly states: ReadonlyMap<string, ItemStateName | null> }
  | { readonly ok: false; readonly kind: PipelineFailureKind; readonly message: string }

export interface AliasInfo {
  readonly surface: PipelineItemKind
}

/** The failure kinds this classifier can add on top of `gh`'s own, independent of
 *  `PipelineFailureKind` so `adapter.ts`'s assertion actually pins one against the other. */
export type EnvelopeFailureKind = 'unparseable' | 'no-data' | 'repo-not-found' | 'rate-limited'

export interface GraphQLErrorEntry {
  readonly type?: string
  readonly path?: readonly (string | number)[]
  readonly message?: string
}
