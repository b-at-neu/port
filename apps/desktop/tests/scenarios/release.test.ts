// Cutting a release end to end over the real status read and writers: the state GitHub reports in, the pull request, release and audit entries out.
import { mkdtempSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { GitHubHttpResult } from '@/types/platform'
import { releasePrTitle } from '@/utils/release/format'
import { callAction, createTestContext } from '../support/context'
import { createFakeFs } from '../support/fake-platform'
import { createFakeGit } from '../support/fake-git'
import { createFakeGitHub, type FakeRoute } from '../support/fake-github'
import { readyEntry } from '../support/repo-config'

const CONFIG = JSON.stringify({ release: { versionSource: 'tags', versionFiles: [], versionCommand: null } })
const PACKAGE_CONFIG = JSON.stringify({ release: { versionSource: 'package', versionFiles: ['package.json'], versionCommand: null } })
const MERGED = { number: 12, title: 'Add dark mode', url: 'https://github.com/o/a/pull/12', mergedAt: '2026-08-02T00:00:00Z', updatedAt: '2026-08-02T00:00:00Z', author: { __typename: 'User' }, labels: { nodes: [] } }

interface RepositoryState {
  releasePr?: { number: number; url: string; title: string; state: string; merged: boolean }
  closedPr?: { number: number; url: string; title: string; state: string; merged: boolean }
  tags: string[]
  /** Files the contents API serves at any commit; anything else is a 404. */
  files?: Record<string, string>
  config?: string
}

const reply = (data: unknown): GitHubHttpResult => ({ ok: true, status: 200, headers: {}, body: JSON.stringify({ data }) })
const NOT_FOUND: GitHubHttpResult = { ok: false, kind: 'http-not-found', status: 404, body: '', message: 'Not Found' }

async function releaseRig(state: RepositoryState) {
  const dir = mkdtempSync(join(tmpdir(), 'port-release-'))
  const route: FakeRoute = (request, { query }) => {
    if (request.path.includes('/contents/')) {
      const path = decodeURIComponent(request.path.slice(request.path.indexOf('/contents/') + '/contents/'.length).split('?')[0] ?? '')
      const text = state.files?.[path]
      return text === undefined ? NOT_FOUND : { ok: true, status: 200, headers: {}, body: text }
    }
    if (query.includes('pageInfo')) return reply({ repository: { pullRequests: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [MERGED] } } })
    if (!query.includes('openReleasePr')) return undefined
    return reply({
      repository: {
        releases: { nodes: state.tags.map((tagName) => ({ tagName, name: tagName, url: `https://github.com/o/a/releases/tag/${tagName}`, publishedAt: '2026-07-01T00:00:00Z', isDraft: false, isPrerelease: false, isLatest: false, description: '', tagCommit: { committedDate: '2026-07-01T00:00:00Z' } })) },
        openReleasePr: { nodes: state.releasePr === undefined ? [] : [state.releasePr] },
        closedReleasePr: { nodes: state.closedPr === undefined ? [] : [state.closedPr] },
        bumpRefs: { nodes: [] },
        integrationHead: { target: { oid: 'int-oid', tree: { oid: 'int-tree' } } },
        productionHead: { target: { oid: 'prod-oid', committedDate: '2026-08-03T00:00:00Z' } },
      },
      viewer: { login: 'octo' },
    })
  }
  const github = createFakeGitHub({ items: [], routes: route })
  const fs = createFakeFs()
  const git = createFakeGit({ fs, root: '/repo', files: { '.claude/port.config.json': state.config ?? CONFIG } })
  const ctx = createTestContext({
    platform: { ...github.platform, git: git.git, fs, paths: { userData: dir, temp: dir, logs: dir } },
    repositories: [readyEntry()],
    identity: { start: () => Promise.resolve({ error: 'not supported' }), status: () => Promise.resolve({ kind: 'signed-in' as const, login: 'octo' }), signOut: () => Promise.resolve(), identity: () => 'octo', userToken: () => Promise.resolve({ ok: false, kind: 'signed-out' as const }), tokenServiceReachable: () => Promise.resolve(true) },
  })
  await ctx.ready
  const audit = async (): Promise<{ action: string; result: string }[]> => {
    const text = await readFile(join(dir, 'writes.jsonl'), 'utf8')
    return text.trim().split('\n').map((line) => JSON.parse(line) as { action: string; result: string })
  }
  return { ctx, github, audit }
}

