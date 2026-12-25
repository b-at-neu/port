import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { writeDocuments, type ProposeInput } from '@/main/features/analyze/write'
import type { Platform } from '@/main/platform'
import type { GitHubHttpResult } from '@/types/platform'
import { createTestContext } from '../../../../support/context'
import { readyEntry } from '../../../../support/repo-config'

const reply = (body: unknown): GitHubHttpResult => ({ ok: true, status: 200, headers: {}, body: typeof body === 'string' ? body : JSON.stringify(body) })
const notFound: GitHubHttpResult = { ok: false, kind: 'http-not-found', status: 404, body: '', message: 'Not Found' }

const CONFIG = '{"repo":"o/a"}'
const ENGINEERING = 'docs/ENGINEERING.md'

interface World {
  readonly integration?: Record<string, string>
  readonly head?: Record<string, string>
  readonly openPr?: boolean
  readonly failCommit?: boolean
}

function scenario(world: World = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'analyze-write-'))
  const argvs: string[][] = []

  const git: Platform['git'] = (args) => {
    if (args[0] === 'branch') return Promise.resolve({ ok: true as const, stdout: 'port/analyze-2026-01-01\n', stderr: '' })
    if (args[0] === 'show') {
      const text = world.head?.[(args[1] ?? '').slice('HEAD:'.length)]
      return Promise.resolve(text === undefined ? { ok: false as const, kind: 'nonzero' as const, code: 1, stdout: '', stderr: 'missing' } : { ok: true as const, stdout: text, stderr: '' })
    }
    return Promise.reject(new Error(`unscripted git ${args.join(' ')}`))
  }

  const files = { [ENGINEERING]: undefined, '.claude/port.config.json': CONFIG, ...world.integration }
  const githubHttp: Platform['githubHttp'] = (request) => {
    if (request.path.includes('/commits/')) return Promise.resolve(reply({ sha: 'oid', commit: { tree: { sha: 'tree' } } }))
    if (request.path.includes('/contents/')) {
      const path = decodeURIComponent(request.path.slice(request.path.indexOf('/contents/') + '/contents/'.length).split('?')[0] ?? '')
      const text = (files as Record<string, string | undefined>)[path]
      return Promise.resolve(text === undefined ? notFound : reply(text))
    }
    if (request.path.includes('/pulls?')) return Promise.resolve(reply(world.openPr === true ? [{ number: 5, html_url: 'https://github.com/o/a/pull/5' }] : []))
    return Promise.reject(new Error(`unscripted github ${request.path}`))
  }

  const ghWrite: Platform['ghWrite'] = (_repo, argv) => {
    argvs.push([...argv])
    if (world.failCommit === true && argv[0] === 'api') return Promise.resolve({ ok: false as const, kind: 'unknown' as const, stdout: '', stderr: 'boom' })
    return Promise.resolve({ ok: true as const, stdout: argv[0] === 'pr' ? 'https://github.com/o/a/pull/9\n' : 'sha\n', stderr: '' })
  }

  const base = createTestContext({ repositories: [readyEntry()], platform: { git, githubHttp, ghWrite, paths: { userData: dir, temp: dir, logs: dir } } })
  const ctx = { ...base, operatorLogin: () => Promise.resolve({ ok: true as const, login: 'op' }) }
  const run = { entry: readyEntry(), cwd: '/work' }
  return { ctx, run, argvs }
}

type Scenario = ReturnType<typeof scenario>

const input = (overrides: Partial<ProposeInput['documents'][number]> = {}): ProposeInput => ({
  documents: [{ kind: 'engineering', path: ENGINEERING, content: '# Rules\n- Do it {observed}\n', ...overrides }],
  report: 'Report',
})

const wrote = async (s: Scenario, path: string): Promise<boolean> => (await s.ctx.fs.readText(`/work/${path}`)).ok

describe('writeDocuments', () => {
  it.each<[string, ProposeInput, string]>([
    ['a path that is not the configured target', input({ path: 'docs/OTHER.md' }), "isn't an analyze document target"],
    ['a duplicate kind', { documents: [...input().documents, ...input().documents], report: 'r' }, 'once'],
  ])('refuses %s without writing', async (_name, proposed, mention) => {
    const s = scenario()
    expect(await writeDocuments(s.ctx, s.run, proposed)).toContain(mention)
    expect(await wrote(s, ENGINEERING)).toBe(false)
    expect(s.argvs).toEqual([])
  })

  it('refuses an unsafe configured target', async () => {
    const s = scenario()
    const run = { entry: readyEntry({}, { docs: { engineering: '.claude/rules.md', design: null } }), cwd: '/work' }
    expect(await writeDocuments(s.ctx, run, input({ path: '.claude/rules.md' }))).toContain('safe document path')
    expect(await wrote(s, '.claude/rules.md')).toBe(false)
  })

  it('refuses when a document changed on integration since the run started', async () => {
    const s = scenario({ integration: { [ENGINEERING]: 'new' }, head: { [ENGINEERING]: 'old' } })
    expect(await writeDocuments(s.ctx, s.run, input())).toContain('changed on `dev`')
    expect(s.argvs).toEqual([])
  })

  it('writes nothing and opens no PR when the documents are unchanged', async () => {
    const s = scenario({ integration: { [ENGINEERING]: '# Rules\n- Do it\n', '.claude/port.config.json': '{\n  "repo": "o/a",\n  "docs": {\n    "engineering": "docs/ENGINEERING.md"\n  }\n}\n' }, head: { [ENGINEERING]: '# Rules\n- Do it\n' } })
    expect(await writeDocuments(s.ctx, s.run, input())).toContain('nothing written')
    expect(await wrote(s, ENGINEERING)).toBe(false)
    expect(s.argvs).toEqual([])
  })

  it('refuses before writing the worktree when a pull request is already open', async () => {
    const s = scenario({ openPr: true })
    expect(await writeDocuments(s.ctx, s.run, input())).toContain('PR #5 is already open')
    expect(await wrote(s, ENGINEERING)).toBe(false)
    expect(s.argvs).toEqual([])
  })

  it('writes the documents without tier markers and opens the pull request', async () => {
    const s = scenario()
    expect(await writeDocuments(s.ctx, s.run, input())).toBe('Opened PR #9: https://github.com/o/a/pull/9')
    const written = await s.ctx.fs.readText(`/work/${ENGINEERING}`)
    expect(written.ok && written.value).toBe('# Rules\n- Do it\n')
    expect(s.argvs.some((argv) => argv[0] === 'pr' && argv.includes('port/analyze-2026-01-01') && argv.includes('dev'))).toBe(true)
  })

  it('reports a failed commit as text', async () => {
    const s = scenario({ failCommit: true })
    expect(await writeDocuments(s.ctx, s.run, input())).toContain("Couldn't open the PR: commit failed")
  })
})
