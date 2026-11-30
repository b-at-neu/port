import { describe, expect, it } from 'vitest'
import { finishPipelineState } from '@/main/pipeline/state/finish'
import type { Ticket } from '@/utils/pipeline/ticket'
import { reconciledItem } from '../support/board-snapshot'
import { readyEntry } from '../support/repo-config'
import { diskWith, scenarioRig, SCENARIO_REPO } from '../support/scenario'
import { queuedAt, ticketAt } from '../support/tickets'

const repo = 'o/a' as Ticket['repo']
const bottom = ticketAt('review', queuedAt(), { repo, ticket: 1, pr: { number: 101, approvedAt: null } })
const middle = ticketAt('review', queuedAt(), { repo, ticket: 2, pr: { number: 102, approvedAt: null }, stackedOn: 1 })
const top = ticketAt('review', queuedAt(), { repo, ticket: 3, pr: { number: 103, approvedAt: null }, stackedOn: 2, stackBaseOid: 'mid-tip' })
const topRef = { kind: 'pull-request', number: 103 } as const
const closed = { closed: [{ kind: 'pull-request' as const, number: 102 }], merged: [], closedPulls: [{ number: 102, baseRefName: '1-bottom', headRefOid: 'mid-tip' }] }
const audit = '/tmp/port-scenario-audit'
const items = [101, 102, 103].map((number) => ({ number, kind: 'pull-request' as const }))

describe('a three-layer stack whose middle pull request closes unmerged', () => {
  it('retargets the top onto the bottom, then refreshes it past the closed tip', async () => {
    const rig = await scenarioRig({ fs: await diskWith(bottom, middle, top), items })
    const store = rig.ctx.stores.pipelineState

    await finishPipelineState(rig.ctx, readyEntry(), closed, audit)
    expect(rig.github.base(103)).toBe('1-bottom')
    expect(store.ticket(SCENARIO_REPO, topRef)).toMatchObject({ stackedOn: 1, stackDropOid: 'mid-tip' })
    expect(store.ticket(SCENARIO_REPO, { kind: 'pull-request', number: 102 })).toBeNull()

    const retargeted = store.ticket(SCENARIO_REPO, topRef)
    const item = reconciledItem({ kind: 'pull-request', number: 103, assignees: ['op'], headRefOid: 'top-head', mergeable: 'MERGEABLE', stackBase: { oid: 'bottom-tip', status: 'AHEAD' }, ticket: retargeted })
    expect(rig.tickOver(item, '2026-01-01T00:00:00.000Z').observations).toContainEqual(expect.objectContaining({ kind: 'refresh', number: 103, cause: 'stack-base' }))
  })

  it('leaves the top alone and keeps the closed middle to retry when the base write fails', async () => {
    const rig = await scenarioRig({ fs: await diskWith(bottom, middle, top), items })
    const store = rig.ctx.stores.pipelineState
    rig.github.failWrites(103, 'HTTP 422')

    await finishPipelineState(rig.ctx, readyEntry(), closed, audit)
    expect(store.ticket(SCENARIO_REPO, topRef)).toMatchObject({ stackedOn: 2, stackDropOid: null })
    expect(store.ticket(SCENARIO_REPO, { kind: 'pull-request', number: 102 })).not.toBeNull()
  })
})
