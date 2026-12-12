import { describe, expect, it } from 'vitest'
import type { Platform } from '@/main/platform'
import type { GitHubHttpResult } from '@/types/platform'
import type { RepoId, RepositoryEntry } from '@/utils/repos'
import { resolveDisplayVocabulary } from '@/utils/labels/display'
import { callAction, createTestContext } from '../../../../support/context'
import { readyEntry } from '../../../../support/repo-config'
import { APP_SEMVER, CODE_VERSION, majorAbove } from '../../../../support/versions'

const NAMES = resolveDisplayVocabulary({}).labels.map((label) => label.name)
const ID = 'repo-a' as RepoId
const REF = 'refs/remotes/origin/HEAD'

const FILES: Record<string, string> = {
  'package.json': JSON.stringify({ scripts: { lint: 'eslint .', test: 'vitest', dev: 'vite' } }),
  'pnpm-lock.yaml': '',
  '.gitignore': 'node_modules\n',
  '.github/workflows/ci.yml': 'steps:\n  - run: pnpm lint\n  - run: pnpm test\n',
}

const ok = (stdout: string) => ({ ok: true as const, stdout, stderr: '' })
const nonzero = (code: number, stderr: string) => ({ ok: false as const, kind: 'nonzero' as const, code, stdout: '', stderr })

function scriptedGit(files: Record<string, string>, unreadable: readonly string[] = []): Platform['git'] {
  const names = (dir: string): string => Object.keys(files).filter((path) => path.startsWith(dir)).join('\n')
  return (args) => {
    switch (args[0]) {
      case 'rev-parse':
        return Promise.resolve(ok('sha\n'))
      case 'symbolic-ref':
        return Promise.resolve(ok('origin/dev\n'))
      case 'for-each-ref':
        return Promise.resolve(ok('origin/HEAD\norigin/dev\norigin/main\n'))
      case 'remote':
        return Promise.resolve(ok('https://github.com/o/n.git\n'))
      case 'ls-tree': {
        const dir = args[3] === '--' ? (args[4] ?? '') : ''
        return Promise.resolve(ok(dir === '' ? Object.keys(files).filter((path) => !path.includes('/')).join('\n') : names(dir)))
      }
      case 'show': {
        const path = (args[1] ?? '').replace(`${REF}:`, '')
        if (unreadable.includes(path)) return Promise.resolve(nonzero(1, 'fatal: bad object'))
        const text = files[path]
        return Promise.resolve(text === undefined ? nonzero(128, `fatal: path '${path}' does not exist in '${REF}'`) : ok(text))
      }
      default:
        return Promise.reject(new Error(`unscripted git ${args.join(' ')}`))
    }
  }
}

const reply = (body: unknown): GitHubHttpResult => ({ ok: true, status: 200, headers: {}, body: JSON.stringify(body) })

function scriptedGitHub(rules: unknown[]): Platform['githubHttp'] {
  const labels = Object.fromEntries(NAMES.map((name, index) => [`l${index}`, index < 3 ? { name } : null]))
  return (request) =>
    Promise.resolve(
      request.path === 'graphql'
        ? reply({ data: { repository: { ...labels, merged: { nodes: [{ baseRefName: 'dev', headRefName: 'x' }, { baseRefName: 'main', headRefName: 'dev' }] } } } })
        : reply(rules),
    )
}

const unmanaged: RepositoryEntry = { id: ID, path: '/repo', displayName: 'repo', problem: { kind: 'not-port-managed', carriedBy: [], ref: 'origin/dev' }, diagnostics: [] }

function inspect(entry: RepositoryEntry, platform: Partial<Platform>) {
  const ctx = createTestContext({ repositories: [entry], platform: { info: () => ({ app: APP_SEMVER, electron: '0', node: '0', chromium: '0', commit: null, releaseBuild: true }), ...platform } })
  return callAction(ctx, 'repos.inspectAdoption', { repoId: ID })
}

describe('inspectAdoption', () => {
  it('pre-fills an unmanaged pnpm repository from its own files', async () => {
    const result = await inspect(unmanaged, { git: scriptedGit(FILES), githubHttp: scriptedGitHub([{ type: 'pull_request' }]) })
    expect(result).toMatchObject({
      ok: true,
      inspection: {
        status: { kind: 'unmanaged' },
        defaultBranch: 'dev',
        protectedMergeBranch: true,
        labels: { existing: NAMES.slice(0, 3), missing: NAMES.slice(3) },
        githubProblem: null,
        existing: { gitignore: 'node_modules\n', settings: null, approvalCheck: null, artifactsWorkflow: null },
        prefill: {
          repo: 'o/n',
          tracker: 'github',
          integration: 'dev',
          production: 'main',
          packageManager: 'pnpm',
          bootstrap: ['pnpm install'],
          checks: [{ run: 'pnpm run lint', fix: null }, { run: 'pnpm run test', fix: null }],
          modules: { approvalGate: true, release: true, scope: true },
        },
      },
    })
  })

  it.each<[string, RepositoryEntry, unknown]>([
    ['a ready entry at the app version', readyEntry({ compatibility: { state: 'ready', repoVersion: CODE_VERSION, appVersion: CODE_VERSION } }), { kind: 'current' }],
    ['a legacy entry', readyEntry({ compatibility: { state: 'upgrade-required', repoVersion: '0.0', appVersion: CODE_VERSION } }), { kind: 'behind', required: true, migrations: [{ version: expect.stringMatching(/^(next|\d+\.\d+)$/) as string, kind: 'breaking', summary: expect.any(String) as string }] }],
    [
      'a newer config the app cannot read',
      { ...unmanaged, problem: { kind: 'config-invalid', violations: [] }, compatibility: { state: 'update-port', repoVersion: majorAbove(CODE_VERSION), appVersion: CODE_VERSION } },
      { kind: 'ahead' },
    ],
  ])('classifies %s', async (_name, entry, status) => {
    const result = await inspect(entry, { git: scriptedGit(FILES), githubHttp: scriptedGitHub([]) })
    expect(result).toMatchObject({ ok: true, inspection: { status } })
  })

  it('fails closed when a file exists but cannot be read', async () => {
    const result = await inspect(unmanaged, { git: scriptedGit({ ...FILES, '.claude/settings.json': '{}' }, ['.claude/settings.json']), githubHttp: scriptedGitHub([]) })
    expect(result).toMatchObject({ ok: false, kind: 'unreadable' })
  })

  it('degrades to less pre-fill when GitHub fails', async () => {
    const down: Platform['githubHttp'] = () => Promise.resolve({ ok: false, kind: 'unknown', status: 500, body: '', message: 'HTTP 500' })
    const result = await inspect(unmanaged, { git: scriptedGit(FILES), githubHttp: down })
    expect(result).toMatchObject({
      ok: true,
      inspection: { labels: null, protectedMergeBranch: null, prefill: { packageManager: 'pnpm', modules: { approvalGate: false } } },
    })
    expect(result.ok && result.inspection.githubProblem).toContain('GitHub')
  })

  it('refuses a repository with no config to inspect', async () => {
    const result = await inspect({ ...unmanaged, problem: { kind: 'directory-missing' } }, { git: scriptedGit(FILES) })
    expect(result).toMatchObject({ ok: false, kind: 'uninspectable' })
  })
})
