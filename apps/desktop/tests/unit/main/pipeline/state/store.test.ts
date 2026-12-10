import { describe, expect, it, vi } from 'vitest'
import { pathOps } from '@/main/platform/paths'
import { FILE_VERSION } from '@/main/pipeline/state/model'
import { createPipelineStateStore } from '@/main/pipeline/state/store'
import type { TicketEvent } from '@/types/stage-labels'
import type { FileResult } from '@/types/platform'
import type { RepoId } from '@/utils/repos'
import v1 from '../../../../fixtures/pipeline-state/v1.json'
import dispatch from '../../../../fixtures/pipeline-state/v2/dispatch.json'
import denials from '../../../../fixtures/pipeline-state/v2/stage-denials.json'
import v2 from '../../../../fixtures/pipeline-state/v2/pipeline-state.json'
import sessions from '../../../../fixtures/pipeline-state/v2/stage-sessions.json'
import { reconciledItem, repositoryState } from '../../../../support/board-snapshot'
import { AT, memoryStore, STATE_PATH, storeCtx, USER_DATA } from '../../../../support/state-store'
import { recordingTelemetry } from '../../../../support/telemetry'
import { runOf, ticketOf } from '../../../../support/tickets'
import { CATALOG } from '@/utils/telemetry/catalog'

const REPO = 'repo-a' as RepoId
const READY = repositoryState([reconciledItem({ number: 7, ticket: ticketOf({ ticket: 7, stage: 'plan', status: { kind: 'queued', reason: 'new', since: AT } }) })])
const ISSUE = { kind: 'issue' as const, number: 7 }
const CLAIM: TicketEvent = { kind: 'claim', stage: 'plan' }

const LEGACY = { dispatch: pathOps.join(USER_DATA, 'dispatch.json'), sessions: pathOps.join(USER_DATA, 'stage-sessions.json'), denials: pathOps.join(USER_DATA, 'stage-denials.json') }

interface RigOptions {
  readonly file?: FileResult<unknown>
  /** The raw JSON of an old run file, by path; a path left out is missing. */
  readonly legacy?: Readonly<Record<string, unknown>>
  readonly write?: () => Promise<FileResult<void>>
}

function rig(options: RigOptions = {}) {
  const writes: unknown[] = []
  const removed: string[] = []
  const store = createPipelineStateStore(
    storeCtx({
      readJson: <T>(path: string) => {
        if (path === STATE_PATH) return Promise.resolve((options.file ?? { ok: false, kind: 'not-found', message: 'missing' }) as FileResult<T>)
        const held = options.legacy?.[path]
        return Promise.resolve((held === undefined ? { ok: false, kind: 'not-found', message: 'missing' } : { ok: true, value: held }) as FileResult<T>)
      },
      writeJsonAtomic: (_path, value) => {
        writes.push(value)
        return options.write?.() ?? Promise.resolve({ ok: true, value: undefined })
      },
      remove: (path) => {
        removed.push(path)
        return Promise.resolve({ ok: true, value: undefined })
      },
    }),
  )
  return { store, writes, removed }
}

