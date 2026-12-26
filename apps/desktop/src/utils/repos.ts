// The types every process shares for the repo registry — the renderer never manipulates a path, only displays what main resolved and hands `id` back verbatim. Types only: inspection and persistence live in src/main/repos/.
import type { DisplayVocabulary } from '@/utils/labels/display'
import type { AppliedOverride, OverrideValue } from '@/utils/pipeline/overrides'
import type { TrackerVendor } from '@/utils/tickets/key'
export type { AppliedOverride, OverrideValue }

declare const repoIdBrand: unique symbol

/** Branded string minted only by main — a raw path cannot be passed where an id is expected, so importing this type asserts "this came from the registry". */
export type RepoId = string & { readonly [repoIdBrand]: true }

/** One violation the config schema reported, in a shape an operator can read without knowing JSON Schema. */
export interface SchemaViolation {
  readonly path: string
  readonly message: string
}

/** The subset of `FileFailureKind` that reaches a registry entry — `not-found` becomes `not-port-managed` and `unparseable` becomes `config-malformed` before a problem is built, so neither appears here. */
export type RepoConfigReadFailureKind = 'not-a-file' | 'permission-denied' | 'too-large' | 'io'

/** Why a repository never became `ready`. `effective-config-unreadable` is distinct from `config-unreadable`: the latter is the port config itself, the former is a file read *after* that config resolved — an unread override can rename a label or change a gate, so this app refuses to act rather than silently running on defaults. */
export type RepoProblem =
  | { readonly kind: 'directory-missing' }
  | { readonly kind: 'not-a-git-repository' }
  | { readonly kind: 'not-port-managed'; readonly carriedBy: readonly string[]; readonly ref: string }
  | { readonly kind: 'config-ref-unreadable'; readonly message: string }
  | { readonly kind: 'config-unreadable'; readonly reason: RepoConfigReadFailureKind; readonly message: string }
  | { readonly kind: 'config-malformed'; readonly message: string }
  | { readonly kind: 'config-invalid'; readonly violations: readonly SchemaViolation[] }
  | { readonly kind: 'effective-config-unreadable'; readonly file: 'CLAUDE.md' | '.github/workflows/approval-check.yml'; readonly reason: RepoConfigReadFailureKind; readonly message: string }

/** The config file itself is broken, as opposed to the folder being gone or never adopted. */
export function isConfigError(problem: RepoProblem): boolean {
  switch (problem.kind) {
    case 'config-malformed':
    case 'config-invalid':
    case 'config-unreadable':
    case 'config-ref-unreadable':
    case 'effective-config-unreadable':
      return true
    case 'directory-missing':
    case 'not-a-git-repository':
    case 'not-port-managed':
      return false
  }
}

/** Non-disqualifying — carried on a `ready` entry, listed but never blocking. */
export type RepoDiagnostic =
  | { readonly kind: 'permissions-missing' }
  | { readonly kind: 'permissions-empty' }
  /** Claude Code hasn't accepted its trust dialog for this folder or a parent, so a stage session ignores the repository's allow rules. */
  | { readonly kind: 'folder-untrusted' }
  | { readonly kind: 'schema-violations'; readonly violations: readonly SchemaViolation[] }
  | { readonly kind: 'git-unavailable' }
  /** `.claude/port.config.json` still renames labels from the old set on a repository that has not moved to the app's labels; `keys` are the old keys. They still apply. */
  | { readonly kind: 'legacy-label-overrides'; readonly keys: readonly string[] }
  /** One refused `CLAUDE.md` override-block line — `path` is `null` for a block-level parse problem, the overridden path otherwise; `line` is the offending source line, `reason` is the refusal wording. */
  | { readonly kind: 'override-refused'; readonly path: string | null; readonly line: string; readonly reason: string }

/** One check's disposition: `blocking` (default — a red conclusion forms a finding and blocks) or `infrastructure` (red is reported, never blocks). A later `CLAUDE.md` entry can overwrite the approval-gate's own name. */
export interface CheckDisposition {
  readonly disposition: 'blocking' | 'infrastructure'
  readonly source: 'approval-gate' | 'CLAUDE.md'
}

/** One `commands.checks` entry: the command, and the command that repairs it when it fails (`null` for none). */
export interface CheckEntry {
  readonly run: string
  readonly fix: string | null
}

/** Order matters: the checks run in sequence. */
export function sameChecks(a: readonly CheckEntry[], b: readonly CheckEntry[]): boolean {
  return a.length === b.length && a.every((check, index) => {
    const other = b[index]
    return other !== undefined && check.run === other.run && check.fix === other.fix
  })
}

