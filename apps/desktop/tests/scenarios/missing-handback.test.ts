// A stage session that ends its turn without handing back is nudged once, then lands in Needs you as interrupted.
import { describe, expect, it, vi } from 'vitest'
import { resumedImplSession } from '../support/hosted-stage'

describe('a missing hand-back', () => {
  it('nudges the session once, and a second bare turn ends the run interrupted with its worktree kept', async () => {
    const session = await resumedImplSession({ bareTurns: true })

    await vi.waitFor(() => expect(session.run().interruption).toMatchObject({ reason: 'no-handback' }))

    expect(session.sent).toHaveLength(2)
    expect(JSON.stringify(session.sent[1])).toContain('handback')
    expect(session.run()).toMatchObject({ outcome: 'interrupted', worktree: { path: '/wt/run-1' } })
  })
})
