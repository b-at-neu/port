import { describe, expect, it, vi } from 'vitest'
import { startFlow, type FlowStartInput } from '@/main/features/flow/start'
import type { FlowDefinition } from '@/main/features/flow/definitions'
import type { Platform } from '@/main/platform'
import type { HostedSessionSnapshot, HostedStore } from '@/types/hosting'
import type { RepoId, RepositoryEntry } from '@/utils/repos'
import { createTestContext } from '../../../../support/context'
import { sessionSnapshot } from '../../../../support/session-snapshot'

const REPO = 'repo-a' as RepoId
const READY = { id: REPO, path: '/work/repo-a', config: {} } as unknown as RepositoryEntry
const DEFINITIONS: Record<string, FlowDefinition> = {
  test: { name: 'test', label: 'Test', target: 'main', writePaths: [], tools: () => ({ tools: [] }) },
  parallel: { name: 'parallel', label: 'Parallel', target: 'main', concurrent: true, writePaths: [], tools: () => ({ tools: [] }) },
  writer: { name: 'writer', label: 'Writer', target: 'main', writePaths: ['docs/**'], tools: () => ({ tools: [] }) },
}
const INPUT: FlowStartInput = { repoId: REPO, flow: 'test', target: { kind: 'main' }, subject: 'a subject', message: 'go' }

function context(running: readonly HostedSessionSnapshot[] = [], repositories: readonly RepositoryEntry[] = [READY]) {
  const start = vi.fn()
  const hostedStore = { list: () => running, start } as unknown as HostedStore
  const notGit: Platform['git'] = () => Promise.resolve({ ok: false, kind: 'nonzero', code: 128, stdout: '', stderr: 'not a git repository' })
  const ctx = createTestContext({ platform: { git: notGit }, repos: { list: () => Promise.resolve({ ok: true, repositories }) }, live: { hostedStore } })
  return { ctx, start }
}

describe('startFlow', () => {
  it('reuses a running flow of the same kind in the same repository before any other work', async () => {
    const running = sessionSnapshot({ repoId: REPO, flow: { name: 'test', label: 'Test', subject: 'earlier' } })
    const { ctx, start } = context([running])
    expect(await startFlow(ctx, INPUT, DEFINITIONS)).toEqual({ ok: true, snapshot: running, reused: true })
    expect(start).not.toHaveBeenCalled()
  })

  it('does not reuse a running session of a concurrent flow', async () => {
    const running = sessionSnapshot({ repoId: REPO, flow: { name: 'parallel', label: 'Parallel', subject: 'earlier' } })
    const { ctx } = context([running])
    expect(await startFlow(ctx, { ...INPUT, flow: 'parallel' }, DEFINITIONS)).toMatchObject({ ok: false, kind: 'start-failed' })
  })

  it('does not reuse an ended flow session', async () => {
    const ended = sessionSnapshot({ repoId: REPO, phase: 'ended', flow: { name: 'test', label: 'Test', subject: 'earlier' } })
    const { ctx } = context([ended])
    expect(await startFlow(ctx, INPUT, DEFINITIONS)).toMatchObject({ ok: false, kind: 'start-failed' })
  })

  it('returns start-failed when the bundled prompt is missing, without starting a session', async () => {
    const { ctx, start } = context()
    expect(await startFlow(ctx, INPUT, DEFINITIONS)).toMatchObject({ ok: false, kind: 'start-failed' })
    expect(start).not.toHaveBeenCalled()
  })

  it('returns repo-unavailable for a repository that is not registered', async () => {
    const { ctx } = context([], [])
    expect(await startFlow(ctx, INPUT, DEFINITIONS)).toMatchObject({ ok: false, kind: 'repo-unavailable' })
  })

  it.each<[string, FlowStartInput]>([
    ['an unknown flow', { ...INPUT, flow: 'nope' }],
    ['a target of the wrong kind', { ...INPUT, target: { kind: 'worktree', branch: 'b', base: null } }],
    ['a main flow declaring write paths', { ...INPUT, flow: 'writer' }],
  ])('throws for %s', async (_name, input) => {
    const { ctx } = context()
    await expect(startFlow(ctx, input, DEFINITIONS)).rejects.toThrow()
  })
})
