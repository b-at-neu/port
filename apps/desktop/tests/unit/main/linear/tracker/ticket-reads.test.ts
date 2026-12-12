import { describe, expect, it } from 'vitest'
import { readTicketContext } from '@/main/linear/tracker/ticket-context'
import { searchTickets } from '@/main/linear/tracker/search'
import { linearContext, linearSubject, reply } from '../../../../support/linear-issue'

const repo = { owner: 'o', name: 'a' }
const link = (number: number, type = 'started') => ({ number, title: `T${String(number)}`, url: `https://l/${String(number)}`, state: { type } })

const context = (overrides: Record<string, unknown> = {}) =>
  reply({
    issues: {
      nodes: [
        {
          number: 7,
          title: 'Dropped idea',
          url: 'https://l/7',
          description: 'why',
          state: { name: 'Canceled', type: 'canceled' },
          labels: { nodes: [{ name: 'idea' }], pageInfo: { hasNextPage: false } },
          comments: { nodes: [{ body: 'hm', createdAt: '2026-01-01T00:00:00Z', user: { displayName: 'Ann', isMe: false } }], pageInfo: { hasPreviousPage: false } },
          parent: link(1),
          children: { nodes: [link(8, 'completed')], pageInfo: { hasNextPage: false } },
          inverseRelations: { nodes: [{ type: 'blocks', issue: link(9) }], pageInfo: { hasNextPage: false } },
          relations: { nodes: [{ type: 'blocks', relatedIssue: link(10) }], pageInfo: { hasNextPage: false } },
          ...overrides,
        },
      ],
    },
  })

describe('searchTickets on Linear', () => {
  it('filters by team and the finished state types, and maps state and labels', async () => {
    const answer = reply({
      searchIssues: {
        totalCount: 1,
        nodes: [{ number: 7, title: 'Dropped', url: 'u', state: { name: 'Planning', type: 'started' }, labels: { nodes: [{ name: 'idea' }] } }],
      },
    })
    const { ctx, requests } = linearContext({ SearchTickets: () => answer })
    const read = await searchTickets(ctx, linearSubject, { repo, query: 'dark', state: 'closed', first: 5 })
    expect(requests[0]?.variables).toMatchObject({ term: 'dark', first: 5, filter: { team: { key: { eq: 'ENG' } }, state: { type: { in: ['completed', 'canceled'] } } } })
    expect(read).toMatchObject({ ok: true, total: 1, hits: [{ number: 7, state: 'OPEN', labels: ['idea', 'Planning'] }] })
  })

  it('maps a canceled node to CLOSED and an open search excludes finished types', async () => {
    const { ctx, requests } = linearContext({
      SearchTickets: () => reply({ searchIssues: { totalCount: 1, nodes: [{ number: 7, title: 'x', url: 'u', state: { name: 'Canceled', type: 'canceled' }, labels: { nodes: [] } }] } }),
    })
    const read = await searchTickets(ctx, linearSubject, { repo, query: 'x', state: 'open', first: 5 })
    expect(requests[0]?.variables).toMatchObject({ filter: { state: { type: { nin: ['completed', 'canceled'] } } } })
    expect(read).toMatchObject({ ok: true, hits: [{ state: 'CLOSED' }] })
  })
})

describe('readTicketContext on Linear', () => {
  it('reads a canceled issue with its children and blockers', async () => {
    const { ctx } = linearContext({ TicketContext: () => context() })
    expect(await readTicketContext(ctx, linearSubject, { repo, number: 7 })).toMatchObject({
      ok: true,
      ticket: {
        state: 'CLOSED',
        comments: { ok: true, items: [{ author: 'linear:Ann' }] },
        children: { ok: true, items: [{ number: 8, state: 'CLOSED' }] },
        blockedBy: { ok: true, items: [{ number: 9 }] },
        blocking: { ok: true, items: [{ number: 10 }] },
      },
    })
  })

  it('fails the children field when the page was truncated', async () => {
    const { ctx } = linearContext({ TicketContext: () => context({ children: { nodes: [link(8)], pageInfo: { hasNextPage: true } } }) })
    expect(await readTicketContext(ctx, linearSubject, { repo, number: 7 })).toMatchObject({ ok: true, ticket: { children: { ok: false }, blockedBy: { ok: true } } })
  })

  it('fails the whole read when labels are truncated', async () => {
    const { ctx } = linearContext({ TicketContext: () => context({ labels: { nodes: [], pageInfo: { hasNextPage: true } } }) })
    expect(await readTicketContext(ctx, linearSubject, { repo, number: 7 })).toMatchObject({ ok: false, kind: 'unparseable' })
  })

  it('reports an absent ticket as issue-missing', async () => {
    const { ctx } = linearContext({ TicketContext: () => reply({ issues: { nodes: [] } }) })
    expect(await readTicketContext(ctx, linearSubject, { repo, number: 7 })).toMatchObject({ ok: false, kind: 'issue-missing' })
  })
})
