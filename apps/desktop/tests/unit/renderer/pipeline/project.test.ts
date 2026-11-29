import { describe, expect, it } from 'vitest'
import type { RepoId } from '@/utils/repos'
import type { PipelineState, ReconciledItem, RepositoryState } from '@/types/state'
import { SOURCE_BASE_INTERVAL_MS, STALE_GRACE_MS, initialHealth } from '@/types/board'
import type { BoardSnapshot, RepositoryHealth } from '@/types/board'
import type { TickHeld, TickReport } from '@/types/tick'
import type { Stage, Status } from '@/utils/pipeline/ticket'
import { boardSignature, displayStatus, heldEntriesFor, projectBoard } from '@/renderer/pipeline/project'
import { boardSections } from '@/renderer/pipeline/sections'
import { reconciledItem } from '../../../support/board-snapshot'
import { stageSession } from '../../../support/session-snapshot'
import { ticketAt } from '../../../support/tickets'

const NOW = new Date('2026-01-01T01:00:00.000Z')

const RUNNING: Status = { kind: 'running', runId: null }
const BLOCKED: Status = { kind: 'blocked', on: [], reason: 'x' }
const at = (stage: Stage, status: Status): ReconciledItem['ticket'] => ticketAt(stage, status)

function item(overrides: Partial<ReconciledItem> = {}): ReconciledItem {
  return reconciledItem({
    repoId: 'repo-a' as RepoId,
    repo: 'o/a',
    kind: 'issue',
    number: 1,
    title: 'a ticket',
    url: 'https://github.com/o/a/issues/1',
    assignees: ['op'],
    status: 'waiting',
    statusEvidence: null,
    waitingOn: 'cockpit',
    sessionRequired: false,
    linked: null,
    linkReason: null,
    agents: [],
    sessions: [],
    worktrees: [],
    workSessions: [],
    state: 'OPEN',
    mergedAt: null,
    updatedAt: null,
    sources: ['github'],
    claimedFiles: null,
    headRefOid: null,
    mergeable: null,
    reviews: null,
    comments: null,
    reviewCycleCount: null,
    checkRollup: null,
    planPresent: null,
    blockers: null,
    blockerComments: null,
    closingPullRequests: null,
    ...overrides,
  })
}

function readyRepo(overrides: Partial<Extract<RepositoryState, { ok: true }>> = {}): Extract<RepositoryState, { ok: true }> {
  return {
    ok: true,
    repoId: 'repo-a' as RepoId,
    repo: 'o/a',
    displayName: 'o/a',
    items: [],
    orphans: [],
    uncorrelatedWorktrees: [],
    denials: { ok: true, present: false, path: '/repo/.agents/denials.log', readAt: NOW.toISOString() },
    diagnostics: [],
    vocabulary: { verdict: 'verified', present: [], missing: [], problems: [], repoLabels: { ok: true, names: [] } },
    unavailable: [],
    truncated: [],
    rateLimit: { cost: 1, remaining: 4999, resetAt: '2026-01-01T02:00:00Z', limit: 5000 },
    freshness: {
      github: { at: NOW.toISOString() },
      itemStates: { unavailable: 'no re-check needed' },
      sessions: { at: NOW.toISOString() },
      worktrees: { at: NOW.toISOString() },
      denials: { at: NOW.toISOString() },
    },
    worktreeTotals: { registered: 0, attached: 0, uncorrelated: 0 },
    viewer: 'op',
    integrationChecks: {},
    approvalGate: true,
    concurrency: { sharedFiles: [], overlapThreshold: 2 },
    reviewCycleCap: 5,
    ticketPrefix: '#',
    ...overrides,
  }
}

function health(overrides: Partial<RepositoryHealth> = {}): RepositoryHealth {
  return { repoId: 'repo-a' as RepoId, github: initialHealth('github'), sessions: initialHealth('sessions'), worktrees: initialHealth('worktrees'), denials: initialHealth('denials'), ...overrides }
}

