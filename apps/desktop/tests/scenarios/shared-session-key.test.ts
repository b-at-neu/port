// Two runs that persist the same session key settle independently: a hand-back belongs to the run that produced it.
import { describe, expect, it, vi } from 'vitest'
import type { SessionKey } from '@/types/hosting'
import type { StageOutcome } from '@/types/stage-session'
import { actionable, diskWith, SCENARIO_REPO, scenarioRig, tickReport } from '../support/scenario'
import { runOf, ticketOf } from '../support/tickets'

const AT = '2026-01-01T00:00:00.000Z'
const PLAN = '## Plan\n\n- [ ] do the thing\n'
const KEY = 'hosted-1' as SessionKey
const handback = (kind: StageOutcome['kind'], token: string, arg: string | null): StageOutcome => ({ kind, detail: null, costUsd: 1, resetsAt: null, worktree: 'removed', operatorJoined: false, handback: { token, arg } }) as StageOutcome
const ITEMS = [
  { number: 51, title: 'old', labels: ['port'], assignees: ['op'] },
  { number: 52, title: 'new', labels: ['port'], assignees: ['op'] },
]

const oldRun = runOf({ id: 'run-old', stage: 'review', agent: 'review', item: { kind: 'issue', number: 51 }, sessionKey: KEY, endedAt: AT, outcome: 'completed', handback: { token: 'approved', arg: null } })
const oldTicket = ticketOf({ repo: SCENARIO_REPO, ticket: 51, stage: 'review', status: { kind: 'queued', reason: 'new', since: AT }, runs: [oldRun] })

describe('two runs sharing a session key', () => {
  it('a plan hand-back settles the newer run and leaves the older one untouched', async () => {
    const fs = await diskWith(oldTicket, ticketOf({ repo: SCENARIO_REPO, ticket: 52, stage: 'plan', status: { kind: 'queued', reason: 'new', since: AT } }))
    const app = await scenarioRig({ fs, items: ITEMS })
    const before = app.ticket(51)

    await app.consider(tickReport({ actionable: [actionable(52, 'plan')] }))
    await app.finish(KEY, handback('completed', 'plan-written', null), { kind: 'read', body: PLAN })

    await vi.waitFor(() => expect(app.ticket(52)).toMatchObject({ stage: 'plan', status: { kind: 'waiting-on-you', gate: 'plan-approval' } }))
    expect(app.github.body(52)).toBe(PLAN)
    expect(app.ticket(51)).toEqual(before)
  })

  it('a resumed turn clears the block on the newer run only', async () => {
    const fs = await diskWith(oldTicket, ticketOf({ repo: SCENARIO_REPO, ticket: 52, stage: 'implement', status: { kind: 'queued', reason: 'new', since: AT } }))
    const app = await scenarioRig({ fs, items: ITEMS })
    const before = app.ticket(51)

    await app.consider(tickReport({ actionable: [actionable(52, 'impl')] }))
    app.dispatcher.recordOutcome(SCENARIO_REPO, 'run-1', handback('blocked', 'blocked', null), null)
    await vi.waitFor(() => expect(app.ticket(52)).toMatchObject({ status: { kind: 'blocked' } }))

    app.dispatcher.recordResumedTurn(SCENARIO_REPO, 'run-1')
    await vi.waitFor(() => expect(app.ticket(52)).toMatchObject({ status: { kind: 'running' } }))
    expect(app.ticket(51)).toEqual(before)
  })
})
