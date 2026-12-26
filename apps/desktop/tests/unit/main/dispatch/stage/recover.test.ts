import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { InterruptedStage } from '@/types/stage'
import type { RecoverContext } from '@/main/dispatch/context'
import { restartStage } from '@/main/dispatch/stage/recover'
import { removeSessionWorktreeAt } from '@/main/repos/worktree/worktree'
import { readyEntryOf } from '@/main/pipeline/context'
import { applyRetry } from '@/main/pipeline/operator/apply'

vi.mock('@/main/repos/worktree/worktree', () => ({ removeSessionWorktreeAt: vi.fn() }))
vi.mock('@/main/pipeline/context', () => ({ readyEntryOf: vi.fn() }))
vi.mock('@/main/pipeline/operator/apply', () => ({ applyRetry: vi.fn() }))

const READY_ENTRY = { repoId: 'repo-1', config: { ticketPrefix: '#', sessionRequiredPaths: [], models: { plan: 'opus' } } }

function planEntry(overrides: Partial<InterruptedStage> = {}): InterruptedStage {
  return {
    id: 'run-1',
    repoId: 'repo-1',
    agent: 'plan',
    number: 7,
    kind: 'issue',
    stage: 'plan',
    model: 'sonnet',
    title: '#7 my plan ticket',
    claudeSessionId: 'cs-1',
    worktree: { path: '/wt/run-1', branch: null, baseSha: 'abc' },
    startedAt: '2026-01-01T00:00:00Z',
    interruptedAt: '2026-01-01T12:00:00Z',
    reason: 'crash',
    detail: null,
    resetsAt: null,
    costUsd: null,
    networkRetries: 0,
    ...overrides,
  } as unknown as InterruptedStage
}

function contextOf(options: {
  readonly entries: readonly InterruptedStage[]
  readonly readText?: (path: string) => Promise<{ ok: true; value: string } | { ok: false; message: string }>
  readonly limit?: number
  readonly openSessions?: ReadonlyArray<{ readonly phase: string }>
  readonly replan?: { readonly reason: string }
}): { ctx: RecoverContext; launch: ReturnType<typeof vi.fn>; cleared: ReturnType<typeof vi.fn> } {
  const launch = vi.fn(() => Promise.resolve())
  const cleared = vi.fn(() => Promise.resolve(undefined))
  const ctx = {
    stores: { runs: { list: () => options.entries, cleared }, pipelineState: { ticket: () => ({ replan: options.replan ?? null }) } },
    fs: { readText: options.readText ?? (() => Promise.resolve({ ok: false as const, message: 'not found' })) },
    live: {
      hostedStore: {
        capacity: () => Promise.resolve({ limit: options.limit ?? 1 }),
        list: () => options.openSessions ?? [],
      },
      stageLauncher: { launch },
      watcher: { snapshot: () => ({}) },
    },
    repos: { list: () => Promise.resolve({ ok: true, repositories: [READY_ENTRY] }) },
    paths: { userData: '/tmp' },
  } as unknown as RecoverContext
  return { ctx, launch, cleared }
}

describe('restartStage — plan-seed branch', () => {
  beforeEach(() => {
    vi.mocked(removeSessionWorktreeAt).mockResolvedValue({ outcome: 'removed' } as never)
    vi.mocked(readyEntryOf).mockResolvedValue(READY_ENTRY as never)
    vi.mocked(applyRetry).mockResolvedValue({ ok: true } as never)
  })

  it('seeds the plan when a readable non-empty plan file exists and capacity is available', async () => {
    const readText = () => Promise.resolve({ ok: true as const, value: '## Plan\nDo the thing.' })
    const { ctx, launch } = contextOf({ entries: [planEntry()], readText, limit: 1, openSessions: [] })
    const result = await restartStage(ctx, 'run-1')
    expect(result).toEqual({ kind: 'ok' })
    expect(launch).toHaveBeenCalledOnce()
    expect(launch).toHaveBeenCalledWith(expect.objectContaining({ seedPlan: '## Plan\nDo the thing.' }))
  })

  it('does not seed the weaker model’s draft into a replanned ticket', async () => {
    const readText = () => Promise.resolve({ ok: true as const, value: '## Plan\nDo the thing.' })
    const { ctx, launch } = contextOf({ entries: [planEntry()], readText, replan: { reason: 'too big' } })
    await restartStage(ctx, 'run-1')
    expect(launch).not.toHaveBeenCalled()
  })

  it('does not seed when no session slot is available', async () => {
    const readText = () => Promise.resolve({ ok: true as const, value: '## Plan\nDo the thing.' })
    const { ctx, launch } = contextOf({ entries: [planEntry()], readText, limit: 1, openSessions: [{ phase: 'running' }] })
    const result = await restartStage(ctx, 'run-1')
    expect(result).toEqual({ kind: 'ok' })
    expect(launch).not.toHaveBeenCalled()
  })

  it('does not seed when the plan file is empty', async () => {
    const readText = () => Promise.resolve({ ok: true as const, value: '   ' })
    const { ctx, launch } = contextOf({ entries: [planEntry()], readText })
    await restartStage(ctx, 'run-1')
    expect(launch).not.toHaveBeenCalled()
  })

  it('does not seed when the plan file cannot be read', async () => {
    const readText = () => Promise.resolve({ ok: false as const, message: 'missing' })
    const { ctx, launch } = contextOf({ entries: [planEntry()], readText })
    await restartStage(ctx, 'run-1')
    expect(launch).not.toHaveBeenCalled()
  })

  it('does not seed for a non-plan agent', async () => {
    const readText = vi.fn(() => Promise.resolve({ ok: true as const, value: '## Plan\nDo the thing.' }))
    const entry = planEntry({ agent: 'impl' as never })
    const { ctx, launch } = contextOf({ entries: [entry], readText })
    await restartStage(ctx, 'run-1')
    expect(readText).not.toHaveBeenCalled()
    expect(launch).not.toHaveBeenCalled()
  })
})
