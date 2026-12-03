import { describe, expect, it } from 'vitest'
import { projectBoard } from '@/renderer/pipeline/project'
import { needsYouItems } from '@/renderer/pipeline/needs-you'
import type { BoardSnapshot } from '@/types/board'
import type { DispatchRecord, RepoDispatchStatus } from '@/types/dispatch'
import type { HostedSessionSnapshot } from '@/types/hosting'
import type { ReconciledItem } from '@/types/state'
import { boardSnapshot, reconciledItem, repositoryState } from '../../../support/board-snapshot'
import { sessionSnapshot } from '../../../support/session-snapshot'
import { queuedAt, ticketAt } from '../../../support/tickets'
import type { RepoId } from '@/utils/repos'

const NOW = new Date('2026-01-01T00:00:00Z')

function issue(number: number, overrides: Partial<ReconciledItem> = {}): ReconciledItem {
  return reconciledItem({ number, kind: 'issue', ticket: ticketAt('implement', queuedAt('new'), { ticket: number }), ...overrides })
}

function pullRequest(number: number, overrides: Partial<ReconciledItem> = {}): ReconciledItem {
  return reconciledItem({ number, kind: 'pull-request', ticket: ticketAt('review', queuedAt('new'), { ticket: number }), ...overrides })
}

function stageSession(number: number): HostedSessionSnapshot {
  return { sessionKey: 'hosted-1', repoId: 'repo-a', phase: 'streaming', lastResult: null, startedAt: '2026-01-01T00:00:00Z', stage: { agent: 'impl', number, kind: 'issue' } } as unknown as HostedSessionSnapshot
}

function rowNumbers(items: readonly ReconciledItem[], sessions: readonly HostedSessionSnapshot[] = []): readonly number[] {
  const snapshot = boardSnapshot([repositoryState(items)])
  return projectBoard({ snapshot, now: NOW, sessions }).rows.map((row) => row.ticket.ref.number)
}

describe('projectBoard — the marker filter', () => {
  it.each([
    ['a labelled issue', [issue(1)], [], [1]],
    ['an unlabelled issue', [issue(1, { marked: false })], [], []],
    ['a labelled pull request', [pullRequest(2)], [], [2]],
    ['an unlabelled pull request', [pullRequest(2, { marked: false })], [], []],
    ['an unlabelled issue with a live stage session', [issue(1, { marked: false })], [stageSession(1)], [1]],
    ['an unlabelled issue with no ticket and a live stage session', [issue(1, { marked: false, ticket: null })], [stageSession(1)], []],
  ] as const)('%s', (_name, items, sessions, expected) => {
    expect(rowNumbers(items, sessions)).toEqual(expected)
  })

  it('an unlabelled pull request folded under a labelled issue gives one row', () => {
    const items = [issue(1, { linked: 2 }), pullRequest(2, { marked: false, linked: 1 })]
    expect(rowNumbers(items)).toHaveLength(1)
  })

  it.each([
    ['ready', 1],
    ['streaming', 0],
  ] as const)('needsYouItems yields %s questions hand-back items: %i', (phase, expected) => {
    const session = sessionSnapshot({
      repoId: 'repo-a' as RepoId,
      phase,
      stage: { agent: 'impl', number: 1, kind: 'issue' },
      lastResult: { subtype: 'success', isError: false, text: 'QUESTIONS FOR HUMAN:\nWhich?', at: '2026-01-01T00:00:00Z' },
    })
    const snapshot = boardSnapshot([repositoryState([issue(1)])])
    expect(needsYouItems(snapshot, NOW, [session]).filter((item) => item.kind === 'stage-questions')).toHaveLength(expected)
  })

  it.each([
    ['a revise dispatch against a refresh-stage ticket', 'refresh', 1],
    ['a revise dispatch against a revise-stage ticket', 'revise', 1],
    ['a revise dispatch against an implement-stage ticket', 'implement', 0],
  ] as const)('needsYouItems for %s (%s stage) yields %i dispatch-failed items', (_name, stage, expected) => {
    const ticket = ticketAt(stage, queuedAt('new'), { ticket: 1 })
    const record: DispatchRecord = { agent: 'revise', number: 1, kind: 'issue', state: 'failed', at: '2026-01-01T00:00:00Z', detail: 'boom', outcome: null, sessionKey: null, claudeSessionId: null, operatorJoinedAt: null }
    const status: RepoDispatchStatus = { repoId: 'repo-a' as RepoId, owner: 'app', state: { kind: 'active', recent: [record] }, runState: 'dispatching', ownedSince: null, unreadableMessage: null, budget: null, observed: [], denials: [], interrupted: [] }
    const dispatch: BoardSnapshot['dispatch'] = [status]
    const snapshot = boardSnapshot([repositoryState([issue(1, { ticket })])], undefined, { dispatch })
    expect(needsYouItems(snapshot, NOW).filter((item) => item.kind === 'dispatch-failed')).toHaveLength(expected)
  })

  it('needsYouItems produces no row item for an unlabelled ticket', () => {
    const waiting = ticketAt('plan', { kind: 'waiting-on-you', gate: 'plan-approval', detail: '' }, { ticket: 1 })
    const snapshot = boardSnapshot([repositoryState([issue(1, { marked: false, ticket: waiting })])])
    expect(needsYouItems(snapshot, NOW).filter((item) => item.kind === 'plan-review')).toEqual([])
  })
})
