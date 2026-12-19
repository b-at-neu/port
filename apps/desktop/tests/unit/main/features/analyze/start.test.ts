import { beforeEach, describe, expect, it, vi } from 'vitest'
import { startAnalyze } from '@/main/features/analyze/start'
import { startFlow } from '@/main/features/flow/start'
import type { Platform } from '@/main/platform'
import type { RepoId } from '@/utils/repos'
import { createTestContext } from '../../../../support/context'
import { readyEntry } from '../../../../support/repo-config'

vi.mock('@/main/features/flow/start', () => ({ startFlow: vi.fn() }))

const ID = 'repo-a' as RepoId
const ok = (stdout = ''): { ok: true; stdout: string; stderr: string } => ({ ok: true, stdout, stderr: '' })

function contextWith(git: Platform['git'], config: Parameters<typeof readyEntry>[1] = {}) {
  return createTestContext({ repositories: [readyEntry({}, config)], platform: { git } })
}

beforeEach(() => {
  vi.mocked(startFlow).mockReset()
  vi.mocked(startFlow).mockResolvedValue({ ok: true, reused: false, snapshot: { sessionKey: 'k1' } } as never)
})

describe('startAnalyze', () => {
  it('refuses an unknown repository without fetching', async () => {
    const git = vi.fn()
    const ctx = contextWith(git)
    expect(await startAnalyze(ctx, { repoId: 'other' as RepoId })).toMatchObject({ ok: false, kind: 'repo-unavailable' })
    expect(git).not.toHaveBeenCalled()
  })

  it('refuses an unsafe configured document path before any git call', async () => {
    const git = vi.fn()
    const ctx = contextWith(git, { docs: { engineering: '../x.md', design: null } })
    expect(await startAnalyze(ctx, { repoId: ID })).toMatchObject({ ok: false, kind: 'unsafe-path' })
    expect(git).not.toHaveBeenCalled()
    expect(startFlow).not.toHaveBeenCalled()
  })

  it('stops when the integration branch cannot be fetched', async () => {
    const git: Platform['git'] = () => Promise.resolve({ ok: false as const, kind: 'nonzero' as const, code: 1, stdout: '', stderr: 'offline' })
    expect(await startAnalyze(contextWith(git), { repoId: ID })).toMatchObject({ ok: false, kind: 'start-failed' })
    expect(startFlow).not.toHaveBeenCalled()
  })

  it('cuts the worktree from the integration branch on a free dated branch', async () => {
    let today = ''
    const git: Platform['git'] = (args) => Promise.resolve(args[0] === 'branch' ? ok(`port/analyze-${today}\n`) : ok())
    const ctx = createTestContext({ repositories: [readyEntry()], platform: { git } })
    today = ctx.clock.now().toISOString().slice(0, 10)
    const reply = await startAnalyze(ctx, { repoId: ID })
    expect(reply).toEqual({ ok: true, sessionKey: 'k1', reused: false })
    expect(vi.mocked(startFlow).mock.calls[0]?.[1]).toMatchObject({ flow: 'analyze', target: { kind: 'worktree', branch: `port/analyze-${today}-2`, base: 'origin/dev' } })
  })

  describe('last analyze fact', () => {
    const rerun = { docs: { engineering: 'docs/ENGINEERING.md', design: null } }
    const messageFor = async (git: Platform['git'], config: Parameters<typeof readyEntry>[1]) => {
      await startAnalyze(contextWith(git, config), { repoId: ID })
      return (vi.mocked(startFlow).mock.calls[0]?.[1] as { message: string }).message
    }
    const gitAnswering = (log: ReturnType<typeof ok> | { ok: false; kind: 'nonzero'; code: number; stdout: string; stderr: string }): Platform['git'] => (args) =>
      Promise.resolve(args[0] === 'log' ? log : ok())

    it('names the last commit to the engineering document on a re-run', async () => {
      const message = await messageFor(gitAnswering(ok('abc1234 2026-11-02\n')), rerun)
      expect(message).toContain('- Last analyze: abc1234 (2026-11-02), the last commit to the engineering document')
    })

    it('says unknown when git cannot find it', async () => {
      const failed = { ok: false as const, kind: 'nonzero' as const, code: 1, stdout: '', stderr: 'bad ref' }
      expect(await messageFor(gitAnswering(failed), rerun)).toContain('- Last analyze: unknown')
    })

    it('omits the line on a first run', async () => {
      expect(await messageFor(gitAnswering(ok('abc1234 2026-11-02')), {})).not.toContain('Last analyze')
    })
  })
})