/** Everything a repository's config resolves to once it is `ready` — `owner`/`name` split off `repo`, every absent key defaulted off the imported schema, `labels` exposed only as a resolved vocabulary. */
export interface ResolvedRepoConfig {
  readonly repo: string
  readonly owner: string
  readonly name: string
  /** `production` is `string | null` — a `CLAUDE.md` override can set `branches.production = null`, the same single-branch-mode meaning `port.config.json` itself carries. */
  readonly branches: { readonly integration: string; readonly production: string | null }
  /** `planLight` is absent when unset: a `bug` ticket then plans on `plan`. */
  readonly models: { readonly plan: string; readonly planLight?: string; readonly impl: string; readonly review: string; readonly revise: string }
  readonly modules: {
    readonly approvalGate: boolean
    readonly release: boolean
    readonly scope: boolean
  }
  readonly reviewCycleCap: number
  /** The prefix of a ticket key without its separator: `#` renders as `#<n>`, any other as `<prefix>-<n>`. Never overridable from `CLAUDE.md`. */
  readonly ticketPrefix: string
  /** `tracker` in `.claude/port.config.json`: where the repository's tickets live. Absent reads as `github`; `inspectRepository` always sets it. */
  readonly tracker?: TrackerVendor
  /** Each `commands.checks` entry's `run` and `fix`, in order, read from `.claude/port.config.json` alone. Absent reads as `[]`; `inspectRepository` always sets it. */
  readonly checks?: readonly CheckEntry[]
  /** `commands.bootstrap`, in order. Absent reads as `[]`; `inspectRepository` always sets it. */
  readonly bootstrap?: readonly string[]
  /** `docs.engineering` and `docs.design` from `.claude/port.config.json`; never overridable from `CLAUDE.md`. Absent reads as both null; `inspectRepository` always sets it. */
  readonly docs?: { readonly engineering: string | null; readonly design: string | null }
  /** The seven labels the app shows and reads, resolved from `labels`/`states` and the `CLAUDE.md` overrides. */
  readonly displayVocabulary: DisplayVocabulary
  /** True when `budget.wallClockMinutes` is set, even to an invalid value; false means nothing measures or bounds ticket cost. */
  readonly budgetGate: boolean
  /** The file-contention gate's own tuning — `sharedFiles` never contributes to a hold, `overlapThreshold` is how many non-shared paths an in-flight item must share with a candidate before it holds. */
  readonly concurrency: { readonly sharedFiles: readonly string[]; readonly overlapThreshold: number; readonly stacking: boolean }
  /** The effective `sessionRequiredPaths` list (after `CLAUDE.md` overrides) — a stage session's protected-path policy reads this, never the port-config default. */
  readonly sessionRequiredPaths: readonly string[]
  /** The approval-withdrawal observation's own check dispositions. The approval-gate's own excusal folds in first, then every applied `checks.<name>` `CLAUDE.md` override, a later entry overwriting the same key. */
  readonly checkDispositions: Readonly<Record<string, CheckDisposition>>
  /** Every `CLAUDE.md` `port-overrides` entry this repository's config actually applied, in block order. Refused lines are reported as diagnostics instead, never silently dropped. */
  readonly overrides: readonly AppliedOverride[]
}

/** A port release's `major.minor` — patch releases never change it. */
export type PortVersion = `${number}.${number}`

/** A migration's key: the release that introduced it, or `next` while it is unreleased. */
export type MigrationKey = PortVersion | 'next'

/** How a repository's config version compares with the app's: `upgrade-available` still runs, `upgrade-required` and `update-port` do not. */
export type CompatibilityState = 'ready' | 'upgrade-available' | 'upgrade-required' | 'update-port'

/** Both versions travel with the state so a hover reading "Config 1.4, app 1.6" needs no second read. */
export interface RepoCompatibility {
  readonly state: CompatibilityState
  readonly repoVersion: PortVersion
  readonly appVersion: PortVersion
}

/** Discriminated on status, so "ready implies a config" is enforced by the type rather than an optional field a caller could forget to check. `compatibility` is set whenever the config parsed as JSON; absent means there was no readable config, never `ready`. */
export type RepositoryEntry =
  | {
      readonly id: RepoId
      readonly path: string
      readonly displayName: string
      readonly status: 'ready'
      readonly config: ResolvedRepoConfig
      readonly diagnostics: readonly RepoDiagnostic[]
      readonly compatibility?: RepoCompatibility
    }
  | {
      readonly id: RepoId
      readonly path: string
      readonly displayName: string
      readonly problem: RepoProblem
      readonly diagnostics: readonly RepoDiagnostic[]
      readonly compatibility?: RepoCompatibility
    }

/** The repository's own name without its owner — the segment after the last `/`, or the whole string when there is none. */
export function repoShortName(repo: string): string {
  return repo.slice(repo.lastIndexOf('/') + 1)
}

/** Narrows a `RepositoryEntry` to its `ready` variant — shared so the backlog screen and claim controller apply the same test rather than each carrying its own copy. */
export function isReadyRepo(entry: RepositoryEntry): entry is Extract<RepositoryEntry, { readonly status: 'ready' }> {
  return 'config' in entry
}
