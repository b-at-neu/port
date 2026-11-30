// Linear issue and catalogue fixtures, and a fake transport that answers by document.
import type { Catalogue } from '@/main/linear/tracker/catalogue'
import type { LinearIssueNode } from '@/main/linear/tracker/query'
import type { LinearReadContext } from '@/main/linear/tracker/reads'
import type { LinearHttpResult, LinearRequest, LinearSetupSubject } from '@/types/linear'
import { resolveDisplayVocabulary } from '@/utils/labels/display'
import { createFakePlatform } from './fake-platform'

export const LINEAR_VOCABULARY = resolveDisplayVocabulary({ tracker: 'linear' })

export const linearSubject: LinearSetupSubject = { tracker: 'linear', ticketPrefix: 'ENG', displayVocabulary: LINEAR_VOCABULARY }

export function issueNode(overrides: Partial<LinearIssueNode> = {}): LinearIssueNode {
  return {
    id: 'issue-7',
    identifier: 'ENG-7',
    number: 7,
    title: 'A ticket',
    url: 'https://linear.app/o/issue/ENG-7',
    description: 'the plan',
    updatedAt: '2026-01-01T00:00:00.000Z',
    completedAt: null,
    canceledAt: null,
    state: { id: 's-plan', name: 'Planning', type: 'started' },
    assignee: null,
    labels: { nodes: [], pageInfo: { hasNextPage: false } },
    inverseRelations: { nodes: [], pageInfo: { hasNextPage: false } },
    ...overrides,
  }
}

export const catalogue: Catalogue = {
  teamId: 'team-1',
  viewerId: 'viewer-1',
  states: [
    { id: 's-plan', name: 'Planning', type: 'started', position: 1 },
    { id: 's-impl', name: 'implementing', type: 'started', position: 2 },
    { id: 's-done-late', name: 'Shipped', type: 'completed', position: 9 },
    { id: 's-done', name: 'Done', type: 'completed', position: 5 },
  ],
  labels: [
    { id: 'l-port', name: 'port', isGroup: false, team: { id: 'team-1' } },
    { id: 'l-needs', name: 'Needs you', isGroup: false, team: null },
    { id: 'l-needs-team', name: 'needs you', isGroup: false, team: { id: 'team-1' } },
  ],
}

export const catalogueReply: unknown = {
  viewer: { id: catalogue.viewerId },
  teams: { nodes: [{ id: catalogue.teamId, states: { nodes: catalogue.states, pageInfo: { hasNextPage: false } } }] },
  issueLabels: { nodes: catalogue.labels },
}

export type LinearReply = (request: LinearRequest) => LinearHttpResult

export const reply = (data: unknown): LinearHttpResult => ({ ok: true, data, rateLimit: { remaining: null, resetAt: null } })

/** Answers each request by the operation name in its document; an unscripted one throws. */
export function linearContext(answers: Readonly<Record<string, LinearReply>>, viewerLogin = 'octo'): { ctx: LinearReadContext; requests: LinearRequest[] } {
  const requests: LinearRequest[] = []
  const platform = createFakePlatform()
  const ctx: LinearReadContext = {
    ...platform,
    env: { LINEAR_API_KEY: 'lin_api_key' },
    linearHttp: (request) => {
      requests.push(request)
      const operation = /(?:query|mutation) (\w+)/.exec(request.query)?.[1] ?? ''
      const answer = answers[operation]
      if (answer === undefined) throw new Error(`unscripted Linear operation ${operation}`)
      return Promise.resolve(answer(request))
    },
    githubViewer: () => Promise.resolve({ ok: true, login: viewerLogin }),
  }
  return { ctx, requests }
}