function snapshotOf(repositories: readonly RepositoryState[], healths: readonly RepositoryHealth[] = []): BoardSnapshot {
  const state: PipelineState = { repositories, sessions: { ok: true, sessions: [], agents: [], unattributed: 0, unresolved: [], unreadable: [], scannedProjects: 0, scanMs: 0, scannedAt: NOW.toISOString() }, readAt: NOW.toISOString() }
  return {
    state,
    health: healths,
    policy: { baseIntervalMs: SOURCE_BASE_INTERVAL_MS, backoffCeilingMs: 900_000, rateLimitFloor: 200, staleGraceMs: STALE_GRACE_MS },
    tick: [],
    runStates: { store: { kind: 'loaded' }, repositories: [] },
    nextWakeupAt: null,
    emittedAt: NOW.toISOString(),
    dispatch: [],
    autoPlan: [],
  }
}

describe('displayStatus — Decision 5 suppression', () => {
  it('a non-stalled status passes through unchanged', () => {
    const result = displayStatus(item({ status: 'waiting' }), health(), readyRepo().freshness, NOW)
    expect(result).toEqual({ status: 'waiting', staleGithub: false, githubAgeMs: null })
  })

  it('renders stalled when the GitHub read is healthy and within the grace window', () => {
    const freshness = readyRepo().freshness
    const result = displayStatus(item({ status: 'stalled' }), health(), freshness, NOW)
    expect(result.status).toBe('stalled')
    expect(result.staleGithub).toBe(false)
  })

  it('suppresses to in-flight when the GitHub read has gone stale beyond the grace window', () => {
    const staleAt = new Date(NOW.getTime() - SOURCE_BASE_INTERVAL_MS.github - STALE_GRACE_MS - 1_000).toISOString()
    const freshness = { ...readyRepo().freshness, github: { at: staleAt } }
    const result = displayStatus(item({ status: 'stalled' }), health(), freshness, NOW)
    expect(result.status).toBe('in-flight')
    expect(result.staleGithub).toBe(true)
  })

  it('suppresses to in-flight when the GitHub source itself is unhealthy, even if the read is recent', () => {
    const unhealthy = health({ github: { ...initialHealth('github'), consecutiveFailures: 3 } })
    const result = displayStatus(item({ status: 'stalled' }), unhealthy, readyRepo().freshness, NOW)
    expect(result.status).toBe('in-flight')
    expect(result.staleGithub).toBe(true)
  })

  it('suppresses to in-flight when the GitHub source has never read at all', () => {
    const freshness = { ...readyRepo().freshness, github: { unavailable: 'gh not authenticated' } }
    const result = displayStatus(item({ status: 'stalled' }), health(), freshness, NOW)
    expect(result.status).toBe('in-flight')
    expect(result.githubAgeMs).toBeNull()
  })

  it('the boundary is inclusive — exactly interval + grace still reads as stalled', () => {
    const boundaryAt = new Date(NOW.getTime() - SOURCE_BASE_INTERVAL_MS.github - STALE_GRACE_MS).toISOString()
    const freshness = { ...readyRepo().freshness, github: { at: boundaryAt } }
    const result = displayStatus(item({ status: 'stalled' }), health(), freshness, NOW)
    expect(result.status).toBe('stalled')
  })

  it('a stall read 3 minutes ago, under a 5-minute stretched interval, still renders stalled', () => {
    const stretched = health({ github: { ...initialHealth('github'), intervalMs: 300_000 } })
    const freshness = { ...readyRepo().freshness, github: { at: new Date(NOW.getTime() - 180_000).toISOString() } }
    expect(displayStatus(item({ status: 'stalled' }), stretched, freshness, NOW).status).toBe('stalled')
    expect(displayStatus(item({ status: 'stalled' }), health(), freshness, NOW).status).toBe('in-flight')
  })
})

