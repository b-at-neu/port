// A pull request that merges while a refresh session is open: the run ends as superseded, never as an interruption to resume.
import { describe, expect, it } from 'vitest'
import { finishPipelineState } from '@/main/pipeline/state/finish'
import type { SessionKey } from '@/types/hosting'
import type { StageOutcome } from '@/types/stage-session'
import type { Ticket } from '@/utils/pipeline/ticket'
import { diskWith, scenarioRig, SCENARIO_REPO } from '../support/scenario'
import { runOf, ticketAt } from '../support/tickets'
import { readyEntry } from '../support/repo-config'

const refreshing = ticketAt('refresh', { kind: 'running', runId: 'run-1' }, { repo: 'o/a' as Ticket['repo'], ticket: 1, pr: { number: 101, approvedAt: null }, runs: [runOf({ stage: 'refresh', agent: 'impl', item: { kind: 'pull-request', number: 101 } })] })
const ref = { kind: 'pull-request', number: 101 } as const
const refreshed: StageOutcome = { kind: 'completed', detail: null, costUsd: 1, resetsAt: null, worktree: 'removed', operatorJoined: false, handback: { token: 'refreshed', arg: 'clean' } }

describe('a pull request that merges mid-refresh', () => {
  it('marks the ticket done and closes the open run as superseded, with nothing to resume', async () => {
    const rig = await scenarioRig({ fs: await diskWith(refreshing) })

    await finishPipelineState(rig.ctx, readyEntry(), { merged: [101], closed: [], closedPulls: [] }, '/tmp/port-scenario-audit')

    const ticket = rig.ctx.stores.pipelineState.ticket(SCENARIO_REPO, ref)
    expect(ticket?.status.kind).toBe('done')
    expect(ticket?.runs[0]?.interruption?.reason).toBe('superseded-by-merge')
    expect(rig.runs.list()).toEqual([])

    await rig.finish('hosted-1' as SessionKey, refreshed)
    expect(rig.ctx.stores.pipelineState.ticket(SCENARIO_REPO, ref)?.status.kind).toBe('done')
  })
})
