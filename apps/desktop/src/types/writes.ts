// Renderer-safe contract for the write chokepoint: every mutation the app makes to GitHub is a typed ticket event mirrored as display labels, never a raw argv or a bypassing `gh` call. No import here may reach a Node builtin.
import type { StateEvent } from '@/types/stage-labels'
import type { MirrorVocabulary } from '@/utils/labels/display'
import type { RepoId } from '@/utils/repos'
import type { ReclaimerFailureKind } from '@/types/reclaimer'
import type { PillStatus } from '@/types/components'
import type { ReleaseAuditEntry } from '@/types/release'
import type { IncidentIntent } from '@/types/incidents'
import type { LabelChange } from '@/types/label-migration'
import type { TicketAuditEntry } from '@/types/ticket-writes'

export type AssigneeExpectation = { readonly kind: 'any' } | { readonly kind: 'unassigned' } | { readonly kind: 'exactly'; readonly logins: readonly string[] }

/** One ticket event, committed through the transition table and then mirrored as display labels on both halves of the ticket. */
export interface EventWriteRequest {
  readonly repoId: RepoId
  readonly repo: string
  /** The half the event names. */
  readonly kind: 'issue' | 'pull-request'
  readonly number: number
  readonly mirror: MirrorVocabulary
  readonly event: StateEvent
  /** The `rev` the caller read; `null` skips the concurrency check. */
  readonly expectedRev: number | null
  readonly assignees: AssigneeExpectation
  readonly addAssignees: readonly string[]
  readonly removeAssignees: readonly string[]
  /** The operator-facing verb, recorded verbatim in the audit log. */
  readonly action: string
  /** The anomaly this write acts on; recorded once the outcome is known. */
  readonly incident?: IncidentIntent
}

export interface CommentRequest {
  readonly repoId: RepoId
  readonly repo: string
  readonly kind: 'issue' | 'pull-request'
  readonly number: number
  readonly body: string
  readonly action: string
  /** Where the scratch `--body-file` is written, deleted from in a `finally` — argv-length limits on Windows, not shell quoting, are why the body never goes inline. */
  readonly scratchDir: string
}

/** The state a precondition is evaluated against, and what a `Conflict` or audit entry's `observed` field carries. */
export interface ObservedItem {
  readonly labels: readonly string[]
  readonly assignees: readonly string[]
  readonly readAt: string
}

/** Only `precondition-failed` is produced by `main/github/writes/` — the other two belong to the reconciler and the UI. */
export type Conflict =
  | { readonly kind: 'precondition-failed'; readonly expected: readonly string[]; readonly observed: readonly string[]; readonly readAt: string }
  | { readonly kind: 'unattributed-transition'; readonly from: readonly string[]; readonly to: readonly string[]; readonly observedAt: string; readonly lastLocalWriteAt: string | null }
  | { readonly kind: 'dispatch-overtook-pause'; readonly agent: string; readonly pausedAt: string; readonly dispatchedAt: string }

/** The renderer-safe shape of `main/repos/ownership.ts`'s `OwnershipRead`, shared by the gate dialog and the dispatch owner line. */
export type OwnershipSummary =
  | { readonly kind: 'absent' }
  | { readonly kind: 'app'; readonly since: string }
  | { readonly kind: 'terminal'; readonly since: string }
  | { readonly kind: 'unreadable'; readonly path: string; readonly message: string }

export type OwnershipKind = OwnershipSummary['kind']

/** Every failure kind a `gh …edit`/`…comment` call itself can report — hand-maintained, pinned against the real type with `AssertEqual`. */
export type GhWriteFailureKind =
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

