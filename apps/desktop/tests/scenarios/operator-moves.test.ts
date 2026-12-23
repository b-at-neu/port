// The operator's per-ticket moves over a ticket with a stage in flight: hold, resume and override each end the live session exactly once and leave the right agent to start.
import { describe, expect, it } from 'vitest'
import type { SessionKey } from '@/types/hosting'
import { SETTLE_GRACE_MS } from '@/main/dispatch/records'
import { callAction } from '../support/context'
import { actionable, diskWith, SCENARIO_REPO, scenarioRig, tickReport } from '../support/scenario'
import { reconciledItem } from '../support/board-snapshot'
import { ticketOf } from '../support/tickets'

const AT = '2026-01-01T00:00:00.000Z'
const ITEMS = [{ number: 52, title: 'first', labels: ['port', 'planApproved'], assignees: ['op'] }]
const queued = ticketOf({ repo: SCENARIO_REPO, ticket: 52, stage: 'implement', status: { kind: 'queued', reason: 'new', since: AT } })
const RUNNING = { stage: 'implement', status: { kind: 'running', runId: null } } as const

describe('operator moves', () => {
  it('a running ticket held, resumed, then overridden ends one session each time and starts the right agent', async () => {
    const app = await scenarioRig({ fs: await diskWith(queued), items: ITEMS })
    await app.consider(tickReport({ actionable: [actionable(52, 'impl')] }))
    expect(app.stage.launches).toHaveLength(1)
    app.showBoard(app.claimedItem(52))
    const target = { repoId: SCENARIO_REPO, kind: 'issue', number: 52 } as const

    const held = await callAction(app.ctx, 'item.action', { ...target, action: 'hold', expected: RUNNING })
    expect(held).toMatchObject({ ok: true, ended: true })
    expect(app.stage.closed).toEqual(['hosted-1'])
    expect(app.ticket(52)).toMatchObject({ stage: 'implement', status: { kind: 'held', on: 'paused', detail: 'retry' } })

    const resumed = await callAction(app.ctx, 'item.action', { ...target, action: 'resume', expected: { stage: 'implement', status: { kind: 'held' } } })
    expect(resumed).toMatchObject({ ok: true, ended: false })
    expect(app.ticket(52)).toMatchObject({ stage: 'implement', status: { kind: 'queued', reason: 'retry' } })
    await app.consider(tickReport({ actionable: [actionable(52, 'impl')] }))
    expect(app.stage.launches).toHaveLength(1)
    app.ctx.clock.advance(SETTLE_GRACE_MS)
    await app.consider(tickReport({ actionable: [actionable(52, 'impl')] }))
    expect(app.stage.launches).toHaveLength(2)
    expect(app.stage.launches[1]).toMatchObject({ agent: 'impl' })

    const overridden = await callAction(app.ctx, 'item.override', { ...target, to: 'plan', expected: RUNNING })
    expect(overridden).toMatchObject({ ok: true, ended: true, startsNow: true })
    expect(app.stage.closed).toEqual(['hosted-1', 'hosted-2'] as SessionKey[])
    expect(app.ticket(52)).toMatchObject({ stage: 'plan', status: { kind: 'queued', reason: 'new' } })
    await app.consider(tickReport({ actionable: [actionable(52, 'plan')] }))
    expect(app.stage.launches[2]).toMatchObject({ agent: 'plan' })
  })

  it('override to merge posts a merge-approved comment naming the viewer', async () => {
    const prItem = { number: 65, kind: 'pull-request' as const, title: 'my pr', labels: ['port', 'approved'], assignees: ['op'] }
    const ticket = ticketOf({ repo: SCENARIO_REPO, ticket: 65, stage: 'review', status: { kind: 'waiting-on-you', gate: 'escalation', detail: '' }, pr: { number: 65, approvedAt: null } })
    const item = reconciledItem({ number: 65, kind: 'pull-request', ticket, reviews: [], comments: [], reviewCycleCount: 1, headRefOid: 'sha65' })
    const app = await scenarioRig({ fs: await diskWith(ticket), items: [prItem] })
    app.showBoard(item)

    const result = await callAction(app.ctx, 'item.override', { repoId: SCENARIO_REPO, kind: 'pull-request', number: 65, to: 'merge', expected: { stage: 'review', status: { kind: 'waiting-on-you', gate: 'escalation' } } })
    expect(result).toMatchObject({ ok: true })
    const comments = app.github.comments(65)
    expect(comments).toHaveLength(1)
    expect(comments[0]).toBe('## Approved for merge\nApproved by @op in port.')
  })

  it('override to a non-merge stage posts no approval comment', async () => {
    const app = await scenarioRig({ fs: await diskWith(queued), items: ITEMS })
    await app.consider(tickReport({ actionable: [actionable(52, 'impl')] }))
    app.showBoard(app.claimedItem(52))

    const result = await callAction(app.ctx, 'item.override', { repoId: SCENARIO_REPO, kind: 'issue', number: 52, to: 'plan', expected: RUNNING })
    expect(result).toMatchObject({ ok: true })
    expect(app.github.comments(52)).toHaveLength(0)
  })

  it('a stale view refuses without ending a session', async () => {
    const app = await scenarioRig({ fs: await diskWith(queued), items: ITEMS })
    await app.consider(tickReport({ actionable: [actionable(52, 'impl')] }))
    app.showBoard(app.claimedItem(52))
    const target = { repoId: SCENARIO_REPO, kind: 'issue', number: 52 } as const
    const stale = { stage: 'review', status: { kind: 'running', runId: null } } as const

    expect(await callAction(app.ctx, 'item.action', { ...target, action: 'hold', expected: stale })).toMatchObject({ ok: false, reason: 'moved' })
    expect(await callAction(app.ctx, 'item.override', { ...target, to: 'plan', expected: stale })).toMatchObject({ ok: false, reason: 'moved' })
    expect(app.stage.closed).toEqual([])
    expect(app.ticket(52)).toMatchObject({ status: { kind: 'running' } })
  })
})
