// A manual Stop on an in-progress stage session ends the turn, not the run.
import { describe, expect, it, vi } from 'vitest'
import { resumedImplSession } from '../support/hosted-stage'

describe('stop-turn', () => {
  it('a stop with a queued message keeps the session open and delivers the message as the next turn', async () => {
    const session = await resumedImplSession({ stopping: true })

    session.hostedStore.send(session.sessionKey, 'next message')

    await session.hostedStore.interrupt(session.sessionKey)
    await vi.waitFor(() => expect(session.hostedStore.snapshotOf(session.sessionKey)?.lastResult?.stoppedByOperator).toBe(true))

    expect(session.run().outcome).toBeNull()
    expect(session.run().interruption).toBeNull()

    await vi.waitFor(() => expect(session.sent).toHaveLength(2))
  })

  it('a stop with nothing queued keeps the session open in ready', async () => {
    const session = await resumedImplSession({ stopping: true })

    await session.hostedStore.interrupt(session.sessionKey)

    await vi.waitFor(() => {
      const snap = session.hostedStore.snapshotOf(session.sessionKey)
      expect(snap?.phase).toBe('ready')
      expect(snap?.lastResult?.stoppedByOperator).toBe(true)
    })

    expect(session.run().outcome).toBeNull()
    expect(session.run().interruption).toBeNull()
  })

  it('closing the session after a stop ends the run as interrupted', async () => {
    const session = await resumedImplSession({ stopping: true })

    await session.hostedStore.interrupt(session.sessionKey)
    await vi.waitFor(() => expect(session.hostedStore.snapshotOf(session.sessionKey)?.lastResult?.stoppedByOperator).toBe(true))

    await session.hostedStore.close(session.sessionKey)
    await vi.waitFor(() => expect(session.run().interruption?.reason).toBe('stopped'))

    expect(session.run().outcome).toBe('interrupted')
  })
})