describe('projectBoard — rows', () => {
  it('projects rows from two repositories, sorted by repository display name', () => {
    const repoA = readyRepo({ repoId: 'repo-a' as RepoId, displayName: 'o/a', items: [item({ repoId: 'repo-a' as RepoId, number: 1 })] })
    const repoB = readyRepo({ repoId: 'repo-b' as RepoId, displayName: 'o/b', items: [item({ repoId: 'repo-b' as RepoId, number: 2 })] })
    const projection = projectBoard({ snapshot: snapshotOf([repoB, repoA], [health(), health({ repoId: 'repo-b' as RepoId })]), now: NOW })
    expect(projection.rows.map((r) => r.item.repoId)).toEqual(['repo-a', 'repo-b'])
  })

  it('sorts rows by repository display name, then number ascending, stably across two projections', () => {
    const repo = readyRepo({ items: [item({ number: 5 }), item({ number: 1 }), item({ number: 3 })] })
    const snapshot = snapshotOf([repo], [health()])
    const first = projectBoard({ snapshot, now: NOW })
    const second = projectBoard({ snapshot, now: NOW })
    expect(first.rows.map((r) => r.item.number)).toEqual([1, 3, 5])
    expect(second.rows.map((r) => r.item.number)).toEqual([1, 3, 5])
  })

  it('carries a not-ready repository into the projection rather than dropping it', () => {
    const notReady: RepositoryState = { ok: false, repoId: 'repo-bad' as RepoId, displayName: 'o/bad', reason: 'not-ready', problem: { kind: 'not-a-git-repository' } }
    const projection = projectBoard({ snapshot: snapshotOf([notReady], []), now: NOW })
    expect(projection.notReady).toHaveLength(1)
  })
})

describe('projectBoard — ownership filter', () => {
  const items = [
    item({ number: 1, assignees: ['op'] }),
    item({ number: 2, assignees: ['someone-else'] }),
    item({ number: 3, assignees: [] }),
    item({ number: 4, assignees: ['op', 'other'] }),
    item({ number: 5, assignees: ['op'], linked: 6 }),
    item({ number: 6, kind: 'pull-request', assignees: ['other'], linked: 5 }),
  ]
  const project = (viewer: string | null) => projectBoard({ snapshot: snapshotOf([readyRepo({ items, viewer })], [health()]), now: NOW })

  it("keeps only tickets with the viewer among an issue's or pull request's assignees", () => {
    const projection = project('op')
    expect(projection.rows.map((row) => row.ticket.ref.number)).toEqual([1, 4, 5])
    expect(projection.totalItems).toBe(3)
    expect(projection.ungated.every((row) => [1, 4, 5].includes(row.ticket.ref.number))).toBe(true)
    const summary = projection.repositorySummaries[0]
    expect((summary?.waiting ?? 0) + (summary?.inFlight ?? 0) + (summary?.stalled ?? 0)).toBe(3)
  })

  it('shows a ticket whose only the pull request is the viewer’s', () => {
    const projection = projectBoard({
      snapshot: snapshotOf([readyRepo({ items: [item({ number: 7, assignees: ['other'], linked: 8 }), item({ number: 8, kind: 'pull-request', assignees: ['op'], linked: 7 })] })], [health()]),
      now: NOW,
    })
    expect(projection.rows.map((row) => row.ticket.ref.number)).toEqual([7])
  })

  it('shows every ticket when the viewer is unknown', () => {
    expect(project(null).rows.map((row) => row.ticket.ref.number)).toEqual([1, 2, 3, 4, 5])
  })
})

