// A bug ticket planned on the cheaper model moves to the plan model once, by either route, and never goes back.
import { describe, expect, it, vi } from 'vitest'
import type { SessionKey } from '@/types/hosting'
import type { StageOutcome } from '@/types/stage-session'
import { actionable, diskWith, SCENARIO_REPO, scenarioRig, tickReport } from '../support/scenario'
import { ticketOf } from '../support/tickets'

const AT = '2026-01-01T00:00:00.000Z'
const PLAN = '## Plan\n\n- [ ] do the thing\n'
const MODELS = { plan: 'opus', planLight: 'sonnet', impl: 'sonnet', review: 'sonnet', revise: 'sonnet' }
const ITEMS = [{ number: 52, title: 'ticket', labels: ['port', 'bug'], assignees: ['op'] }]
const handedUp: StageOutcome = { kind: 'completed', detail: null, costUsd: 1, resetsAt: null, worktree: 'removed', operatorJoined: false, handback: { token: 'needs-stronger-model', arg: 'needs a migration' } }

async function started() {
  const fs = await diskWith(ticketOf({ repo: SCENARIO_REPO, ticket: 52, stage: 'plan', status: { kind: 'queued', reason: 'new', since: AT } }))
  const app = await scenarioRig({ fs, items: ITEMS, config: { models: MODELS }, signedIn: true })
  await app.consider(tickReport({ actionable: [actionable(52, 'plan')] }))
  return app
}

const modelsOfRuns = (app: Awaited<ReturnType<typeof started>>) => app.runs.runsOf(SCENARIO_REPO, 'issue', 52).map((run) => run.model).sort()

describe('replan', () => {
  it('a plan session hands the ticket to the plan model, which is offered nothing further', async () => {
    const app = await started()
    const before = app.github.body(52)

    await app.finish('hosted-1' as SessionKey, handedUp)
    await vi.waitFor(() => expect(app.ticket(52)).toMatchObject({ stage: 'plan', status: { kind: 'queued' }, replan: { by: 'agent', reason: 'needs a migration' } }))
    await app.consider(tickReport({ actionable: [actionable(52, 'plan')] }))

    expect(app.stage.launches).toHaveLength(2)
    expect(app.stage.launches[1]).toMatchObject({ model: 'opus', replanReason: 'needs a migration' })
    expect(modelsOfRuns(app)).toEqual(['opus', 'sonnet'])
    expect(app.github.body(52)).toBe(before)
    expect(await app.dispatcher.presentPlan(SCENARIO_REPO, 'run-2', PLAN)).toEqual({ ok: true })
  })

  it('the operator replans from plan review, and no plan is posted', async () => {
    const app = await started()
    const before = app.github.body(52)

    expect(await app.dispatcher.presentPlan(SCENARIO_REPO, 'run-1', PLAN)).toEqual({ ok: true, replanModel: 'opus' })
    expect(await app.dispatcher.replanPlan(SCENARIO_REPO, 'run-1', 'too big')).toEqual({ ok: true })
    await app.stage.handBack('hosted-1' as SessionKey, handedUp)
    await app.consider(tickReport({ actionable: [actionable(52, 'plan')] }))

    expect(app.stage.launches).toHaveLength(2)
    expect(app.stage.launches[1]).toMatchObject({ model: 'opus', replanReason: 'too big' })
    expect(app.ticket(52)?.replan).toMatchObject({ by: 'operator' })
    expect(app.github.body(52)).toBe(before)
  })

  it.each(['retry', 'changes-requested'] as const)('a switched ticket queued as %s stays on the plan model', async (reason) => {
    const replan = { by: 'agent' as const, reason: 'needs a migration', at: AT }
    const fs = await diskWith(ticketOf({ repo: SCENARIO_REPO, ticket: 52, stage: 'plan', status: { kind: 'queued', reason, since: AT }, replan }))
    const app = await scenarioRig({ fs, items: ITEMS, config: { models: MODELS } })

    await app.consider(tickReport({ actionable: [actionable(52, 'plan')] }))

    expect(app.stage.launches[0]).toMatchObject({ model: 'opus' })
  })
})
