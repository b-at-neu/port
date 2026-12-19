import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReadyEntry } from '@/types/actions'
import type { StateWriteContext } from '@/main/pipeline/context'
import { applyStageTransition } from '@/main/pipeline/operator/stage'
import { accepts } from '@/main/pipeline/transitions'
import { writeEvent } from '@/main/pipeline/state/writer'

vi.mock('@/main/pipeline/state/writer', () => ({ writeEvent: vi.fn() }))
vi.mock('@/main/pipeline/transitions', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/main/pipeline/transitions')>()), accepts: vi.fn() }))

const entry = { id: 'repo-1', path: '/repo', config: { owner: 'o', name: 'n', repo: 'o/n', ticketPrefix: '#' } } as unknown as ReadyEntry
const record = { kind: 'issue', number: 7, agent: 'impl', stage: 'implement' } as const
const item = { kind: 'issue', number: 7, state: 'OPEN', assignees: [] }

function contextOf(revs: readonly number[]): StateWriteContext {
  const ticket = vi.fn()
  for (const rev of revs) ticket.mockReturnValueOnce({ rev })
  ticket.mockReturnValue({ rev: revs[revs.length - 1] })
  return {
    tracker: { readItemsByNumber: () => Promise.resolve({ ok: true, resolved: [item], unavailable: [] }) },
    stores: { pipelineState: { ticket } },
  } as unknown as StateWriteContext
}

async function rollback(ctx: StateWriteContext) {
  return applyStageTransition(ctx, { entry, record, event: { kind: 'rollback' }, auditDir: '/audit', scratchDir: '/tmp' })
}

describe('applyStageTransition stale-rev retry', () => {
  beforeEach(() => {
    vi.mocked(writeEvent).mockReset()
    vi.mocked(accepts).mockReset()
  })

  it('retries once on the fresh rev when the table still accepts the event', async () => {
    vi.mocked(writeEvent).mockResolvedValueOnce({ kind: 'precondition-failed' } as never).mockResolvedValueOnce({ kind: 'applied' } as never)
    vi.mocked(accepts).mockReturnValue(true)
    expect(await rollback(contextOf([1, 2]))).toEqual({ kind: 'applied' })
    expect(writeEvent).toHaveBeenCalledTimes(2)
    expect(vi.mocked(writeEvent).mock.calls[1]?.[1].request.expectedRev).toBe(2)
  })

  it('does not retry when the event is no longer accepted', async () => {
    vi.mocked(writeEvent).mockResolvedValue({ kind: 'precondition-failed' } as never)
    vi.mocked(accepts).mockReturnValue(false)
    expect(await rollback(contextOf([1, 2]))).toEqual({ kind: 'refused', reason: 'moved', retryable: false, detail: null })
    expect(writeEvent).toHaveBeenCalledTimes(1)
  })

  it('does not retry when the rev did not change', async () => {
    vi.mocked(writeEvent).mockResolvedValue({ kind: 'precondition-failed' } as never)
    vi.mocked(accepts).mockReturnValue(true)
    expect((await rollback(contextOf([1]))).kind).toBe('refused')
    expect(writeEvent).toHaveBeenCalledTimes(1)
  })

  it('retries only once', async () => {
    vi.mocked(writeEvent).mockResolvedValue({ kind: 'precondition-failed' } as never)
    vi.mocked(accepts).mockReturnValue(true)
    expect((await rollback(contextOf([1, 2]))).kind).toBe('refused')
    expect(writeEvent).toHaveBeenCalledTimes(2)
  })
})
