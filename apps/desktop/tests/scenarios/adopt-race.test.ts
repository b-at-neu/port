// A claim whose session is being launched is never adopted: a tick between the claim and the run record must leave the ticket where it is.
import { describe, expect, it, vi } from 'vitest'
import type { TickObservation } from '@/types/tick'
import { boardSnapshot, reconciledItem, repositoryState } from '../support/board-snapshot'
import { actionable, diskWith, SCENARIO_REPO, scenarioRig, tickReport } from '../support/scenario'
import { ticketOf } from '../support/tickets'

const AT = '2026-01-01T00:00:00.000Z'
const ITEMS = [{ number: 52, title: 't', labels: ['port', 'planApproved'], assignees: ['op'] }]
const QUEUED = ticketOf({ repo: SCENARIO_REPO, ticket: 52, stage: 'implement', status: { kind: 'queued', reason: 'new', since: AT } })
const ADOPT: TickObservation = { kind: 'adopt', number: 52, itemKind: 'issue', agent: 'impl', stage: 'implement', handback: { token: 'pr-opened', arg: '#8' }, evidence: 'pr' }

describe('adoption while a launch is in flight', () => {
  it('a tick between the claim and the run record keeps the claim matched and adopts nothing', async () => {
    const rig = await scenarioRig({ fs: await diskWith(QUEUED), items: ITEMS })
    await rig.consider(tickReport())
    const release = rig.stage.holdNextLaunch()
    const launching = rig.consider(tickReport({ actionable: [actionable(52, 'impl')] }))
    await vi.waitFor(() => expect(rig.ticket(52)).toMatchObject({ stage: 'implement', status: { kind: 'running' } }))

    const tick = rig.tickOver(rig.claimedItem(52), '2026-01-01T00:00:05.000Z')
    expect(tick.claims).toMatchObject([{ number: 52, class: 'matched' }])
    expect(tick.observations.filter((o) => o.kind === 'adopt')).toEqual([])

    release()
    await launching
    expect(rig.ticket(52)).toMatchObject({ stage: 'implement', status: { kind: 'running' } })
  })

  it('an adoption computed during the launch and applied after it is skipped', async () => {
    const rig = await scenarioRig({ fs: await diskWith(QUEUED), items: ITEMS })
    await rig.consider(tickReport({ actionable: [actionable(52, 'impl')] }))
    expect(rig.stage.launches).toHaveLength(1)

    const item = reconciledItem({ number: 52, kind: 'issue' })
    await rig.dispatcher.consider(boardSnapshot([repositoryState([item])], undefined, { tick: [tickReport({ observations: [ADOPT] })] }))
    expect(rig.ticket(52)).toMatchObject({ stage: 'implement', status: { kind: 'running' } })
  })

  it('a launch that fails leaves nothing live behind', async () => {
    const rig = await scenarioRig({ fs: await diskWith(QUEUED), items: ITEMS })
    vi.spyOn(rig.stage.launcher, 'launch').mockResolvedValueOnce({ ok: false, kind: 'failed', cause: 'worktree', message: 'no worktree' })
    await rig.consider(tickReport({ actionable: [actionable(52, 'impl')] }))
    const sl = rig.dispatcher.stageLiveness(SCENARIO_REPO)
    expect(sl !== 'unknown' ? sl?.live : undefined).not.toContain('impl #52')
  })
})