describe('createPipelineStateStore — loading', () => {
  it('starts empty on a missing, malformed or newer-version file', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    for (const file of [undefined, { ok: true as const, value: '{' }, { ok: true as const, value: { version: 9, dispatch: {}, repositories: {} } }, { ok: false as const, kind: 'io' as const, message: 'denied' }]) {
      const { store } = rig({ file })
      await store.ready
      expect(store.view(REPO)).toEqual({ kind: 'unseeded' })
    }
    error.mockRestore()
  })

  it('is unseeded until a repository is seeded, then the store, which survives a restart', async () => {
    const first = rig()
    await first.store.seed(REPO, READY)
    expect(first.store.view(REPO)).toMatchObject({ kind: 'store', items: [{ number: 7 }] })

    const restarted = rig({ file: { ok: true, value: first.writes.at(-1) } })
    await restarted.store.ready
    expect(restarted.store.view(REPO)).toMatchObject({ kind: 'store', items: [{ number: 7 }] })
  })

  it('loads a version-3 file with run denials as the current version, written once, with the denials gone', async () => {
    const ticket = ticketOf({ ticket: 7, repo: REPO, runs: [runOf({ id: 'run-1', endedAt: AT, outcome: 'completed' })] })
    const denial = { id: 'd1', toolName: 'Bash', inputSummary: 'x', rule: 'r', at: AT }
    const v3 = { version: 3, dispatch: {}, repositories: { [REPO]: { seededAt: AT, tickets: { '7': { ...ticket, runs: ticket.runs.map((run) => ({ ...run, denials: [denial] })) } } } } }
    const { store, writes } = rig({ file: { ok: true, value: v3 } })
    await store.ready
    expect(writes).toHaveLength(1)
    expect(writes[0]).toEqual({ version: FILE_VERSION, dispatch: {}, repositories: { [REPO]: { seededAt: AT, tickets: { '7': ticket } } } })
    expect(store.ticket(REPO, ISSUE)?.runs[0]).not.toHaveProperty('denials')
  })

  it('loads a version-1 file as the current version, and writes the migrated file back', async () => {
    const { store, writes } = rig({ file: { ok: true, value: v1 } })
    await store.ready
    expect(writes).toHaveLength(1)
    expect(writes[0]).toMatchObject({ version: FILE_VERSION, dispatch: {}, repositories: { 'repo-a': { tickets: { '101': { pr: { number: 201 } } } } } })
    expect(store.ticket('repo-a' as RepoId, { kind: 'pull-request', number: 201 })?.ticket).toBe(101)
    expect(store.tracked('repo-b' as RepoId)?.map((ref) => ref.number)).toEqual([5, 6, 7])
  })

  it('reads a version-1 file that cannot be migrated as empty, and leaves it unwritten', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { store, writes } = rig({ file: { ok: true, value: { version: 1, repositories: 'junk' } } })
    await store.ready
    expect(store.view(REPO)).toEqual({ kind: 'unseeded' })
    expect(writes).toEqual([])
    error.mockRestore()
  })
})

describe('createPipelineStateStore — version 2 and its run files', () => {
  const legacy = { [LEGACY.dispatch]: dispatch, [LEGACY.sessions]: sessions, [LEGACY.denials]: denials }

  it('loads them as the current version, and deletes the old files, the denials file included, only once the new one is written', async () => {
    const { store, writes, removed } = rig({ file: { ok: true, value: v2 }, legacy })
    await store.ready
    expect(writes[0]).toMatchObject({ version: FILE_VERSION, dispatch: { 'repo-a': { state: 'dispatching' } } })
    expect(removed.sort()).toEqual(Object.values(LEGACY).sort())
    expect(store.runStates()['repo-b']).toMatchObject({ state: 'draining' })
    expect(store.ticket('repo-a' as RepoId, { kind: 'issue', number: 999 })?.runs.map((run) => run.id)).toEqual(['run-orphan'])
  })

  it('keeps the old files when the migrated file cannot be written back', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { store, removed } = rig({ file: { ok: true, value: v2 }, legacy, write: () => Promise.resolve({ ok: false, kind: 'io', message: 'disk full' }) })
    await store.ready
    expect(removed).toEqual([])
    error.mockRestore()
  })

  it('deletes nothing for a file already at version 3, or one that was never migrated', async () => {
    const written = rig({ file: { ok: true, value: v2 }, legacy })
    await written.store.ready
    const reload = rig({ file: { ok: true, value: written.writes[0] }, legacy })
    await reload.store.ready
    expect(reload.removed).toEqual([])
    const missing = rig({ legacy })
    await missing.store.ready
    expect(missing.removed).toEqual([])
  })

  it('marks a run that was open at boot crash, in one write after the migrated file', async () => {
    const { store, writes } = rig({ file: { ok: true, value: v2 }, legacy })
    await store.ready
    expect(writes).toHaveLength(2)
    expect(JSON.stringify(writes[0])).not.toContain('"crash"')
    expect(JSON.stringify(writes[1])).toContain('"crash"')
    expect(store.ticket('repo-a' as RepoId, { kind: 'issue', number: 101 })?.runs[0]).toMatchObject({ id: 'run-live', interruption: { reason: 'crash' } })
  })
})

