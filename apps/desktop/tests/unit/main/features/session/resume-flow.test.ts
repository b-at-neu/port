import { describe, expect, it, vi } from 'vitest'
import { createAutoRestore } from '@/main/features/session/auto-restore'
import { startSession } from '@/main/features/session/resolve'
import type { Platform } from '@/main/platform'
import type { FlowTag } from '@/types/flow'
import type { HostedStore } from '@/types/hosting'
import type { RepoId, RepositoryEntry } from '@/utils/repos'
import { createTestContext } from '../../../../support/context'
import { sessionSnapshot } from '../../../../support/session-snapshot'

const REPO = 'repo-a' as RepoId
const FOLDER = '/work/repo-a'
const READY = { id: REPO, path: FOLDER, config: {} } as unknown as RepositoryEntry
const TAG: FlowTag = { name: 'scope', label: 'Scope', subject: 'a subject' }
const notGit: Platform['git'] = () => Promise.resolve({ ok: false, kind: 'nonzero', code: 128, stdout: '', stderr: 'not a git repository' })

async function history(options: { readonly flow: FlowTag | null; readonly repositories: readonly RepositoryEntry[] }) {
  const start = vi.fn(() => Promise.resolve({ ok: true as const, snapshot: sessionSnapshot({}) }))
  const hostedStore = { start } as unknown as HostedStore
  const engine = { listSessions: () => Promise.resolve({ ok: true, sessions: [{ sessionId: 'old', cwd: FOLDER }] }) }
  const ctx = createTestContext({ platform: { git: notGit }, repositories: options.repositories, live: { hostedStore, engine: engine as never } })
  await ctx.fs.writeText(`${FOLDER}/x`, '')
  ctx.stores.sessionIndex.observe(sessionSnapshot({ claudeSessionId: 'old', repoId: REPO, flow: options.flow }))
  return { ctx, start }
}

const resume = { target: { kind: 'transcript' }, mode: { kind: 'resume', sessionId: 'old' } } as const

describe('History resume of a flow session', () => {
  it('returns repo-unavailable without starting when the repository is not registered', async () => {
    const { ctx, start } = await history({ flow: TAG, repositories: [] })
    expect(await startSession(ctx, resume)).toMatchObject({ ok: false, kind: 'repo-unavailable' })
    expect(start).not.toHaveBeenCalled()
  })

  it('passes no flow for a plain session', async () => {
    const { ctx, start } = await history({ flow: null, repositories: [READY] })
    expect(await startSession(ctx, resume)).toMatchObject({ ok: true })
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ flow: null }))
  })

  it('passes no flow for a fork, even of a flow session', async () => {
    const { ctx, start } = await history({ flow: TAG, repositories: [READY] })
    await startSession(ctx, { ...resume, mode: { kind: 'fork', sessionId: 'old' } })
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ flow: null }))
  })
})

describe('the launch step', () => {
  function restoring(entries: readonly { restoreId: string; flow?: FlowTag }[], repositories: readonly RepositoryEntry[]) {
    const restorable = entries.map((entry) => ({ ...entry, repoId: REPO, claudeSessionId: `id-${entry.restoreId}`, title: null, startedAt: '2026-01-01T00:00:00.000Z' }))
    const restore = vi.fn((_id: string) => Promise.resolve({ ok: false, kind: 'at-capacity', limit: 1 } as const))
    const hostedStore = { restorable: () => Promise.resolve(restorable), restore } as unknown as HostedStore
    const ctx = createTestContext({ platform: { git: notGit }, repositories, live: { hostedStore } })
    return { autoRestore: createAutoRestore(ctx), restore }
  }

  it('leaves a plain entry and an entry whose repository is unavailable alone', async () => {
    const { autoRestore, restore } = restoring([{ restoreId: 'plain' }, { restoreId: 'flow', flow: TAG }], [])
    await autoRestore.run()
    expect(restore).not.toHaveBeenCalled()
  })

  it('settles at once before it runs', async () => {
    const { autoRestore } = restoring([], [])
    await expect(autoRestore.settled()).resolves.toBeUndefined()
  })
})
