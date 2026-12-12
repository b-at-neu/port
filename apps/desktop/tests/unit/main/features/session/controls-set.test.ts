import { describe, expect, it, vi } from 'vitest'
import type { HostedSessionSnapshot, SessionKey } from '@/types/hosting'
import { sessionControlsSet } from '@/main/features/session/actions/controls-set'

const KEY = 'k' as SessionKey

function harness(stage: boolean) {
  const setControls = vi.fn(() => Promise.resolve({ ok: true } as const))
  const snapshot = { sessionKey: KEY, stage: stage ? { agent: 'impl', number: 1, kind: 'issue' } : null } as unknown as HostedSessionSnapshot
  const ctx = { live: { hostedStore: { snapshotOf: () => snapshot, setControls } } } as unknown as Parameters<typeof sessionControlsSet.run>[0]
  return { ctx, setControls }
}

describe('session.controlsSet', () => {
  it('rejects a stage session and leaves its controls unchanged', () => {
    const { ctx, setControls } = harness(true)
    expect(() => sessionControlsSet.run(ctx, { sessionKey: KEY, model: 'opus' })).toThrow("cannot change a stage session's controls")
    expect(setControls).not.toHaveBeenCalled()
  })

  it("applies an own session's change", async () => {
    const { ctx, setControls } = harness(false)
    await expect(sessionControlsSet.run(ctx, { sessionKey: KEY, model: 'opus' })).resolves.toEqual({ ok: true })
    expect(setControls).toHaveBeenCalledWith(KEY, { permissionMode: undefined, model: 'opus', effort: undefined })
  })
})
