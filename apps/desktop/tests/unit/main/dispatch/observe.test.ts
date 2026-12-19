import { describe, expect, it, vi } from 'vitest'
import type { ReadyEntry } from '@/types/actions'
import type { ApplyObservationResult } from '@/types/actions'
import type { RepositoryState } from '@/types/state'
import type { TickObservation } from '@/types/tick'
import { applyObservation } from '@/main/pipeline/operator/observe'
import { runObservationPass } from '@/main/dispatch/observe'

vi.mock('@/main/pipeline/operator/observe', () => ({ applyObservation: vi.fn() }))

const escalate = { kind: 'escalate', number: 93, itemKind: 'pr' } as unknown as TickObservation
const entry = { id: 'repo-1' } as unknown as ReadyEntry
const repository = { ok: true, freshness: { github: { at: '2026-01-01T00:00:00Z' } }, items: [{ number: 93 }] } as unknown as Extract<RepositoryState, { readonly ok: true }>

function harness() {
  const refresh = vi.fn(() => Promise.resolve())
  const republish = vi.fn()
  const ctx = {
    clock: { now: () => new Date('2026-01-01T00:00:10Z') },
    paths: { userData: '/u', temp: '/t' },
    live: { watcher: { refresh, republish }, memos: {} },
    telemetry: { track: vi.fn() },
  } as unknown as Parameters<typeof runObservationPass>[0]
  return { ctx, refresh, republish }
}

async function pass(result: ApplyObservationResult) {
  vi.mocked(applyObservation).mockResolvedValue(result)
  const { ctx, refresh, republish } = harness()
  await runObservationPass(ctx, entry, [escalate], repository, { observed: [], observedWriteAt: new Map() }, new Set())
  return { refresh, republish }
}

describe('runObservationPass — read after a posted comment', () => {
  it('requests a GitHub read for the repository once a comment was posted', async () => {
    const { refresh, republish } = await pass({ labels: { kind: 'applied' }, comment: { kind: 'applied' } } as unknown as ApplyObservationResult)
    expect(republish).toHaveBeenCalledOnce()
    expect(refresh).toHaveBeenCalledWith({ repoId: 'repo-1', source: 'github' })
  })

  it('requests no read when no comment was posted', async () => {
    const { refresh } = await pass({ labels: { kind: 'applied' }, comment: null } as unknown as ApplyObservationResult)
    expect(refresh).not.toHaveBeenCalled()
  })
})
