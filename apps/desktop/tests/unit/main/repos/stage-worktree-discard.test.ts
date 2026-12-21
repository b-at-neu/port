import { describe, expect, it, vi } from 'vitest'
import { discardLeftoverWorktree, isStageWorktree } from '@/main/repos/worktree/stage-worktree'

const ROOT = '/repo'

describe('isStageWorktree', () => {
  it.each([
    ['/repo/.claude/worktrees/impl-12', true],
    ['/repo/.claude/worktrees/revise-12-a1b2c3', true],
    ['/repo/.claude/worktrees/plan-ENG-12', true],
    ['/repo/.claude/worktrees/notes', false],
    ['/repo/.claude/worktrees/impl-12/nested', false],
    ['/elsewhere/.claude/worktrees/impl-12', false],
    ['/repo/impl-12', false],
  ])('%s is %s', (path, expected) => {
    expect(isStageWorktree(ROOT, path)).toBe(expected)
  })
})

function platformOf(exists: boolean, ok = true) {
  const git = vi.fn(() => Promise.resolve(ok ? { ok: true as const, stdout: '', stderr: '' } : { ok: false as const, kind: 'nonzero' as const, code: 1, stdout: '', stderr: 'locked\nmore' }))
  const fs = { exists: () => Promise.resolve(exists) }
  return { ctx: { git, fs } as unknown as Parameters<typeof discardLeftoverWorktree>[0], git }
}

describe('discardLeftoverWorktree', () => {
  const path = '/repo/.claude/worktrees/impl-12'

  it('refuses a folder that is not a stage worktree', async () => {
    const { ctx, git } = platformOf(true)
    expect(await discardLeftoverWorktree(ctx, { root: ROOT, path: '/repo/.claude/worktrees/notes', liveWorktrees: new Set() })).toEqual({ kind: 'foreign' })
    expect(git).not.toHaveBeenCalled()
  })

  it('refuses a worktree a live session is using', async () => {
    const { ctx, git } = platformOf(true)
    expect(await discardLeftoverWorktree(ctx, { root: ROOT, path, liveWorktrees: new Set([path]) })).toEqual({ kind: 'live' })
    expect(git).not.toHaveBeenCalled()
  })

  it('force-removes a dirty worktree', async () => {
    const { ctx, git } = platformOf(true)
    expect(await discardLeftoverWorktree(ctx, { root: ROOT, path, liveWorktrees: new Set() })).toEqual({ kind: 'removed' })
    expect(git).toHaveBeenCalledWith(['worktree', 'remove', '--force', path], ROOT)
  })

  it('prunes a worktree whose folder is already gone', async () => {
    const { ctx, git } = platformOf(false)
    expect(await discardLeftoverWorktree(ctx, { root: ROOT, path, liveWorktrees: new Set() })).toEqual({ kind: 'removed' })
    expect(git).toHaveBeenCalledWith(['worktree', 'prune'], ROOT)
  })

  it('reports the first line of a failed removal', async () => {
    const { ctx } = platformOf(true, false)
    expect(await discardLeftoverWorktree(ctx, { root: ROOT, path, liveWorktrees: new Set() })).toEqual({ kind: 'failed', message: 'locked' })
  })
})