/** The outcome table. A successful outcome deliberately carries no resulting label set — `gh` exiting 0 is evidence the call landed, not a licence to synthesize state the app did not read. */
export type WriteOutcome =
  | { readonly kind: 'applied'; readonly argv: readonly string[] }
  | { readonly kind: 'no-op' }
  | { readonly kind: 'precondition-failed'; readonly conflict: Conflict }
  /** `.port/cockpit.json` could not be read — no `gh` call was made. */
  | { readonly kind: 'ownership-unreadable'; readonly path: string; readonly message: string }
  /** The terminal cockpit owns this repository — no `gh` call was made. */
  | { readonly kind: 'owned-by-terminal'; readonly path: string; readonly since: string }
  | { readonly kind: 'unresolvable-label'; readonly keys: readonly string[] }
  | { readonly kind: 'item-unavailable' }
  | { readonly kind: 'verify-failed'; readonly message: string }
  | { readonly kind: 'write-failed'; readonly classification: GhWriteFailureKind; readonly stderr: string; readonly reread: ObservedItem | null }
  /** The pipeline state could not be saved — nothing changed, and a retry is safe. */
  | { readonly kind: 'state-unsaved'; readonly message: string }
  /** The state moved and the GitHub label write did not; `mirror` is that write's own outcome. */
  | { readonly kind: 'mirror-failed'; readonly mirror: WriteOutcome }

/** The state moved: the write applied, changed nothing, or moved the state while its label mirror failed. */
export function stateMoved(outcome: WriteOutcome): boolean {
  return outcome.kind === 'applied' || outcome.kind === 'no-op' || outcome.kind === 'mirror-failed'
}

/** One line per attempt, `\n`-terminated JSON, in `writes.jsonl`. `call` is the exact argv that ran, or `null` for an abort/no-op arm.
 *  Writes and write attempts only; a read is never logged. */
export interface LabelAuditEntry {
  readonly at: string
  readonly repo: string
  readonly repoId: RepoId
  readonly kind: 'issue' | 'pull-request'
  readonly number: number
  readonly action: string
  /** The ownership verdict this write read before touching anything — always populated now that ownership gates every write uniformly. */
  readonly ownership: OwnershipKind
  readonly precondition: { readonly present: readonly string[]; readonly absent: readonly string[]; readonly assignees: AssigneeExpectation } | null
  readonly observed: ObservedItem | null
  readonly call: readonly string[] | null
  /** `postComment`'s own field — the comment is audited with its byte length and target, never its text. `null` on every label-write entry. */
  readonly commentBytes: number | null
  readonly result: WriteOutcome
  /** The `writeEvent` call this entry belongs to, shared with the incident it raised. */
  readonly writeId?: string
}

// The worktree-reclaim arm — `removed`/`failed` are each candidate's own
// `pathBasename`, never a raw path. `failure` is set only when `result` is `'failed'`.
export interface ReclaimAuditEntry {
  readonly at: string
  readonly repo: string
  readonly repoId: RepoId
  readonly action: 'worktree-reclaim'
  readonly issue: number | null
  /** The confirmed flags of a path-scoped forced reclaim, or `null` for a plain one. */
  readonly force: { readonly unlock: boolean; readonly forceDirty: boolean } | null
  readonly call: readonly string[] | null
  readonly removed: readonly string[]
  readonly failed: readonly string[]
  readonly result: 'applied' | 'partial' | 'failed'
  readonly failure: ReclaimerFailureKind | null
}

// The orphan-directory delete arm — `path` is the directory's basename, never a raw path.
export interface PurgeAuditEntry {
  readonly at: string
  readonly repo: string
  readonly repoId: RepoId
  readonly action: 'worktree-purge'
  readonly path: string
  readonly call: readonly string[] | null
  readonly result: 'deleted' | 'refused' | 'failed'
  readonly failure: ReclaimerFailureKind | null
}

// The "Allow from now on" arm — one line per attempt; `call` is the last argv that ran.
export interface AllowAuditEntry {
  readonly at: string
  readonly repo: string
  readonly repoId: RepoId
  readonly action: 'allow-propose'
  readonly rule: string
  readonly call: readonly string[] | null
  readonly result: 'applied' | 'failed'
  readonly failure: string | null
}

