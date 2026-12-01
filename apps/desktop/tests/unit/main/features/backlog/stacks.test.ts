// backlogStacksOf: which Backlog rows the shared stackability rule would stack, judged against the board snapshot.
import { describe, expect, it } from 'vitest'
import type { BacklogItem, BacklogRowView } from '@/types/backlog'
import type { BlockerRead } from '@/types/github'
import type { ReconciledItem, RepositoryState } from '@/types/state'
import { backlogStacksOf } from '@/main/features/backlog/stacks'
import { reconciledItem as item, repositoryState } from '../../../../support/board-snapshot'
import { backlogRow, memberRow } from '../../../../support/backlog-row'
import { queuedAt, ticketAt } from '../../../../support/tickets'

const EPIC = 1
const NOW = '2026-01-01T00:00:00Z'
const NO_BLOCKERS = { ok: true, open: [], shown: 0, total: 0 } as const

const blockedBy = (...numbers: number[]): BlockerRead => ({ ok: true, open: numbers.map((number) => ({ number, title: 'base', url: '', state: 'OPEN' })), shown: numbers.length, total: numbers.length })

const pullRequest = item({ kind: 'pull-request', number: 900, state: 'OPEN', ticket: null })
const base = (overrides: Partial<ReconciledItem> = {}) => item({ number: 10, ticket: ticketAt('review', queuedAt(), { ticket: 10 }), parent: { ok: true, number: EPIC }, blockers: NO_BLOCKERS, ...overrides })
const boardSibling = (number: number, overrides: Partial<ReconciledItem> = {}) =>
  item({ number, ticket: ticketAt('implement', queuedAt(), { ticket: number }), parent: { ok: true, number: EPIC }, blockers: { ok: true, open: [{ number: 10, title: 'base', url: '', state: 'OPEN' }], shown: 1, total: 1 }, ...overrides })

const itemOf = (view: BacklogRowView): BacklogItem => ({ ...view, assignees: view.assignee === null ? [] : [view.assignee] })
const row = (number: number, overrides: Partial<BacklogRowView> = {}): BacklogItem => itemOf(memberRow(number, EPIC, { blockers: blockedBy(10), ...overrides }))

const board = (items: readonly ReconciledItem[], stacking = true) => repositoryState(items, { concurrency: { sharedFiles: [], overlapThreshold: 1, stacking } }, NOW)
const entries = (map: ReadonlyMap<number, number>) => [...map]

describe('backlogStacksOf', () => {
  const cases: readonly { readonly name: string; readonly rows: readonly BacklogItem[]; readonly items: readonly ReconciledItem[]; readonly expected: readonly (readonly [number, number])[] }[] = [
    { name: 'a row blocked by a same-epic board issue with an open pull request stacks on it', rows: [row(11)], items: [base(), pullRequest], expected: [[11, 10]] },
    {
      name: 'a needs-human base still counts',
      rows: [row(11)],
      items: [base({ ticket: ticketAt('review', { kind: 'waiting-on-you', gate: 'escalation', detail: '' }, { ticket: 10 }) }), pullRequest],
      expected: [[11, 10]],
    },
    { name: 'a base with no open pull request does not stack', rows: [row(11)], items: [base()], expected: [] },
    { name: 'a base another ticket already stacks on does not stack', rows: [row(11)], items: [base(), pullRequest, boardSibling(12, { ticket: ticketAt('review', queuedAt(), { ticket: 12, stackedOn: 10 }) })], expected: [] },
    { name: 'two rows on one base: the lower number only', rows: [row(12), row(11)], items: [base(), pullRequest], expected: [[11, 10]] },
    { name: 'a lower-numbered non-occupant board sibling on the same base wins', rows: [row(12)], items: [base(), pullRequest, boardSibling(11)], expected: [] },
    { name: 'a chain through a Backlog row: only the top of the chain stacks on the board base', rows: [row(11), row(12, { blockers: blockedBy(11) })], items: [base(), pullRequest], expected: [[11, 10]] },
    { name: 'truncated row blockers do not stack', rows: [row(11, { blockers: { ok: true, open: [{ number: 10, title: 'base', url: '', state: 'OPEN' }], shown: 1, total: 2 } })], items: [base(), pullRequest], expected: [] },
    { name: 'unread row blockers do not stack', rows: [row(11, { blockers: { ok: false, reason: 'x' } })], items: [base(), pullRequest], expected: [] },
    { name: 'an unread row parent does not stack', rows: [row(11, { parent: { ok: false, reason: 'x' } })], items: [base(), pullRequest], expected: [] },
    { name: 'a row with no parent epic does not stack', rows: [itemOf(backlogRow(11, { blockers: blockedBy(10) }))], items: [base(), pullRequest], expected: [] },
  ]

  it.each(cases)('$name', ({ rows, items, expected }) => {
    expect(entries(backlogStacksOf(rows, board(items)))).toEqual(expected)
  })

  const unavailable: RepositoryState = { ok: false, repoId: board([]).repoId, repo: 'o/a', displayName: 'a', reason: 'github-unavailable', kind: 'not-found', message: 'x', freshness: board([]).freshness }

  it.each([
    { name: 'no repository in the snapshot', repository: undefined },
    { name: 'a failed repository', repository: unavailable },
    { name: 'stacking switched off', repository: board([base(), pullRequest], false) },
  ])('$name gives an empty map', ({ repository }) => {
    expect(backlogStacksOf([row(11)], repository).size).toBe(0)
  })
})
