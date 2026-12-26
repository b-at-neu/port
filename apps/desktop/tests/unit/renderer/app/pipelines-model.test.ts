import { describe, expect, it } from 'vitest'
import { pipelinesModel } from '@/renderer/app/pipelines-model'
import type { BoardSnapshot, NeedsYouItem } from '@/types/board'
import type { Readiness } from '@/renderer/components/readiness'
import type { PipelineFailureKind } from '@/types/github'
import type { HostedSessionSnapshot, PendingPermission } from '@/types/hosting'
import type { ReconciledItem, RepositoryState } from '@/types/state'
import { STAGE_TABLE } from '@/utils/pipeline/stages'
import type { RepoId, RepoProblem, RepositoryEntry } from '@/utils/repos'
import { boardSnapshot, reconciledItem, repositoryState } from '../../../support/board-snapshot'
import { readyEntry } from '../../../support/repo-config'
import { stageSession } from '../../../support/session-snapshot'
import type { Run } from '@/utils/pipeline/ticket'
import { runOf, ticketAt } from '../../../support/tickets'

const REPO = 'repo-a' as RepoId
const NUMBER = 7
const NUMBERS_NONE: readonly NeedsYouItem[] = []
const READY: Readiness = { kind: 'ready' }

const permission: PendingPermission = {
  permissionId: 'p1',
  toolName: 'Bash',
  input: {},
  title: null,
  displayName: null,
  description: null,
  decisionReason: null,
  blockedPath: null,
  protectedPath: null,
  agentReason: null,
  agentId: null,
  requestedAt: '2026-01-01T00:00:00Z',
  sessionGrant: null,
  interaction: null,
}

const stageTag = { agent: 'impl', number: NUMBER, kind: 'issue' } as const
const blocked = { kind: 'blocked', reason: 'no access', command: null, runId: 'r', at: 1 } as const
const handedBack = { kind: 'handback', token: 'ready-to-merge', arg: null, runId: 'r', at: 1 } as const
const result = (text: string) => ({ subtype: 'success', isError: false, text, at: '2026-01-01T00:00:00Z' })
const activeAgent = { sessionId: 'sdk-1', agentId: 'a1', activity: 'active' } as unknown as ReconciledItem['agents'][number]

function itemWith(ticket: ReconciledItem['ticket'], overrides: Partial<ReconciledItem> = {}): ReconciledItem {
  return reconciledItem({ number: NUMBER, ticket, agents: [activeAgent], ...overrides })
}

function rowsFor(items: readonly ReconciledItem[], sessions: readonly HostedSessionSnapshot[], needsYou: readonly NeedsYouItem[] = NUMBERS_NONE) {
  return pipelinesModel([readyEntry({ id: REPO })], boardSnapshot([repositoryState(items)]), READY, needsYou, sessions).repos[0]?.sessions ?? []
}

