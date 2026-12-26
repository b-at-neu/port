// One directory to one RepositoryEntry — pure given its ctx's `git` and `fs`, so tests need no real repository.
import { pathOps } from '@/main/platform/paths'
import type { Platform } from '@/main/platform'
import { resolveDisplayVocabulary } from '@/utils/labels/display'
import type { CheckEntry, PortVersion, RepoCompatibility, RepoDiagnostic, RepoId, RepoProblem, RepositoryEntry, ResolvedRepoConfig, SchemaViolation } from '@/utils/repos'
import { defaultRefName, permissionsStateOf, readAtDefaultRef, refsCarryingConfig } from '@/main/repos/config/harness'
import { resolveEffectiveConfig } from '@/main/repos/config/effective'
import type { PortResolved, RefReader } from '@/main/repos/config/effective'
import { CONFIG_PATH, SETTINGS_PATH } from '@/main/repos/config/paths'
import { CONFIG_DEFAULTS, validateConfig } from '@/main/repos/config/schema'
import { folderTrustOf } from '@/main/repos/config/trust'
import { classifyCompatibility, probePortVersion } from '@/main/repos/config/version'

function toRepoId(root: string): RepoId {
  // Documented cast: main is the only place either brand is minted from a real path.
  return pathOps.pathKey(root) as unknown as RepoId
}

function problemEntry(root: string, problem: RepoProblem, diagnostics: readonly RepoDiagnostic[] = [], compatibility?: RepoCompatibility): RepositoryEntry {
  const entry = { id: toRepoId(root), path: root, displayName: pathOps.basename(root), problem, diagnostics }
  return compatibility === undefined ? entry : { ...entry, compatibility }
}

/** Also used by `addRepository`, so a subdirectory and its root register as one entry. */
export async function resolveGitRoot(ctx: Pick<Platform, 'git'>, cwd: string): Promise<{ readonly ok: true; readonly root: string } | { readonly ok: false }> {
  const result = await ctx.git(['rev-parse', '--show-toplevel'], cwd)
  if (!result.ok) return { ok: false }
  const trimmed = result.stdout.replace(/\r?\n$/, '')
  return { ok: true, root: pathOps.toNative(trimmed) }
}

const DISQUALIFYING_PATHS: readonly string[] = ['/repo', '/tracker', '/ticketPrefix']

/** A violation the repository cannot run past: without them its identity (repository, tracker, ticket key) would silently fall back to a default. */
export function isDisqualifying(violation: SchemaViolation): boolean {
  return DISQUALIFYING_PATHS.includes(violation.path) || violation.message.includes("'repo'")
}

/** Ajv reports each unknown `labels` property as one `/labels` violation without naming it, so the legacy keys are counted rather than matched by path. */
function foldLegacyLabelViolations(violations: readonly SchemaViolation[], legacyKeyCount: number): readonly SchemaViolation[] {
  let toDrop = legacyKeyCount
  return violations.filter((violation) => {
    if (toDrop === 0 || violation.path !== '/labels' || !violation.message.includes('additional propert')) return true
    toDrop -= 1
    return false
  })
}

interface LooseConfig {
  readonly repo?: unknown
  readonly tracker?: unknown
  readonly labels?: Readonly<Record<string, unknown>>
  readonly states?: Readonly<Record<string, unknown>>
  readonly branches?: { readonly integration?: unknown; readonly production?: unknown }
  readonly models?: { readonly plan?: unknown; readonly planLight?: unknown; readonly impl?: unknown; readonly review?: unknown; readonly revise?: unknown }
  readonly modules?: {
    readonly approvalGate?: unknown
    readonly release?: unknown
    readonly scope?: unknown
  }
  readonly reviewCycleCap?: unknown
  readonly ticketPrefix?: unknown
  readonly budget?: { readonly wallClockMinutes?: unknown }
  readonly concurrency?: { readonly sharedFiles?: unknown; readonly overlapThreshold?: unknown; readonly stacking?: unknown }
  readonly sessionRequiredPaths?: unknown
  readonly commands?: { readonly bootstrap?: unknown; readonly checks?: unknown }
  readonly docs?: { readonly engineering?: unknown; readonly design?: unknown }
}

function asLooseConfig(value: unknown): LooseConfig {
  return typeof value === 'object' && value !== null ? value : {}
}

/** Uses `raw` only when present and not violated — a wrong-shaped field must fall back to its default, which `??` alone would not catch. */
function resolveField<T>(raw: unknown, path: string, violatedPaths: ReadonlySet<string>, fallback: T): T {
  if (violatedPaths.has(path)) return fallback
  return raw === undefined ? fallback : (raw as T)
}

