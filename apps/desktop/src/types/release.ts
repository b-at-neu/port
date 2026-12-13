// Renderer-safe contract for the Releases screen: the status read, the phase it resolves to, and the two `release:run` steps.
import type { BacklogLabel } from '@/types/backlog'
import type { CommandResult } from '@/types/platform'
import type { RepoId } from '@/utils/repos'

export interface PullLink {
  readonly number: number
  readonly url: string
}

export type VersionKind = 'major' | 'minor' | 'patch'

export interface VersionOption {
  readonly kind: VersionKind
  readonly version: string
}

/** A pull request merged into the integration branch; `dependency` only shapes the release body and notes draft, never the list. */
export interface ReleaseEntry {
  readonly number: number
  readonly title: string
  readonly url: string
  readonly labels: readonly BacklogLabel[]
  readonly mergedAt: string
  readonly dependency: boolean
}

export interface ReleaseInfo {
  readonly tagName: string
  readonly name: string
  readonly url: string
  readonly publishedAt: string | null
  readonly isPrerelease: boolean
  readonly isLatest: boolean
  readonly description: string
  readonly previousTag: string | null
}

/** A ticket a pull request merged in a release closed. */
export interface ReleaseIssue {
  readonly number: number
  readonly title: string
  readonly url: string
  readonly labels: readonly BacklogLabel[]
}

export interface ReleaseIssuesRequest {
  readonly repoId: RepoId
  readonly tag: string
  readonly previousTag: string | null
}

export type ReleaseIssuesResponse =
  | { readonly ok: true; readonly issues: readonly ReleaseIssue[]; readonly note: string | null }
  | { readonly ok: false; readonly message: string }

export type ReleaseVersionSource = 'tags' | 'package'

/** The `release` block of `.claude/port.config.json`, defaults filled in. */
export interface ReleaseConfig {
  readonly versionSource: ReleaseVersionSource
  readonly versionFiles: readonly string[]
  readonly versionCommand: string | null
  /** `docs.release`: the repository's own release-notes guide, or null for none. */
  readonly notesGuide: string | null
}

export type ReleaseConfigRead = { readonly ok: true; readonly config: ReleaseConfig } | { readonly ok: false; readonly message: string }

/** Unlike `GitRunner`, takes an env, so a bump commit can be built under a throwaway `GIT_INDEX_FILE`. */
export type ReleaseGitRunner = (args: readonly string[], options: { readonly cwd: string; readonly env?: NodeJS.ProcessEnv; readonly timeoutMs?: number }) => Promise<CommandResult>

export interface ReleaseWriteContext {
  readonly repo: string
  readonly repoId: RepoId
  readonly version: string
  readonly auditDir: string
  readonly scratchDir: string
  /** The registered local clone the bump commit is built and signed in. */
  readonly root: string
  readonly git?: ReleaseGitRunner
}

export type ReleaseWriteResult = { readonly ok: true; readonly stdout: string } | { readonly ok: false; readonly stderr: string }

export interface VersionFileWrite {
  readonly path: string
  readonly content: string
}

/** Every phase `resolvePhase` can return; the five without a payload are the guards plus the two idle shapes. */
export type ReleasePhase =
  | { readonly kind: 'off' }
  | { readonly kind: 'single-branch' }
  | { readonly kind: 'misconfigured' }
  | { readonly kind: 'idle' }
  | { readonly kind: 'nothing-to-release' }
  | { readonly kind: 'bumped'; readonly version: string }
  | { readonly kind: 'waiting-bump'; readonly version: string; readonly bumpPr: PullLink | null; readonly releasePr: PullLink | null }
  | { readonly kind: 'waiting-merge'; readonly version: string | null; readonly releasePr: PullLink }
  | { readonly kind: 'ready-to-publish'; readonly version: string; readonly tagged: string | null }
  | { readonly kind: 'abandoned'; readonly version: string; readonly releasePr: PullLink }
  | { readonly kind: 'conflict'; readonly branches: readonly string[] }

export interface BumpBranchInput {
  readonly name: string
  readonly oid: string
  /** The branch's pull request was merged, so the bump is done and the branch is only left over. */
  readonly merged: boolean
  /** Only an open pull request. */
  readonly pr: PullLink | null
}

export interface ReleasePrInput extends PullLink {
  readonly title: string
}

export interface ClosedReleasePrInput extends ReleasePrInput {
  readonly merged: boolean
}

