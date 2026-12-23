import { describe, expect, it, vi } from 'vitest'
import { precheckRepo, refreshBoard } from '@/main/pipeline/board/issue-half'
import type { ReadyEntry } from '@/types/actions'

const entryOf = (tracker: 'github' | 'linear'): ReadyEntry =>
  ({ id: 'r1', status: 'ready', path: '/r', config: { repo: 'o/a', tracker, displayVocabulary: { labels: [] }, branches: { integration: 'dev' } } }) as unknown as ReadyEntry

const ok = { ok: true as const, at: '2026-01-01T00:00:00.000Z', changed: false }

function build(overrides: { orphans?: number[]; linear?: { ok: boolean; at: string; changed: boolean } } = {}) {
  const engine = {
    refreshGithub: vi.fn(() => Promise.resolve({ ok: true as const, ...(overrides.orphans === undefined ? {} : { orphans: overrides.orphans }) })),
    precheckGithub: vi.fn(() => Promise.resolve(ok)),
    recordItemStates: vi.fn(() => Promise.resolve()),
  }
  const tracker = {
    readBoardIssues: vi.fn(() => Promise.resolve({ ok: true as const, items: [] })),
    readItemsByNumber: vi.fn(() => Promise.resolve({ ok: true as const, resolved: [], unavailable: [], fetchedAt: 'x' })),
    precheck: vi.fn(() => Promise.resolve(overrides.linear ?? ok)),
  }
  return { ctx: { tracker, live: { engine } } as never, engine, tracker }
}

describe('refreshBoard', () => {
  it('reads board issues in main and passes them to the worker, even for a GitHub repository', async () => {
    const { ctx, engine, tracker } = build()
    await refreshBoard(ctx, entryOf('github'), null)
    expect(tracker.readBoardIssues).toHaveBeenCalledOnce()
    expect(engine.refreshGithub).toHaveBeenCalledWith(expect.objectContaining({ issues: { ok: true, items: [] } }))
  })

  it('reads the issues in main on a Linear repository and hands them to the worker', async () => {
    const { ctx, engine, tracker } = build()
    await refreshBoard(ctx, entryOf('linear'), null)
    expect(tracker.readBoardIssues).toHaveBeenCalledOnce()
    expect(engine.refreshGithub).toHaveBeenCalledWith(expect.objectContaining({ issues: { ok: true, items: [] } }))
  })

  it('re-reads the orphans through the tracker and records them', async () => {
    const { ctx, engine, tracker } = build({ orphans: [4, 5] })
    await refreshBoard(ctx, entryOf('linear'), null)
    expect(tracker.readItemsByNumber).toHaveBeenCalledWith(expect.objectContaining({ refs: [{ kind: 'issue', number: 4 }, { kind: 'issue', number: 5 }] }))
    expect(engine.recordItemStates).toHaveBeenCalledOnce()
  })
})

describe('precheckRepo', () => {
  const target = { repoId: 'r1' as ReadyEntry['id'], repo: { owner: 'o', name: 'a' } }

  it('asks only GitHub on a GitHub repository', async () => {
    const { ctx, tracker } = build()
    await precheckRepo(ctx, entryOf('github'), target)
    expect(tracker.precheck).not.toHaveBeenCalled()
  })

  it('ORs the two signals on a Linear repository', async () => {
    const { ctx } = build({ linear: { ok: true, at: '2026-01-01T00:00:09.000Z', changed: true } })
    expect(await precheckRepo(ctx, entryOf('linear'), target)).toEqual({ ok: true, at: '2026-01-01T00:00:09.000Z', changed: true })
  })

  it('fails when either signal fails', async () => {
    const { ctx } = build({ linear: { ok: false, at: 'x', changed: false } })
    expect(await precheckRepo(ctx, entryOf('linear'), target)).toMatchObject({ ok: false })
  })
})
