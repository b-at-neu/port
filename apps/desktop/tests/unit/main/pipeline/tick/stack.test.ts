import { describe, expect, it } from 'vitest'
import { stackLinkOf, stackRefreshOf, type StackDecision } from '@/main/pipeline/tick/stack'
import type { StackBase } from '@/types/github'
import type { ReconciledItem } from '@/types/state'
import { reconciledItem } from '../../../../support/board-snapshot'
import { queuedAt, ticketAt, ticketOf } from '../../../../support/tickets'
import cases from './cases/stack.cases.json'

interface Case {
  readonly name: string
  readonly ticket: { readonly stackedOn: number | null; readonly stackBaseOid: string | null; readonly stackDropOid?: string; readonly running: boolean }
  readonly stackBase: StackBase | null
  readonly expected: StackDecision
}

describe('stackRefreshOf', () => {
  it.each(cases.cases as readonly Case[])('$name', ({ ticket, stackBase, expected }) => {
    const status = ticket.running ? ({ kind: 'running', runId: null } as const) : queuedAt()
    const item = reconciledItem({
      kind: 'pull-request',
      number: 900,
      headRefOid: 'head',
      stackBase,
      ticket: ticketAt('review', status, { stackedOn: ticket.stackedOn, stackBaseOid: ticket.stackBaseOid, stackDropOid: ticket.stackDropOid ?? null }),
    })
    expect(stackRefreshOf(item)).toEqual(expected)
  })

  describe('after a cleared escalation', () => {
    const row = (action: string) => ({ at: '2026-01-01T00:00:00.000Z', action, actor: null, to: null, legacy: null })
    const itemOf = (history: readonly string[], stackDropOid: string | null) =>
      reconciledItem({
        kind: 'pull-request',
        number: 900,
        headRefOid: 'head',
        stackBase: { oid: 'new', status: 'DIVERGED' },
        ticket: ticketAt('revise', queuedAt('changes-requested'), { stackedOn: 5, stackBaseOid: 'old', stackDropOid, history: history.map(row) }),
      })

    it('does not refresh a stale stack base while the unblock is the last row', () => {
      expect(stackRefreshOf(itemOf(['unblock'], null))).toEqual({ kind: 'none' })
    })

    it('does not refresh a recorded drop while the unblock is the last row', () => {
      expect(stackRefreshOf(itemOf(['unblock'], 'tip'))).toEqual({ kind: 'none' })
    })

    it('refreshes again once a later row exists', () => {
      expect(stackRefreshOf(itemOf(['unblock', 'stage-claim-revise'], null))).toEqual({ kind: 'refresh', upstream: 'old' })
    })
  })

  it('ignores an issue and an untracked pull request', () => {
    const stackBase: StackBase = { oid: 'new', status: 'DIVERGED' }
    expect(stackRefreshOf(reconciledItem({ kind: 'issue', stackBase }))).toEqual({ kind: 'none' })
    expect(stackRefreshOf(reconciledItem({ kind: 'pull-request', headRefOid: 'head', stackBase, ticket: null }))).toEqual({ kind: 'none' })
  })
})

describe('stackLinkOf', () => {
  const base = { kind: 'pull-request' as const, number: 800, headRefName: '1-base', baseRefName: 'dev', ticket: ticketOf({ ticket: 1, stage: 'review', pr: { number: 800, approvedAt: null } }) }
  const upper = { kind: 'pull-request' as const, number: 900, baseRefName: '1-base', ticket: ticketAt('review', queuedAt(), { stackedOn: 1 }) }
  const run = (items: Parameters<typeof reconciledItem>[0][], linked?: number) => {
    const all = items.map((o) => reconciledItem(o))
    return stackLinkOf(all[all.length - 1] as ReconciledItem, all, linked)
  }

  it.each([
    { name: 'a chained pair', items: [base, upper], expected: { base: 800, bottomBase: 'dev' } },
    { name: 'an unstacked pull request', items: [base, { ...upper, ticket: ticketAt('review', queuedAt()) }], expected: null },
    { name: 'a base without an open pull request', items: [{ ...base, state: 'CLOSED' }, upper], expected: null },
    { name: 'a pull request not yet retargeted onto the base head branch', items: [base, { ...upper, baseRefName: 'dev' }], expected: null },
    { name: 'a base whose own base is unread', items: [{ ...base, baseRefName: null }, upper], expected: null },
  ])('returns $expected for $name', ({ items, expected }) => {
    expect(run(items)).toEqual(expected)
  })

  it('returns null once the pair is linked', () => {
    expect(run([base, upper], 800)).toBeNull()
  })
})
