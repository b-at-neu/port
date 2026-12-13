// The release-notes flow's tools over the real status read and publish path: only operator-approved notes publish, and only for the version that was read.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { releaseNotesDefinition } from '@/main/features/release/notes/definition'
import { releaseNotesTools } from '@/main/features/release/notes/tools'
import type { GitHubHttpResult } from '@/types/platform'
import { releasePrTitle } from '@/utils/release/format'
import { createTestContext } from '../support/context'
import { createFakeFs } from '../support/fake-platform'
import { createFakeGit } from '../support/fake-git'
import { createFakeGitHub, type FakeRoute } from '../support/fake-github'
import { readyEntry } from '../support/repo-config'

const MERGED = { number: 12, title: 'Add dark mode', url: 'https://github.com/o/a/pull/12', mergedAt: '2026-08-02T00:00:00Z', updatedAt: '2026-08-02T00:00:00Z', author: { __typename: 'User' }, labels: { nodes: [] } }
const reply = (data: unknown): GitHubHttpResult => ({ ok: true, status: 200, headers: {}, body: JSON.stringify({ data }) })
const configOf = (release: string | null) => JSON.stringify({ docs: { release }, release: { versionSource: 'tags', versionFiles: [], versionCommand: null } })

async function rig(options: { readonly guide: string | null; readonly files?: Record<string, string>; readonly served?: Record<string, string>; readonly mergedVersion?: string }) {
  const dir = mkdtempSync(join(tmpdir(), 'port-notes-'))
  const state = { mergedVersion: options.mergedVersion ?? '0.3.0' }
  const route: FakeRoute = (request, { query }) => {
    if (request.path.includes('/contents/')) {
      const path = decodeURIComponent(request.path.slice(request.path.indexOf('/contents/') + '/contents/'.length).split('?')[0] ?? '')
      const text = options.served?.[path]
      return text === undefined ? { ok: false, kind: 'http-not-found', status: 404, body: '', message: 'Not Found' } : { ok: true, status: 200, headers: {}, body: text }
    }
    if (query.includes('pageInfo')) return reply({ repository: { pullRequests: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [MERGED] } } })
    if (!query.includes('openReleasePr')) return undefined
    return reply({
      repository: {
        releases: { nodes: [{ tagName: 'v0.2.0', name: 'v0.2.0', url: 'https://github.com/o/a/releases/tag/v0.2.0', publishedAt: '2026-07-01T00:00:00Z', isDraft: false, isPrerelease: false, isLatest: false, description: '', tagCommit: { committedDate: '2026-07-01T00:00:00Z' } }] },
        openReleasePr: { nodes: [] },
        closedReleasePr: { nodes: [{ number: 40, url: 'https://github.com/o/a/pull/40', title: releasePrTitle(state.mergedVersion), state: 'MERGED', merged: true }] },
        bumpRefs: { nodes: [] },
        integrationHead: { target: { oid: 'int-oid', tree: { oid: 'int-tree' } } },
        productionHead: { target: { oid: 'prod-oid', committedDate: '2026-08-03T00:00:00Z' } },
      },
      viewer: { login: 'octo' },
    })
  }
  const github = createFakeGitHub({ items: [], routes: route })
  const fs = createFakeFs()
  const git = createFakeGit({ fs, root: '/repo', files: { '.claude/port.config.json': configOf(options.guide), ...options.files } })
  const ctx = createTestContext({ platform: { ...github.platform, git: git.git, fs, paths: { userData: dir, temp: dir, logs: dir } }, repositories: [readyEntry()] })
  await ctx.ready
  const entry = readyEntry()
  const set = releaseNotesTools(ctx, entry)
  const tool = (name: string) => {
    const found = set.tools.find((candidate) => candidate.name === name)
    if (found === undefined) throw new Error(`no tool ${name}`)
    return found
  }
  return { ctx, entry, github, set, tool, state }
}

const approve = (app: Awaited<ReturnType<typeof rig>>, notes: string): void => app.set.onApproved?.({ card: { kind: 'release-notes', input: { notes } }, overruled: false })

describe('release notes flow', () => {
  const GUIDE = { 'docs/RELEASING.md': '# Guide\nWrite bullets.' }

  it('reads the release with its guide and publishes the approved notes', async () => {
    const app = await rig({ guide: 'docs/RELEASING.md', files: GUIDE })

    const read = await app.tool('read_release').handler({})
    expect(read.isError).toBeUndefined()
    expect(JSON.parse(read.content[0]?.text ?? '')).toMatchObject({ version: '0.3.0', previousTag: 'v0.2.0', pullRequests: [{ number: 12 }], guide: { path: 'docs/RELEASING.md', text: '# Guide\nWrite bullets.' } })

    approve(app, '- edited by the operator')
    const published = await app.tool('propose_release_notes').handler({ notes: '- the agent draft' })
    expect(published.isError).toBeUndefined()
    expect(app.github.created).toEqual([{ kind: 'release', tag: 'v0.3.0', target: 'prod-oid', notes: '- edited by the operator' }])
  })

  it('publishes nothing without an approval', async () => {
    const app = await rig({ guide: 'docs/RELEASING.md', files: GUIDE })
    await app.tool('read_release').handler({})

    expect((await app.tool('propose_release_notes').handler({ notes: '- draft' })).isError).toBe(true)
    expect(app.github.created).toHaveLength(0)
  })

  it('refuses when the release moved to another version after the read', async () => {
    const app = await rig({ guide: 'docs/RELEASING.md', files: GUIDE })
    await app.tool('read_release').handler({})
    approve(app, '- notes')
    app.state.mergedVersion = '0.4.0'

    expect((await app.tool('propose_release_notes').handler({ notes: '- notes' })).isError).toBe(true)
    expect(app.github.created).toHaveLength(0)
  })

  it('relays a failed pre-publish check to the agent and publishes nothing', async () => {
    const marketplace = JSON.stringify({ plugins: [{ name: 'port', source: { source: 'git-subdir', ref: 'v0.2.0' } }] })
    const app = await rig({ guide: 'docs/RELEASING.md', files: GUIDE, served: { '.claude-plugin/marketplace.json': marketplace } })
    await app.tool('read_release').handler({})
    approve(app, '- notes')

    const result = await app.tool('propose_release_notes').handler({ notes: '- notes' })
    expect(result.isError).toBe(true)
    expect(result.content[0]?.text).toContain('pins port to v0.2.0, not v0.3.0')
    expect(app.github.created).toHaveLength(0)
  })

  it('errors when the guide file is missing', async () => {
    const app = await rig({ guide: 'docs/RELEASING.md' })

    expect((await app.tool('read_release').handler({})).isError).toBe(true)
  })

  it('is hidden when docs.release is not set', async () => {
    const app = await rig({ guide: null })

    expect(await releaseNotesDefinition.available?.(app.ctx, app.entry)).toEqual({ kind: 'hidden' })
  })

  it('is ready when docs.release is set', async () => {
    const app = await rig({ guide: 'docs/RELEASING.md', files: GUIDE })

    expect(await releaseNotesDefinition.available?.(app.ctx, app.entry)).toEqual({ kind: 'ready' })
  })
})
