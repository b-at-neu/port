// What a repository's own files say about how it should be adopted. Pure: every input is text or a list already read.
import type { AdoptPrefill } from '@/types/adoption'

type PackageManager = 'pnpm' | 'yarn' | 'npm' | 'bun'

const INTEGRATION_NAMES: readonly string[] = ['dev', 'develop', 'development']
const PRODUCTION_NAMES: readonly string[] = ['main', 'master']
const LOCKFILES: readonly (readonly [string, PackageManager])[] = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['package-lock.json', 'npm'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
]
const BOOTSTRAP: Readonly<Record<PackageManager, string>> = { pnpm: 'pnpm install', yarn: 'yarn install', npm: 'npm ci', bun: 'bun install' }
const LIFECYCLE_SCRIPTS: ReadonlySet<string> = new Set(['install', 'preinstall', 'postinstall', 'prepare'])
const RUNNERS: ReadonlySet<string> = new Set(['npm', 'pnpm', 'yarn', 'bun'])
const VALUE_FLAGS: ReadonlySet<string> = new Set(['--filter', '-F', '--prefix', '-C', '--dir', '-w', '--workspace'])
const SCRIPT_NAME = /^[A-Za-z0-9:_.-]+$/

const REMOTE_PATTERNS: readonly RegExp[] = [
  /^https:\/\/(?:[^@/]+@)?github\.com\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/,
  /^git@github\.com:([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/,
  /^ssh:\/\/git@github\.com(?::\d+)?\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/,
]

/** `owner/name` of a GitHub remote url, or null for anything else. */
export function repoSlugOf(url: string | null): string | null {
  if (url === null) return null
  for (const pattern of REMOTE_PATTERNS) {
    const match = pattern.exec(url.trim())
    if (match !== null) return `${match[1]}/${match[2]}`
  }
  return null
}

export interface MergedPr {
  readonly base: string
  readonly head: string
}

export interface DetectedBranches {
  readonly integration: string
  readonly production: string | null
}

/** The most frequent name; a tie goes to the default branch, then alphabetical order. */
function mostFrequent(names: readonly string[], defaultBranch: string): string | null {
  const counts = new Map<string, number>()
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1)
  const ranked = [...counts].sort(([a, countA], [b, countB]) => countB - countA || Number(b === defaultBranch) - Number(a === defaultBranch) || a.localeCompare(b))
  return ranked[0]?.[0] ?? null
}

/** Never invents a branch: a one-branch repository stays one-branch. */
export function detectBranches(input: { readonly defaultBranch: string; readonly branches: readonly string[]; readonly merged: readonly MergedPr[] | null }): DetectedBranches {
  const { defaultBranch } = input
  const existing = new Set([...input.branches, defaultBranch])
  const merged = input.merged ?? []
  const bases = new Set(merged.map((pr) => pr.base))
  const feature = merged.filter((pr) => !bases.has(pr.head))
  const integration = mostFrequent(feature.map((pr) => pr.base).filter((base) => existing.has(base)), defaultBranch) ?? defaultBranch

  const promoted = mostFrequent(
    merged.filter((pr) => pr.head === integration && pr.base !== integration && existing.has(pr.base)).map((pr) => pr.base),
    defaultBranch,
  )
  if (promoted !== null) return { integration, production: promoted }
  const conventional = INTEGRATION_NAMES.includes(integration) ? PRODUCTION_NAMES.find((name) => name !== integration && existing.has(name)) : undefined
  return { integration, production: conventional ?? null }
}

export interface PackageJsonFacts {
  readonly packageManager: string | null
  readonly scripts: readonly string[]
}

/** A `package.json` that won't parse, or isn't an object, gives nothing: it is the repository's file and the form stays editable. */
export function parsePackageJson(text: string | null): PackageJsonFacts | null {
  if (text === null) return null
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const { packageManager, scripts } = value as Record<string, unknown>
  const scriptTable = typeof scripts === 'object' && scripts !== null && !Array.isArray(scripts) ? Object.entries(scripts) : []
  return {
    packageManager: typeof packageManager === 'string' ? packageManager : null,
    scripts: scriptTable.filter(([, command]) => typeof command === 'string').map(([name]) => name),
  }
}

function isPackageManager(name: string): name is PackageManager {
  return name in BOOTSTRAP
}

/** The `packageManager` field wins; otherwise exactly one lockfile decides. Never assumed. */
export function detectPackageManager(input: { readonly rootFiles: readonly string[]; readonly packageJson: PackageJsonFacts | null }): PackageManager | null {
  const declared = /^([a-z0-9]+)@/i.exec(input.packageJson?.packageManager ?? '')?.[1]
  if (declared !== undefined && isPackageManager(declared)) return declared
  const found = new Set(LOCKFILES.filter(([file]) => input.rootFiles.includes(file)).map(([, manager]) => manager))
  const [only] = [...found]
  return found.size === 1 && only !== undefined ? only : null
}

export function bootstrapOf(manager: PackageManager | null): string[] {
  return manager === null ? [] : [BOOTSTRAP[manager]]
}

function clean(token: string): string {
  return token.replace(/^["'`]+/, '').replace(/["'`;&|]+$/, '')
}

/** Script names a workflow runs through a package manager. Bare `npm <x>` counts only for `test`/`t`. */
export function ciScripts(workflowTexts: readonly string[]): ReadonlySet<string> {
  const scripts = new Set<string>()
  for (const text of workflowTexts) {
    for (const line of text.split(/\r?\n/)) {
      const tokens = line.split(/\s+/).map(clean)
      tokens.forEach((token, index) => {
        if (!RUNNERS.has(token)) return
        let at = index + 1
        const explicitRun = tokens[at] === 'run'
        if (explicitRun) at += 1
        while (tokens[at]?.startsWith('-') === true) at += VALUE_FLAGS.has(tokens[at] ?? '') ? 2 : 1
        const name = tokens[at]
        if (name === undefined || !SCRIPT_NAME.test(name)) return
        if (token === 'npm' && !explicitRun && name !== 'test' && name !== 't') return
        scripts.add(name)
      })
    }
  }
  return scripts
}

/** Root scripts CI also runs, in file order, as the commands to run before a push. */
export function checksOf(input: { readonly manager: PackageManager | null; readonly packageJson: PackageJsonFacts | null; readonly ci: ReadonlySet<string> }): AdoptPrefill['checks'] {
  const { manager, packageJson, ci } = input
  if (manager === null || packageJson === null) return []
  return packageJson.scripts.filter((name) => ci.has(name) && !LIFECYCLE_SCRIPTS.has(name)).map((name) => ({ run: `${manager} run ${name}`, fix: null }))
}

export function prefillOf(input: {
  readonly repo: string | null
  readonly branches: DetectedBranches
  readonly manager: PackageManager | null
  readonly packageJson: PackageJsonFacts | null
  readonly ci: ReadonlySet<string>
  readonly protectedMergeBranch: boolean | null
}): AdoptPrefill {
  const { branches, manager } = input
  return {
    repo: input.repo,
    tracker: 'github',
    ticketPrefix: null,
    integration: branches.integration,
    production: branches.production,
    packageManager: manager,
    bootstrap: bootstrapOf(manager),
    checks: checksOf({ manager, packageJson: input.packageJson, ci: input.ci }),
    modules: { approvalGate: input.protectedMergeBranch === true, release: branches.production !== null, scope: true },
  }
}
