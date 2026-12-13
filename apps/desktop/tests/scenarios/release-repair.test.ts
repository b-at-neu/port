// A release the app cuts or resumes without a terminal: each case starts from what a previous attempt left on GitHub and ends in a published release.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { GitHubHttpResult } from '@/types/platform'
import { releasePrTitle } from '@/utils/release/format'
import { callAction, createTestContext } from '../support/context'
import { createFakeFs } from '../support/fake-platform'
import { createFakeGit } from '../support/fake-git'
import { createFakeGitHub, type FakeRoute } from '../support/fake-github'
import { createFakeReleaseGit } from '../support/fake-release-git'
import { readyEntry } from '../support/repo-config'

const MERGED = { number: 12, title: 'Add dark mode', url: 'https://github.com/o/a/pull/12', mergedAt: '2026-08-02T00:00:00Z', updatedAt: '2026-08-02T00:00:00Z', author: { __typename: 'User' }, labels: { nodes: [] } }
const REPO = 'repo-a' as never

const cargo = (version: string): string => `[package]\nname = "app"\nversion = "${version}"\n`
const pull = (state: string, merged: boolean, version: string) => ({ number: 40, url: 'https://github.com/o/a/pull/40', title: releasePrTitle(version), state, merged })

interface State {
  /** Files by commit: what a raw contents read at that ref returns. */
  files: Record<string, Record<string, string>>
  bumpRefs: { name: string; oid: string; merged?: boolean }[]
  tags: { name: string; oid: string }[]
  openPr?: ReturnType<typeof pull>
  closedPr?: ReturnType<typeof pull>
  integrationFile: string
  productionFile: string
}

const reply = (data: unknown): GitHubHttpResult => ({ ok: true, status: 200, headers: {}, body: JSON.stringify({ data }) })

function rig(state: State, release: { versionFiles: string[]; versionCommand?: string }) {
  const dir = mkdtempSync(join(tmpdir(), 'port-release-repair-'))
  const config = JSON.stringify({ release: { versionSource: 'package', versionFiles: release.versionFiles, versionCommand: release.versionCommand ?? null } })
  const route: FakeRoute = (request, { query }) => {
    const read = /contents\/(.+)\?ref=(.+)$/.exec(request.path)
    if (read !== null) {
      const text = state.files[read[2] ?? '']?.[read[1] ?? '']
      return text === undefined ? { ok: false, kind: 'http-not-found', status: 404, body: '', message: 'Not Found' } : { ok: true, status: 200, headers: {}, body: text }
    }
    if (query.includes('pageInfo')) return reply({ repository: { pullRequests: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [MERGED] } } })
    if (!query.includes('openReleasePr')) return undefined
    return reply({
      repository: {
        releases: { nodes: [{ tagName: 'v1.3.0', name: 'v1.3.0', url: 'https://github.com/o/a/releases/tag/v1.3.0', publishedAt: '2026-07-01T00:00:00Z', isDraft: false, isPrerelease: false, isLatest: true, description: '', tagCommit: { committedDate: '2026-07-01T00:00:00Z' } }] },
        openReleasePr: { nodes: state.openPr === undefined ? [] : [state.openPr] },
        closedReleasePr: { nodes: state.closedPr === undefined ? [] : [state.closedPr] },
        bumpRefs: { nodes: state.bumpRefs.map((ref) => ({ name: ref.name, target: { oid: ref.oid }, associatedPullRequests: { nodes: ref.merged === true ? [{ number: 30, url: 'https://github.com/o/a/pull/30', state: 'MERGED' }] : [] } })) },
        tags: { nodes: state.tags.map((tag) => ({ name: tag.name, target: { oid: tag.oid } })) },
        integrationFile: { text: state.integrationFile },
        productionFile: { text: state.productionFile },
        integrationHead: { target: { oid: 'int-oid', tree: { oid: 'int-tree' } } },
        productionHead: { target: { oid: 'prod-oid', committedDate: '2026-08-03T00:00:00Z' } },
      },
      viewer: { login: 'octo' },
    })
  }
  const github = createFakeGitHub({ items: [], routes: route })
  const fs = createFakeFs()
  const git = createFakeGit({ fs, root: '/repo', files: { '.claude/port.config.json': config } })
  const releaseGit = createFakeReleaseGit()
  const ctx = createTestContext({ platform: { ...github.platform, git: git.git, fs, run: releaseGit.run, paths: { userData: dir, temp: dir, logs: dir } }, repositories: [readyEntry()] })
  const phase = async (): Promise<string> => {
    const status = await callAction(ctx, 'release.status', { repoId: REPO })
    return status.ok ? status.status.phase.kind : 'unreadable'
  }
  const run = (step: 'open' | 'publish') => callAction(ctx, 'release.run', step === 'open' ? { repoId: REPO, step, version: '1.4.0' } : { repoId: REPO, step, version: '1.4.0', notes: '- Dark mode\n' })
  return { ctx, github, fs, releaseGit, phase, run }
}

