import { describe, expect, it } from 'vitest'
import { stackRefreshOf, type StackDecision } from '@/main/pipeline/tick/stack'
import type { StackBase } from '@/types/github'
import { reconciledItem } from '../../../../support/board-snapshot'
import { queuedAt, ticketAt } from '../../../../support/tickets'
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

  it('ignores an issue and an untracked pull request', () => {
    const stackBase: StackBase = { oid: 'new', status: 'DIVERGED' }
    expect(stackRefreshOf(reconciledItem({ kind: 'issue', stackBase }))).toEqual({ kind: 'none' })
    expect(stackRefreshOf(reconciledItem({ kind: 'pull-request', headRefOid: 'head', stackBase, ticket: null }))).toEqual({ kind: 'none' })
  })
})