/** One failed-jobs re-run of an Actions run, written once per attempt. */
export interface RerunAuditEntry {
  readonly at: string
  readonly repo: string
  readonly repoId: RepoId
  readonly action: 'observe-rerun-checks'
  readonly number: number
  readonly check: string
  readonly runId: string
  readonly call: readonly string[] | null
  readonly result: 'applied' | 'failed'
  readonly failure: string | null
}

/** One pull-request base change after the pull request below it closed unmerged, written once per attempt. */
export interface RetargetAuditEntry {
  readonly at: string
  readonly repo: string
  readonly repoId: RepoId
  readonly action: 'observe-stack-retarget'
  readonly number: number
  readonly base: string
  /** The closed pull request the stack moved off. */
  readonly closed: number
  readonly call: readonly string[] | null
  readonly result: 'applied' | 'failed'
  readonly failure: string | null
}

/** One `gh stack link` of a stacked pull request above its base pull request, written once per attempt. */
export interface StackLinkAuditEntry {
  readonly at: string
  readonly repo: string
  readonly repoId: RepoId
  readonly action: 'observe-stack-link'
  readonly number: number
  /** The pull request below, which `number` is stacked above. */
  readonly base: number
  readonly call: readonly string[] | null
  readonly result: 'applied' | 'failed'
  readonly failure: string | null
}

/** The Tickets tab's config pull request, written once per attempt. */
export interface LinearConnectAuditEntry {
  readonly at: string
  readonly repo: string
  readonly repoId: RepoId
  readonly action: 'linear-connect'
  readonly team: string
  /** The ticket used or created for this attempt; `null` when none existed yet. */
  readonly ticket: number | null
  readonly call: readonly string[] | null
  readonly result: 'applied' | 'failed'
  readonly failure: string | null
}

/** One attempt to open a config pull request replacing `commands.checks`; `checks` are the new runs, `call` is the last argv that ran. */
export interface ChecksProposeAuditEntry {
  readonly at: string
  readonly repo: string
  readonly repoId: RepoId
  readonly action: 'checks-propose'
  readonly checks: readonly string[]
  readonly number: number | null
  readonly call: readonly string[] | null
  readonly result: 'applied' | 'failed'
  readonly failure: string | null
}

/** One adoption attempt that reached the write phase; `call` is the last argv that ran. */
export interface AdoptAuditEntry {
  readonly at: string
  readonly repo: string
  readonly repoId: RepoId
  readonly action: 'repo-adopt'
  readonly githubLabels: readonly string[]
  readonly linear: readonly string[]
  /** The ticket used or created for this attempt; `null` when none existed yet. */
  readonly ticket: number | null
  readonly number: number | null
  readonly call: readonly string[] | null
  readonly result: 'applied' | 'failed'
  readonly failure: string | null
}

/** One attempt to create a registered repository's missing labels; `call` is the last argv that ran. */
export interface LabelsCreateAuditEntry {
  readonly at: string
  readonly repo: string
  readonly repoId: RepoId
  readonly action: 'labels-create'
  readonly created: readonly string[]
  readonly call: readonly string[] | null
  readonly result: 'applied' | 'failed'
  readonly failure: string | null
}

/** One call of the legacy-label migration, written once per attempt. `target` is the label, or `#<number>` for an item. */
export interface LabelMigrationAuditEntry {
  readonly at: string
  readonly repo: string
  readonly repoId: RepoId
  readonly action: 'label-migrate'
  readonly op: LabelChange['kind'] | 'add'
  readonly target: string
  readonly call: readonly string[] | null
  readonly result: 'applied' | 'failed'
  readonly failure: string | null
}

/** One upgrade attempt that reached the write phase; `call` is the last argv that ran. */
export interface UpgradeAuditEntry {
  readonly at: string
  readonly repo: string
  readonly repoId: RepoId
  readonly action: 'repo-upgrade'
  readonly from: string
  readonly to: string
  /** The ticket used or created for this attempt; `null` when none existed yet. */
  readonly ticket: number | null
  readonly number: number | null
  readonly call: readonly string[] | null
  readonly result: 'applied' | 'failed'
  readonly failure: string | null
}