/** A document path that is absent, violated or not a non-empty string reads as unset. */
function docPathOf(raw: unknown, path: string, violatedPaths: ReadonlySet<string>): string | null {
  const value = resolveField<unknown>(raw, path, violatedPaths, null)
  return typeof value === 'string' && value !== '' ? value : null
}

/** A malformed entry is skipped, never read as a passing check. A blank or non-string `fix` reads as none. */
export function checkEntriesOf(value: unknown): readonly CheckEntry[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry: unknown): CheckEntry[] => {
    const loose = typeof entry === 'object' && entry !== null ? (entry as { readonly run?: unknown; readonly fix?: unknown }) : {}
    if (typeof loose.run !== 'string' || loose.run.trim() === '') return []
    const fix = typeof loose.fix === 'string' ? loose.fix.trim() : ''
    return [{ run: loose.run.trim(), fix: fix === '' ? null : fix }]
  })
}

/** Only non-blank strings are install commands. */
function installCommandsOf(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((command): command is string => typeof command === 'string' && command.trim() !== '') : []
}

export async function inspectRepository(ctx: Pick<Platform, 'git' | 'fs' | 'claudeConfigFile'>, path: string, appVersion: PortVersion): Promise<RepositoryEntry> {
  const dirCheck = await ctx.fs.stat(path)
  if (!dirCheck.ok || dirCheck.value.kind !== 'directory') {
    return problemEntry(path, { kind: 'directory-missing' })
  }

  const rootResult = await resolveGitRoot(ctx, path)
  if (!rootResult.ok) {
    return problemEntry(path, { kind: 'not-a-git-repository' })
  }
  const root = rootResult.root

  const read: RefReader = (relPath) => readAtDefaultRef(ctx, root, relPath)
  const configRead = await read(CONFIG_PATH)

  if (!configRead.ok) {
    if (configRead.kind === 'ref-unreadable') return problemEntry(root, { kind: 'config-ref-unreadable', message: configRead.message })
    if (configRead.kind === 'not-found') {
      const ref = (await defaultRefName(ctx, root)) ?? 'origin/HEAD'
      const refs = await refsCarryingConfig(ctx, root)
      const diagnostics: RepoDiagnostic[] = refs.ok ? [] : [{ kind: 'git-unavailable' }]
      return problemEntry(root, { kind: 'not-port-managed', carriedBy: refs.ok ? refs.refs : [], ref }, diagnostics)
    }
    return problemEntry(root, { kind: 'config-unreadable', reason: 'io', message: configRead.message })
  }

  let configValue: unknown
  try {
    configValue = JSON.parse(configRead.text)
  } catch (error) {
    return problemEntry(root, { kind: 'config-malformed', message: error instanceof Error ? error.message : String(error) })
  }

  // Probed before the strict parse, so a newer config the schema rejects still reports `update-port`.
  const repoVersion = probePortVersion(configValue)
  const compatibility: RepoCompatibility = { state: classifyCompatibility(repoVersion, appVersion), repoVersion, appVersion }

  const { violations } = validateConfig(configValue)
  const disqualifying = violations.filter(isDisqualifying)
  const cfg = asLooseConfig(configValue)

  if (typeof cfg.repo !== 'string' || disqualifying.length > 0) {
    return problemEntry(root, { kind: 'config-invalid', violations: disqualifying.length > 0 ? disqualifying : violations }, [], compatibility)
  }

  const repo = cfg.repo
  const [owner, name] = repo.split('/')
  const nonRepoViolations = violations.filter((v) => !isDisqualifying(v))
  const violatedPaths = new Set(nonRepoViolations.map((v) => v.path))

  const tracker = resolveField(cfg.tracker, '/tracker', violatedPaths, CONFIG_DEFAULTS.tracker)
  const branches = {
    integration: resolveField(cfg.branches?.integration, '/branches/integration', violatedPaths, CONFIG_DEFAULTS.branches.integration),
    production: resolveField(cfg.branches?.production, '/branches/production', violatedPaths, CONFIG_DEFAULTS.branches.production),
  }
  const planLight = resolveField<unknown>(cfg.models?.planLight, '/models/planLight', violatedPaths, undefined)
  const models = {
    ...(typeof planLight === 'string' ? { planLight } : {}),
    plan: resolveField(cfg.models?.plan, '/models/plan', violatedPaths, CONFIG_DEFAULTS.models.plan),
    impl: resolveField(cfg.models?.impl, '/models/impl', violatedPaths, CONFIG_DEFAULTS.models.impl),
    review: resolveField(cfg.models?.review, '/models/review', violatedPaths, CONFIG_DEFAULTS.models.review),
    revise: resolveField(cfg.models?.revise, '/models/revise', violatedPaths, CONFIG_DEFAULTS.models.revise),
  }
  const modules = {
    approvalGate: resolveField(cfg.modules?.approvalGate, '/modules/approvalGate', violatedPaths, CONFIG_DEFAULTS.modules.approvalGate),
    release: resolveField(cfg.modules?.release, '/modules/release', violatedPaths, CONFIG_DEFAULTS.modules.release),
    scope: resolveField(cfg.modules?.scope, '/modules/scope', violatedPaths, CONFIG_DEFAULTS.modules.scope),
  }
  const reviewCycleCap = resolveField(cfg.reviewCycleCap, '/reviewCycleCap', violatedPaths, CONFIG_DEFAULTS.reviewCycleCap)
  const ticketPrefix = resolveField(cfg.ticketPrefix, '/ticketPrefix', violatedPaths, CONFIG_DEFAULTS.ticketPrefix)
  // Read raw, so an invalid ceiling still turns the gate on and dispatch holds rather than running unmetered.
  const budgetGate = cfg.budget?.wallClockMinutes !== undefined && cfg.budget.wallClockMinutes !== null
  const concurrency = {
    sharedFiles: resolveField(cfg.concurrency?.sharedFiles, '/concurrency/sharedFiles', violatedPaths, CONFIG_DEFAULTS.concurrency.sharedFiles),
    overlapThreshold: resolveField(cfg.concurrency?.overlapThreshold, '/concurrency/overlapThreshold', violatedPaths, CONFIG_DEFAULTS.concurrency.overlapThreshold),
  }
  const stacking = resolveField(cfg.concurrency?.stacking, '/concurrency/stacking', violatedPaths, CONFIG_DEFAULTS.concurrency.stacking)
  const sessionRequiredPaths = resolveField(cfg.sessionRequiredPaths, '/sessionRequiredPaths', violatedPaths, CONFIG_DEFAULTS.sessionRequiredPaths)

  const checks = checkEntriesOf(resolveField(cfg.commands?.checks, '/commands/checks', violatedPaths, []))
  const bootstrap = installCommandsOf(resolveField(cfg.commands?.bootstrap, '/commands/bootstrap', violatedPaths, []))

  // Folds a root CLAUDE.md's port-overrides block over the port-resolved values above — never a second, hand-rolled resolution.
  const portResolved: PortResolved = { branches, models, modules, reviewCycleCap, concurrency, sessionRequiredPaths }
  const effective = await resolveEffectiveConfig(read, portResolved, cfg.labels ?? {}, cfg.states ?? {})
  if (!effective.ok) {
    return problemEntry(root, effective.problem, [], compatibility)
  }

  const displayVocabulary = resolveDisplayVocabulary({ labels: cfg.labels, states: cfg.states, overrides: effective.displayOverrides, tracker })

  const config: ResolvedRepoConfig = {
    repo,
    owner: owner ?? '',
    name: name ?? '',
    branches: effective.branches,
    models: effective.models,
    modules: effective.modules,
    reviewCycleCap: effective.reviewCycleCap,
    ticketPrefix,
    tracker,
    checks,
    bootstrap,
    docs: { engineering: docPathOf(cfg.docs?.engineering, '/docs/engineering', violatedPaths), design: docPathOf(cfg.docs?.design, '/docs/design', violatedPaths) },
    displayVocabulary,
    budgetGate,
    concurrency: { ...effective.concurrency, stacking },
    sessionRequiredPaths: effective.sessionRequiredPaths,
    checkDispositions: effective.checkDispositions,
    overrides: effective.applied,
  }

  const diagnostics: RepoDiagnostic[] = []
  const permissions = permissionsStateOf(await read(SETTINGS_PATH))
  if (permissions === 'missing') diagnostics.push({ kind: 'permissions-missing' })
  else if (permissions === 'empty') diagnostics.push({ kind: 'permissions-empty' })
  if ((await folderTrustOf(ctx, root)) === 'untrusted') diagnostics.push({ kind: 'folder-untrusted' })

  const legacyKeys = Object.keys(cfg.labels ?? {}).filter((key) => key !== 'port' && key !== 'needsYou')
  const reportedViolations = foldLegacyLabelViolations(nonRepoViolations, legacyKeys.length)
  if (legacyKeys.length > 0) diagnostics.push({ kind: 'legacy-label-overrides', keys: legacyKeys })
  if (reportedViolations.length > 0) {
    diagnostics.push({ kind: 'schema-violations', violations: reportedViolations })
  }

  for (const refused of effective.refused) {
    diagnostics.push({ kind: 'override-refused', path: refused.path, line: refused.line, reason: refused.reason })
  }

  return { id: toRepoId(root), path: root, displayName: repo, status: 'ready', config, diagnostics, compatibility }
}