describe('sidebar stage session rows', () => {
  it.each([
    { name: 'streaming session', session: stageSession({ repoId: REPO, stage: stageTag }), present: true, needsYou: false },
    { name: 'pending permission', session: stageSession({ repoId: REPO, stage: stageTag, pendingPermissions: [permission] }), present: true, needsYou: true },
    { name: 'ready with blocked report', session: stageSession({ repoId: REPO, stage: stageTag, phase: 'ready', lastResult: result('stopped'), recordedHandback: blocked }), present: true, needsYou: true },
    { name: 'streaming after blocked report', session: stageSession({ repoId: REPO, stage: stageTag, phase: 'streaming', lastResult: result('stopped'), recordedHandback: blocked }), present: true, needsYou: false },
    { name: 'ready with a handback', session: stageSession({ repoId: REPO, stage: stageTag, phase: 'ready', lastResult: result('All done.'), recordedHandback: handedBack }), present: true, needsYou: false },
    { name: 'running with a handback', session: stageSession({ repoId: REPO, stage: stageTag, lastResult: result('All done.'), recordedHandback: handedBack }), present: true, needsYou: false },
    { name: 'a handback with pending permission', session: stageSession({ repoId: REPO, stage: stageTag, lastResult: result('All done.'), recordedHandback: handedBack, pendingPermissions: [permission] }), present: true, needsYou: true },
    { name: 'ready without hand-back', session: stageSession({ repoId: REPO, stage: stageTag, phase: 'ready' }), present: true, needsYou: false },
    { name: 'closing', session: stageSession({ repoId: REPO, stage: stageTag, phase: 'closing' }), present: false, needsYou: false },
    { name: 'ended', session: stageSession({ repoId: REPO, stage: stageTag, phase: 'ended' }), present: false, needsYou: false },
  ])('$name', ({ session, present, needsYou }) => {
    const rows = rowsFor([], [session])
    expect(rows.map((row) => row.key)).toEqual(present ? [session.sessionKey] : [])
    if (present) expect(rows[0]?.tone.palette === 'needs-you').toBe(needsYou)
  })

  it('names a refresh session after the refresh stage, from its tag or its ticket', () => {
    const tagged = stageSession({ repoId: REPO, stage: { agent: 'revise', number: NUMBER, kind: 'issue', stage: 'refresh' } })
    const untagged = stageSession({ repoId: REPO, stage: { agent: 'revise', number: NUMBER, kind: 'issue' } })
    const ticket = ticketAt('refresh', { kind: 'running', since: '2026-01-01T00:00:00Z' } as never)
    const [fromTag] = rowsFor([], [tagged])
    const [fromTicket] = rowsFor([itemWith(ticket)], [untagged])
    for (const row of [fromTag, fromTicket]) {
      expect(row?.phaseName).toBe(STAGE_TABLE.refresh.running.name)
      expect(row?.tone.palette).toBe('refresh')
    }
  })

  describe('against the ticket run records', () => {
    const ticketWith = (...runs: Run[]) => itemWith(ticketAt('implement', { kind: 'running', runId: null }, { ticket: NUMBER, runs }))
    const finished = { outcome: 'completed', endedAt: '2026-01-01T00:00:00Z' } as const

    it.each([
      { name: 'ready with a pending permission, run completed', phase: 'ready', permissions: [permission], run: finished, present: false },
      { name: 'streaming, run completed', phase: 'streaming', permissions: [], run: finished, present: false },
      { name: 'run interrupted', phase: 'streaming', permissions: [], run: { endedAt: '2026-01-01T00:00:00Z', interruption: { reason: 'error', detail: null, at: '2026-01-01T00:00:00Z', resetsAt: null } }, present: false },
      { name: 'run blocked and still open', phase: 'ready', permissions: [], run: { outcome: 'blocked' }, present: true },
      { name: 'run open', phase: 'streaming', permissions: [permission], run: {}, present: true },
    ] as const)('$name', ({ phase, permissions, run, present }) => {
      const session = stageSession({ repoId: REPO, stage: stageTag, phase, pendingPermissions: [...permissions] })
      const rows = rowsFor([ticketWith(runOf({ sessionKey: session.sessionKey, ...run }))], [session])
      expect(rows.some((row) => row.key === session.sessionKey)).toBe(present)
    })

    it('keeps a session no run names yet', () => {
      const session = stageSession({ repoId: REPO, stage: stageTag })
      const rows = rowsFor([ticketWith(runOf({ sessionKey: 'other' as Run['sessionKey'], ...finished }))], [session])
      expect(rows.some((row) => row.key === session.sessionKey)).toBe(true)
    })

    it('hides the session of an earlier finished run and keeps the current one', () => {
      const old = stageSession({ repoId: REPO, stage: stageTag, key: 'hosted-old' })
      const current = stageSession({ repoId: REPO, stage: stageTag, key: 'hosted-current' })
      const rows = rowsFor([ticketWith(runOf({ id: 'old', sessionKey: old.sessionKey, ...finished }), runOf({ id: 'new', sessionKey: current.sessionKey }))], [old, current])
      expect(rows.map((row) => row.key)).toEqual([current.sessionKey])
    })
  })

  it('lists a waiting stage session of a repository that is not ready', () => {
    const session = stageSession({ repoId: REPO, stage: stageTag, pendingPermissions: [permission] })
    const entry = { id: REPO, path: '/repo', displayName: 'repo', problem: { kind: 'directory-missing' as const }, diagnostics: [] }
    const row = pipelinesModel([entry], undefined, READY, NUMBERS_NONE, [session]).repos[0]
    expect(row?.sessions.map((s) => s.key)).toEqual([session.sessionKey])
  })
})

describe('held repository row', () => {
  it('carries the cause and counts nothing for needs you', () => {
    const entry = readyEntry({ id: REPO, compatibility: { state: 'upgrade-required', repoVersion: '0.0', appVersion: '1.6' } })
    const needsYou = [{ repoId: REPO, number: NUMBER, ticket: null } as unknown as NeedsYouItem]
    const row = pipelinesModel([entry], boardSnapshot([repositoryState([])]), READY, needsYou, []).repos[0]
    expect(row).toMatchObject({ held: 'upgrade-required', needsYouCount: 0 })
  })
})

