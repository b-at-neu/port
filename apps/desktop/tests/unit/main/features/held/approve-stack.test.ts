import { describe, expect, it, vi } from 'vitest'
import { resolveApproveStack } from '@/main/features/held/resolve'
import type { ApproveStackContext } from '@/main/features/held/resolve'
import type { DispatchOwner } from '@/types/dispatch'
import type { TickHeld } from '@/types/tick'
import { REPO } from '../../../../support/tickets'

const stackable = { number: 11, reason: 'stackable', recommend: { base: 10, paths: [] } } as unknown as TickHeld

function contextOf(owner: DispatchOwner, held: readonly TickHeld[], actionable: readonly { readonly stackedOn: number }[] = [], approvals: Readonly<Record<number, number>> = {}) {
  const approve = vi.fn(() => Promise.resolve())
  const republish = vi.fn()
  const ctx = {
    live: {
      dispatcher: { status: () => [{ repoId: REPO, owner }] },
      watcher: { snapshot: () => ({ tick: [{ repoId: REPO, held, actionable }] }), republish },
      memos: { stackApprovals: { approve, get: (_repoId: unknown, number: number) => approvals[number] } },
    },
  } as unknown as ApproveStackContext
  return { ctx, approve, republish }
}

describe('resolveApproveStack', () => {
  it.each([
    ['a repository this app does not run', 'none', [stackable], 10, 'not-owned'],
    ['a ticket with no stackable hold', 'app', [], 10, 'not-held'],
    ['a recommendation that moved to another base', 'app', [stackable], 9, 'not-held'],
  ] as const)('refuses %s', async (_case, owner, held, base, kind) => {
    const { ctx, approve } = contextOf(owner, held)
    expect(await resolveApproveStack(ctx, { repoId: REPO, number: 11, base })).toEqual({ kind })
    expect(approve).not.toHaveBeenCalled()
  })

  it.each([
    ['already launching on it', [stackable], [{ stackedOn: 10 }], {}],
    ['already approved for it', [stackable, { ...stackable, number: 12 }], [], { 12: 10 }],
  ] as const)('refuses a base another ticket is %s', async (_case, held, actionable, approvals) => {
    const { ctx, approve } = contextOf('app', held, actionable, approvals)
    expect(await resolveApproveStack(ctx, { repoId: REPO, number: 11, base: 10 })).toEqual({ kind: 'base-taken' })
    expect(approve).not.toHaveBeenCalled()
  })

  it('records the approval and republishes', async () => {
    const { ctx, approve, republish } = contextOf('app', [stackable])
    expect(await resolveApproveStack(ctx, { repoId: REPO, number: 11, base: 10 })).toEqual({ kind: 'ok' })
    expect(approve).toHaveBeenCalledWith(REPO, 11, 10)
    expect(republish).toHaveBeenCalled()
  })
})