describe('createPipelineStateStore — runs', () => {
  const claimed = () => ticketOf({ ticket: 7, repo: REPO, stage: 'implement', status: { kind: 'running', runId: null } })

  it('starts a run on its ticket, binds the claim, and applies a change to it by id', async () => {
    const { store, writes } = memoryStore(REPO, { tickets: [claimed()] })
    await store.ready
    expect(await store.startRun(REPO, runOf({ item: ISSUE }))).toMatchObject({ ok: true, ticket: { rev: 1, status: { runId: 'run-1' } } })
    expect(await store.applyRun(REPO, 'run-1', { kind: 'joined', at: AT })).toMatchObject({ ok: true, changed: true })
    expect(store.ticket(REPO, ISSUE)?.runs[0]?.operatorJoinedAt).toBe(AT)
    expect(writes).toHaveLength(2)
  })

  it('refuses a run for a ticket or a run it does not hold, and a repository it was never seeded with', async () => {
    const { store } = memoryStore(REPO, { tickets: [claimed()] })
    expect(await store.startRun(REPO, runOf({ item: { kind: 'issue', number: 99 } }))).toEqual({ ok: false, reason: 'moved' })
    expect(await store.applyRun(REPO, 'nope', { kind: 'cleared' })).toEqual({ ok: false, reason: 'moved' })
    expect(await store.applyRun('repo-z' as RepoId, 'run-1', { kind: 'cleared' })).toEqual({ ok: false, reason: 'unseeded' })
  })

  it('leaves memory unchanged when a run write fails', async () => {
    const { store } = memoryStore(REPO, { tickets: [claimed()], persistFails: true })
    expect(await store.startRun(REPO, runOf({ item: ISSUE }))).toEqual({ ok: false, reason: 'persist-failed', message: 'disk full' })
    expect(store.ticket(REPO, ISSUE)?.runs).toEqual([])
  })

  it('marks every open run quit in one write, and writes nothing when none is open', async () => {
    const { store, writes } = memoryStore(REPO, { tickets: [ticketOf({ ticket: 7, repo: REPO }), ticketOf({ ticket: 8, repo: REPO })] })
    await store.ready
    await store.startRun(REPO, runOf({ id: 'a', item: ISSUE }))
    await store.startRun(REPO, runOf({ id: 'b', item: ISSUE, endedAt: AT, outcome: 'completed' }))
    await store.startRun(REPO, runOf({ id: 'c', item: { kind: 'issue', number: 8 } }))
    writes.length = 0
    await store.quitRuns()
    expect(writes).toHaveLength(1)
    expect(store.allTickets().flatMap((ticket) => ticket.runs.map((run) => [run.id, run.interruption?.reason ?? null]))).toEqual([['a', 'quit'], ['b', null], ['c', 'quit']])
    await store.quitRuns()
    expect(writes).toHaveLength(1)
  })

  it('hands the boot’s unwritten hand-backs over once', async () => {
    const done = runOf({ id: 'run-1', endedAt: AT, outcome: 'completed', handback: { token: 'pr-opened', arg: '#8' } })
    const { store } = memoryStore(REPO, { tickets: [ticketOf({ ticket: 7, repo: REPO, stage: 'implement', status: { kind: 'running', runId: 'run-1' }, runs: [done] })] })
    await store.ready
    expect(store.takeReplays(REPO).map((unsettled) => unsettled.run.id)).toEqual(['run-1'])
    expect(store.takeReplays(REPO)).toEqual([])
  })

  describe('telemetry', () => {
    const handback = { token: 'pr-opened', arg: null }

    it('reports one start and one handed-back finish per stage of a plan to review run', async () => {
      const telemetry = recordingTelemetry()
      const { store } = memoryStore(REPO, { tickets: [claimed()], telemetry })
      await store.ready
      for (const [id, agent] of [['p', 'plan'], ['i', 'impl'], ['r', 'review']] as const) {
        await store.startRun(REPO, runOf({ id, agent, item: ISSUE }))
        await store.applyRun(REPO, id, { kind: 'handback', outcome: { kind: 'completed', handback, worktree: 'removed', costUsd: null, resetsAt: null, detail: null, operatorJoined: false } })
      }
      const sent = (event: string) => telemetry.sent.filter((e) => e.event === event).map((e) => e.props['stage'])
      expect(sent('stage_started')).toEqual(['plan', 'impl', 'review'])
      expect(sent('stage_finished')).toEqual(['plan', 'impl', 'review'])
      expect(telemetry.sent.filter((e) => e.event === 'stage_finished').map((e) => e.props['outcome'])).toEqual(['handed_back', 'handed_back', 'handed_back'])
    })

    it('reports a run an earlier process left open as one crash_recovery', async () => {
      const telemetry = recordingTelemetry()
      const open = runOf({ id: 'run-1', item: ISSUE })
      const { store } = memoryStore(REPO, { tickets: [ticketOf({ ticket: 7, repo: REPO, stage: 'implement', status: { kind: 'running', runId: 'run-1' }, runs: [open] })], telemetry })
      await store.ready
      expect(telemetry.sent.map((e) => [e.event, e.props['reason']])).toEqual([['stage_interrupted', 'crash_recovery']])
    })

    it('reports app_quit once per open run, and nothing on a second quit', async () => {
      const telemetry = recordingTelemetry()
      const { store } = memoryStore(REPO, { tickets: [ticketOf({ ticket: 7, repo: REPO }), ticketOf({ ticket: 8, repo: REPO })], telemetry })
      await store.ready
      await store.startRun(REPO, runOf({ id: 'a', item: ISSUE }))
      await store.startRun(REPO, runOf({ id: 'c', item: { kind: 'issue', number: 8 } }))
      await store.quitRuns()
      await store.quitRuns()
      expect(telemetry.sent.filter((e) => e.event === 'stage_interrupted').map((e) => e.props['reason'])).toEqual(['app_quit', 'app_quit'])
    })

    it('reports nothing for a failed write', async () => {
      const telemetry = recordingTelemetry()
      const { store } = memoryStore(REPO, { tickets: [claimed()], persistFails: true, telemetry })
      await store.startRun(REPO, runOf({ item: ISSUE }))
      expect(telemetry.sent).toEqual([])
    })

    it('sends only catalog keys and none of the ticket, repository or worktree identifiers', async () => {
      const telemetry = recordingTelemetry()
      const { store } = memoryStore(REPO, { tickets: [ticketOf({ ticket: 7, repo: REPO })], telemetry })
      await store.ready
      await store.startRun(REPO, runOf({ id: 'a', item: ISSUE, title: 'Secret title' }))
      await store.applyRun(REPO, 'a', { kind: 'interrupted', reason: 'stopped', detail: '/wt/run-1', resetsAt: null, costUsd: null, outcome: null })
      for (const { event, props } of telemetry.sent) {
        expect(Object.keys(props).sort()).toEqual(Object.keys(CATALOG[event].properties.shape).sort())
        const text = JSON.stringify(props)
        for (const secret of [REPO, '/wt/run-1', 'Secret title', 'branch-1', 'repo-a']) expect(text).not.toContain(secret)
      }
      expect(telemetry.sent.map((e) => e.event)).toEqual(['stage_started', 'stage_interrupted'])
    })
  })

  it('keeps the run state in the dispatch section, and writes it whole', async () => {
    const { store, writes } = memoryStore(REPO, { tickets: [] })
    await store.ready
    expect(await store.writeRunStates({ [REPO]: { state: 'paused', since: AT } })).toEqual({ ok: true, value: undefined })
    expect(store.runStates()).toEqual({ [REPO]: { state: 'paused', since: AT } })
    expect(writes.at(-1)).toMatchObject({ version: FILE_VERSION, dispatch: { [REPO]: { state: 'paused' } } })
  })
})