describe('repository row label', () => {
  it.each([
    { repo: 'o/a', label: 'a' },
    { repo: 'noslash', label: 'noslash' },
  ])('shows $label for $repo and keeps the identifier', ({ repo, label }) => {
    const entry = readyEntry({ id: REPO }, { repo })
    const row = pipelinesModel([entry], boardSnapshot([repositoryState([])]), READY, NUMBERS_NONE, []).repos[0]
    expect(row).toMatchObject({ label, name: repo })
  })

  it('labels a not-ready repository with its display name', () => {
    const entry: RepositoryEntry = { id: REPO, path: '/repo', displayName: 'folder', problem: { kind: 'directory-missing' }, diagnostics: [] }
    const row = pipelinesModel([entry], boardSnapshot([repositoryState([])]), READY, NUMBERS_NONE, []).repos[0]
    expect(row).toMatchObject({ label: 'folder', name: 'folder' })
  })
})

describe('repository pill', () => {
  const dispatching = boardSnapshot([repositoryState([])], undefined, { runStates: { store: { kind: 'loaded' }, repositories: [{ repoId: REPO, state: 'dispatching', since: null }], unrecorded: [] } })
  const unreadableStore = boardSnapshot([repositoryState([])], undefined, { runStates: { store: { kind: 'unreadable', message: 'bad', path: '/p' }, repositories: [], unrecorded: [] } })
  const unreadableOwner = boardSnapshot([repositoryState([])], undefined, { dispatch: [{ repoId: REPO, owner: 'unreadable' } as never] })

  it.each([
    { name: 'loading readiness with a persisted dispatching state', readiness: { kind: 'loading' }, snapshot: dispatching, expected: { kind: 'loading' } },
    { name: 'timeout', readiness: { kind: 'timeout', reason: 'slow' }, snapshot: dispatching, expected: { kind: 'error', timedOut: true } },
    { name: 'error', readiness: { kind: 'error', reason: 'boom' }, snapshot: dispatching, expected: { kind: 'error', timedOut: false, reason: 'boom' } },
    { name: 'ready and dispatching', readiness: READY, snapshot: dispatching, expected: { kind: 'run-state', display: 'dispatching' } },
    { name: 'ready with an unread store', readiness: READY, snapshot: boardSnapshot([], undefined, { runStates: { store: { kind: 'unread' }, repositories: [], unrecorded: [] } }), expected: { kind: 'loading' } },
    { name: 'ready with an unreadable store', readiness: READY, snapshot: unreadableStore, expected: { kind: 'run-state', display: 'stopped', status: 'danger' } },
    { name: 'ready with an unreadable owner', readiness: READY, snapshot: unreadableOwner, expected: { kind: 'run-state', display: 'stopped', status: 'danger' } },
  ] satisfies readonly { name: string; readiness: Readiness; snapshot: BoardSnapshot; expected: object }[])('$name', ({ readiness, snapshot, expected }) => {
    const row = pipelinesModel([readyEntry({ id: REPO })], snapshot, readiness, NUMBERS_NONE, []).repos[0]
    expect(row?.ready === true ? row.pill : null).toMatchObject(expected)
  })
})

describe('not-ready row notice', () => {
  it.each([
    { problem: { kind: 'not-port-managed', carriedBy: [], ref: 'main' }, notice: 'adopt' },
    { problem: { kind: 'config-malformed', message: 'bad' }, notice: 'config-error' },
    { problem: { kind: 'config-invalid', violations: [] }, notice: 'config-error' },
    { problem: { kind: 'config-unreadable', reason: 'io', message: 'bad' }, notice: 'config-error' },
    { problem: { kind: 'directory-missing' }, notice: 'not-ready' },
    { problem: { kind: 'not-a-git-repository' }, notice: 'not-ready' },
  ] satisfies readonly { problem: RepoProblem; notice: string }[])('$problem.kind → $notice', ({ problem, notice }) => {
    const entry: RepositoryEntry = { id: REPO, path: '/repo', displayName: 'repo', problem, diagnostics: [] }
    const row = pipelinesModel([entry], undefined, READY, NUMBERS_NONE, []).repos[0]
    expect(row?.ready === false ? row.notice : null).toBe(notice)
  })
})

describe('repository row needs key', () => {
  it.each([
    { tracker: 'linear', key: 'missing', expected: true },
    { tracker: 'linear', key: 'unknown', expected: false },
    { tracker: 'linear', key: 'present', expected: false },
    { tracker: 'github', key: 'missing', expected: false },
  ] as const)('$tracker with a $key key', ({ tracker, key, expected }) => {
    const entry = readyEntry({ id: REPO }, { tracker })
    const row = pipelinesModel([entry], boardSnapshot([repositoryState([])]), READY, NUMBERS_NONE, [], undefined, key).repos[0]
    expect(row?.ready === true ? row.needsKey : null).toBe(expected)
  })
})

