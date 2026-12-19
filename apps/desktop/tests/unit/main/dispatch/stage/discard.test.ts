import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { InterruptedStage } from '@/types/stage'
import type { RecoverContext } from '@/main/dispatch/context'
import { discardStageWorktree } from '@/main/dispatch/stage/recover'
import { releaseStageBranch } from '@/main/repos/worktree/stage-worktree'
import { removeSessionWorktreeAt } from '@/main/repos/worktree/worktree'

vi.mock('@/main/repos/worktree/worktree', () => ({ removeSessionWorktreeAt: vi.fn() }))
vi.mock('@/main/repos/worktree/stage-worktree', () => ({ releaseStageBranch: vi.fn() }))

function entryOf(reason: InterruptedStage['reason']): InterruptedStage {
  return {
    id: 'run-1',
    repoId: 'repo-1',
    agent: 'impl',
    number: 7,
    kind: 'issue',
    stage: 'implementing',
    model: 'sonnet',
    claudeSessionId: null,
    worktree: { path: '/wt/run-1', branch: 'stage/run-1', baseSha: 'abc' },
    startedAt: '2026-01-01T00:00:00Z',
    interruptedAt: '2026-01-01T00:01:00Z',
    reason,
    detail: null,
    resetsAt: null,
    costUsd: null,
    networkRetries: 0,
  } as unknown as InterruptedStage
}

function contextOf(entries: readonly InterruptedStage[], exists = true): { ctx: RecoverContext; cleared: ReturnType<typeof vi.fn> } {
  const cleared = vi.fn(() => Promise.resolve(undefined))
  const ctx = {
    stores: { runs: { list: () => entries, cleared } },
    fs: { exists: () => Promise.resolve(exists) },
    repos: { list: () => Promise.resolve({ ok: true, repositories: [{ id: 'repo-1', path: '/repo', config: { sessionRequiredPaths: [], ticketPrefix: '#' } }] }) },
  } as unknown as RecoverContext
  return { ctx, cleared }
}

describe('discardStageWorktree', () => {
  beforeEach(() => {
    vi.mocked(removeSessionWorktreeAt).mockReset()
    vi.mocked(releaseStageBranch).mockReset()
  })

  it('refuses an unknown run', async () => {
    const { ctx, cleared } = contextOf([])
    expect(await discardStageWorktree(ctx, 'nope')).toEqual({ kind: 'unknown-stage' })
    expect(cleared).not.toHaveBeenCalled()
  })

  it('refuses an entry that is not a leftover, touching nothing', async () => {
    const { ctx, cleared } = contextOf([entryOf('crash')])
    expect(await discardStageWorktree(ctx, 'run-1')).toEqual({ kind: 'not-leftover' })
    expect(removeSessionWorktreeAt).not.toHaveBeenCalled()
    expect(cleared).not.toHaveBeenCalled()
  })

  it('leaves the record when the removal fails', async () => {
    vi.mocked(removeSessionWorktreeAt).mockResolvedValue({ outcome: 'failed', message: ' locked \n' })
    const { ctx, cleared } = contextOf([entryOf('cleanup-failed')])
    expect(await discardStageWorktree(ctx, 'run-1')).toEqual({ kind: 'worktree-remove-failed', detail: 'locked' })
    expect(cleared).not.toHaveBeenCalled()
    expect(releaseStageBranch).not.toHaveBeenCalled()
  })

  it('force-removes, releases the branch and clears the record', async () => {
    vi.mocked(removeSessionWorktreeAt).mockResolvedValue({ outcome: 'removed' })
    const { ctx, cleared } = contextOf([entryOf('cleanup-failed')])
    expect(await discardStageWorktree(ctx, 'run-1')).toEqual({ kind: 'ok' })
    expect(removeSessionWorktreeAt).toHaveBeenCalledWith(ctx, { path: '/wt/run-1', force: true })
    expect(releaseStageBranch).toHaveBeenCalledWith(ctx, { root: '/repo', branch: 'stage/run-1', baseSha: 'abc' })
    expect(cleared).toHaveBeenCalledWith('repo-1', 'run-1')
  })

  it('clears the record without removing a worktree that is already gone', async () => {
    const { ctx, cleared } = contextOf([entryOf('cleanup-failed')], false)
    expect(await discardStageWorktree(ctx, 'run-1')).toEqual({ kind: 'ok' })
    expect(removeSessionWorktreeAt).not.toHaveBeenCalled()
    expect(cleared).toHaveBeenCalledWith('repo-1', 'run-1')
  })
})
