// A ticket left running on a run that already ended is repaired from what the run recorded.
import { describe, expect, it, vi } from 'vitest'
import type { SessionKey } from '@/types/hosting'
import type { StageOutcome } from '@/types/stage-session'
import { actionable, diskWith, SCENARIO_REPO, scenarioRig, tickReport } from '../support/scenario'
import { ticketOf } from '../support/tickets'

const KEY = 'hosted-1' as SessionKey
const ITEMS = [
  { number: 52, title: 't', labels: ['plan approved'], assignees: ['op'] },
  { number: 8, kind: 'pull-request' as const, title: 't', headRefName: '52-t', assignees: ['op'] },
]
const PLAN_ITEMS = [{ number: 52, title: 't', labels: ['planning'], assignees: ['op'] }]
const outcome = (token: string, arg: string | null): StageOutcome => ({ kind: 'completed', detail: null, costUsd: 1, resetsAt: null, worktree: 'removed', operatorJoined: false, handback: { token, arg } })
const queued = (stage: 'implement' | 'plan') => ticketOf({ repo: SCENARIO_REPO, ticket: 52, stage, status: { kind: 'queued', reason: 'new', since: '2026-01-01T00:00:00.000Z' } })

describe('a ticket left running on an ended run', () => {
  it('settles on the next pass once the grace window has passed', async () => {
    const app = await scenarioRig({ fs: await diskWith(queued('implement')), items: ITEMS })
    await app.consider(tickReport({ actionable: [actionable(52, 'impl')] }))
    await app.stage.handBack(KEY, outcome('pr-opened', '#8'))

    await app.consider(tickReport())
    expect(app.ticket(52)).toMatchObject({ stage: 'implement', status: { kind: 'running' } })

    app.ctx.clock.advance(61_000)
    await app.consider(tickReport())
    await vi.waitFor(() => expect(app.ticket(52)).toMatchObject({ stage: 'review', status: { kind: 'queued' } }))
  })

  it('settles a plan-written run from the plan stored on it', async () => {
    const app = await scenarioRig({ fs: await diskWith(queued('plan')), items: PLAN_ITEMS })
    await app.consider(tickReport({ actionable: [actionable(52, 'plan')] }))
    await app.stage.handBack(KEY, outcome('plan-written', null), { kind: 'read', body: '## Overview\n- the plan' })

    app.ctx.clock.advance(61_000)
    await app.consider(tickReport())
    await vi.waitFor(() => expect(app.ticket(52)).toMatchObject({ stage: 'plan', status: { kind: 'waiting-on-you', gate: 'plan-approval' } }))
  })

  it('moves a plan-written run with no stored plan to Needs you', async () => {
    const app = await scenarioRig({ fs: await diskWith(queued('plan')), items: PLAN_ITEMS })
    await app.consider(tickReport({ actionable: [actionable(52, 'plan')] }))
    await app.stage.handBack(KEY, outcome('plan-written', null))

    app.ctx.clock.advance(61_000)
    await app.consider(tickReport())
    await vi.waitFor(() => expect(app.ticket(52)).toMatchObject({ status: { kind: 'waiting-on-you', gate: 'escalation' } }))
  })
})
