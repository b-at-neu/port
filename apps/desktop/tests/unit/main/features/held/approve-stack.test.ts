import { describe, expect, it, vi } from 'vitest'
import { resolveApproveStack } from '@/main/features/held/resolve'
import type { ApproveStackContext } from '@/main/features/held/resolve'
import type { DispatchOwner } from '@/types/dispatch'
import type { TickHeld } from '@/types/tick'
import { REPO } from '../../../../support/tickets'

const stackable = { number: 11, reason: 'stackable', recommend: { base: 10, paths: [] } } as unknown as TickHeld

function contextOf(owner: DispatchOwner, held: readonly TickHeld[]) {
  const approve = vi.fn(() => Promise.resolve())
  const republish = vi.fn()
  const ctx = {
    live: {
      dispatcher: { status: () => [{ repoId: REPO, owner }] },
      watcher: { snapshot: () => ({ tick: [{ repoId: REPO, held }] }), republish },
      memos: { stackApprovals: { approve } },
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

  it('records the approval and republishes', async () => {
    const { ctx, approve, republish } = contextOf('app', [stackable])
    expect(await resolveApproveStack(ctx, { repoId: REPO, number: 11, base: 10 })).toEqual({ kind: 'ok' })
    expect(approve).toHaveBeenCalledWith(REPO, 11, 10)
    expect(republish).toHaveBeenCalled()
  })
})