/** One analyze write that reached the commit step; `call` is the last argv that ran. */
export interface AnalyzeAuditEntry {
  readonly at: string
  readonly repo: string
  readonly repoId: RepoId
  readonly action: 'analyze-pr' | 'analyze-commit'
  readonly branch: string
  readonly number: number | null
  readonly paths: readonly string[]
  readonly call: readonly string[] | null
  readonly result: 'opened' | 'committed' | 'failed'
  readonly failure: string | null
}

export interface RerunContext {
  readonly repo: string
  readonly repoId: RepoId
  readonly auditDir: string
}

export interface AllowWriteContext {
  readonly repo: string
  readonly repoId: RepoId
  readonly auditDir: string
  readonly scratchDir: string
}

export type ConfigPrResult = { readonly ok: true; readonly number: number; readonly url: string } | { readonly ok: false; readonly step: 'commit' | 'pr'; readonly message: string }

export interface BranchPushAuditEntry {
  readonly at: string
  readonly repo: string
  readonly repoId: RepoId
  readonly action: 'branch-push'
  readonly branch: string
  /** The commit the branch now points at; `null` when the push failed. */
  readonly sha: string | null
  readonly commits: number
  readonly forced: boolean
  readonly call: readonly string[] | null
  readonly result: 'applied' | 'failed'
  readonly failure: string | null
}

export type AuditEntry = LabelAuditEntry | ReclaimAuditEntry | PurgeAuditEntry | ReleaseAuditEntry | AllowAuditEntry | RerunAuditEntry | RetargetAuditEntry | StackLinkAuditEntry | LinearConnectAuditEntry | ChecksProposeAuditEntry | AdoptAuditEntry | LabelsCreateAuditEntry | LabelMigrationAuditEntry | UpgradeAuditEntry | TicketAuditEntry | AnalyzeAuditEntry | BranchPushAuditEntry

const RELEASE_ACTIONS: readonly string[] = ['release-bump', 'release-pr', 'release-publish', 'release-hook']
const TICKET_ACTIONS: readonly string[] = ['ticket-create', 'ticket-update', 'ticket-link-parent', 'ticket-block']

// The worktree, release, allow, linear-connect, checks-propose, adopt, labels-create, upgrade, re-run, retarget, ticket and branch push actions are the only `action` values `LabelAuditEntry` never takes.
export function isLabelAuditEntry(entry: AuditEntry): entry is LabelAuditEntry {
  return (
    entry.action !== 'worktree-reclaim' &&
    entry.action !== 'worktree-purge' &&
    entry.action !== 'allow-propose' &&
    entry.action !== 'linear-connect' &&
    entry.action !== 'checks-propose' &&
    entry.action !== 'repo-adopt' &&
    entry.action !== 'labels-create' &&
    entry.action !== 'repo-upgrade' &&
    entry.action !== 'analyze-pr' &&
    entry.action !== 'analyze-commit' &&
    entry.action !== 'label-migrate' &&
    entry.action !== 'observe-rerun-checks' &&
    entry.action !== 'observe-stack-retarget' &&
    entry.action !== 'observe-stack-link' &&
    entry.action !== 'branch-push' &&
    !RELEASE_ACTIONS.includes(entry.action) &&
    !TICKET_ACTIONS.includes(entry.action)
  )
}

export function isBranchPushAuditEntry(entry: AuditEntry): entry is BranchPushAuditEntry {
  return entry.action === 'branch-push'
}

export function isTicketAuditEntry(entry: AuditEntry): entry is TicketAuditEntry {
  return TICKET_ACTIONS.includes(entry.action)
}

export function isLinearConnectAuditEntry(entry: AuditEntry): entry is LinearConnectAuditEntry {
  return entry.action === 'linear-connect'
}

export function isChecksProposeAuditEntry(entry: AuditEntry): entry is ChecksProposeAuditEntry {
  return entry.action === 'checks-propose'
}

export function isLabelMigrationAuditEntry(entry: AuditEntry): entry is LabelMigrationAuditEntry {
  return entry.action === 'label-migrate'
}