function leftover(): State {
  return { files: { 'int-oid': { 'Cargo.toml': cargo('1.3.0') } }, bumpRefs: [{ name: 'v1.4.0', oid: 'tip' }], tags: [], integrationFile: cargo('1.3.0'), productionFile: cargo('1.3.0') }
}

// What GitHub shows once the bump and the release pull request are both merged.
function shipped(state: State): void {
  state.bumpRefs = [{ name: 'v1.4.0', oid: 'tip', merged: true }]
  state.integrationFile = cargo('1.4.0')
  state.productionFile = cargo('1.4.0')
  state.closedPr = pull('MERGED', true, '1.4.0')
  for (const commit of ['prod-oid', 'tagged-oid']) state.files[commit] = { 'Cargo.toml': cargo('1.4.0') }
}

describe('repairing a release from the app', () => {
  it('reuses a leftover bump branch whose files already carry the version', async () => {
    const state = leftover()
    state.files['tip'] = { 'Cargo.toml': cargo('1.4.0') }
    const app = rig(state, { versionFiles: ['Cargo.toml'] })
    app.releaseGit.remote.set('bump/v1.4.0', 'tip')

    expect(await app.phase()).toBe('waiting-bump')
    expect(await app.run('open')).toEqual({ kind: 'opened', bump: 'reused' })
    expect(app.releaseGit.calls.some((call) => call.args[0] === 'push')).toBe(false)
    expect(app.github.created.map((made) => made.kind)).toEqual(['pull-request', 'pull-request'])

    shipped(state)
    expect(await app.phase()).toBe('ready-to-publish')
    expect(await app.run('publish')).toMatchObject({ kind: 'published' })
  })

  it('recreates a leftover bump branch whose files are stale, with a lease on its tip', async () => {
    const state = leftover()
    state.files['tip'] = { 'Cargo.toml': cargo('1.2.0') }
    const app = rig(state, { versionFiles: ['Cargo.toml'] })
    app.releaseGit.remote.set('bump/v1.4.0', 'tip')

    expect(await app.run('open')).toEqual({ kind: 'opened', bump: 'recreated' })
    const push = app.releaseGit.calls.find((call) => call.args[0] === 'push')
    expect(push?.args).toContain('--force-with-lease=refs/heads/bump/v1.4.0:tip')
    expect(app.releaseGit.staged.get('Cargo.toml')).toBe(cargo('1.4.0'))

    shipped(state)
    expect(await app.run('publish')).toMatchObject({ kind: 'published' })
  })

  it('refuses to replace a bump branch that moved under the app', async () => {
    const state = leftover()
    state.files['tip'] = { 'Cargo.toml': cargo('1.2.0') }
    const app = rig(state, { versionFiles: ['Cargo.toml'] })
    app.releaseGit.remote.set('bump/v1.4.0', 'tip')
    app.releaseGit.moveAfterLookup.set('bump/v1.4.0', 'someone-elses-tip')

    expect(await app.run('open')).toMatchObject({ kind: 'refused', reason: 'state-changed' })
    expect(app.releaseGit.calls.some((call) => call.args[0] === 'push')).toBe(false)
  })

  it('opens only the release pull request when the bump is merged but its branch was kept', async () => {
    const state = leftover()
    state.bumpRefs = [{ name: 'v1.4.0', oid: 'tip', merged: true }]
    state.integrationFile = cargo('1.4.0')
    const app = rig(state, { versionFiles: ['Cargo.toml'] })

    expect(await app.phase()).toBe('bumped')
    expect(await app.run('open')).toEqual({ kind: 'opened', bump: null })
    expect(app.github.created).toMatchObject([{ kind: 'pull-request', base: 'main', head: 'dev' }])

    shipped(state)
    expect(await app.run('publish')).toMatchObject({ kind: 'published' })
  })

  it('publishes a merged release pull request with no tag by tagging the production head', async () => {
    const state = leftover()
    shipped(state)
    const app = rig(state, { versionFiles: ['Cargo.toml'] })

    expect(await app.phase()).toBe('ready-to-publish')
    expect(await app.run('publish')).toMatchObject({ kind: 'published' })
    expect(app.github.created).toMatchObject([{ kind: 'release', tag: 'v1.4.0', target: 'prod-oid' }])
  })

  it('publishes an existing tag as it is, never tagging again', async () => {
    const state = leftover()
    shipped(state)
    state.tags = [{ name: 'v1.4.0', oid: 'tagged-oid' }]
    const app = rig(state, { versionFiles: ['Cargo.toml'] })

    expect(await app.run('publish')).toMatchObject({ kind: 'published' })
    expect(app.github.created).toMatchObject([{ kind: 'release', tag: 'v1.4.0', target: null }])
  })

  it.each([
    { file: 'pyproject.toml', before: '[project]\nname = "app"\nversion = "1.3.0"\n', after: '[project]\nname = "app"\nversion = "1.4.0"\n' },
    { file: 'VERSION', before: '1.3.0\n', after: '1.4.0\n' },
  ])('bumps a $file version file', async ({ file, before, after }) => {
    const state: State = { files: { 'int-oid': { [file]: before } }, bumpRefs: [], tags: [], integrationFile: before, productionFile: before }
    const app = rig(state, { versionFiles: [file] })

    expect(await app.run('open')).toEqual({ kind: 'opened', bump: 'created' })
    expect(app.releaseGit.staged.get(file)).toBe(after)
  })

  describe('release.versionCommand', () => {
    const command = 'node scripts/bump.mjs {{version}}'

    it('runs once in a throwaway worktree, commits what it wrote and removes the worktree', async () => {
      const before = '1.3.0\n'
      const state: State = { files: { 'int-oid': { VERSION: before } }, bumpRefs: [], tags: [], integrationFile: before, productionFile: before }
      const app = rig(state, { versionFiles: ['VERSION'], versionCommand: command })
      app.releaseGit.node = (_args, cwd) => {
        void app.fs.writeText(join(cwd ?? '', 'VERSION'), '1.4.0\n')
        return { ok: true, stdout: '', stderr: '' }
      }

      expect(await app.run('open')).toEqual({ kind: 'opened', bump: 'created' })
      const nodes = app.releaseGit.calls.filter((call) => call.command === 'node')
      expect(nodes.map((call) => call.args)).toEqual([['scripts/bump.mjs', '1.4.0']])
      expect(app.releaseGit.staged.get('VERSION')).toBe('1.4.0\n')
      expect(app.releaseGit.calls.some((call) => call.args[0] === 'worktree' && call.args[1] === 'remove')).toBe(true)
    })

    it('commits any other tracked file the command modified beside the version files', async () => {
      const state: State = { files: { 'int-oid': { VERSION: '1.3.0\n' } }, bumpRefs: [], tags: [], integrationFile: '1.3.0\n', productionFile: '1.3.0\n' }
      const app = rig(state, { versionFiles: ['VERSION'], versionCommand: command })
      app.releaseGit.modified = ['VERSION', 'EXTRA.json']
      app.releaseGit.node = (_args, cwd) => {
        void app.fs.writeText(join(cwd ?? '', 'VERSION'), '1.4.0\n')
        void app.fs.writeText(join(cwd ?? '', 'EXTRA.json'), '{"pinned": true}\n')
        return { ok: true, stdout: '', stderr: '' }
      }

      expect(await app.run('open')).toEqual({ kind: 'opened', bump: 'created' })
      expect(app.releaseGit.staged.get('VERSION')).toBe('1.4.0\n')
      expect(app.releaseGit.staged.get('EXTRA.json')).toBe('{"pinned": true}\n')
    })

    it('reports a non-zero exit with its stderr and still removes the worktree', async () => {
      const state: State = { files: { 'int-oid': { VERSION: '1.3.0\n' } }, bumpRefs: [], tags: [], integrationFile: '1.3.0\n', productionFile: '1.3.0\n' }
      const app = rig(state, { versionFiles: ['VERSION'], versionCommand: command })
      app.releaseGit.node = () => ({ ok: false, kind: 'nonzero', code: 1, stdout: '', stderr: 'no such script\n' })

      expect(await app.run('open')).toEqual({ kind: 'failed', step: 'version', stderr: 'no such script' })
      expect(app.releaseGit.calls.some((call) => call.args[0] === 'worktree' && call.args[1] === 'remove')).toBe(true)
    })

    it('refuses a command that is not node, spawning nothing', async () => {
      const state: State = { files: { 'int-oid': { VERSION: '1.3.0\n' } }, bumpRefs: [], tags: [], integrationFile: '1.3.0\n', productionFile: '1.3.0\n' }
      const app = rig(state, { versionFiles: ['VERSION'], versionCommand: 'npm version {{version}}' })

      expect(await app.run('open')).toMatchObject({ kind: 'refused', reason: 'unsupported' })
      expect(app.releaseGit.calls).toEqual([])
    })
  })
})