describe('projectBoard — one row per ticket', () => {
  const REVIEWING = { ticket: at('review', RUNNING), status: 'in-flight' } as const
  const linkedPair = (issueOverrides: Partial<ReconciledItem> = {}) => [
    item({ number: 464, title: 'the ticket', ticket: null, status: 'unstaged', linked: 537, ...issueOverrides }),
    item({ number: 537, kind: 'pull-request', title: 'the pull request', url: 'https://github.com/o/a/pull/537', linked: 464, ...REVIEWING }),
  ]
  const project = (items: readonly ReconciledItem[], sessions: Parameters<typeof projectBoard>[0]['sessions'] = []) =>
    projectBoard({ snapshot: snapshotOf([readyRepo({ items })], [health()]), now: NOW, sessions })

  it('shows an unlabelled issue and its reviewing pull request as one row with the review status, never Unstaged', () => {
    const projection = project(linkedPair())
    expect(projection.rows).toHaveLength(1)
    const [row] = projection.rows
    expect(row?.ticket.ref).toMatchObject({ kind: 'issue', number: 464, title: 'the ticket', pullRequest: { number: 537 } })
    expect(row?.item.number).toBe(537)
    expect(row?.item.ticket?.stage).toBe('review')
    expect(row?.displayStatus.status).toBe('in-flight')
    const subGroups = boardSections(projection.rows, { repo: null }).flatMap((section) => section.subGroups)
    expect(subGroups.map((subGroup) => subGroup.key)).toEqual(['review:running'])
  })

  describe('a pr opened issue whose pull request is gone from the sweep', () => {
    const prOpened = (linkReason: ReconciledItem['linkReason']) =>
      item({ number: 644, status: 'terminal', linkReason, ticket: null })

    it('is absent when its pull request merged in the gap, so it never lands under Unstaged', () => {
      const projection = project([prOpened('counterpart-merged')])
      expect(projection.rows).toEqual([])
      expect(boardSections(projection.rows, { repo: null })).toEqual([])
    })

    it('still lands under Unstaged when the pull request is closed unmerged', () => {
      const projection = project([prOpened('counterpart-not-open')])
      expect(projection.rows).toHaveLength(1)
      const subGroups = boardSections(projection.rows, { repo: null }).flatMap((section) => section.subGroups)
      expect(subGroups.map((subGroup) => subGroup.key)).toEqual(['unstaged'])
    })
  })

  it('keeps a pull request with no ticket as a row of its own, keyed as a pull request', () => {
    const [row] = project([item({ number: 35, kind: 'pull-request', linked: null })]).rows
    expect(row?.ticket.ref.kind).toBe('unlinked-pr')
    expect(row?.ticket.ref.number).toBe(35)
  })

  it('marks the row interrupted when either the issue or the pull request is', () => {
    const snapshot = snapshotOf([readyRepo({ items: linkedPair() })], [health()])
    const interrupted = { repoId: 'repo-a' as RepoId, number: 464 }
    const withInterrupted = { ...snapshot, dispatch: [{ repoId: 'repo-a' as RepoId, interrupted: [interrupted] }] } as unknown as BoardSnapshot
    expect(projectBoard({ snapshot: withInterrupted, now: NOW }).rows[0]?.displayStatus.status).toBe('interrupted')
  })

  it("matches a live session on either of the ticket's numbers", () => {
    const review = stageSession({ repoId: 'repo-a' as RepoId, key: 'hosted-review', stage: { agent: 'review', number: 537, kind: 'pull-request' } })
    expect(project(linkedPair(), [review]).rows[0]?.liveStage?.sessionKey).toBe('hosted-review')
    const plan = stageSession({ repoId: 'repo-a' as RepoId, key: 'hosted-plan', stage: { agent: 'plan', number: 464, kind: 'issue' } })
    expect(project(linkedPair(), [plan]).rows[0]?.liveStage?.sessionKey).toBe('hosted-plan')
  })

  it('stamps autoApproving from the snapshot list, by repository and number', () => {
    const snapshot = { ...snapshotOf([readyRepo({ items: [item({ number: 5 }), item({ number: 6 })] })], [health()]), autoPlan: [{ repoId: 'repo-a' as RepoId, approving: [5] }] }
    const rows = projectBoard({ snapshot, now: NOW }).rows
    expect(rows.map((row) => [row.item.number, row.autoApproving])).toEqual([[5, true], [6, false]])
  })

  it('ignores an approving number listed under another repository', () => {
    const snapshot = { ...snapshotOf([readyRepo({ items: [item({ number: 5 })] })], [health()]), autoPlan: [{ repoId: 'repo-b' as RepoId, approving: [5] }] }
    expect(projectBoard({ snapshot, now: NOW }).rows[0]?.autoApproving).toBe(false)
  })

  describe('held', () => {
    const REPO_A = 'repo-a' as RepoId
    const entry: TickHeld = { number: 5, kind: 'issue', stage: 'plan', reason: 'check-hold', contention: null, escalation: { kind: 'check-hold', checks: ['e2e'], state: 'red', escalateAt: null } }
    const tick = (overrides: Partial<TickReport>): TickReport => ({
      repoId: REPO_A,
      displayName: 'o/a',
      blind: null,
      actionable: [],
      held: [entry],
      claims: [],
      nextTickAt: NOW.toISOString(),
      observations: [],
      autoApprovals: [],
      labelRepairs: [],
      ...overrides,
    })
    const withTick = (report: TickReport) =>
      ({ ...snapshotOf([readyRepo({ items: [item({ number: 5 }), item({ number: 6 })] })], [health()]), tick: [report], dispatch: [{ repoId: REPO_A, owner: 'app', interrupted: [] }] }) as unknown as BoardSnapshot

    it("attaches a row's own holds and its repository's owner", () => {
      const rows = projectBoard({ snapshot: withTick(tick({})), now: NOW }).rows
      expect(rows[0]?.held?.entries[0]?.reason).toBe('check-hold')
      expect(rows[0]?.held?.owner).toBe('app')
      expect(rows[1]?.held).toBeNull()
    })

    it('is null for a blind report', () => {
      const rows = projectBoard({ snapshot: withTick(tick({ blind: { reason: 'not-ready' } })), now: NOW }).rows
      expect(rows[0]?.held).toBeNull()
    })
  })

  it('sorts rows by the ticket number', () => {
    const rows = project([item({ number: 9 }), ...linkedPair(), item({ number: 700 })]).rows
    expect(rows.map((row) => row.ticket.ref.number)).toEqual([9, 464, 700])
  })
})

