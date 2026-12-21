import { describe, expect, it } from 'vitest'
import type { CommandResult, GitRunner } from '@/types/platform'
import { isLeftover, isLockfileOnly, restoreLockfiles, workPathsOf } from '@/main/dispatch/stage/leftover'

describe('workPathsOf', () => {
  it.each([
    [['package-lock.json', 'src/index.ts'], ['src/index.ts']],
    [['apps/web/pnpm-lock.yaml'], []],
    [['package.json', 'yarn.lock'], ['package.json']],
    [[], []],
  ])('%j → %j', (paths, expected) => {
    expect(workPathsOf(paths)).toEqual(expected)
  })
})

describe('isLockfileOnly', () => {
  it.each([
    [['package-lock.json'], true],
    [['package-lock.json', 'apps/web/pnpm-lock.yaml'], true],
    [['yarn.lock', 'bun.lockb'], true],
    [[], false],
    [['package-lock.json', 'src/index.ts'], false],
    [['package.json'], false],
    [['docs/package-lock.json.bak'], false],
  ])('%j → %s', (paths, expected) => {
    expect(isLockfileOnly(paths)).toBe(expected)
  })
})

function gitScript(status: CommandResult, restore: CommandResult = ok('')): { git: GitRunner; calls: string[][] } {
  const calls: string[][] = []
  const git: GitRunner = (args) => {
    calls.push([...args])
    return Promise.resolve(args[0] === 'status' ? status : restore)
  }
  return { git, calls }
}

function ok(stdout: string): CommandResult {
  return { ok: true, stdout, stderr: '' }
}

describe('restoreLockfiles', () => {
  it('restores a lockfile-only worktree to HEAD', async () => {
    const { git, calls } = gitScript(ok(' M package-lock.json\n M apps/web/pnpm-lock.yaml\n'))
    expect(await restoreLockfiles(git, '/wt')).toBe(true)
    expect(calls[1]).toEqual(['restore', '--source=HEAD', '--staged', '--worktree', '--', 'package-lock.json', 'apps/web/pnpm-lock.yaml'])
  })

  it('keeps a worktree that has other changes, without restoring anything', async () => {
    const { git, calls } = gitScript(ok(' M package-lock.json\n M src/index.ts\n'))
    expect(await restoreLockfiles(git, '/wt')).toBe(false)
    expect(calls).toHaveLength(1)
  })

  it('keeps a clean worktree and one whose status cannot be read', async () => {
    expect(await restoreLockfiles(gitScript(ok('')).git, '/wt')).toBe(false)
    expect(await restoreLockfiles(gitScript({ ok: false, kind: 'nonzero', code: 128, stdout: '', stderr: 'fatal' }).git, '/wt')).toBe(false)
  })

  it('reports a failed restore', async () => {
    const { git } = gitScript(ok(' M yarn.lock\n'), { ok: false, kind: 'nonzero', code: 1, stdout: '', stderr: 'boom' })
    expect(await restoreLockfiles(git, '/wt')).toBe(false)
  })
})

describe('isLeftover', () => {
  it('is true only for a cleanup failure', () => {
    expect(isLeftover({ reason: 'cleanup-failed' })).toBe(true)
    expect(isLeftover({ reason: 'error' })).toBe(false)
    expect(isLeftover({ reason: 'crash' })).toBe(false)
  })
})
