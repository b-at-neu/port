import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Platform } from '@/main/platform'
import type { UpgradePlanReply, UpgradeResult } from '@/types/upgrade'
import type { GitHubHttpResult } from '@/types/platform'
import { resolveDisplayVocabulary } from '@/utils/labels/display'
import type { RepoCompatibility, RepoId, RepositoryEntry } from '@/utils/repos'
import legacyConfig from '../../../../fixtures/port-config/0.0.json'
import { callAction, createTestContext } from '../../../../support/context'
import { legacyLabelWorld, type LabelWorldOptions } from '../../../../support/legacy-labels'
import { createFakeFs } from '../../../../support/fake-platform'
import { readyEntry } from '../../../../support/repo-config'
import { APP_SEMVER, CODE_VERSION, majorAbove } from '../../../../support/versions'

const ID = 'repo-a' as RepoId
const SEVEN = resolveDisplayVocabulary({}).labels.map((label) => label.name)
const CONFIG = '.claude/port.config.json'

const reply = (body: unknown): GitHubHttpResult => ({ ok: true, status: 200, headers: {}, body: typeof body === 'string' ? body : JSON.stringify(body) })
const notFound: GitHubHttpResult = { ok: false, kind: 'http-not-found', status: 404, body: '', message: 'Not Found' }
const serverError: GitHubHttpResult = { ok: false, kind: 'unknown', status: 500, body: '', message: 'boom' }

const legacyFiles = (): Record<string, string> => ({
  [CONFIG]: JSON.stringify({ ...legacyConfig, repo: 'o/a', labels: undefined }),
  '.claude/settings.json': JSON.stringify({ permissions: { allow: ['Bash(make *)', 'Bash(node scripts/port-budget.mjs *)'], deny: [] } }),
  '.github/workflows/artifacts.yml': 'name: old artifacts\n',
  'scripts/port-worktrees.mjs': '// worktrees\n',
  'scripts/port-budget.mjs': '// budget\n',
  'scripts/port-artifacts.mjs': '// artifacts\n',
})

const compatibility = (state: RepoCompatibility['state'], repoVersion: string): RepoCompatibility => ({ state, repoVersion: repoVersion as RepoCompatibility['repoVersion'], appVersion: CODE_VERSION })

interface World extends LabelWorldOptions {
  files?: Record<string, string>
  openPr?: boolean
  failContents?: string
  shell?: Platform['shell']
  fs?: Platform['fs']
}

function scenario(world: World = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'upgrade-'))
  const labels = legacyLabelWorld(world)
  const state = { openPr: world.openPr === true, graphql: 0 }
  const argvs: string[][] = []
  const trees: { path: string; sha?: null; content?: string }[][] = []
  const files = world.files ?? legacyFiles()

  const done = { ok: true as const, stdout: '', stderr: '' }
  const git: Platform['git'] = (args) => {
    if (args[0] === 'rev-parse' && args.includes('--git-common-dir')) return Promise.resolve({ ok: true as const, stdout: '.git\n', stderr: '' })
    return ['fetch', 'worktree', 'diff'].includes(args[0] ?? '') ? Promise.resolve(done) : Promise.reject(new Error(`unscripted git ${args.join(' ')}`))
  }
  const shell: Platform['shell'] = world.shell ?? (() => Promise.resolve(done))

  const githubHttp: Platform['githubHttp'] = (request) => {
    if (request.path === 'graphql') {
      state.graphql += 1
      return Promise.resolve(labels.read(request))
    }
    if (request.path.includes('/commits/')) return Promise.resolve(reply({ sha: 'oid', commit: { tree: { sha: 'tree' } } }))
    if (request.path.includes('/contents/')) {
      const path = decodeURIComponent(request.path.slice(request.path.indexOf('/contents/') + '/contents/'.length).split('?')[0] ?? '')
      if (path === world.failContents) return Promise.resolve(serverError)
      const text = files[path]
      return Promise.resolve(text === undefined ? notFound : reply(text))
    }
    if (request.path.includes('/pulls?')) return Promise.resolve(reply(state.openPr ? [{ number: 5, html_url: 'https://github.com/o/a/pull/5' }] : []))
    return Promise.reject(new Error(`unscripted github ${request.path}`))
  }

  const ghWrite: Platform['ghWrite'] = (_repo, argv) => {
    if (argv[0] === 'api') {
      argvs.push([...argv])
      if (argv[3]?.endsWith('git/trees')) trees.push((JSON.parse(readFileSync(argv[argv.indexOf('--input') + 1] ?? '', 'utf8')) as { tree: { path: string; sha?: null; content?: string }[] }).tree)
      return Promise.resolve({ ok: true as const, stdout: 'sha\n', stderr: '' })
    }
    if (argv[0] === 'issue' && argv[1] === 'create') return Promise.resolve({ ok: true as const, stdout: 'https://github.com/o/a/issues/12\n', stderr: '' })
    if (argv[0] === 'pr' && argv[1] === 'create') {
      argvs.push([...argv])
      return Promise.resolve({ ok: true as const, stdout: 'https://github.com/o/a/pull/7\n', stderr: '' })
    }
    return Promise.resolve(labels.write(argv))
  }

  const platform = { git, shell, fs: world.fs ?? createFakeFs(), githubHttp, ghWrite, paths: { userData: dir, temp: dir, logs: dir }, info: () => ({ app: APP_SEMVER, electron: '0', node: '0', chromium: '0', commit: null, releaseBuild: true }) }
  return { platform, state, argvs, trees, labels }
}