/** Everything `resolvePhase` reads — all of it derived from GitHub, none from the renderer. */
export interface PhaseInput {
  readonly moduleEnabled: boolean
  readonly production: string | null
  readonly versionSource: ReleaseVersionSource
  readonly versionFiles: readonly string[]
  readonly bumpBranches: readonly BumpBranchInput[]
  readonly openReleasePr: ReleasePrInput | null
  readonly lastClosedReleasePr: ClosedReleasePrInput | null
  readonly publishedTags: ReadonlySet<string>
  /** Recent git tags, name to the commit each points at. */
  readonly tags: ReadonlyMap<string, string>
  readonly integrationVersion: string | null
  readonly productionVersion: string | null
  readonly gatherEmpty: boolean
}

export type PrePublishFailure =
  | { readonly kind: 'version-mismatch'; readonly path: string; readonly found: string }
  | { readonly kind: 'no-version'; readonly path: string }
  | { readonly kind: 'unreadable'; readonly path: string; readonly message: string }
  | { readonly kind: 'marketplace-mismatch'; readonly path: string; readonly plugin: string; readonly found: string }
  | { readonly kind: 'marketplace-invalid'; readonly path: string }

/** What port's built-in pre-publish checks found on the commit about to be published. */
export type PrePublishReport = { readonly kind: 'passed' } | { readonly kind: 'failed'; readonly commit: string; readonly failures: readonly PrePublishFailure[] }

export interface ReleaseStatus {
  readonly phase: ReleasePhase
  readonly versionSource: ReleaseVersionSource
  readonly production: string | null
  readonly integration: string
  readonly currentVersion: string | null
  readonly sinceTag: string | null
  readonly entries: readonly ReleaseEntry[]
  readonly truncatedNote: string | null
  readonly releases: readonly ReleaseInfo[]
  readonly productionHead: string | null
  readonly notesGuide: string | null
  /** Non-null only in `ready-to-publish` with a commit to check. */
  readonly prePublish: PrePublishReport | null
  readonly readAt: string
}

export type ReleaseStatusResponse =
  | { readonly ok: true; readonly status: ReleaseStatus }
  | { readonly ok: false; readonly message: string; readonly readAt: string }

export interface BranchHead {
  readonly oid: string
  readonly tree: string
}

/** Main's own read: the status the renderer sees, plus the integration head a bump commit is parented on and the signed-in login a release pull request is assigned to. */
export type ReleaseRead =
  | { readonly ok: true; readonly status: ReleaseStatus; readonly integrationHead: BranchHead | null; readonly viewer: string | null }
  | { readonly ok: false; readonly message: string; readonly readAt: string }

export type ReleaseRunRequest =
  | { readonly repoId: RepoId; readonly step: 'open'; readonly version: string }
  | { readonly repoId: RepoId; readonly step: 'publish'; readonly version: string; readonly notes: string }

/** What the bump did about `bump/v<version>`: made it, kept a leftover that already carried the version, replaced a stale one, or found the integration branch already carrying it. */
export type BumpOutcome = 'created' | 'reused' | 'recreated' | 'skipped'

export type ReleaseRefusal = 'state-changed' | 'invalid-version' | 'tag-exists' | 'unsupported' | 'checks-failed'

export type ReleaseRunResult =
  | { readonly kind: 'opened'; readonly bump: BumpOutcome | null }
  | { readonly kind: 'published'; readonly url: string }
  | { readonly kind: 'refused'; readonly reason: ReleaseRefusal; readonly message: string }
  | { readonly kind: 'failed'; readonly step: 'version' | 'bump' | 'bump-pr' | 'release-pr' | 'publish'; readonly stderr: string }

export type ReleaseAuditAction = 'release-bump' | 'release-pr' | 'release-publish' | 'release-hook'

/** One line per attempt in `writes.jsonl`; `call` is the last argv that ran. */
export interface ReleaseAuditEntry {
  readonly at: string
  readonly repo: string
  readonly repoId: RepoId
  readonly action: ReleaseAuditAction
  readonly version: string
  readonly call: readonly string[] | null
  readonly result: 'applied' | 'failed'
  readonly failure: string | null
}

/** A group's view, built by `renderer/pages/releases/model.ts` from one repository's query state. */
export interface ReleaseGroupView {
  readonly repoId: RepoId
  readonly repo: string
  readonly status: ReleaseStatus
}

/** The slice of a TanStack query the model reads; `status` stays `'success'` on a failed refetch over good data, so `isError`/`dataUpdatedAt` say so. */
export interface ReleaseQueryLike {
  readonly status: 'pending' | 'error' | 'success'
  readonly data: ReleaseStatusResponse | undefined
  readonly isError: boolean
  readonly errorMessage: string | null
  readonly dataUpdatedAt: number
}
