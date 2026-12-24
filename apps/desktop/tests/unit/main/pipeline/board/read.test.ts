import { mkdir, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { pathOps } from '@/main/platform/paths'
import type { CommandResult, GitHubTransport } from '@/types/platform'
import type { SessionReader } from '@/types/sessions'
import type { RepositoryEntry } from '@/utils/repos'
import { resolveDisplayVocabulary } from '@/utils/labels/display'
import { readPipelineState } from '@/main/pipeline/board/read'
import { claudeHomeDir, hostFs } from '@/main/platform'
import { defaultSdk } from '@/main/platform/sdk'
import { makeTempDir } from '../../../../fixtures/fs'
import { boardCtx, graphqlBodyOf, httpFail, httpOk } from '../../../../fixtures/github-http'
import { EMPTY_PIPELINE_BODY } from '../../../../fixtures/pipeline-reply'
import { trackerOver } from '../../../../support/fake-tracker'

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

async function makeSession(claudeHome: string, projectName: string, sessionId: string): Promise<void> {
  const projectDir = join(claudeHome, 'projects', projectName)
  await mkdir(projectDir, { recursive: true })
  await writeFile(join(projectDir, `${sessionId}.jsonl`), '')
}

function rawSession(overrides: { readonly sessionId: string; readonly cwd: string | null }) {
  return { summary: null, lastModified: new Date().toISOString(), customTitle: null, firstPrompt: null, gitBranch: null, ...overrides }
}

function readyEntry(id: string, path: string, repo: string): Extract<RepositoryEntry, { status: 'ready' }> {
  return {
    id: id as RepositoryEntry['id'],
    path,
    displayName: repo,
    status: 'ready',
    config: {
      repo,
      owner: repo.split('/')[0] ?? '',
      name: repo.split('/')[1] ?? '',
      branches: { integration: 'dev', production: 'main' },
      budgetGate: false,
      concurrency: { sharedFiles: [], overlapThreshold: 2, stacking: true },
      sessionRequiredPaths: ['CLAUDE.md', '.claude/**'],
      checkDispositions: {},
      overrides: [],
      models: { plan: 'opus', impl: 'sonnet', review: 'sonnet', revise: 'sonnet' },
      modules: { approvalGate: true, release: true, scope: true },
      reviewCycleCap: 5,
      ticketPrefix: '#',
      displayVocabulary: resolveDisplayVocabulary({}),
    },
    diagnostics: [],
  }
}

/** `mapPipelineItems` reads an unrecognised alias as `undefined` and skips it, so this is a valid "no items" response regardless of the vocabulary. */

function fakeGit(): (args: readonly string[], cwd: string) => Promise<CommandResult> {
  return (args, cwd) => {
    const [cmd, sub] = args
    if (cmd === 'worktree' && sub === 'list') {
      return Promise.resolve({ ok: true, stdout: `worktree ${cwd}\nHEAD 0000000000000000000000000000000000000000\nbranch refs/heads/main\n`, stderr: '' })
    }
    if (cmd === 'config' && sub === '--get-regexp') {
      return Promise.resolve({ ok: false, kind: 'nonzero', code: 1, stdout: '', stderr: '' })
    }
    if (cmd === 'log') {
      return Promise.resolve({ ok: true, stdout: '', stderr: '' })
    }
    if (cmd === 'rev-parse' && sub === '--git-common-dir') {
      return Promise.resolve({ ok: true, stdout: '.git\n', stderr: '' })
    }
    return Promise.resolve({ ok: true, stdout: '', stderr: '' })
  }
}

interface ReadOptions {
  readonly claudeHome?: string
  readonly sessionReader?: SessionReader
}

function read(repositories: readonly RepositoryEntry[], transport: GitHubTransport, options: ReadOptions = {}) {
  const ctx = { ...boardCtx(transport), git: fakeGit(), fs: hostFs, sdk: defaultSdk, claudeHome: options.claudeHome ?? claudeHomeDir() }
  return readPipelineState(ctx, { repositories, sessionReader: options.sessionReader ?? (() => Promise.resolve({ ok: true, sessions: [] })) })
}

describe('readPipelineState', () => {
  it('two repositories reconcile from one session scan, each session attributed to the right one', async () => {
    const claudeHome = await makeTempDir('port-state-read-')
    const repoARoot = await makeTempDir('port-state-repo-a-')
    const repoBRoot = await makeTempDir('port-state-repo-b-')
    const SESSION_A = '11111111-0000-0000-0000-000000000001'
    const SESSION_B = '11111111-0000-0000-0000-000000000002'
    await makeSession(claudeHome, 'project-a', SESSION_A)
    await makeSession(claudeHome, 'project-b', SESSION_B)

    let readerCalls = 0
    const result = await read([readyEntry('repo-a', repoARoot, 'o/a'), readyEntry('repo-b', repoBRoot, 'o/b')], () => Promise.resolve(httpOk(EMPTY_PIPELINE_BODY)), {
      claudeHome,
      sessionReader: () => {
        readerCalls += 1
        return Promise.resolve({
          ok: true,
          sessions: [rawSession({ sessionId: SESSION_A, cwd: repoARoot }), rawSession({ sessionId: SESSION_B, cwd: repoBRoot })],
        })
      },
    })

    expect(result.repositories).toHaveLength(2)
    expect(result.sessions.ok).toBe(true)
    if (!result.sessions.ok) throw new Error('unreachable')
    const sessionA = result.sessions.sessions.find((s) => s.sessionId === SESSION_A)
    const sessionB = result.sessions.sessions.find((s) => s.sessionId === SESSION_B)
    expect(sessionA?.repoId).toBe('repo-a')
    expect(sessionB?.repoId).toBe('repo-b')
    // Exactly one machine-wide scan, regardless of repository count.
    expect(readerCalls).toBe(1)
  })

  it('a non-ready entry survives as a state carrying its RepoProblem, never dropped', async () => {
    const notReady: RepositoryEntry = {
      id: 'repo-bad' as RepositoryEntry['id'],
      path: '/does/not/matter',
      displayName: 'o/bad',
      problem: { kind: 'not-a-git-repository' },
      diagnostics: [],
    }
    const result = await read([notReady], () => Promise.resolve(httpOk(EMPTY_PIPELINE_BODY)))
    expect(result.repositories).toHaveLength(1)
    const state = result.repositories[0]
    expect(state?.ok).toBe(false)
    if (!state || state.ok || state.reason !== 'not-ready') throw new Error('unreachable')
    expect(state.problem).toEqual({ kind: 'not-a-git-repository' })
  })

  it('a GitHub failure on one repository leaves the other intact', async () => {
    const repoARoot = await makeTempDir('port-state-repo-a-')
    const repoBRoot = await makeTempDir('port-state-repo-b-')
    const result = await read([readyEntry('repo-a', repoARoot, 'owner-a/repo'), readyEntry('repo-b', repoBRoot, 'owner-b/repo')], (request) => {
      const isRepoA = graphqlBodyOf(request).variables.owner === 'owner-a'
      if (isRepoA) return Promise.resolve(httpFail('unauthenticated', 401))
      return Promise.resolve(httpOk(EMPTY_PIPELINE_BODY))
    })
    const stateA = result.repositories.find((r) => r.repoId === 'repo-a')
    const stateB = result.repositories.find((r) => r.repoId === 'repo-b')
    expect(stateA?.ok).toBe(false)
    expect(stateB?.ok).toBe(true)
  })

  it('the by-number read is not called when the orphan set is empty', async () => {
    const repoRoot = await makeTempDir('port-state-repo-')
    let sawItemsByNumberCall = false
    await read([readyEntry('repo-a', repoRoot, 'o/a')], (request) => {
      const document = graphqlBodyOf(request).query
      if (document.includes('issueOrPullRequest')) sawItemsByNumberCall = true
      return Promise.resolve(httpOk(EMPTY_PIPELINE_BODY))
    })
    expect(sawItemsByNumberCall).toBe(false)
  })
})

// This machine's real state is the fixture, so CI (which has neither) skips it.
const REAL_CLAUDE_HOME = join(homedir(), '.claude')
const hasRealProjects = await pathExists(join(REAL_CLAUDE_HOME, 'projects'))

describe.skipIf(!hasRealProjects)('readPipelineState — live', () => {
  it(
    'every item carries a non-null status, every stalled item carries a statusEvidence, and freshness.github.at is populated',
    async (ctx) => {
      const { gh, ghJson } = await import('@/main/platform/gh')
      const repoInfo = await ghJson<{ nameWithOwner: string }>(['repo', 'view', '--json', 'nameWithOwner'])
      if (!repoInfo.ok) {
        ctx.skip()
        return
      }
      const tokenResult = await gh(['auth', 'token'])
      if (!tokenResult.ok) {
        ctx.skip()
        return
      }
      const userToken = tokenResult.stdout.trim()

      const entry = readyEntry(pathOps.pathKey(process.cwd()), process.cwd(), repoInfo.data.nameWithOwner)
      const { createGitHubClient, API_BASE, TIMEOUT_MS, MAX_BYTES } = await import('@/main/platform/github-http')
      const { defaultGitRunner } = await import('@/main/platform/git')
      const client = createGitHubClient({ fetch, token: (_repo, _refresh) => Promise.resolve({ ok: true, token: userToken }), apiBase: API_BASE, timeoutMs: TIMEOUT_MS, maxBytes: MAX_BYTES })
      const githubHttp = client.request
      const live = { githubHttp, tracker: trackerOver(githubHttp), clock: { now: () => new Date() }, git: defaultGitRunner(), fs: hostFs, sdk: defaultSdk, claudeHome: claudeHomeDir(), operatorLogin: () => Promise.resolve({ ok: false, kind: 'no-data', message: 'not signed in to GitHub' } as const) }
      const result = await readPipelineState(live, { repositories: [entry] })

      const state = result.repositories[0]
      expect(state?.ok).toBe(true)
      if (!state || !state.ok) throw new Error('unreachable')
      for (const item of state.items) {
        expect(item.status).not.toBeNull()
        if (item.status === 'stalled') expect(item.statusEvidence).not.toBeNull()
      }
      expect('at' in state.freshness.github).toBe(true)
      console.log(`readPipelineState live case: items=${String(state.items.length)}`)
    },
    30_000,
  )
})
