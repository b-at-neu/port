// A repository whose config version holds dispatch launches nothing; one that only has an upgrade available runs as it is.
import { describe, expect, it } from 'vitest'
import type { RepoCompatibility } from '@/utils/repos'
import { actionable, diskWith, scenarioRig, SCENARIO_REPO, tickReport } from '../support/scenario'
import { ticketOf } from '../support/tickets'

const AT = '2026-01-01T00:00:00.000Z'
const ITEMS = [{ number: 52, title: 'first', labels: ['port', 'planApproved'], assignees: ['op'] }]
const queued = ticketOf({ repo: SCENARIO_REPO, ticket: 52, stage: 'implement', status: { kind: 'queued', reason: 'new', since: AT } })

const compat = (state: RepoCompatibility['state'], repoVersion: RepoCompatibility['repoVersion']): RepoCompatibility => ({ state, repoVersion, appVersion: '1.6' })

describe('version hold', () => {
  it.each([
    { name: 'upgrade required', compatibility: compat('upgrade-required', '0.0'), launches: 0, state: { kind: 'held', cause: 'upgrade-required' } },
    { name: 'update port', compatibility: compat('update-port', '1.8'), launches: 0, state: { kind: 'held', cause: 'update-port' } },
    { name: 'upgrade available', compatibility: compat('upgrade-available', '1.4'), launches: 1, state: null },
    { name: 'ready', compatibility: compat('ready', '1.6'), launches: 1, state: null },
  ])('$name', async ({ compatibility, launches, state }) => {
    const app = await scenarioRig({ fs: await diskWith(queued), items: ITEMS, compatibility })

    await app.consider(tickReport({ actionable: [actionable(52, 'impl')] }))

    expect(app.stage.launches).toHaveLength(launches)
    if (state !== null) expect(app.dispatcher.status()).toMatchObject([{ state }])
  })
})
