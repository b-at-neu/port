import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { commitToAnalyzePr, type BranchStep } from '@/main/features/analyze/branch'
import { pluginTools } from '@/main/features/analyze/plugins'
import type { Platform } from '@/main/platform'
import type { PluginPick } from '@/types/analyze'
import type { GitHubHttpResult } from '@/types/platform'
import { readExtras } from '@/utils/analyze/extras'
import { prBody } from '@/utils/analyze/pr'
import { createTestContext } from '../../../../support/context'
import { readyEntry } from '../../../../support/repo-config'

const reply = (body: unknown): GitHubHttpResult => ({ ok: true, status: 200, headers: {}, body: typeof body === 'string' ? body : JSON.stringify(body) })
const notFound: GitHubHttpResult = { ok: false, kind: 'http-not-found', status: 404, body: '', message: 'Not Found' }

const SETTINGS = '.claude/settings.json'
const PR_BODY = prBody('Report')
const PICK: PluginPick = { id: 'ts-lsp@official', why: 'types', surface: 'lsp', tier: 'marketplace', declareHere: true, alwaysOnTokens: 10, source: null, provenance: null }

function scenario(world: { readonly openPr?: boolean; readonly failRef?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'analyze-branch-'))
  const writes: { readonly argv: string[]; readonly input: unknown }[] = []
  const git: Platform['git'] = (args) => (args[0] === 'branch' ? Promise.resolve({ ok: true as const, stdout: 'port/analyze-1\n', stderr: '' }) : Promise.reject(new Error(`unscripted git ${args.join(' ')}`)))
  const githubHttp: Platform['githubHttp'] = (request) => {
    if (request.path.includes('/commits/')) return Promise.resolve(reply({ sha: 'oid', commit: { tree: { sha: 'tree' } } }))
    if (request.path.includes('/contents/')) return Promise.resolve(notFound)
    if (request.path.includes('/pulls?')) return Promise.resolve(reply(world.openPr === true ? [{ number: 5, html_url: 'https://github.com/o/a/pull/5' }] : []))
    if (request.path.endsWith('/pulls/5')) return Promise.resolve(reply({ body: PR_BODY }))
    return Promise.reject(new Error(`unscripted github ${request.path}`))
  }
  const ghWrite: Platform['ghWrite'] = (_repo, argv) => {
    const flag = argv.findIndex((part) => part === '--input' || part === '--body-file')
    const inputPath = flag === -1 ? undefined : argv[flag + 1]
    const input = inputPath === undefined ? null : readFileSync(inputPath, 'utf8')
    writes.push({ argv: [...argv], input })
    if (world.failRef === true && argv.some((part) => part.includes('git/refs'))) return Promise.resolve({ ok: false as const, kind: 'unknown' as const, stdout: '', stderr: 'not fast-forward' })
    return Promise.resolve({ ok: true as const, stdout: argv[0] === 'pr' ? 'https://github.com/o/a/pull/9\n' : 'sha\n', stderr: '' })
  }
  const base = createTestContext({ repositories: [readyEntry()], platform: { git, githubHttp, ghWrite, paths: { userData: dir, temp: dir, logs: dir } } })
  const ctx = { ...base, operatorLogin: () => Promise.resolve({ ok: true as const, login: 'op' }) }
  return { ctx, run: { entry: readyEntry(), cwd: '/work' }, writes }
}

const step = (overrides: Partial<BranchStep> = {}): BranchStep => ({
  step: 'plugin',
  paths: [SETTINGS],
  decide: () => ({ ok: true, plan: { files: [{ path: SETTINGS, content: '{}\n' }], extras: [{ kind: 'plugin', id: PICK.id, why: 'types', surface: 'lsp', tier: 'marketplace', alwaysOnTokens: 10 }], message: '#0 declare', title: 'Add analyze plugins' } }),
  ...overrides,
})

describe('commitToAnalyzePr', () => {
  it('appends a commit to the open pull request with a non-force ref update and rewrites its body', async () => {
    const s = scenario({ openPr: true })
    expect(await commitToAnalyzePr(s.ctx, s.run, step())).toContain('Committed to PR #5')
    const ref = s.writes.find((write) => write.argv.some((part) => part.includes('git/refs/heads/')))
    expect(ref?.argv).toContain('PATCH')
    expect(JSON.parse(String(ref?.input))).toMatchObject({ force: false })
    const edit = s.writes.at(-1)
    expect(edit?.argv.some((part) => part.endsWith('pulls/5'))).toBe(true)
    const edited = JSON.parse(String(edit?.input)) as { readonly body: string }
    expect(readExtras(edited.body)).toHaveLength(1)
  })

  it('opens a pull request when none is open', async () => {
    const s = scenario()
    expect(await commitToAnalyzePr(s.ctx, s.run, step())).toContain('Opened PR #9')
  })

  it.each<[string, BranchStep]>([
    ['a decision that refuses', step({ decide: () => ({ ok: false, text: 'nothing to do' }) })],
    ['a path outside the step', step({ decide: () => ({ ok: true, plan: { files: [{ path: 'src/a.ts', content: 'x' }], extras: [], message: 'm', title: 't' } }) })],
  ])('writes nothing for %s', async (_name, request) => {
    const s = scenario({ openPr: true })
    await commitToAnalyzePr(s.ctx, s.run, request)
    expect(s.writes).toEqual([])
  })

  it('reports a failed ref update and leaves the body alone', async () => {
    const s = scenario({ openPr: true, failRef: true })
    expect(await commitToAnalyzePr(s.ctx, s.run, step())).toContain("Couldn't commit")
    expect(s.writes.some((write) => write.argv.some((part) => part.endsWith('pulls/5')))).toBe(false)
  })
})

describe('install_plugin', () => {
  it('refuses a call that is not a plugin pick', async () => {
    const s = scenario({ openPr: true })
    const install = pluginTools(s.ctx, s.run).find((tool) => tool.name === 'install_plugin')
    const result = await install?.handler({ id: 'nope' })
    expect(result?.isError).toBe(true)
    expect(s.writes).toEqual([])
  })
})
