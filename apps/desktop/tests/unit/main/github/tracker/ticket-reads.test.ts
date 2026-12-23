import { describe, expect, it } from 'vitest'
import type { GitHubHttpResult, GitHubRequest } from '@/types/platform'
import type { ViewerLoginRead } from '@/types/tracker'
import { trackerOver } from '../../../../support/fake-tracker'

const repo = { owner: 'o', name: 'a' }

function scripted(payload: unknown, operatorLogin?: () => Promise<ViewerLoginRead>) {
  const requests: GitHubRequest[] = []
  const http = (request: GitHubRequest): Promise<GitHubHttpResult> => {
    requests.push(request)
    return Promise.resolve({ ok: true, status: 200, headers: {}, body: JSON.stringify(payload) })
  }
  return { tracker: trackerOver(http, operatorLogin), requests }
}

const signedOut: () => Promise<ViewerLoginRead> = () => Promise.resolve({ ok: false, kind: 'no-data' as const, message: 'not signed in' })

const link = (number: number, state = 'CLOSED') => ({ number, title: `T${String(number)}`, url: `https://x/${String(number)}`, state })
const connection = (...nodes: unknown[]) => ({ totalCount: nodes.length, nodes })

const issue = {
  __typename: 'Issue',
  number: 3,
  title: 'Old idea',
  url: 'https://x/3',
  state: 'CLOSED',
  body: 'the body',
  labels: { nodes: [{ name: 'planning' }] },
  comments: { totalCount: 1, nodes: [{ author: { login: 'ann' }, createdAt: '2026-01-01T00:00:00Z', body: 'hi' }] },
  parent: link(1, 'OPEN'),
  subIssues: connection(link(4)),
  blockedBy: connection(link(5)),
  blocking: connection(link(6, 'OPEN')),
}

describe('searchTickets on GitHub', () => {
  it('scopes the phrase to the repository as a variable and maps hits', async () => {
    const { tracker, requests } = scripted({
      data: { search: { issueCount: 3, nodes: [{ number: 3, title: 'Old', url: 'u', state: 'CLOSED', labels: { nodes: [{ name: 'planning' }] } }, {}] } },
    })
    const read = await tracker.searchTickets({ repo, query: 'dark mode', state: 'closed', first: 5 })
    expect(read).toMatchObject({ ok: true, total: 3, hits: [{ number: 3, state: 'CLOSED', labels: ['planning'] }] })
    const body = JSON.parse(requests[0]?.body ?? '{}') as { query: string; variables: Record<string, unknown> }
    expect(body.variables).toEqual({ q: 'repo:o/a is:issue is:closed "dark mode"' })
    expect(body.query).toContain('first: 5')
    expect(body.query).not.toContain('$first')
    expect(body.query).not.toContain('dark mode')
  })

  it('keeps a qualifier typed in the phrase inside one quoted literal', async () => {
    const { tracker, requests } = scripted({ data: { search: { issueCount: 0, nodes: [] } } })
    await tracker.searchTickets({ repo, query: 'x" repo:other/private \\', state: 'all', first: 5 })
    const body = JSON.parse(requests[0]?.body ?? '{}') as { variables: { q: string } }
    expect(body.variables.q).toBe('repo:o/a is:issue "x\\" repo:other/private \\\\"')
  })

  it('reports a GraphQL error on search as no-data, never as no hits', async () => {
    const { tracker } = scripted({ data: { search: null }, errors: [{ path: ['search'], message: 'bad query' }] })
    expect(await tracker.searchTickets({ repo, query: 'x', state: 'all', first: 5 })).toMatchObject({ ok: false, kind: 'no-data' })
  })
})

describe('readGatePreflight — operatorLogin', () => {
  const gatePayload = { data: { repository: { c0: { __typename: 'Issue', number: 7, title: 'T', url: 'u', state: 'OPEN', body: '', assignees: { nodes: [] }, labels: { nodes: [] } } } } }

  it('returns no-data when the operator is not signed in', async () => {
    const { tracker } = scripted(gatePayload, signedOut)
    const result = await tracker.readGatePreflight({ repo, number: 7 })
    expect(result).toMatchObject({ ok: false, kind: 'no-data' })
  })

  it('includes the operator login in the viewer field when signed in', async () => {
    const { tracker } = scripted(gatePayload, () => Promise.resolve({ ok: true as const, login: 'custom-op' }))
    const result = await tracker.readGatePreflight({ repo, number: 7 })
    expect(result).toMatchObject({ ok: true, viewer: 'custom-op' })
  })
})

describe('readClaimPreflight — operatorLogin', () => {
  const claimPayload = { data: { repository: { c0: { __typename: 'Issue', number: 7, title: 'T', url: 'u', state: 'OPEN', assignees: { nodes: [] } } } } }

  it('returns no-data when the operator is not signed in', async () => {
    const { tracker } = scripted(claimPayload, signedOut)
    const result = await tracker.readClaimPreflight({ repo, number: 7 })
    expect(result).toMatchObject({ ok: false, kind: 'no-data' })
  })
})

describe('listBacklog — operatorLogin', () => {
  const backlogPayload = { data: { repository: { issues: { totalCount: 0, nodes: [] } } } }

  it('sets viewer to null when the operator is not signed in', async () => {
    const { tracker } = scripted(backlogPayload, signedOut)
    const result = await tracker.listBacklog({ repo, tracked: new Set() })
    expect(result).toMatchObject({ ok: true, viewer: null })
  })

  it('sets viewer to the operator login when signed in', async () => {
    const { tracker } = scripted(backlogPayload, () => Promise.resolve({ ok: true as const, login: 'custom-op' }))
    const result = await tracker.listBacklog({ repo, tracked: new Set() })
    expect(result).toMatchObject({ ok: true, viewer: 'custom-op' })
  })
})

describe('readTicketContext on GitHub', () => {
  it('reads a closed issue with comments, children and both dependency directions', async () => {
    const { tracker } = scripted({ data: { repository: { detail: issue } } })
    const read = await tracker.readTicketContext({ repo, number: 3 })
    expect(read).toMatchObject({
      ok: true,
      ticket: {
        state: 'CLOSED',
        labels: ['planning'],
        comments: { ok: true, items: [{ author: 'ann' }], total: 1 },
        children: { ok: true, items: [{ number: 4 }] },
        blockedBy: { ok: true, items: [{ number: 5 }] },
        blocking: { ok: true, items: [{ number: 6 }] },
      },
    })
  })

  it('degrades only the failed field', async () => {
    const { tracker } = scripted({
      data: { repository: { detail: { ...issue, subIssues: null } } },
      errors: [{ path: ['repository', 'detail', 'subIssues'], message: 'boom' }],
    })
    expect(await tracker.readTicketContext({ repo, number: 3 })).toMatchObject({ ok: true, ticket: { children: { ok: false }, blockedBy: { ok: true } } })
  })

  it('treats a pull request as issue-missing', async () => {
    const { tracker } = scripted({ data: { repository: { detail: { __typename: 'PullRequest', number: 3 } } } })
    expect(await tracker.readTicketContext({ repo, number: 3 })).toMatchObject({ ok: false, kind: 'issue-missing' })
  })
})