describe('projectBoard — live stage sessions', () => {
  const REPO = 'repo-a' as RepoId
  const planSession = (overrides: Partial<Parameters<typeof stageSession>[0]> = {}) =>
    stageSession({ repoId: REPO, stage: { agent: 'plan', number: 1, kind: 'issue' }, ...overrides })
  const project = (items: readonly ReconciledItem[], sessions: Parameters<typeof projectBoard>[0]['sessions']) =>
    projectBoard({ snapshot: snapshotOf([readyRepo({ items })], [health()]), now: NOW, sessions })

  it('marks a queued item with a streaming stage session as in flight, with liveStage set', () => {
    const [row] = project([item()], [planSession({ key: 'hosted-plan' })]).rows
    expect(row?.liveStage).toEqual({ agent: 'plan', sessionKey: 'hosted-plan' })
    expect(row?.displayStatus.status).toBe('in-flight')
    expect(row?.item.status).toBe('waiting')
  })

  it.each([['ended'], ['closing']] as const)('ignores a %s session', (phase) => {
    const [row] = project([item()], [planSession({ phase })]).rows
    expect(row?.liveStage).toBeNull()
    expect(row?.displayStatus.status).toBe('waiting')
  })

  it.each([['ready'], ['interrupting']] as const)('keeps a waiting item waiting while its %s session is not working, liveStage still set', (phase) => {
    const [row] = project([item()], [planSession({ phase })]).rows
    expect(row?.liveStage).not.toBeNull()
    expect(row?.displayStatus.status).toBe('waiting')
  })

  it('does not match a session for the same number of the other kind', () => {
    const session = planSession({ stage: { agent: 'plan', number: 1, kind: 'pull-request' } })
    expect(project([item()], [session]).rows[0]?.liveStage).toBeNull()
  })

  it('does not match a session from another repository', () => {
    expect(project([item()], [planSession({ repoId: 'repo-b' as RepoId })]).rows[0]?.liveStage).toBeNull()
  })

  it('keeps the newest of two live sessions for one item', () => {
    const older = planSession({ key: 'older', startedAt: '2026-01-01T00:00:00.000Z' })
    const newer = planSession({ key: 'newer', startedAt: '2026-01-01T00:30:00.000Z' })
    expect(project([item()], [newer, older]).rows[0]?.liveStage?.sessionKey).toBe('newer')
  })

  it('leaves an in-flight item in flight, with liveStage still set', () => {
    const inFlight = item({ status: 'in-flight', ticket: at('implement', RUNNING) })
    const [row] = project([inFlight], [planSession()]).rows
    expect(row?.displayStatus.status).toBe('in-flight')
    expect(row?.liveStage).not.toBeNull()
  })

  describe('a stalled item', () => {
    const stalled = () => item({ status: 'stalled', statusEvidence: 'no-claimant', ticket: at('implement', RUNNING) })

    it.each([['ready'], ['interrupting']] as const)('renders in flight while its %s hosted session is live', (phase) => {
      const [row] = project([stalled()], [planSession({ phase })]).rows
      expect(row?.item.status).toBe('stalled')
      expect(row?.displayStatus.status).toBe('in-flight')
    })

    it('stays stalled when its only hosted session has ended', () => {
      expect(project([stalled()], [planSession({ phase: 'ended' })]).rows[0]?.displayStatus.status).toBe('stalled')
    })

    it('renders interrupted over a live session', () => {
      const snapshot = snapshotOf([readyRepo({ items: [stalled()] })], [health()])
      const withInterrupted = { ...snapshot, dispatch: [{ repoId: REPO, interrupted: [{ repoId: REPO, number: 1 }] }] } as unknown as BoardSnapshot
      const result = projectBoard({ snapshot: withInterrupted, now: NOW, sessions: [planSession()] })
      expect(result.rows[0]?.displayStatus.status).toBe('interrupted')
    })
  })

  it('defaults to no sessions', () => {
    expect(project([item()], undefined).rows[0]?.liveStage).toBeNull()
  })

  it('stamps blockedOn on a blocked row, and leaves every other row null', () => {
    const blocked = item({ number: 1, status: 'gated', ticket: at('implement', BLOCKED) })
    const queued = item({ number: 2 })
    const rows = project([blocked, queued], []).rows
    expect(rows.find((r) => r.item.number === 1)?.blockedOn).toEqual({ dependencies: null, session: null, comment: null })
    expect(rows.find((r) => r.item.number === 2)?.blockedOn).toBeNull()
  })

  it('stamps blockedOn from a live BLOCKED: session on a row whose label has not moved', () => {
    const session = planSession({ phase: 'ready', lastResult: { subtype: 'success', isError: false, text: 'BLOCKED: needs a decision', at: '2026-01-01T00:30:00.000Z' } })
    const [row] = project([item()], [session]).rows
    expect(row?.blockedOn?.session).toEqual({ text: 'needs a decision', sessionKey: 'hosted-1' })
  })

  it('refuses unblock with agent-live for a blocked issue that has a live session', () => {
    const blocked = item({ status: 'gated', ticket: at('implement', BLOCKED) })
    expect(project([blocked], [planSession()]).rows[0]?.decisions.unblock).toEqual({ available: false, reason: 'agent-live' })
    expect(project([blocked], []).rows[0]?.decisions.unblock).toMatchObject({ available: true })
  })
})

