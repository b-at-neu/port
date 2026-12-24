// Two halves of the startup-reset + sweeper-race bug:
// 1. Startup no-reset: 'unknown' liveness holds every interrupted claim as matched so no liveness-reset fires.
// 2. Sweeper race guard: clearEntry skips any worktree a live session holds.
import { describe, expect, it } from 'vitest'
import { createInterruptedSweeper } from '@/main/dispatch/stage/sweep'
import { boardSnapshot, reconciledItem, repositoryState } from '../support/board-snapshot'
import { actionable, diskWith, SCENARIO_REPO, scenarioRig, tickReport } from '../support/scenario'
import { ticketAt, ticketOf } from '../support/tickets'

const AT = '2026-01-01T00:00:00.000Z'
const ITEMS = [{ number: 52, title: 'ticket', labels: ['port', 'planApproved'], assignees: ['op'] }]
const QUEUED = ticketOf({ repo: SCENARIO_REPO, ticket: 52, stage: 'implement', status: { kind: 'queued', reason: 'new', since: AT } })

describe('startup no-reset', () => {
  it('stageLiveness is unknown before the first consider, keeping interrupted claims matched', async () => {
    const app = await scenarioRig({ fs: await diskWith(QUEUED), items: ITEMS })

    // ownershipRead is false before consider(), so stageLiveness returns 'unknown'
    expect(app.dispatcher.stageLiveness(SCENARIO_REPO)).toBe('unknown')

    // A tick with 'unknown' liveness holds every running claim as matched — no liveness-reset fires
    const tick = app.tickOver(app.claimedItem(52), '2026-01-01T01:00:00.000Z')
    expect(tick.claims).toMatchObject([{ number: 52, class: 'matched' }])
    expect(tick.observations.filter((o) => o.kind === 'liveness-reset')).toEqual([])
  })

  it('after the first consider, stageLiveness reflects real ownership and is no longer unknown', async () => {
    const app = await scenarioRig({ fs: await diskWith(QUEUED), items: ITEMS })

    await app.consider(tickReport())

    // ownershipRead is now true; app owns this repo, so stageLiveness returns a live/interrupted object
    const liveness = app.dispatcher.stageLiveness(SCENARIO_REPO)
    expect(liveness).not.toBe('unknown')
    expect(liveness).not.toBeNull()
    expect(typeof liveness).toBe('object')
  })
})

describe('sweeper race guard', () => {
  it('clearEntry skips a worktree that a non-ended session holds', async () => {
    const rig = await scenarioRig({ fs: await diskWith(QUEUED), items: ITEMS })

    // Launch a session — scripted stage creates a session at /wt/1 in the hosted store (phase: streaming)
    await rig.consider(tickReport({ actionable: [actionable(52, 'impl')] }))
    expect(rig.stage.launches).toHaveLength(1)

    // Interrupt the run to place it in runs.list() — simulates a usage-limit hit
    await rig.runs.interrupt(SCENARIO_REPO, 'run-1', { reason: 'usage-limit', detail: null, resetsAt: AT, costUsd: null, outcome: null })
    expect(rig.runs.list()).toHaveLength(1)

    const sweeper = createInterruptedSweeper(rig.ctx)

    // Snapshot where the ticket appears moved-on (waiting-on-you, same stage), so staleInterrupted wants to clear it
    const movedOn = repositoryState(
      [reconciledItem({ number: 52, ticket: ticketAt('implement', { kind: 'waiting-on-you', gate: 'escalation', detail: '' }, { ticket: 52 }) })],
      {},
      AT,
    )
    await sweeper.consider(boardSnapshot([movedOn]), rig.dispatcher.status())

    // Live-worktree guard stopped the removal — the entry is still in runs.list()
    expect(rig.runs.list()).toHaveLength(1)
  })
})
