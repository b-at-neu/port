import { describe, expect, it } from 'vitest'
import { createLinearTracker } from '@/main/linear/tracker'
import type { PostCommentParams } from '@/types/writes'
import type { RepoId } from '@/utils/repos'
import { catalogueReply, issueNode, linearContext, linearSubject, reply } from '../../../../support/linear-issue'

const comment = (kind: 'issue' | 'pull-request' = 'issue'): PostCommentParams => ({
  request: { repoId: 'r' as RepoId, repo: 'o/a', kind, number: 7, body: 'hello', action: 'test', scratchDir: '/tmp' },
  repoRoot: '/repo',
  auditDir: '/audit',
})

const found = () => reply({ issues: { nodes: [issueNode()], pageInfo: { hasNextPage: false } } })

describe('postComment', () => {
  it('creates the comment on the issue id from a fresh read', async () => {
    const { ctx, requests } = linearContext({ IssuesByNumber: found, CommentCreate: () => reply({ commentCreate: { success: true, comment: { url: 'u' } } }) })
    expect(await createLinearTracker(ctx).postComment(linearSubject, comment())).toEqual({ kind: 'applied', argv: ['linear', 'commentCreate', 'ENG-7'] })
    expect(requests[1]?.variables).toEqual({ input: { issueId: 'issue-7', body: 'hello' } })
  })

  it('refuses a pull request without calling Linear', async () => {
    const { ctx, requests } = linearContext({})
    expect(await createLinearTracker(ctx).postComment(linearSubject, comment('pull-request'))).toMatchObject({ kind: 'write-failed', classification: 'unknown' })
    expect(requests).toEqual([])
  })

  it('reports an issue Linear does not have', async () => {
    const { ctx } = linearContext({ IssuesByNumber: () => reply({ issues: { nodes: [], pageInfo: { hasNextPage: false } } }) })
    expect(await createLinearTracker(ctx).postComment(linearSubject, comment())).toEqual({ kind: 'item-unavailable' })
  })

  it('classifies a failed write', async () => {
    const { ctx } = linearContext({ IssuesByNumber: found, CommentCreate: () => ({ ok: false, kind: 'rate-limited', message: 'slow down', resetAt: null }) })
    expect(await createLinearTracker(ctx).postComment(linearSubject, comment())).toMatchObject({ kind: 'write-failed', classification: 'rate-limited', stderr: 'slow down' })
  })
})

describe('postPlanBody', () => {
  it('writes the issue description', async () => {
    const { ctx, requests } = linearContext({
      IssuesByNumber: found,
      IssueUpdate: () => reply({ issueUpdate: { success: true, issue: { id: 'issue-7', state: { id: 's' }, assignee: null, labels: { nodes: [], pageInfo: { hasNextPage: false } } } } }),
    })
    expect(await createLinearTracker(ctx).postPlanBody(linearSubject, comment())).toEqual({ kind: 'applied', argv: ['linear', 'issueUpdate', 'ENG-7'] })
    expect(requests[1]?.variables).toEqual({ id: 'issue-7', input: { description: 'hello' } })
  })
})

describe('mirrorIssue', () => {
  const params = { repo: 'o/a', repoId: 'r' as RepoId, number: 7, action: 'test', addNames: ['Implementing'], removeNames: ['Planning'], addAssignees: [], removeAssignees: [], observed: { labels: ['Planning'], assignees: [], readAt: 't' }, repoRoot: '/repo', auditDir: '/audit', done: false }
  const updated = (stateId: string) => reply({ issueUpdate: { success: true, issue: { id: 'issue-7', state: { id: stateId }, assignee: null, labels: { nodes: [], pageInfo: { hasNextPage: false } } } } })

  it('sends one issueUpdate and verifies the reply', async () => {
    const { ctx, requests } = linearContext({ IssuesByNumber: found, TeamCatalogue: () => reply(catalogueReply), IssueUpdate: () => updated('s-impl') })
    expect(await createLinearTracker(ctx).mirrorIssue(linearSubject, params)).toEqual({ kind: 'applied', argv: ['linear', 'issueUpdate', 'ENG-7'] })
    expect(requests.filter((request) => request.query.includes('mutation IssueUpdate'))).toHaveLength(1)
  })

  it('fails verification when the reply does not show the change', async () => {
    const { ctx } = linearContext({ IssuesByNumber: found, TeamCatalogue: () => reply(catalogueReply), IssueUpdate: () => updated('s-plan') })
    expect(await createLinearTracker(ctx).mirrorIssue(linearSubject, params)).toMatchObject({ kind: 'verify-failed' })
  })

  it('sends nothing when the issue already shows the ticket', async () => {
    const { ctx, requests } = linearContext({ IssuesByNumber: found, TeamCatalogue: () => reply(catalogueReply) })
    expect(await createLinearTracker(ctx).mirrorIssue(linearSubject, { ...params, addNames: ['Planning'], removeNames: [] })).toEqual({ kind: 'no-op' })
    expect(requests.some((request) => request.query.includes('mutation'))).toBe(false)
  })

  it('reads the catalogue once for two writes within its lifetime', async () => {
    const { ctx, requests } = linearContext({ IssuesByNumber: found, TeamCatalogue: () => reply(catalogueReply), IssueUpdate: () => updated('s-impl') })
    const tracker = createLinearTracker(ctx)
    await tracker.mirrorIssue(linearSubject, params)
    await tracker.mirrorIssue(linearSubject, params)
    expect(requests.filter((request) => request.query.includes('query TeamCatalogue'))).toHaveLength(1)
  })
})
