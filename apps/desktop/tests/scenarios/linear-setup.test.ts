// A Linear repository dispatches only while its team passes the setup check.
import { describe, expect, it } from 'vitest'
import type { LinearSetupGate, LinearSetupResult } from '@/types/linear'
import { actionable, diskWith, SCENARIO_REPO, scenarioRig, tickReport } from '../support/scenario'
import { ticketOf } from '../support/tickets'

const AT = '2026-01-01T00:00:00.000Z'
const ITEMS = [{ number: 52, title: 'first', labels: ['port', 'planApproved'], assignees: ['op'] }]
const queued = ticketOf({ repo: SCENARIO_REPO, ticket: 52, stage: 'implement', status: { kind: 'queued', reason: 'new', since: AT } })

const FAILED: LinearSetupResult = { kind: 'failed', team: 'ENG', checkedAt: AT, warnings: [], problems: [{ kind: 'state-missing', team: 'ENG', name: 'Revising', message: 'No state called Revising on team ENG.' }] }
const UNAVAILABLE: LinearSetupResult = { kind: 'unavailable', team: 'ENG', checkedAt: AT, message: 'timed out' }
const PASSED: LinearSetupResult = { kind: 'passed', team: 'ENG', checkedAt: AT, warnings: [] }

function gateGiving(current: { result: LinearSetupResult }): LinearSetupGate {
  return { verdict: () => Promise.resolve(current.result), run: () => Promise.resolve(current.result), invalidate: () => undefined, failed: () => undefined }
}

describe('Linear setup gate', () => {
  it('launches nothing while the team fails, and everything once it passes', async () => {
    const current = { result: FAILED as LinearSetupResult }
    const app = await scenarioRig({ fs: await diskWith(queued), items: ITEMS, tracker: 'linear', linearSetup: gateGiving(current) })

    await app.consider(tickReport({ actionable: [actionable(52, 'impl')] }))
    expect(app.stage.launches).toHaveLength(0)
    expect(app.dispatcher.status()).toMatchObject([{ state: { kind: 'linear-setup-failed', team: 'ENG', problems: ['No state called Revising on team ENG.'] } }])

    current.result = PASSED
    await app.consider(tickReport({ actionable: [actionable(52, 'impl')] }))
    expect(app.stage.launches).toHaveLength(1)
  })

  it('launches nothing while the check cannot run', async () => {
    const app = await scenarioRig({ fs: await diskWith(queued), items: ITEMS, tracker: 'linear', linearSetup: gateGiving({ result: UNAVAILABLE }) })

    await app.consider(tickReport({ actionable: [actionable(52, 'impl')] }))

    expect(app.stage.launches).toHaveLength(0)
    expect(app.dispatcher.status()).toMatchObject([{ state: { kind: 'linear-setup-unavailable', message: 'timed out' } }])
  })
})