export function isAdoptAuditEntry(entry: AuditEntry): entry is AdoptAuditEntry {
  return entry.action === 'repo-adopt'
}

export function isLabelsCreateAuditEntry(entry: AuditEntry): entry is LabelsCreateAuditEntry {
  return entry.action === 'labels-create'
}

export function isUpgradeAuditEntry(entry: AuditEntry): entry is UpgradeAuditEntry {
  return entry.action === 'repo-upgrade'
}

export function isAnalyzeAuditEntry(entry: AuditEntry): entry is AnalyzeAuditEntry {
  return entry.action === 'analyze-pr' || entry.action === 'analyze-commit'
}

export function isRetargetAuditEntry(entry: AuditEntry): entry is RetargetAuditEntry {
  return entry.action === 'observe-stack-retarget'
}

export function isStackLinkAuditEntry(entry: AuditEntry): entry is StackLinkAuditEntry {
  return entry.action === 'observe-stack-link'
}

export function isRerunAuditEntry(entry: AuditEntry): entry is RerunAuditEntry {
  return entry.action === 'observe-rerun-checks'
}

export function isAllowAuditEntry(entry: AuditEntry): entry is AllowAuditEntry {
  return entry.action === 'allow-propose'
}

export function isPurgeAuditEntry(entry: AuditEntry): entry is PurgeAuditEntry {
  return entry.action === 'worktree-purge'
}

export function isReleaseAuditEntry(entry: AuditEntry): entry is ReleaseAuditEntry {
  return RELEASE_ACTIONS.includes(entry.action)
}

/** The most entries one `audit:list` read returns, newest kept. */
export const AUDIT_LIST_LIMIT = 500

export type AuditReadFailureKind = 'permission-denied' | 'too-large' | 'io'

export interface ReadAuditLogParams {
  readonly repo?: string
  readonly number?: number
  readonly limit?: number
}

/** A malformed line is counted, never silently dropped. `previousPath` is set once a rotation exists, so "older entries exist and are not shown" is stated rather than silent. */
export type AuditRead =
  | { readonly ok: true; readonly entries: readonly AuditEntry[]; readonly malformed: number; readonly previousPath: string | null; readonly readAt: string }
  | { readonly ok: false; readonly kind: AuditReadFailureKind; readonly message: string; readonly readAt: string }

export type AuditTarget = { readonly kind: 'ticket' | 'worktree' | 'release' | 'repository' } | { readonly kind: 'pull-request'; readonly number: number }

/** One Audit screen row — `model.ts` builds it from an `AuditEntry`, `screen.tsx` renders it. */
export interface AuditRowView {
  readonly key: string
  readonly at: string
  readonly repo: string
  readonly repoId: RepoId
  readonly ticket: string | null
  readonly target: AuditTarget
  readonly actor: 'you' | 'port'
  readonly action: string
  readonly outcome: { readonly tone: PillStatus; readonly label: string }
  readonly command: string | null
  readonly detail: string | null
}

export interface PostCommentParams {
  readonly request: CommentRequest
  readonly repoRoot: string
  readonly auditDir: string
}

export interface WriteEventParams {
  readonly request: EventWriteRequest
  readonly repoRoot: string
  readonly ticketPrefix: string
  readonly auditDir: string
}

/** One label write on resolved names: the mirror call. `observed` is the read the diff was computed from. */
export interface ApplyLabelsParams {
  readonly repo: string
  readonly repoId: RepoId
  readonly kind: 'issue' | 'pull-request'
  readonly number: number
  readonly action: string
  readonly addNames: readonly string[]
  readonly removeNames: readonly string[]
  readonly addAssignees: readonly string[]
  readonly removeAssignees: readonly string[]
  readonly observed: ObservedItem
  readonly repoRoot: string
  readonly auditDir: string
  readonly writeId?: string
}

/** A stage path's typed event: the `rev` check, the store commit, then the display mirror of both halves. */
export type WriteEvent = (params: WriteEventParams) => Promise<WriteOutcome>