describe('createPipelineStateStore — apply', () => {
  const queued = () => ticketOf({ ticket: 7, repo: REPO })

  it('commits an event to disk before reporting it applied, and bumps rev', async () => {
    const { store, writes } = memoryStore(REPO, { tickets: [queued()] })
    await store.ready
    const result = await store.apply(REPO, ISSUE, CLAIM, 0)
    expect(result).toMatchObject({ ok: true, changed: true, ticket: { rev: 1, status: { kind: 'running' } } })
    expect(writes).toHaveLength(1)
    expect(store.ticket(REPO, ISSUE)?.rev).toBe(1)
  })

  it('refuses a stale rev without writing, and never interleaves two events', async () => {
    const { store, writes } = memoryStore(REPO, { tickets: [queued()] })
    const [first, second] = await Promise.all([store.apply(REPO, ISSUE, CLAIM, 0), store.apply(REPO, ISSUE, CLAIM, 0)])
    expect(first).toMatchObject({ ok: true, changed: true })
    expect(second).toEqual({ ok: false, reason: 'stale' })
    expect(writes).toHaveLength(1)
  })

  it('skips the rev check when the caller holds none, and the table still refuses a running ticket', async () => {
    const { store } = memoryStore(REPO, { tickets: [queued()] })
    await store.apply(REPO, ISSUE, CLAIM, null)
    expect(await store.apply(REPO, ISSUE, CLAIM, null)).toEqual({ ok: false, reason: 'moved' })
  })

  it('reports persist-failed and leaves memory unchanged when the write fails', async () => {
    const { store } = memoryStore(REPO, { tickets: [queued()], persistFails: true })
    expect(await store.apply(REPO, ISSUE, CLAIM, 0)).toEqual({ ok: false, reason: 'persist-failed', message: 'disk full' })
    expect(store.ticket(REPO, ISSUE)).toMatchObject({ rev: 0, status: { kind: 'queued' } })
  })

  it('refuses an event on a repository it does not hold', async () => {
    const { store } = memoryStore(REPO, { tickets: null })
    expect(await store.apply(REPO, ISSUE, CLAIM, null)).toEqual({ ok: false, reason: 'unseeded' })
  })

  it('refuses a track event for an item that already has a ticket', async () => {
    const { store, writes } = memoryStore(REPO, { tickets: [queued()] })
    expect(await store.apply(REPO, ISSUE, { kind: 'track', autoPlan: false }, null)).toEqual({ ok: false, reason: 'moved' })
    expect(writes).toEqual([])
  })
})