describe('projectBoard — denial burst (Decision 7)', () => {
  it('surfaces the burst copy from #85\'s inspector on the repo group heading, never a line total', () => {
    const entries = [0, 1, 2].map((i) => ({
      raw: 'line',
      form: 'current' as const,
      timestamp: new Date(NOW.getTime() - (2 - i) * 60_000).toISOString(),
      decision: 'deny' as const,
      actor: { kind: 'stage-agent' as const, agent: 'impl-agent' as const },
      subject: 'git push origin main',
    }))
    const denials = {
      ok: true as const,
      present: true as const,
      path: '/repo/.agents/denials.log',
      entries,
      summary: { agentDenials: 3, railDenials: 0, misses: 0, gateClears: 0, hookErrors: 0, legacy: 0, malformed: 0, total: 3 },
      capped: false,
      readAt: NOW.toISOString(),
    }
    const repo = readyRepo({ denials, items: [item()] })
    const projection = projectBoard({ snapshot: snapshotOf([repo], [health()]), now: NOW })
    expect(projection.repositorySummaries[0]?.denialBurst).toBe('3 denials on one command in 2m')
  })

  it('no burst on a quiet log', () => {
    const repo = readyRepo({ items: [item()] })
    const projection = projectBoard({ snapshot: snapshotOf([repo], [health()]), now: NOW })
    expect(projection.repositorySummaries[0]?.denialBurst).toBeNull()
  })
})

