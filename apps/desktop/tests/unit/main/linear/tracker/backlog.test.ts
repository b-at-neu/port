import { describe, expect, it } from 'vitest'
import { listBacklog } from '@/main/linear/tracker/backlog'
import { readTicket } from '@/main/linear/tracker/backlog-detail'
import { linearContext, linearSubject, reply } from '../../../../support/linear-issue'

const none = { nodes: [], pageInfo: { hasNextPage: false } }
const person = { displayName: 'Ann', isMe: false }
const backlogNode = (number: number, overrides: Record<string, unknown> = {}) => ({
  id: `id-${String(number)}`,
  number,
  title: `Ticket ${String(number)}`,
  url: `https://linear.app/o/issue/ENG-${String(number)}`,
  createdAt: '2026-01-01T00:00:00.000Z',
  labels: { nodes: [{ name: 'bug', color: '#FF0000' }], pageInfo: { hasNextPage: false } },
  assignee: person,
  children: none,
  parent: null,
  inverseRelations: none,
  relations: none,
  ...overrides,
})
const page = (nodes: unknown[], hasNextPage = false) => reply({ issues: { nodes, pageInfo: { hasNextPage } } })
const params = { repo: { owner: 'o', name: 'a' }, tracked: new Set<number>([2]) }

describe('listBacklog', () => {
  it('drops the numbers the store tracks', async () => {
    const { ctx } = linearContext({ Backlog: () => page([backlogNode(1), backlogNode(2)]) })
    const read = await listBacklog(ctx, linearSubject, params)
    expect(read).toMatchObject({ ok: true, items: [{ number: 1 }], scanned: 2, total: 2 })
  })

  it('reports a next page as a total larger than scanned', async () => {
    const { ctx } = linearContext({ Backlog: () => page([backlogNode(1)], true) })
    expect(await listBacklog(ctx, linearSubject, params)).toMatchObject({ ok: true, scanned: 1, total: 2 })
  })

  it('groups children by epic and marks the tracked ones claimed', async () => {
    const epic = backlogNode(1, { children: { nodes: [{ number: 5 }, { number: 2 }], pageInfo: { hasNextPage: false } } })
    const child = (number: number) => ({ number, title: `c${String(number)}`, state: { type: 'started' }, parent: { id: 'id-1' }, inverseRelations: none })
    const { ctx } = linearContext({ Backlog: () => page([epic]), Children: () => page([child(5), child(2)]) })
    const read = await listBacklog(ctx, linearSubject, params)
    expect(read).toMatchObject({ ok: true, items: [{ number: 1, subIssueCount: 2, children: { ok: true, shown: 2, children: [{ number: 5, claimed: false }, { number: 2, claimed: true }] } }] })
  })

  it('fails only the epics of a failed children batch', async () => {
    const epic = backlogNode(1, { children: { nodes: [{ number: 5 }], pageInfo: { hasNextPage: false } } })
    const { ctx } = linearContext({ Backlog: () => page([epic, backlogNode(3)]), Children: () => ({ ok: false, kind: 'network', message: 'down', resetAt: null }) })
    const read = await listBacklog(ctx, linearSubject, params)
    expect(read).toMatchObject({ ok: true, items: [{ number: 1, children: { ok: false } }, { number: 3, children: { ok: true } }] })
  })
})

describe('readTicket', () => {
  const ticket = (overrides: Record<string, unknown> = {}) => ({
    id: 'id-7',
    number: 7,
    title: 'T',
    url: 'u',
    description: 'body',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    state: { type: 'started' },
    creator: { displayName: 'Ann', isMe: true },
    assignee: null,
    parent: null,
    inverseRelations: none,
    relations: none,
    ...overrides,
  })
  const ticketParams = { repo: { owner: 'o', name: 'a' }, number: 7 }

  it('returns the detail with the creator as the GitHub viewer', async () => {
    const { ctx } = linearContext({ Ticket: () => reply({ issues: { nodes: [ticket()] } }) }, 'octo')
    expect(await readTicket(ctx, linearSubject, ticketParams)).toMatchObject({ ok: true, detail: { number: 7, body: 'body', author: 'octo' } })
  })

  it('reports a missing issue', async () => {
    const { ctx } = linearContext({ Ticket: () => reply({ issues: { nodes: [] } }) })
    expect(await readTicket(ctx, linearSubject, ticketParams)).toMatchObject({ ok: false, kind: 'issue-missing' })
  })

  it('reports a finished issue as closed', async () => {
    const { ctx } = linearContext({ Ticket: () => reply({ issues: { nodes: [ticket({ state: { type: 'completed' } })] } }) })
    expect(await readTicket(ctx, linearSubject, ticketParams)).toMatchObject({ ok: false, kind: 'issue-closed' })
  })

  it('fails the link list that was truncated and keeps the ticket', async () => {
    const { ctx } = linearContext({ Ticket: () => reply({ issues: { nodes: [ticket({ inverseRelations: { nodes: [], pageInfo: { hasNextPage: true } } })] } }) })
    expect(await readTicket(ctx, linearSubject, ticketParams)).toMatchObject({ ok: true, detail: { blockedBy: { ok: false } } })
  })
})