describe('createPipelineStateStore — mirror failures and pruning', () => {
  it('records a mirror failure on the ticket and persists it once, and ignores a missing ticket', async () => {
    const { store, writes } = rig()
    await store.seed(REPO, READY)
    const failure = { at: AT, outcome: { kind: 'item-unavailable' as const } }
    writes.length = 0
    await store.recordMirror(REPO, ISSUE, failure)
    expect(store.tickets(REPO)?.[0]?.mirror.failure).toEqual(failure)
    expect(writes).toHaveLength(1)
    await store.recordMirror(REPO, ISSUE, failure)
    await store.recordMirror(REPO, { kind: 'issue', number: 99 }, failure)
    expect(writes).toHaveLength(1)
    await store.recordMirror(REPO, ISSUE, null)
    expect(store.tickets(REPO)?.[0]?.mirror.failure).toBeNull()
  })

  it('prunes closed tickets and tracks the rest', async () => {
    const { store } = rig()
    await store.seed(REPO, repositoryState([reconciledItem({ number: 1, ticket: ticketOf({ ticket: 1 }) }), reconciledItem({ number: 2, ticket: ticketOf({ ticket: 2 }) })]))
    await store.prune(REPO, [{ kind: 'issue', number: 1 }])
    expect(store.tracked(REPO)?.map((ref) => ref.number)).toEqual([2])
  })

  describe('ref-keyed pruning', () => {
    const seeded = async (...tickets: ReturnType<typeof ticketOf>[]) => {
      const { store } = rig()
      await store.seed(REPO, repositoryState(tickets.map((ticket) => reconciledItem({ number: ticket.ticket, ticket }))))
      return store
    }
    const ticketNumbers = (store: Awaited<ReturnType<typeof seeded>>) => store.allTickets().map((ticket) => ticket.ticket)

    it('drops a ticket with no pull request when its issue closes', async () => {
      const store = await seeded(ticketOf({ ticket: 5 }))
      await store.prune(REPO, [{ kind: 'issue', number: 5 }])
      expect(ticketNumbers(store)).toEqual([])
    })

    it('keeps a ticket with a pull request when only its issue closes', async () => {
      const store = await seeded(ticketOf({ ticket: 5, pr: { number: 9, approvedAt: null } }))
      await store.prune(REPO, [{ kind: 'issue', number: 5 }])
      expect(ticketNumbers(store)).toEqual([5])
      await store.prune(REPO, [{ kind: 'pull-request', number: 9 }])
      expect(ticketNumbers(store)).toEqual([])
    })

    it('does not drop an issue-only ticket for a closed pull request of the same number', async () => {
      const store = await seeded(ticketOf({ ticket: 5 }))
      await store.prune(REPO, [{ kind: 'pull-request', number: 5 }])
      expect(ticketNumbers(store)).toEqual([5])
    })

    it('keeps a ticket with an open run', async () => {
      const store = await seeded(ticketOf({ ticket: 5, runs: [runOf()] }))
      await store.prune(REPO, [{ kind: 'issue', number: 5 }])
      expect(ticketNumbers(store)).toEqual([5])
    })
  })

  it('views and tracks nothing for a repository it was never seeded with', async () => {
    const { store } = rig()
    await store.ready
    expect(store.view(REPO)).toEqual({ kind: 'unseeded' })
    expect(store.tracked(REPO)).toBeNull()
    expect(store.tickets(REPO)).toBeNull()
    await store.seed(REPO, READY)
    expect(store.view(REPO).kind).toBe('store')
  })
})
