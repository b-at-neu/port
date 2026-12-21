import { describe, expect, it, vi } from 'vitest'
import type { CommandResult } from '@/types/platform'
import type { CreateStageWorktreeParams } from '@/types/workspace'
import { createStageWorktree } from '@/main/repos/worktree/stage-worktree'
import { pathOps } from '@/main/platform/paths'

const ROOT = '/repo'
const WORKTREE = pathOps.join(ROOT, '.claude', 'worktrees', 'impl-12')
const SHA = 'a1b2c3'

const ok = (stdout = ''): CommandResult => ({ ok: true, stdout, stderr: '' })

interface Script {
  readonly remoteBranches?: readonly string[]
  readonly ignored?: boolean
}

function platformOf(script: Script = {}) {
  const calls: string[][] = []
  const git = vi.fn((args: readonly string[]): Promise<CommandResult> => {
    calls.push([...args])
    if (args[0] === 'ls-remote') return Promise.resolve(ok((script.remoteBranches ?? []).map((name) => `${SHA}\trefs/heads/${name}`).join('\n')))
    if (args[0] === 'check-ignore' && script.ignored === false) return Promise.resolve({ ok: false, kind: 'nonzero', code: 2, stdout: '', stderr: 'boom' })
    if (args[0] === 'rev-parse') return Promise.resolve(ok(`${SHA}\n`))
    return Promise.resolve(ok())
  })
  const fs = { exists: () => Promise.resolve(false) }
  return { ctx: { git, fs } as unknown as Parameters<typeof createStageWorktree>[0], calls }
}

function paramsOf(overrides: Partial<CreateStageWorktreeParams>): CreateStageWorktreeParams {
  return { root: ROOT, agent: 'impl', number: 12, integration: 'dev', stackBase: null, ticketPrefix: '#', target: { kind: 'issue', title: 'Add the thing' }, ...overrides }
}

describe('createStageWorktree', () => {
  it('starts an impl run detached at the integration branch, naming the new branch to push', async () => {
    const { ctx, calls } = platformOf()
    const result = await createStageWorktree(ctx, paramsOf({}))

    expect(result).toMatchObject({ ok: true, branch: '12-add-the-thing', baseSha: SHA, baseLabel: '12-add-the-thing' })
    expect(calls).toContainEqual(['rev-parse', '--verify', 'refs/remotes/origin/dev^{commit}'])
    expect(calls).toContainEqual(['worktree', 'add', '--detach', WORKTREE, SHA])
  })

  it('starts from origin\'s tip of an existing ticket branch and never reads or writes the local branch', async () => {
    const { ctx, calls } = platformOf({ remoteBranches: ['12-existing-name'] })
    const result = await createStageWorktree(ctx, paramsOf({}))

    expect(result).toMatchObject({ ok: true, branch: '12-existing-name' })
    expect(calls).toContainEqual(['rev-parse', '--verify', 'refs/remotes/origin/12-existing-name^{commit}'])
    expect(calls.some((args) => args[0] === 'for-each-ref' || args[0] === 'config' || args[0] === 'branch')).toBe(false)
    expect(calls.find((args) => args[0] === 'worktree')).toEqual(['worktree', 'add', '--detach', WORKTREE, SHA])
  })

  it('starts a revise run detached at the pull request head and pushes to it', async () => {
    const { ctx, calls } = platformOf()
    const result = await createStageWorktree(ctx, paramsOf({ agent: 'revise', target: { kind: 'pr', headRefName: '12-add-the-thing' } }))

    expect(result).toMatchObject({ ok: true, branch: '12-add-the-thing', baseLabel: '12-add-the-thing' })
    expect(calls).toContainEqual(['rev-parse', '--verify', 'refs/remotes/origin/12-add-the-thing^{commit}'])
    expect(calls.find((args) => args[0] === 'worktree')?.[2]).toBe('--detach')
  })

  it('has no branch to push to for a review run', async () => {
    const { ctx } = platformOf()
    const result = await createStageWorktree(ctx, paramsOf({ agent: 'review', target: { kind: 'pr', headRefName: '12-add-the-thing' } }))

    expect(result).toMatchObject({ ok: true, branch: null, baseLabel: 'origin/12-add-the-thing' })
  })

  it('force-removes the worktree when it cannot be ignored', async () => {
    const { ctx, calls } = platformOf({ ignored: false })
    const result = await createStageWorktree(ctx, paramsOf({}))

    expect(result.ok).toBe(false)
    expect(calls).toContainEqual(['worktree', 'remove', '--force', WORKTREE])
  })
})
