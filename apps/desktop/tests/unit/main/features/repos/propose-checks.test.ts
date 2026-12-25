import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Platform } from '@/main/platform'
import type { ProposeChecksResult } from '@/types/checks-proposal'
import type { GitHubHttpResult } from '@/types/platform'
import type { CheckEntry, RepoId } from '@/utils/repos'
import { callAction, createTestContext } from '../../../../support/context'
import { createFakeFs } from '../../../../support/fake-platform'
import { readyEntry } from '../../../../support/repo-config'
import { APP_SEMVER } from '../../../../support/versions'

const ID = 'repo-a' as RepoId
const LINT: CheckEntry = { run: 'pnpm lint', fix: null }
const LINT_FIXED: CheckEntry = { run: 'pnpm lint', fix: 'pnpm lint --fix' }

const reply = (body: unknown): GitHubHttpResult => ({ ok: true, status: 200, headers: {}, body: typeof body === 'string' ? body : JSON.stringify(body) })

function scenario(options: { readonly openPr?: boolean; readonly checks?: readonly CheckEntry[] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'propose-checks-'))
  const config = JSON.stringify({ repo: 'o/a', commands: { bootstrap: [], checks: options.checks ?? [LINT] } })
  const argvs: string[][] = []
  const trees: { path: string }[][] = []

  const githubHttp: Platform['githubHttp'] = (request) => {
    if (request.path.includes('/commits/')) return Promise.resolve(reply({ sha: 'oid', commit: { tree: { sha: 'tree' } } }))
    if (request.path.includes('/contents/')) return Promise.resolve(reply(config))
    if (request.path.includes('/pulls?')) return Promise.resolve(reply(options.openPr === true ? [{ number: 5, html_url: 'https://github.com/o/a/pull/5' }] : []))
    return Promise.reject(new Error(`unscripted github ${request.path}`))
  }
  const ghWrite: Platform['ghWrite'] = (_repo, argv) => {
    argvs.push([...argv])
    if (argv[0] === 'api') {
      if (argv[3]?.endsWith('git/trees')) trees.push((JSON.parse(readFileSync(argv[argv.indexOf('--input') + 1] ?? '', 'utf8')) as { tree: { path: string }[] }).tree)
      return Promise.resolve({ ok: true as const, stdout: 'sha\n', stderr: '' })
    }
    return Promise.resolve({ ok: true as const, stdout: 'https://github.com/o/a/pull/7\n', stderr: '' })
  }
  const git: Platform['git'] = () => Promise.resolve({ ok: true as const, stdout: '', stderr: '' })
  const platform = { git, fs: createFakeFs(), githubHttp, ghWrite, paths: { userData: dir, temp: dir, logs: dir }, info: () => ({ app: APP_SEMVER, electron: '0', node: '0', chromium: '0', commit: null, releaseBuild: true }) }
  const base = createTestContext({ repositories: [readyEntry()], platform })
  const ctx = { ...base, operatorLogin: () => Promise.resolve({ ok: true as const, login: 'op' }) }
  const propose = (from: readonly CheckEntry[], to: readonly CheckEntry[]): Promise<ProposeChecksResult> => callAction(ctx, 'repos.proposeChecks', { repoId: ID, from: [...from], to: [...to] })
  const audit = (): { action: string; checks: string[]; number: number | null; result: string }[] => {
    try {
      return readFileSync(join(dir, 'writes.jsonl'), 'utf8')
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => JSON.parse(line) as { action: string; checks: string[]; number: number | null; result: string })
    } catch {
      return []
    }
  }
  return { propose, argvs, trees, audit }
}

describe('repos.proposeChecks', () => {
  it('links the open pull request on config/checks and writes nothing', async () => {
    const s = scenario({ openPr: true })
    expect(await s.propose([LINT], [LINT_FIXED])).toEqual({ ok: true, kind: 'already-proposed', number: 5, url: 'https://github.com/o/a/pull/5' })
    expect(s.argvs).toEqual([])
  })

  it('refuses as stale when integration changed since the edit began, with no write and no audit entry', async () => {
    const s = scenario({ checks: [{ run: 'pnpm test', fix: null }] })
    expect(await s.propose([LINT], [LINT_FIXED])).toEqual({ ok: false, kind: 'stale', integration: 'dev' })
    expect(s.argvs).toEqual([])
    expect(s.audit()).toEqual([])
  })

  it('opens one pull request touching only the config file, with one audit entry', async () => {
    const s = scenario()
    expect(await s.propose([LINT], [LINT_FIXED])).toEqual({ ok: true, kind: 'proposed', number: 7, url: 'https://github.com/o/a/pull/7' })
    expect(s.trees).toHaveLength(1)
    expect(s.trees[0]?.map((entry) => entry.path)).toEqual(['.claude/port.config.json'])
    expect(s.argvs.find((argv) => argv[0] === 'pr')).toEqual(expect.arrayContaining(['--base', 'dev', '--head', 'config/checks']))
    expect(s.audit()).toMatchObject([{ action: 'checks-propose', checks: ['pnpm lint'], number: 7, result: 'applied' }])
  })
})
