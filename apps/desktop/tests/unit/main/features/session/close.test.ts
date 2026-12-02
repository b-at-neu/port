import { describe, expect, it, vi } from 'vitest'
import type { HostedSessionSnapshot, SessionDismissResult, SessionKey } from '@/types/hosting'
import { closeSession } from '@/main/features/session/resolve'

const KEY = 'k' as SessionKey

function snapshot(options: { readonly phase: HostedSessionSnapshot['phase']; readonly stage?: boolean; readonly worktree?: boolean }): HostedSessionSnapshot {
  return {
    sessionKey: KEY,
    phase: options.phase,
    stage: options.stage === true ? { agent: 'impl', number: 1, kind: 'issue' } : null,
    workspace: { worktree: options.worktree === true ? { path: '/wt', branch: 'b' } : null },
  } as unknown as HostedSessionSnapshot
}

function harness(snap: HostedSessionSnapshot | null, dismissed: SessionDismissResult = { ok: true }) {
  const close = vi.fn(() => Promise.resolve({ ok: true } as const))
  const dismiss = vi.fn(() => Promise.resolve(dismissed))
  const ctx = { live: { hostedStore: { snapshotOf: () => snap, close, dismiss } } } as unknown as Parameters<typeof closeSession>[0]
  return { ctx, close, dismiss }
}

describe('closeSession', () => {
  it('reports an unknown session as a value', async () => {
    const { ctx, close } = harness(null)
    await expect(closeSession(ctx, { sessionKey: KEY, worktree: 'keep' })).resolves.toEqual({ ok: false, kind: 'unknown-session' })
    expect(close).not.toHaveBeenCalled()
  })

  it('ends a live session, then forgets it', async () => {
    const { ctx, close, dismiss } = harness(snapshot({ phase: 'streaming', worktree: true }))
    await expect(closeSession(ctx, { sessionKey: KEY, worktree: 'remove' })).resolves.toEqual({ ok: true })
    expect(close).toHaveBeenCalledWith(KEY)
    expect(dismiss).toHaveBeenCalledWith(KEY, 'remove')
  })

  it('skips the close for an already ended session', async () => {
    const { ctx, close, dismiss } = harness(snapshot({ phase: 'ended' }))
    await expect(closeSession(ctx, { sessionKey: KEY, worktree: 'keep' })).resolves.toEqual({ ok: true })
    expect(close).not.toHaveBeenCalled()
    expect(dismiss).toHaveBeenCalledOnce()
  })

  it('refuses to remove the worktree of a stage session', async () => {
    const { ctx, close } = harness(snapshot({ phase: 'streaming', stage: true, worktree: true }))
    await expect(closeSession(ctx, { sessionKey: KEY, worktree: 'remove' })).rejects.toThrow("requires 'worktree' to be 'keep'")
    expect(close).not.toHaveBeenCalled()
  })

  it('refuses a worktree choice for a session without a worktree', async () => {
    const { ctx } = harness(snapshot({ phase: 'ready' }))
    await expect(closeSession(ctx, { sessionKey: KEY, worktree: 'force' })).rejects.toThrow("requires 'worktree' to be 'keep'")
  })

  it('passes a dirty worktree back and leaves the session listed', async () => {
    const { ctx } = harness(snapshot({ phase: 'ended', worktree: true }), { ok: false, kind: 'worktree-dirty' })
    await expect(closeSession(ctx, { sessionKey: KEY, worktree: 'remove' })).resolves.toEqual({ ok: false, kind: 'worktree-dirty' })
  })

  it('passes a failed removal back with its message', async () => {
    const { ctx } = harness(snapshot({ phase: 'ended', worktree: true }), { ok: false, kind: 'worktree-remove-failed', message: 'locked' })
    await expect(closeSession(ctx, { sessionKey: KEY, worktree: 'force' })).resolves.toEqual({ ok: false, kind: 'worktree-remove-failed', message: 'locked' })
  })

  it('throws when the session did not end after close', async () => {
    const { ctx } = harness(snapshot({ phase: 'streaming' }), { ok: false, kind: 'still-open' })
    await expect(closeSession(ctx, { sessionKey: KEY, worktree: 'keep' })).rejects.toThrow('did not end after close')
  })
})
