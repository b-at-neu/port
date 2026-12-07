import { describe, expect, it } from 'vitest'
import { createLinearTracker } from '@/main/linear/tracker'
import { trackerReadTools, type TrackerReadParams } from '@/main/sessions/hosting/tracker-read-tools'
import type { ToolResult } from '@/main/sessions/hosting/artifact-tool'
import type { GitHubHttpResult, GitHubRequest } from '@/types/platform'
import type { Tracker } from '@/types/tracker'
import { resolveDisplayVocabulary } from '@/utils/labels/display'
import { createFakeTracker, trackerOver } from '../../../../support/fake-tracker'
import { linearContext, linearSubject, reply } from '../../../../support/linear-issue'

const repo = { owner: 'o', name: 'a' }
const textOf = (result: ToolResult): string => result.content[0]?.text ?? ''
const parsed = (result: ToolResult) => JSON.parse(textOf(result)) as Record<string, unknown>

function paramsOf(tracker: TrackerReadParams['tracker'], prefix: string, tracked: readonly number[] = []): TrackerReadParams {
  return { tracker, repo, prefix, vocabulary: resolveDisplayVocabulary({ tracker: prefix === '#' ? 'github' : 'linear' }), isTracked: (number) => tracked.includes(number) }
}

const ghLink = (number: number, state = 'CLOSED') => ({ number, title: `T${String(number)}`, url: 'u', state })
const ghConnection = (...nodes: unknown[]) => ({ totalCount: nodes.length, nodes })

function githubTracker(body = 'the body'): Tracker {
  const http = (request: GitHubRequest): Promise<GitHubHttpResult> => {
    const isSearch = (request.body ?? '').includes('search(')
    const data = isSearch
      ? { search: { issueCount: 1, nodes: [{ number: 3, title: 'Old', url: 'u', state: 'CLOSED', labels: { nodes: [{ name: 'planning' }] } }] } }
      : {
          repository: {
            detail: {
              __typename: 'Issue', number: 3, title: 'Old', url: 'u', state: 'CLOSED', body,
              labels: { nodes: [{ name: 'planning' }] },
              comments: { totalCount: 0, nodes: [] },
              parent: null,
              subIssues: ghConnection(ghLink(5)),
              blockedBy: ghConnection(ghLink(6)),
              blocking: ghConnection(),
            },
          },
        }
    return Promise.resolve({ ok: true, status: 200, headers: {}, body: JSON.stringify({ data }) })
  }
  return trackerOver(http)
}

function linearTracker(): Pick<Tracker, 'searchTickets' | 'readTicketContext'> {
  const link = (number: number, type: string) => ({ number, title: `T${String(number)}`, url: 'u', state: { type } })
  const { ctx } = linearContext({
    SearchTickets: () =>
      reply({
        searchIssues: {
          totalCount: 1,
          nodes: [{ number: 3, title: 'Old', url: 'u', state: { name: 'Canceled', type: 'canceled' }, labels: { nodes: [{ name: 'planning' }] } }],
        },
      }),
    TicketContext: () =>
      reply({
        issues: {
          nodes: [
            {
              number: 3, title: 'Old', url: 'u', description: 'the body',
              state: { name: 'Canceled', type: 'canceled' },
              labels: { nodes: [{ name: 'planning' }], pageInfo: { hasNextPage: false } },
              comments: { nodes: [], pageInfo: { hasPreviousPage: false } },
              parent: null,
              children: { nodes: [link(5, 'completed')], pageInfo: { hasNextPage: false } },
              inverseRelations: { nodes: [{ type: 'blocks', issue: link(6, 'completed') }], pageInfo: { hasNextPage: false } },
              relations: { nodes: [], pageInfo: { hasNextPage: false } },
            },
          ],
        },
      }),
  })
  const tracker = createLinearTracker(ctx)
  return { searchTickets: (params) => tracker.searchTickets(linearSubject, params), readTicketContext: (params) => tracker.readTicketContext(linearSubject, params) }
}

describe.each([
  ['GitHub', () => githubTracker(), '#', ['#3', '#5', '#6']],
  ['Linear', () => linearTracker(), 'ENG', ['ENG-3', 'ENG-5', 'ENG-6']],
] as const)('a flow session on %s', (_vendor, build, prefix, [hit, child, blocker]) => {
  it('searches a phrase, reads the matching closed ticket and sees its children and blockers', async () => {
    const tools = trackerReadTools(paramsOf(build(), prefix))
    const found = parsed(await tools.search({ query: 'old idea' }))
    expect(found).toMatchObject({ results: [{ key: hit, state: 'CLOSED', takenUp: 'pipeline-label' }] })

    const ticket = parsed(await tools.read({ key: hit }))
    expect(ticket).toMatchObject({ key: hit, state: 'CLOSED', children: [{ key: child }], blockedBy: [{ key: blocker }], blocking: [], parent: null })
  })

  it('reports a tracked ticket as a pipeline record', async () => {
    const tools = trackerReadTools(paramsOf(build(), prefix, [3]))
    expect(parsed(await tools.read({ key: '3' }))).toMatchObject({ takenUp: 'pipeline-record' })
  })
})

describe('bounds and failures', () => {
  it('cuts a long body and says so', async () => {
    const tools = trackerReadTools(paramsOf(githubTracker('x'.repeat(10_000)), '#'))
    const ticket = parsed(await tools.read({ key: '#3' }))
    expect((ticket['body'] as string).length).toBe(4_000)
    expect(ticket['truncated']).toEqual([expect.stringContaining('10000')])
  })

  it('reports a key under the wrong prefix as an error', async () => {
    const tools = trackerReadTools(paramsOf(githubTracker(), '#'))
    const result = await tools.read({ key: 'ENG-3' })
    expect(result.isError).toBe(true)
  })

  it('reports a tracker failure as an error, never an empty list', async () => {
    const tracker = createFakeTracker({ searchTickets: () => Promise.resolve({ ok: false, kind: 'rate-limited', message: 'slow down', fetchedAt: '' }) })
    const result = await trackerReadTools(paramsOf(tracker, '#')).search({ query: 'x' })
    expect(result.isError).toBe(true)
    expect(textOf(result)).toContain('rate-limited')
  })

  it('marks a failed link read unavailable in place', async () => {
    const tracker = createFakeTracker({
      readTicketContext: () =>
        Promise.resolve({
          ok: true,
          fetchedAt: '',
          ticket: {
            number: 3, title: 'T', url: 'u', state: 'OPEN', body: '', labels: [],
            comments: { ok: true, items: [], total: 0 },
            parent: { ok: true, parent: null },
            children: { ok: false, reason: 'down' },
            blockedBy: { ok: true, items: [], total: 0 },
            blocking: { ok: true, items: [], total: 0 },
          },
        }),
    })
    expect(parsed(await trackerReadTools(paramsOf(tracker, '#')).read({ key: '#3' }))).toMatchObject({ children: { unavailable: 'down' }, blockedBy: [] })
  })
})
