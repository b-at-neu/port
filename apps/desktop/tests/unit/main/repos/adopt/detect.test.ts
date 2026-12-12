import { describe, expect, it } from 'vitest'
import { checksOf, ciScripts, detectBranches, detectPackageManager, parsePackageJson, prefillOf, repoSlugOf } from '@/main/repos/adopt/detect'
import type { MergedPr } from '@/main/repos/adopt/detect'

const pr = (base: string, head: string): MergedPr => ({ base, head })

describe('repoSlugOf', () => {
  it.each<[string, string | null, string | null]>([
    ['https', 'https://github.com/o/n', 'o/n'],
    ['https with .git', 'https://github.com/o/n.git', 'o/n'],
    ['https with userinfo', 'https://user:tok@github.com/o/n.git', 'o/n'],
    ['scp style', 'git@github.com:o/n.git', 'o/n'],
    ['ssh with a port', 'ssh://git@github.com:22/o/n.git', 'o/n'],
    ['a trailing slash', 'https://github.com/o/n/', 'o/n'],
    ['a dotted name', 'https://github.com/o/n.js.git', 'o/n.js'],
    ['GitLab', 'https://gitlab.com/o/n.git', null],
    ['no remote', null, null],
  ])('%s', (_name, url, slug) => {
    expect(repoSlugOf(url)).toBe(slug)
  })
})

describe('detectBranches', () => {
  it.each<[string, Parameters<typeof detectBranches>[0], ReturnType<typeof detectBranches>]>([
    ['only main', { defaultBranch: 'main', branches: ['main'], merged: [] }, { integration: 'main', production: null }],
    ['dev and main with no PRs', { defaultBranch: 'dev', branches: ['dev', 'main'], merged: [] }, { integration: 'dev', production: 'main' }],
    ['master as production', { defaultBranch: 'dev', branches: ['dev', 'master'], merged: null }, { integration: 'dev', production: 'master' }],
    ['main alone with a feature branch', { defaultBranch: 'main', branches: ['main', 'dev-x'], merged: null }, { integration: 'main', production: null }],
    [
      'PRs into dev with a promotion',
      { defaultBranch: 'dev', branches: ['dev', 'main'], merged: [pr('dev', 'a'), pr('dev', 'b'), pr('main', 'dev')] },
      { integration: 'dev', production: 'main' },
    ],
    [
      'default main, PRs into develop, promotion into main',
      { defaultBranch: 'main', branches: ['main', 'develop'], merged: [pr('develop', 'a'), pr('develop', 'b'), pr('main', 'develop')] },
      { integration: 'develop', production: 'main' },
    ],
    [
      'a tie goes to the default branch',
      { defaultBranch: 'main', branches: ['main', 'other'], merged: [pr('main', 'a'), pr('other', 'b')] },
      { integration: 'main', production: null },
    ],
    [
      'a deleted base is ignored',
      { defaultBranch: 'main', branches: ['main'], merged: [pr('gone', 'a'), pr('gone', 'b'), pr('main', 'c')] },
      { integration: 'main', production: null },
    ],
  ])('%s', (_name, input, expected) => {
    expect(detectBranches(input)).toEqual(expected)
  })
})

describe('detectPackageManager', () => {
  const facts = (packageManager: string | null) => ({ packageManager, scripts: [] })

  it.each<[string, readonly string[], string | null, string | null]>([
    ['the field wins over the lockfile', ['yarn.lock'], 'pnpm@9.1.0', 'pnpm'],
    ['one lockfile', ['package-lock.json'], null, 'npm'],
    ['bun.lockb', ['bun.lockb'], null, 'bun'],
    ['two lockfiles', ['yarn.lock', 'package-lock.json'], null, null],
    ['none', ['README.md'], null, null],
    ['an invalid field falls back to the lockfile', ['yarn.lock'], 'garbage', 'yarn'],
    ['an unknown manager falls back', ['pnpm-lock.yaml'], 'rush@5.0.0', 'pnpm'],
  ])('%s', (_name, rootFiles, field, expected) => {
    expect(detectPackageManager({ rootFiles, packageJson: facts(field) })).toBe(expected)
  })
})

describe('ciScripts', () => {
  it.each<[string, string, readonly string[]]>([
    ['pnpm bare', 'run: pnpm lint', ['lint']],
    ['pnpm run', '  - run: pnpm run typecheck', ['typecheck']],
    ['npm run', 'npm run build', ['build']],
    ['npm test', 'npm test', ['test']],
    ['npm ci is not a script', 'npm ci', []],
    ['a filter flag value is skipped', 'pnpm --filter @x/y test', ['test']],
    ['an equals-form flag', 'pnpm --filter=@x/y test', ['test']],
    ['a quoted token', 'run: pnpm "lint"', ['lint']],
    ['chained lines', 'pnpm lint && pnpm test; npm run build | tee', ['lint', 'test', 'build']],
    ['a package named like a runner', 'uses: pnpm/action-setup@v4', []],
  ])('%s', (_name, text, scripts) => {
    expect([...ciScripts([text])]).toEqual(scripts)
  })
})

describe('checksOf', () => {
  const packageJson = parsePackageJson(JSON.stringify({ scripts: { prepare: 'x', test: 'y', lint: 'z', dev: 'w', broken: 1 } }))

  it('keeps file order and drops lifecycle scripts', () => {
    expect(checksOf({ manager: 'pnpm', packageJson, ci: new Set(['lint', 'test', 'prepare', 'broken']) })).toEqual([
      { run: 'pnpm run test', fix: null },
      { run: 'pnpm run lint', fix: null },
    ])
  })

  it('is empty without a package manager or a package.json', () => {
    expect(checksOf({ manager: null, packageJson, ci: new Set(['test']) })).toEqual([])
    expect(checksOf({ manager: 'npm', packageJson: null, ci: new Set(['test']) })).toEqual([])
  })
})

describe('parsePackageJson', () => {
  it.each<[string, string | null]>([
    ['not JSON', '{'],
    ['an array', '[]'],
    ['absent', null],
  ])('%s gives nothing', (_name, text) => {
    expect(parsePackageJson(text)).toBeNull()
  })
})

describe('prefillOf', () => {
  const base = { repo: 'o/n', manager: 'pnpm' as const, packageJson: null, ci: new Set<string>() }

  it('turns the gate off on an unprotected branch and release off with one branch', () => {
    const prefill = prefillOf({ ...base, branches: { integration: 'main', production: null }, protectedMergeBranch: false })
    expect(prefill.modules).toEqual({ approvalGate: false, release: false, scope: true })
    expect(prefill.bootstrap).toEqual(['pnpm install'])
  })

  it('turns the gate on when a ruleset protects the merge branch', () => {
    const prefill = prefillOf({ ...base, branches: { integration: 'dev', production: 'main' }, protectedMergeBranch: true })
    expect(prefill.modules).toEqual({ approvalGate: true, release: true, scope: true })
  })
})