describe('sidebar item rows', () => {
  const waitingOnYou = ticketAt('plan', { kind: 'waiting-on-you', gate: 'plan-approval', detail: '' }, { ticket: NUMBER })
  const running = ticketAt('implement', { kind: 'running', runId: null }, { ticket: NUMBER })
  const done = ticketAt('merge', { kind: 'done', at: '2026-01-01T00:00:00Z' }, { ticket: NUMBER })
  const needsYouItem = { repoId: REPO, number: NUMBER, ticket: null } as unknown as NeedsYouItem

  it.each([
    { name: 'waiting-on-you ticket', ticket: waitingOnYou, needsYou: NUMBERS_NONE, present: true, red: true },
    { name: 'ticket listed in needs you', ticket: running, needsYou: [needsYouItem], present: true, red: true },
    { name: 'running ticket', ticket: running, needsYou: NUMBERS_NONE, present: true, red: false },
    { name: 'done ticket', ticket: done, needsYou: NUMBERS_NONE, present: false, red: false },
  ])('$name', ({ ticket, needsYou, present, red }) => {
    const rows = rowsFor([itemWith(ticket)], [], needsYou)
    expect(rows.map((row) => row.number)).toEqual(present ? [NUMBER] : [])
    if (present) expect(rows[0]?.tone.palette === 'needs-you').toBe(red)
  })

  describe('against the ticket run records', () => {
    // activeAgent has sessionId: 'sdk-1'; match on claudeSessionId
    const endedRun = runOf({ claudeSessionId: 'sdk-1', outcome: 'completed', endedAt: '2026-01-01T00:00:00Z', worktree: null })
    const queued = ticketAt('review', { kind: 'queued', reason: 'new', since: '2026-01-01T00:00:00Z' }, { ticket: NUMBER, runs: [endedRun] })

    it('suppresses the row when the active transcript belongs to an ended run', () => {
      const rows = rowsFor([itemWith(queued)], [])
      expect(rows.map((row) => row.number)).toEqual([])
    })

    it('keeps the row when the matching run is still open', () => {
      const openRun = runOf({ claudeSessionId: 'sdk-1' })
      const ticket = ticketAt('implement', { kind: 'running', runId: null }, { ticket: NUMBER, runs: [openRun] })
      const rows = rowsFor([itemWith(ticket)], [])
      expect(rows.map((row) => row.number)).toEqual([NUMBER])
    })

    it('keeps the row when no run names the active transcript session id', () => {
      const otherRun = runOf({ claudeSessionId: 'other' })
      const ticket = ticketAt('implement', { kind: 'running', runId: null }, { ticket: NUMBER, runs: [otherRun] })
      const rows = rowsFor([itemWith(ticket)], [])
      expect(rows.map((row) => row.number)).toEqual([NUMBER])
    })
  })
})

const AT = '2026-01-01T00:00:00Z'
const freshness = { github: { unavailable: 'app not installed' }, itemStates: { unavailable: 'no re-check needed' }, sessions: { at: AT }, worktrees: { at: AT }, denials: { at: AT } } as const

describe('repository row appNotInstalled', () => {
  function unavailableState(kind: PipelineFailureKind): RepositoryState {
    return { ok: false, repoId: REPO, repo: 'o/a', displayName: 'o/a', reason: 'github-unavailable', kind, message: kind, freshness }
  }

  it.each([
    { name: 'app-not-installed kind', kind: 'app-not-installed' as const, expected: true },
    { name: 'service-unreachable kind', kind: 'service-unreachable' as const, expected: false },
    { name: 'network kind', kind: 'network' as const, expected: false },
  ])('$name → appNotInstalled=$expected', ({ kind, expected }) => {
    const snap = boardSnapshot([unavailableState(kind)])
    const row = pipelinesModel([readyEntry({ id: REPO })], snap, READY, NUMBERS_NONE, []).repos[0]
    expect(row?.ready === true ? row.appNotInstalled : null).toBe(expected)
  })

  it('is false when the board is not yet read', () => {
    const row = pipelinesModel([readyEntry({ id: REPO })], undefined, READY, NUMBERS_NONE, []).repos[0]
    expect(row?.ready === true ? row.appNotInstalled : null).toBe(false)
  })
})
