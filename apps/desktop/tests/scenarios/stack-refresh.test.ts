import { describe, expect, it } from 'vitest'
import { finishPipelineState } from '@/main/pipeline/state/finish'
import type { Ticket } from '@/utils/pipeline/ticket'
import { reconciledItem } from '../support/board-snapshot'
import { readyEntry } from '../support/repo-config'
import { diskWith, scenarioRig, SCENARIO_REPO } from '../support/scenario'
import { queuedAt, ticketAt } from '../support/tickets'

const repo = 'o/a' as Ticket['repo']
const lower = ticketAt('review', queuedAt(), { repo, ticket: 1, pr: { number: 101, approvedAt: null } })
const upper = ticketAt('review', queuedAt(), { repo, ticket: 2, pr: { number: 102, approvedAt: null }, stackedOn: 1, stackBaseOid: 'lower-tip' })
const upperRef = { kind: 'pull-request', number: 102 } as const

describe('a two-layer stack whose bottom merges', () => {
  it('restacks the upper layer, then refreshes it onto the integration branch from the old base tip', async () => {
    const rig = await scenarioRig({ fs: await diskWith(lower, upper) })
    const store = rig.ctx.stores.pipelineState

    await finishPipelineState(rig.ctx, readyEntry(), { merged: [101], closed: [], closedPulls: [] }, '/tmp/port-scenario-audit')
    expect(store.ticket(SCENARIO_REPO, upperRef)).toMatchObject({ stackedOn: null, stackBaseOid: null, stackDropOid: 'lower-tip', stage: 'review' })

    const restacked = store.ticket(SCENARIO_REPO, upperRef)
    const item = reconciledItem({ kind: 'pull-request', number: 102, assignees: ['op'], headRefOid: 'upper-head', mergeable: 'MERGEABLE', stackBase: { oid: 'integration-tip', status: 'DIVERGED' }, ticket: restacked })
    const report = rig.tickOver(item, '2026-01-01T00:00:00.000Z')
    expect(report.observations).toContainEqual(expect.objectContaining({ kind: 'refresh', number: 102, cause: 'stack-base' }))
  })
})
