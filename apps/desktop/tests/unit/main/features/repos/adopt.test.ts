import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createRoutedTracker } from '@/main/app/tracker'
import { createGithubTracker } from '@/main/github/tracker'
import { createViewerReader } from '@/main/github/viewer'
import { createLinearTracker } from '@/main/linear/tracker'
import type { Platform } from '@/main/platform'
import type { AdoptResult } from '@/types/adoption'
import type { LinearHttpResult, LinearSetupGate, LinearSetupResult } from '@/types/linear'
import type { GitHubHttpResult } from '@/types/platform'
import type { AdoptForm } from '@/utils/adoption'
import { resolveDisplayVocabulary } from '@/utils/labels/display'
import type { RepoId, RepositoryEntry } from '@/utils/repos'
import { callAction, createTestContext } from '../../../../support/context'
import { readyEntry } from '../../../../support/repo-config'
import { recordingTelemetry } from '../../../../support/telemetry'
import { recordLaunch } from '@/main/features/telemetry/launch'
import { probeTools } from '@/main/features/telemetry/tools'

const ID = 'repo-a' as RepoId
const NAMES = resolveDisplayVocabulary({}).labels.map((label) => label.name)

const form: AdoptForm = {
  repo: 'o/n',
  tracker: 'github',
  ticketPrefix: null,
  integration: 'dev',
  production: 'main',
  packageManager: 'pnpm',
  bootstrap: ['pnpm install'],
  checks: [{ run: 'pnpm test', fix: null }],
  modules: { approvalGate: true, release: true, scope: true },
}

const unmanaged: RepositoryEntry = { id: ID, path: '/repo', displayName: 'repo', problem: { kind: 'not-port-managed', carriedBy: [], ref: 'origin/dev' }, diagnostics: [] }

const reply = (body: unknown): GitHubHttpResult => ({ ok: true, status: 200, headers: {}, body: typeof body === 'string' ? body : JSON.stringify(body) })
const notFound: GitHubHttpResult = { ok: false, kind: 'http-not-found', status: 404, body: '', message: 'Not Found' }

interface World {
  readonly files?: Record<string, string>
  readonly presentLabels?: number
  readonly openPr?: boolean
  readonly origin?: string
  readonly failLabel?: number
  readonly failPr?: number
}

function scenario(world: World = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'adopt-'))
  const argvs: string[][] = []
  const treePaths: string[] = []
  const commitMessages: string[] = []
  const prBodies: string[] = []
  let labelCalls = 0
  let prFailures = world.failPr ?? 0

  const done = { ok: true as const, stdout: '', stderr: '' }
  const git: Platform['git'] = (args) => {
    if (args[0] === 'remote') return Promise.resolve({ ok: true as const, stdout: `${world.origin ?? 'https://github.com/o/n.git'}\n`, stderr: '' })
    if (args[0] === 'rev-parse' && args.includes('--git-common-dir')) return Promise.resolve({ ok: true as const, stdout: '.git\n', stderr: '' })
    return ['fetch', 'worktree'].includes(args[0] ?? '') ? Promise.resolve(done) : Promise.reject(new Error(`unscripted git ${args.join(' ')}`))
  }
  const shell: Platform['shell'] = () => Promise.resolve(done)

  const githubHttp: Platform['githubHttp'] = (request) => {
    if (request.path === 'graphql') {
      const labels = Object.fromEntries(NAMES.map((name, index) => [`l${index}`, index < (world.presentLabels ?? 3) ? { name } : null]))
      return Promise.resolve(reply({ data: { repository: { ...labels, merged: { nodes: [] } } } }))
    }
    if (request.path.includes('/commits/')) return Promise.resolve(reply({ sha: 'oid', commit: { tree: { sha: 'tree' } } }))
    if (request.path.includes('/contents/')) {
      const path = decodeURIComponent(request.path.slice(request.path.indexOf('/contents/') + '/contents/'.length).split('?')[0] ?? '')
      const text = world.files?.[path]
      return Promise.resolve(text === undefined ? notFound : reply(text))
    }
    if (request.path.includes('/pulls?')) return Promise.resolve(reply(world.openPr === true ? [{ number: 5, html_url: 'https://github.com/o/n/pull/5' }] : []))
    return Promise.reject(new Error(`unscripted github ${request.path}`))
  }

  const ghWrite: Platform['ghWrite'] = (_repo, argv) => {
    argvs.push([...argv])
    if (argv[0] === 'label') {
      labelCalls += 1
      if (labelCalls === world.failLabel) return Promise.resolve({ ok: false as const, kind: 'unknown' as const, stdout: '', stderr: 'boom' })
      return Promise.resolve({ ok: true as const, stdout: '', stderr: '' })
    }
    if (argv[0] === 'api' && argv[1] === 'user') return Promise.resolve({ ok: true as const, stdout: 'octocat\n', stderr: '' })
    if (argv[0] === 'api') {
      if (argv[3]?.endsWith('git/trees')) {
        const body = JSON.parse(readFileSync(argv[argv.indexOf('--input') + 1] ?? '', 'utf8')) as { tree: { path: string }[] }
        treePaths.push(...body.tree.map((entry) => entry.path))
      }
      if (argv[3]?.endsWith('git/commits')) commitMessages.push((JSON.parse(readFileSync(argv[argv.indexOf('--input') + 1] ?? '', 'utf8')) as { message: string }).message)
      return Promise.resolve({ ok: true as const, stdout: 'sha\n', stderr: '' })
    }
    if (argv[0] === 'pr') prBodies.push(readFileSync(argv[argv.indexOf('--body-file') + 1] ?? '', 'utf8'))
    if (argv[0] === 'issue') return Promise.resolve({ ok: true as const, stdout: 'https://github.com/o/n/issues/12\n', stderr: '' })
    if (argv[0] === 'pr' && prFailures > 0) {
      prFailures -= 1
      return Promise.resolve({ ok: false as const, kind: 'unknown' as const, stdout: '', stderr: 'boom' })
    }
    return Promise.resolve({ ok: true as const, stdout: 'https://github.com/o/n/pull/7\n', stderr: '' })
  }

  const platform = { git, shell, githubHttp, ghWrite, paths: { userData: dir, temp: dir, logs: dir }, info: () => ({ app: '1.6.4', electron: '0', node: '0', chromium: '0', commit: null, releaseBuild: true }) }
  return { platform, argvs, treePaths, commitMessages, prBodies, dir }
}

