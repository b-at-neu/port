// Built the same way `main/repos/inspect.ts` resolves a real one, never a hand-retyped config shape. `acme/widgets` is `ready`; `acme/legacy-site` is `config-invalid`.
import { CONFIG_DEFAULTS } from '@/main/repos/config/schema'
import { defaultNameOf, resolveDisplayVocabulary } from '@/utils/labels/display'
import { verifyVocabulary } from '@/utils/labels/vocabulary'
import type { VocabularyReport } from '@/utils/labels/vocabulary'
import type { RepoId, RepositoryEntry, ResolvedRepoConfig } from '@/utils/repos'
import type { FixtureScenario } from '@/types/fixtures'

export const WIDGETS_ID = 'fixture-acme-widgets' as RepoId
export const LEGACY_SITE_ID = 'fixture-acme-legacy-site' as RepoId
export const GADGETS_ID = 'fixture-acme-gadgets' as RepoId
export const GIZMOS_ID = 'fixture-acme-gizmos' as RepoId
export const SPROCKETS_ID = 'fixture-acme-sprockets' as RepoId

const WIDGETS_VOCABULARY = resolveDisplayVocabulary({})

const WIDGETS_CONFIG: ResolvedRepoConfig = {
  repo: 'acme/widgets',
  owner: 'acme',
  name: 'widgets',
  branches: CONFIG_DEFAULTS.branches,
  models: { ...CONFIG_DEFAULTS.models, planLight: 'sonnet' },
  modules: CONFIG_DEFAULTS.modules,
  reviewCycleCap: CONFIG_DEFAULTS.reviewCycleCap,
  ticketPrefix: CONFIG_DEFAULTS.ticketPrefix,
  checks: [
    { run: 'node scripts/checks.ts', fix: null },
    { run: 'pnpm lint', fix: 'pnpm lint --fix' },
  ],
  bootstrap: ['pnpm install'],
  displayVocabulary: WIDGETS_VOCABULARY,
  budgetGate: false,
  concurrency: CONFIG_DEFAULTS.concurrency,
  sessionRequiredPaths: CONFIG_DEFAULTS.sessionRequiredPaths,
  checkDispositions: {},
  overrides: [],
}

/** The fixture's own GitHub read always carries every label it resolved, so `verifyVocabulary` reports `verified`. */
export const WIDGETS_VOCABULARY_REPORT: VocabularyReport = verifyVocabulary(WIDGETS_VOCABULARY, { ok: true, names: WIDGETS_VOCABULARY.labels.map((label) => label.name) })

// `labels.needsYou` overridden to `'attention'` via a CLAUDE.md override — its own
// GitHub read carries no vocabulary label at all, so it resolves mis-resolved.
const GADGETS_VOCABULARY = resolveDisplayVocabulary({ overrides: { needsYou: 'attention' } })

export const GADGETS_VOCABULARY_REPORT: VocabularyReport = verifyVocabulary(GADGETS_VOCABULARY, { ok: true, names: [] })

const GADGETS_CONFIG: ResolvedRepoConfig = {
  repo: 'acme/gadgets',
  owner: 'acme',
  name: 'gadgets',
  branches: CONFIG_DEFAULTS.branches,
  models: CONFIG_DEFAULTS.models,
  modules: CONFIG_DEFAULTS.modules,
  reviewCycleCap: CONFIG_DEFAULTS.reviewCycleCap,
  ticketPrefix: CONFIG_DEFAULTS.ticketPrefix,
  displayVocabulary: GADGETS_VOCABULARY,
  budgetGate: false,
  concurrency: CONFIG_DEFAULTS.concurrency,
  sessionRequiredPaths: CONFIG_DEFAULTS.sessionRequiredPaths,
  checkDispositions: {},
  overrides: [{ path: 'labels.needsYou', value: 'attention', reason: 'CLAUDE.md port-overrides', portDefault: defaultNameOf('needsYou'), source: 'CLAUDE.md' }],
}

const SPROCKETS_CONFIG: ResolvedRepoConfig = { ...WIDGETS_CONFIG, repo: 'acme/sprockets', name: 'sprockets' }

export const FIXTURE_REPOSITORIES: readonly RepositoryEntry[] = [
  {
    id: WIDGETS_ID,
    path: '/home/you/src/widgets',
    displayName: 'acme/widgets',
    status: 'ready',
    config: WIDGETS_CONFIG,
    diagnostics: [],
    compatibility: { state: 'ready', repoVersion: '1.6', appVersion: '1.6' },
  },
  {
    id: LEGACY_SITE_ID,
    path: '/home/you/src/legacy-site',
    displayName: 'legacy-site',
    problem: {
      kind: 'config-invalid',
      violations: [{ path: '/repo', message: 'must match pattern "^[^/]+/[^/]+$"' }],
    },
    diagnostics: [],
  },
  {
    id: GADGETS_ID,
    path: '/home/you/src/gadgets',
    displayName: 'acme/gadgets',
    status: 'ready',
    config: GADGETS_CONFIG,
    diagnostics: [],
    compatibility: { state: 'upgrade-available', repoVersion: '1.4', appVersion: '1.6' },
  },
  {
    id: GIZMOS_ID,
    path: '/home/you/src/gizmos',
    displayName: 'acme/gizmos',
    problem: { kind: 'not-port-managed', ref: 'origin/dev', carriedBy: [] },
    diagnostics: [],
  },
  {
    id: SPROCKETS_ID,
    path: '/home/you/src/sprockets',
    displayName: 'acme/sprockets',
    status: 'ready',
    config: SPROCKETS_CONFIG,
    diagnostics: [],
    compatibility: { state: 'upgrade-required', repoVersion: '0.0', appVersion: '1.6' },
  },
]

const PROBLEM_IDS: readonly RepoId[] = [LEGACY_SITE_ID, GIZMOS_ID, SPROCKETS_ID]

/** The not-ready `legacy-site` and `gizmos`, and the held `sprockets`, are problem states, so only the scenarios that capture one carry them. */
export function fixtureRepositoriesFor(scenario: FixtureScenario): readonly RepositoryEntry[] {
  return scenario === 'attention' || scenario === 'failing' ? FIXTURE_REPOSITORIES : FIXTURE_REPOSITORIES.filter((repository) => !PROBLEM_IDS.includes(repository.id))
}
