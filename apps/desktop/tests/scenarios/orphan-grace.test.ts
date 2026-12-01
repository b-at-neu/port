// The orphan sweep between a session's exit and its hand-back: no false interruption, while a real death is still marked after the grace window.
import { describe, expect, it, vi } from 'vitest'
import type { SessionKey } from '@/types/hosting'
import type { StageOutcome } from '@/types/stage-session'
import { createInterruptedSweeper } from '@/main/dispatch/stage/sweep'
import { ORPHAN_GRACE_MS } from '@/main/dispatch/stage/stale'
import { actionable, diskWith, SCENARIO_REPO, scenarioRig, snapshotWith, tickReport } from '../support/scenario'
import { ticketOf } from '../support/tickets'

const KEY = 'hosted-1' as SessionKey
const COMPLETED: StageOutcome = { kind: 'completed', detail: null, costUsd: 1, resetsAt: null, worktree: 'removed', operatorJoined: false, handback: { token: 'pr-opened', arg: '#8' } }
const ITEMS = [{ number: 52, title: 't', labels: ['port', 'planApproved'], assignees: ['op'] }]
const QUEUED = ticketOf({ repo: SCENARIO_REPO, ticket: 52, stage: 'implement', status: { kind: 'queued', reason: 'new', since: '2026-01-01T00:00:00.000Z' } })

async function launched() {
  const rig = await scenarioRig({ fs: await diskWith(QUEUED), items: ITEMS })
  await rig.consider(tickReport({ actionable: [actionable(52, 'impl')] }))
  expect(rig.stage.launches).toHaveLength(1)
  const sweeper = createInterruptedSweeper(rig.ctx)
  const sweep = (): Promise<void> => sweeper.consider(snapshotWith(tickReport()), rig.dispatcher.status())
  return { rig, sweep }
}

describe('orphan sweep grace window', () => {
  it('a sweep between session exit and hand-back records no interruption', async () => {
    const { rig, sweep } = await launched()
    rig.stage.end(KEY)
    vi.mocked(rig.ctx.live.watcher.republish).mockClear()
    await sweep()
    rig.ctx.clock.advance(ORPHAN_GRACE_MS - 1)
    await sweep()
    expect(rig.ctx.live.watcher.republish).not.toHaveBeenCalled()
    await rig.finish(KEY, COMPLETED)
    expect(rig.runs.list()).toEqual([])
    expect(rig.runs.runsOf(SCENARIO_REPO, 'issue', 52)).toMatchObject([{ interruption: null }])
  })

  it('a session that died without a hand-back is marked after the grace window', async () => {
    const { rig, sweep } = await launched()
    rig.stage.end(KEY)
    await sweep()
    rig.ctx.clock.advance(ORPHAN_GRACE_MS)
    await sweep()
    expect(rig.runs.list()).toMatchObject([{ reason: 'crash', number: 52, detail: 'the session ended without a hand-back' }])
  })

  it('a live session is never marked', async () => {
    const { rig, sweep } = await launched()
    await sweep()
    rig.ctx.clock.advance(ORPHAN_GRACE_MS * 2)
    await sweep()
    expect(rig.runs.list()).toEqual([])
  })
})