describe('heldEntriesFor', () => {
  const issue: TickHeld = { number: 1, kind: 'issue', stage: 'plan', reason: 'unowned', contention: null, escalation: null }
  const pr: TickHeld = { ...issue, kind: 'pull-request', stage: 'refresh', reason: 'conflicting' }
  const report = (overrides: Partial<TickReport>): TickReport => ({ repoId: 'repo-a' as RepoId, displayName: 'o/a', blind: null, actionable: [], held: [], claims: [], nextTickAt: NOW.toISOString(), observations: [], autoApprovals: [], labelRepairs: [], ...overrides })

  it('is empty for an absent or blind report', () => {
    expect(heldEntriesFor(undefined, 1, 'issue')).toEqual([])
    expect(heldEntriesFor(report({ held: [issue], blind: { reason: 'viewer-unknown' } }), 1, 'issue')).toEqual([])
  })

  it('matches on number and kind, and returns both entries for one number', () => {
    const rep = report({ held: [issue, pr, { ...issue, number: 2 }] })
    expect(heldEntriesFor(rep, 1, 'issue')).toEqual([issue])
    expect(heldEntriesFor(rep, 1, 'pull-request')).toEqual([pr])
    expect(heldEntriesFor(report({ held: [issue, { ...pr, kind: 'issue' }] }), 1, 'issue')).toHaveLength(2)
  })
})

describe('boardSignature — Decision 1 no-op guard', () => {
  it('changes when a rendered field changes', () => {
    const repoQuiet = readyRepo({ items: [item({ status: 'waiting' })] })
    const repoChanged = readyRepo({ items: [item({ status: 'gated', ticket: at('implement', BLOCKED) })] })
    const a = projectBoard({ snapshot: snapshotOf([repoQuiet], [health()]), now: NOW })
    const b = projectBoard({ snapshot: snapshotOf([repoChanged], [health()]), now: NOW })
    expect(boardSignature(a)).not.toBe(boardSignature(b))
  })

  it('does not change when only emittedAt changes', () => {
    const repo = readyRepo({ items: [item()] })
    const snapshotEarly = snapshotOf([repo], [health()])
    const snapshotLate = { ...snapshotEarly, emittedAt: '2026-01-01T09:00:00.000Z' }
    const a = projectBoard({ snapshot: snapshotEarly, now: NOW })
    const b = projectBoard({ snapshot: snapshotLate, now: NOW })
    expect(boardSignature(a)).toBe(boardSignature(b))
  })
})
