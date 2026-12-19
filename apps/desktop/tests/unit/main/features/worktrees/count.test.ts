import { describe, expect, it } from 'vitest'
import { countWorktrees } from '@/main/features/worktrees/count'
import { createTestContext } from '../../../../support/context'
import { readyEntry } from '../../../../support/repo-config'
import type { RepoId } from '@/utils/repos'
import type { CommandResult } from '@/types/platform'

const porcelain = (paths: readonly string[]): string => paths.map((path, index) => `worktree ${path}\nHEAD ${String(index).padStart(40, '0')}\nbranch refs/heads/b${index}\n`).join('\n')

describe('countWorktrees', () => {
  it('counts linked worktrees across repositories, leaves the main one out, and names a repository whose read fails', async () => {
    const ctx = createTestContext({
      repositories: [
        readyEntry({ id: 'a' as RepoId, path: '/a' }, { repo: 'o/a' }),
        readyEntry({ id: 'b' as RepoId, path: '/b' }, { repo: 'o/b' }),
        readyEntry({ id: 'c' as RepoId, path: '/c' }, { repo: 'o/c' }),
      ],
      platform: {
        git: (args, cwd): Promise<CommandResult> => {
          if (args[0] === 'worktree' && cwd === '/a') return Promise.resolve({ ok: true, stdout: porcelain(['/a', '/a-1', '/a-2']), stderr: '' })
          if (args[0] === 'worktree' && cwd === '/b') return Promise.resolve({ ok: true, stdout: porcelain(['/b', '/b-1']), stderr: '' })
          if (args[0] === 'worktree') return Promise.resolve({ ok: false, kind: 'nonzero', code: 1, stdout: '', stderr: 'boom' })
          return Promise.resolve({ ok: true, stdout: '', stderr: '' })
        },
      },
    })

    expect(await countWorktrees(ctx)).toEqual({ count: 3, unreadable: ['o/c'] })
  })
})