type Scenario = ReturnType<typeof scenario>

const labelCreates = (s: Scenario): string[][] => s.argvs.filter((argv) => argv[0] === 'label')

const wrote = (s: Scenario): boolean => s.argvs.length > 0

function adopt(s: Scenario, options: { form?: AdoptForm; entry?: RepositoryEntry; linearSetup?: LinearSetupGate; linearHttp?: Platform['linearHttp'] } = {}): Promise<AdoptResult> {
  const platform = { ...s.platform, env: { LINEAR_API_KEY: 'key' }, ...(options.linearHttp === undefined ? {} : { linearHttp: options.linearHttp }) }
  const base = createTestContext({ repositories: [options.entry ?? unmanaged], platform, ...(options.linearSetup === undefined ? {} : { linearSetup: options.linearSetup }) })
  const tracker = createRoutedTracker(base, {
    github: createGithubTracker(base),
    linear: createLinearTracker({ ...base, githubViewer: createViewerReader(base.identity) }),
    repos: base.repos,
    records: () => 'untracked',
  })
  const ctx = { ...base, tracker, operatorLogin: () => Promise.resolve({ ok: true as const, login: 'op' }) }
  return callAction(ctx, 'repos.adopt', { repoId: ID, form: options.form ?? form })
}

const setupAt = (kind: 'passed' | 'unavailable' | 'failed', extra: object = {}): LinearSetupResult => ({ kind, team: 'GAD', checkedAt: '2026-01-01T00:00:00.000Z', warnings: [], ...extra }) as LinearSetupResult

function gateOf(results: LinearSetupResult[]): LinearSetupGate {
  return { verdict: () => Promise.resolve(null), run: () => Promise.resolve(results.shift() ?? setupAt('passed')), invalidate: () => undefined, failed: () => undefined }
}