describe('cutting a release', () => {
  it('opens the release pull request for the operator, and audits it', async () => {
    const app = await releaseRig({ tags: ['v0.2.0'] })

    const status = await callAction(app.ctx, 'release.status', { repoId: 'repo-a' as never })
    expect(status).toMatchObject({ ok: true, status: { phase: { kind: 'idle' }, currentVersion: '0.2.0', entries: [{ number: 12 }] } })

    expect(await callAction(app.ctx, 'release.run', { repoId: 'repo-a' as never, step: 'open', version: '0.3.0' })).toEqual({ kind: 'opened', bump: null })
    expect(app.github.created).toHaveLength(1)
    expect(app.github.created[0]).toMatchObject({ kind: 'pull-request', base: 'main', head: 'dev', title: releasePrTitle('0.3.0'), assignee: 'octo' })
    expect(app.github.created[0]).toHaveProperty('body', expect.stringContaining('Add dark mode') as string)
    expect(await app.audit()).toMatchObject([{ action: 'release-pr', result: 'applied' }])
  })

  it('refuses to open a release while the pull request for it is already open', async () => {
    const app = await releaseRig({ tags: ['v0.2.0'], releasePr: { number: 40, url: 'https://github.com/o/a/pull/40', title: releasePrTitle('0.3.0'), state: 'OPEN', merged: false } })

    expect(await callAction(app.ctx, 'release.run', { repoId: 'repo-a' as never, step: 'open', version: '0.3.0' })).toMatchObject({ kind: 'refused', reason: 'state-changed' })
    expect(app.github.created).toHaveLength(0)
  })

  it('publishes a merged release at the production head, auditing it', async () => {
    const app = await releaseRig({ tags: ['v0.2.0'], closedPr: { number: 40, url: 'https://github.com/o/a/pull/40', title: releasePrTitle('0.3.0'), state: 'MERGED', merged: true } })

    const result = await callAction(app.ctx, 'release.run', { repoId: 'repo-a' as never, step: 'publish', version: '0.3.0', notes: '- Dark mode\n' })
    expect(result).toMatchObject({ kind: 'published' })
    expect(app.github.created).toEqual([{ kind: 'release', tag: 'v0.3.0', target: 'prod-oid', notes: '- Dark mode\n' }])
    expect((await app.audit()).map((entry) => entry.action)).toEqual(['release-publish'])
  })

  it('blocks publishing while a version file at the production head carries the old version', async () => {
    const app = await releaseRig({
      tags: ['v0.2.0'],
      closedPr: { number: 40, url: 'https://github.com/o/a/pull/40', title: releasePrTitle('0.3.0'), state: 'MERGED', merged: true },
      config: PACKAGE_CONFIG,
      files: { 'package.json': JSON.stringify({ version: '0.2.0' }) },
    })

    expect(await callAction(app.ctx, 'release.status', { repoId: 'repo-a' as never })).toMatchObject({
      ok: true,
      status: { phase: { kind: 'ready-to-publish', version: '0.3.0' }, prePublish: { kind: 'failed', commit: 'prod-oid', failures: [{ kind: 'version-mismatch', path: 'package.json', found: '0.2.0' }] } },
    })
    const result = await callAction(app.ctx, 'release.run', { repoId: 'repo-a' as never, step: 'publish', version: '0.3.0', notes: 'n' })
    expect(result).toMatchObject({ kind: 'refused', reason: 'checks-failed', message: expect.stringContaining('package.json carries 0.2.0, not 0.3.0.') as string })
    expect(app.github.created).toHaveLength(0)
  })

  it('refuses to publish a version that is not the one ready to ship', async () => {
    const app = await releaseRig({ tags: ['v0.2.0'], closedPr: { number: 40, url: 'https://github.com/o/a/pull/40', title: releasePrTitle('0.3.0'), state: 'MERGED', merged: true } })

    expect(await callAction(app.ctx, 'release.run', { repoId: 'repo-a' as never, step: 'publish', version: '0.4.0', notes: 'n' })).toMatchObject({ kind: 'refused', reason: 'state-changed' })
    expect(app.github.created).toHaveLength(0)
  })
})
