import { describe, expect, it, vi } from 'vitest'
import { createInterruptedSweeper } from '@/main/dispatch/stage/sweep'
import { NETWORK_RETRY_LIMIT } from '@/main/dispatch/stage/stale'
import type { AppContext } from '@/main/app/context'
import type { RepositoryState } from '@/types/state'
import { boardSnapshot, repositoryState } from '../support/board-snapshot'
import { actionable, diskWith, SCENARIO_REPO, scenarioRig, tickReport } from '../support/scenario'
import { ticketOf } from '../support/tickets'

const PAST = '2025-12-31T00:00:00.000Z'
const ITEMS = [52, 53].map((number) => ({ number, title: 'ticket', labels: ['port', 'planApproved'], assignees: ['op'] }))

const UNREADABLE: RepositoryState = {
  ok: false,
  repoId: SCENARIO_REPO,
  repo: 'o/a',
  displayName: 'o/a',
  reason: 'github-unavailable',
  kind: 'unauthenticated',
  message: 'signed out',
  freshness: { github: { unavailable: 'signed out' }, itemStates: { unavailable: 'signed out' }, sessions: { at: PAST }, worktrees: { at: PAST }, denials: { at: PAST } },
}

describe('a repository the snapshot could not read', () => {
  it('leaves due entries alone, and resumes the usage-limit one after a good read', async () => {
    const queued = [52, 53].map((ticket) => ticketOf({ repo: SCENARIO_REPO, ticket, stage: 'implement', status: { kind: 'queued', reason: 'new', since: PAST } }))
    const rig = await scenarioRig({ fs: await diskWith(...queued), items: ITEMS })
    await rig.consider(tickReport({ actionable: [actionable(52, 'impl')] }))
    const [launched] = rig.runs.runsOf(SCENARIO_REPO, 'issue', 52)
    if (launched === undefined) throw new Error('#52 did not launch')
    await rig.runs.start(SCENARIO_REPO, { ...launched, id: 'run-net', item: { kind: 'issue', number: 53 }, worktree: { path: '/wt/net', branch: null, baseSha: 'abc' }, networkRetries: NETWORK_RETRY_LIMIT })
    await rig.runs.interrupt(SCENARIO_REPO, 'run-1', { reason: 'usage-limit', detail: null, resetsAt: PAST, costUsd: null, outcome: null })
    await rig.runs.interrupt(SCENARIO_REPO, 'run-net', { reason: 'network', detail: null, resetsAt: PAST, costUsd: null, outcome: null })
    const due = rig.runs.list()
    expect(due).toHaveLength(2)

    type Resume = (request: { readonly entry: { readonly id: string } }) => Promise<{ ok: true; sessionKey: string }>
    const resume = vi.fn<Resume>(() => Promise.resolve({ ok: true, sessionKey: 'hosted-9' }))
    Object.assign(rig.ctx.live.stageLauncher, { resume: resume as unknown as AppContext['live']['stageLauncher']['resume'] })
    const sweeper = createInterruptedSweeper(rig.ctx)

    await sweeper.consider(boardSnapshot([UNREADABLE]), rig.dispatcher.status())
    expect(rig.runs.list()).toEqual(due)
    expect(resume).not.toHaveBeenCalled()

    const items = [52, 53].map((number) => rig.claimedItem(number))
    await sweeper.consider(boardSnapshot([repositoryState(items)]), rig.dispatcher.status())
    expect(resume.mock.calls.map(([request]) => request.entry.id)).toEqual(['run-1'])
  })
})