type Scenario = ReturnType<typeof scenario>

const legacyEntry = (config: Parameters<typeof readyEntry>[1] = {}): RepositoryEntry => readyEntry({ compatibility: compatibility('upgrade-required', '0.0') }, config)

function context(s: Scenario, entry: RepositoryEntry) {
  const base = createTestContext({ repositories: [entry], platform: s.platform })
  return { ...base, operatorLogin: () => Promise.resolve({ ok: true as const, login: 'op' }) }
}

const plan = (s: Scenario, entry: RepositoryEntry): Promise<UpgradePlanReply> => callAction(context(s, entry), 'repos.upgradePlan', { repoId: ID })

const upgrade = (s: Scenario, entry: RepositoryEntry): Promise<UpgradeResult> => callAction(context(s, entry), 'repos.upgrade', { repoId: ID })

const treeOf = (s: Scenario): Record<string, string | null | undefined> => Object.fromEntries((s.trees[0] ?? []).map((entry) => [entry.path, entry.sha === null ? null : entry.content]))

const wrote = (s: Scenario): boolean => s.argvs.length > 0

describe('repos.upgrade', () => {
  it('upgrades a legacy GitHub repository: labels first, then one pull request', async () => {
    const s = scenario()
    const planned = await plan(s, legacyEntry())
    expect(planned).toMatchObject({ ok: true, plan: { required: true, openPr: null } })
    const rows = planned.ok ? planned.plan.changes : []
    expect(rows.filter((row) => row.target === 'label').map((row) => row.badge)).toEqual(expect.arrayContaining(['rename', 'delete']))
    expect(rows.filter((row) => row.target === 'file' && row.badge === 'delete').map((row) => row.name)).toHaveLength(3)

    const result = await upgrade(s, legacyEntry())
    expect(result).toMatchObject({ kind: 'proposed', number: 7, labels: { renamed: 3, deleted: 9 } })

    expect(s.trees).toHaveLength(1)
    const tree = treeOf(s)
    expect(Object.keys(tree).sort()).toEqual([CONFIG, '.claude/settings.json', '.github/workflows/artifacts.yml', 'scripts/port-artifacts.mjs', 'scripts/port-budget.mjs', 'scripts/port-worktrees.mjs'].sort())
    expect(['scripts/port-artifacts.mjs', 'scripts/port-budget.mjs', 'scripts/port-worktrees.mjs'].map((path) => tree[path])).toEqual([null, null, null])
    const config = JSON.parse(tree[CONFIG] ?? '{}') as { portVersion: string; commands: Record<string, unknown> }
    expect(config.portVersion).toBe(CODE_VERSION)
    expect(Object.keys(config.commands)).not.toContain('budget')
    const settings = JSON.parse(tree['.claude/settings.json'] ?? '{}') as { permissions: { allow: string[] } }
    expect(settings.permissions.allow).not.toContain('Bash(node scripts/port-budget.mjs *)')
    expect(s.argvs.some((argv) => argv[0] === 'pr' && argv.includes('port/upgrade') && argv.includes('dev'))).toBe(true)
    expect([...s.labels.labelNames()].sort()).toEqual([...SEVEN, 'auto plan', 'pr opened'].sort())
  })

  it('reuses an open pull request without a new commit, and the label step changes nothing', async () => {
    const s = scenario()
    await upgrade(s, legacyEntry())
    s.state.openPr = true
    const result = await upgrade(s, legacyEntry())
    expect(result).toMatchObject({ kind: 'already-proposed', number: 5, labels: { renamed: 0, created: 0, recoloured: 0, itemsUpdated: 0, deleted: 0 } })
    expect(s.trees).toHaveLength(1)
  })

  it('upgrades a dev-era stamped repository with only its config edit', async () => {
    const s = scenario({ files: { [CONFIG]: JSON.stringify({ repo: 'o/a', portVersion: '1.7' }) } })
    expect(await upgrade(s, legacyEntry())).toMatchObject({ kind: 'proposed', number: 7 })
    expect(Object.keys(treeOf(s))).toEqual([CONFIG])
    expect(JSON.parse(treeOf(s)[CONFIG] ?? '{}')).toMatchObject({ portVersion: CODE_VERSION })
  })

  it("commits the repository's own formatting of port's files once its fix makes the check pass", async () => {
    const fs = createFakeFs()
    let formatted = false
    const shell: Platform['shell'] = async (command, options) => {
      if (command === 'pnpm prettier:fix') {
        formatted = true
        await fs.writeText(`${options.cwd}/${CONFIG}`, '{ "pretty": true }\n')
      }
      return command === 'pnpm prettier:check' && !formatted ? { ok: false as const, kind: 'nonzero' as const, code: 1, stdout: '', stderr: '' } : { ok: true as const, stdout: '', stderr: '' }
    }
    const config = { repo: 'o/a', portVersion: '1.7', commands: { bootstrap: [], checks: [{ run: 'pnpm prettier:check', fix: 'pnpm prettier:fix' }] } }
    const s = scenario({ files: { [CONFIG]: JSON.stringify(config) }, shell, fs })
    expect(await upgrade(s, legacyEntry())).toMatchObject({ kind: 'proposed' })
    expect(treeOf(s)[CONFIG]).toBe('{ "pretty": true }\n')
  })

  it('still opens the pull request with the generated files when a check stays red', async () => {
    const shell: Platform['shell'] = () => Promise.resolve({ ok: false as const, kind: 'nonzero' as const, code: 1, stdout: '', stderr: '' })
    const config = { repo: 'o/a', portVersion: '1.7', commands: { bootstrap: [], checks: [{ run: 'pnpm lint', fix: null }] } }
    const s = scenario({ files: { [CONFIG]: JSON.stringify(config) }, shell })
    expect(await upgrade(s, legacyEntry())).toMatchObject({ kind: 'proposed' })
    expect(JSON.parse(treeOf(s)[CONFIG] ?? '{}')).toMatchObject({ portVersion: CODE_VERSION })
  })

  it('skips the label step on a Linear repository and still opens the pull request', async () => {
    const s = scenario()
    const entry = legacyEntry({ tracker: 'linear' })
    const planned = await plan(s, entry)
    expect(planned.ok && planned.plan.changes.some((row) => row.target === 'label')).toBe(false)
    expect(planned.ok && planned.plan.notes).toHaveLength(1)
    expect(await upgrade(s, entry)).toMatchObject({ kind: 'proposed', labels: null })
    expect(s.state.graphql).toBe(0)
  })

  it.each<[string, () => { entry: RepositoryEntry; files?: Record<string, string> }]>([
    ['a repository port does not manage', () => ({ entry: { id: ID, path: '/repo', displayName: 'repo', problem: { kind: 'not-port-managed', carriedBy: [], ref: 'origin/dev' }, diagnostics: [] } })],
    ['a config newer than the app', () => ({ entry: readyEntry({ compatibility: compatibility('update-port', majorAbove(CODE_VERSION)) }) })],
    ['a config already current on the integration branch', () => ({ entry: legacyEntry(), files: { [CONFIG]: JSON.stringify({ repo: 'o/a', portVersion: CODE_VERSION }) } })],
  ])('refuses %s without writing', async (_name, build) => {
    const { entry, files } = build()
    const s = scenario(files === undefined ? {} : { files })
    expect(await upgrade(s, entry)).toMatchObject({ kind: 'refused' })
    expect(wrote(s)).toBe(false)
  })

  it('fails the read, and writes nothing, when a file cannot be read', async () => {
    const s = scenario({ failContents: 'CLAUDE.md' })
    expect(await upgrade(s, legacyEntry())).toMatchObject({ kind: 'failed', step: 'read' })
    expect(wrote(s)).toBe(false)
  })

  it('stops before the pull request when a label add fails', async () => {
    const s = scenario({ failAdd: 12 })
    expect(await upgrade(s, legacyEntry())).toMatchObject({ kind: 'failed', step: 'labels' })
    expect(s.trees).toHaveLength(0)
  })
})