describe('adoptRepository', () => {
  it.each([
    ['the gate on', true, 5],
    ['the gate off', false, 4],
  ])('creates the missing labels and opens one pull request with %s', async (_name, approvalGate, count) => {
    const s = scenario()
    const result = await adopt(s, { form: { ...form, modules: { ...form.modules, approvalGate } } })
    expect(result).toMatchObject({ kind: 'proposed', number: 7, created: { githubLabels: NAMES.slice(3) } })
    expect(labelCreates(s)).toHaveLength(4)
    expect(s.treePaths).toHaveLength(count)
    expect(s.argvs.some((argv) => argv[0] === 'pr' && argv.includes('port/adopt') && argv.includes('dev'))).toBe(true)
    const assignedTo = (verb: string) => s.argvs.filter((argv) => argv[0] === verb && argv[1] === 'create').map((argv) => argv.slice(-2))
    expect(assignedTo('issue')).toEqual([['--assignee', 'op']])
    expect(assignedTo('pr')).toEqual([['--assignee', 'op']])
  })

  it('writes nothing new when every label exists and a pull request is open', async () => {
    const s = scenario({ presentLabels: NAMES.length, openPr: true })
    expect(await adopt(s)).toMatchObject({ kind: 'already-proposed', number: 5, created: { githubLabels: [] } })
    expect(wrote(s)).toBe(false)
  })

  it.each<[string, World, Partial<AdoptForm>, string]>([
    ['a mixed-ending .gitignore', { files: { '.gitignore': 'a\r\nb\n' } }, {}, '.gitignore'],
    ['a config already on the branch', { files: { '.claude/port.config.json': '{}' } }, {}, 'already on'],
    ['an origin that is a different repository', { origin: 'https://github.com/x/y.git' }, {}, 'origin'],
    ['a branch name that is not safe', {}, { integration: 'a b' }, 'branch name'],
  ])('refuses %s without writing', async (_name, world, overrides, mention) => {
    const s = scenario(world)
    const result = await adopt(s, { form: { ...form, ...overrides } })
    expect(result).toMatchObject({ kind: 'refused' })
    expect(result.kind === 'refused' && result.reason).toContain(mention)
    expect(wrote(s)).toBe(false)
  })

  it('records the funnel in order: first launch, preflights, then the adoption', async () => {
    const s = scenario()
    const telemetry = recordingTelemetry()
    const baseCtx = createTestContext({
      repositories: [unmanaged],
      telemetry,
      platform: { ...s.platform, env: { LINEAR_API_KEY: 'key' }, run: () => Promise.resolve({ ok: true as const, stdout: '', stderr: '' }) },
    })
    const ctx = { ...baseCtx, operatorLogin: () => Promise.resolve({ ok: true as const, login: 'op' }) }
    await recordLaunch(ctx, probeTools(ctx, true))
    await callAction(ctx, 'gh.status')
    expect(await callAction(ctx, 'repos.adopt', { repoId: ID, form })).toMatchObject({ kind: 'proposed' })

    expect(telemetry.sent.filter((sent) => sent.event !== 'feature_used').map((sent) => [sent.event, sent.props['check'] ?? sent.props['tracker'] ?? null])).toEqual([
      ['first_launch', null],
      ['app_launched', null],
      ['preflight_finished', 'git'],
      ['preflight_finished', 'gh'],
      ['repository_adopted', 'github'],
    ])
  })

  it('refuses a repository port already manages', async () => {
    const s = scenario()
    expect(await adopt(s, { entry: readyEntry() })).toMatchObject({ kind: 'refused' })
    expect(wrote(s)).toBe(false)
  })

  it('stops at the labels step when a create fails, keeping what was created', async () => {
    const s = scenario({ failLabel: 2 })
    const result = await adopt(s)
    expect(result).toMatchObject({ kind: 'failed', step: 'labels', created: { githubLabels: [NAMES[3]] } })
    expect(s.treePaths).toEqual([])
  })

  it('creates the Linear states and labels, then opens the pull request', async () => {
    const s = scenario()
    const problems = ['Revising', 'Approved'].map((name) => ({ kind: 'state-missing', name, team: 'GAD', message: name }))
    const requests: unknown[] = []
    const rateLimit = { remaining: null, resetAt: null }
    const data = (value: unknown): LinearHttpResult => ({ ok: true, data: value, rateLimit })
    const replies = [
      data({ teams: { nodes: [{ id: 't1', key: 'GAD', name: 'Gadgets' }] } }),
      data({ workflowStateCreate: { success: true } }),
      data({ workflowStateCreate: { success: true } }),
      data({ viewer: { id: 'u1' }, teams: { nodes: [{ id: 't1' }] } }),
      data({ issueCreate: { success: true, issue: { number: 4, identifier: 'GAD-4', url: 'https://linear.app/x/issue/GAD-4' } } }),
    ]
    const result = await adopt(s, {
      form: { ...form, tracker: 'linear', ticketPrefix: 'GAD' },
      linearSetup: gateOf([setupAt('failed', { problems }), setupAt('passed')]),
      linearHttp: (request) => {
        requests.push(request)
        return Promise.resolve(replies.shift() ?? data({}))
      },
    })
    expect(JSON.stringify(requests.at(-1))).toContain('"assigneeId":"u1"')
    expect(result).toMatchObject({ kind: 'proposed', created: { linear: ['Revising', 'Approved'] }, linear: { kind: 'passed' } })
    expect(s.commitMessages).toEqual(['GAD-4 adopt port'])
    expect(s.prBodies[0]).toContain('Closes GAD-4')
  })

  it('commits as the ticket and closes it from the pull request', async () => {
    const s = scenario()
    expect(await adopt(s)).toMatchObject({ kind: 'proposed', number: 7 })
    expect(s.commitMessages).toEqual(['#12 adopt port'])
    expect(s.prBodies[0]).toContain('Closes #12')
  })

  it('files exactly one ticket across a failed pull request and its re-run', async () => {
    const s = scenario({ failPr: 1 })
    expect(await adopt(s)).toMatchObject({ kind: 'failed', step: 'pr' })
    expect(await adopt(s)).toMatchObject({ kind: 'proposed', number: 7 })
    expect(s.argvs.filter((argv) => argv[0] === 'issue')).toHaveLength(1)
    expect(s.commitMessages).toEqual(['#12 adopt port', '#12 adopt port'])
  })

  it('stops before the pull request when Linear cannot be checked', async () => {
    const s = scenario()
    const result = await adopt(s, { form: { ...form, tracker: 'linear', ticketPrefix: 'GAD' }, linearSetup: gateOf([setupAt('unavailable', { message: 'offline' })]) })
    expect(result).toMatchObject({ kind: 'failed', step: 'linear' })
    expect(s.treePaths).toEqual([])
  })
})
