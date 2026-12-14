import { describe, expect, it } from 'vitest'
import { createLinearTracker } from '@/main/linear/tracker'
import type { RepoId } from '@/utils/repos'
import { issueNode, linearContext, linearSubject, reply } from '../../../../support/linear-issue'

const target = { repo: { owner: 'o', name: 'a' }, repoId: 'r' as RepoId, repoRoot: '/repo', auditDir: '/audit', scratchDir: '/tmp' }
const team = () => reply({ teams: { nodes: [{ id: 'team-1' }] } })
const nodes = () => reply({ issues: { nodes: [issueNode({ number: 7, id: 'issue-7', identifier: 'ENG-7' }), issueNode({ number: 8, id: 'issue-8', identifier: 'ENG-8' })], pageInfo: { hasNextPage: false } } })

describe('createTicket', () => {
  it('returns the number Linear read back', async () => {
    const { ctx, requests } = linearContext({ TeamId: team, IssueCreate: () => reply({ issueCreate: { success: true, issue: { number: 9, identifier: 'ENG-9', url: 'u' } } }) })
    expect(await createLinearTracker(ctx).createTicket(linearSubject, { target, title: 't', body: 'b' })).toMatchObject({ result: { ok: true, number: 9, url: 'u' } })
    expect(requests[1]?.variables).toEqual({ input: { teamId: 'team-1', title: 't', description: 'b' } })
  })

  it('assigns the ticket to the viewer when asked', async () => {
    const { ctx, requests } = linearContext({
      TeamIdAndViewer: () => reply({ viewer: { id: 'user-1' }, teams: { nodes: [{ id: 'team-1' }] } }),
      IssueCreate: () => reply({ issueCreate: { success: true, issue: { number: 9, identifier: 'ENG-9', url: 'u' } } }),
    })
    expect(await createLinearTracker(ctx).createTicket(linearSubject, { target, title: 't', body: 'b', assignSelf: true })).toMatchObject({ result: { ok: true, number: 9 } })
    expect(requests[1]?.variables).toEqual({ input: { teamId: 'team-1', title: 't', description: 'b', assigneeId: 'user-1' } })
  })

  it('says may-exist when the reply was lost', async () => {
    const { ctx } = linearContext({ TeamId: team, IssueCreate: () => ({ ok: false, kind: 'network', message: 'reset', resetAt: null }) })
    expect(await createLinearTracker(ctx).createTicket(linearSubject, { target, title: 't', body: 'b' })).toMatchObject({ result: { ok: false, kind: 'may-exist' } })
  })

  it('says may-exist when success carries no issue', async () => {
    const { ctx } = linearContext({ TeamId: team, IssueCreate: () => reply({ issueCreate: { success: true, issue: null } }) })
    expect(await createLinearTracker(ctx).createTicket(linearSubject, { target, title: 't', body: 'b' })).toMatchObject({ result: { kind: 'may-exist' } })
  })

  it('fails outright when Linear refuses', async () => {
    const { ctx } = linearContext({ TeamId: team, IssueCreate: () => reply({ issueCreate: { success: false, issue: null } }) })
    expect(await createLinearTracker(ctx).createTicket(linearSubject, { target, title: 't', body: 'b' })).toMatchObject({ result: { kind: 'failed' } })
  })
})

describe('linkParent and addBlockedBy', () => {
  it('sets the parent id on the child', async () => {
    const { ctx, requests } = linearContext({
      IssuesByNumber: nodes,
      IssueUpdate: () => reply({ issueUpdate: { success: true, issue: { id: 'issue-8', state: { id: 's' }, assignee: null, labels: { nodes: [], pageInfo: { hasNextPage: false } } } } }),
    })
    expect(await createLinearTracker(ctx).linkParent(linearSubject, { target, parent: 7, child: 8 })).toMatchObject({ result: { ok: true } })
    expect(requests[1]?.variables).toEqual({ id: 'issue-8', input: { parentId: 'issue-7' } })
  })

  it('sends the blocker as issueId and the blocked ticket as relatedIssueId', async () => {
    const { ctx, requests } = linearContext({ IssuesByNumber: nodes, RelationCreate: () => reply({ issueRelationCreate: { success: true } }) })
    expect(await createLinearTracker(ctx).addBlockedBy(linearSubject, { target, blocked: 8, by: 7 })).toMatchObject({ result: { ok: true } })
    expect(requests[1]?.variables).toEqual({ input: { issueId: 'issue-7', relatedIssueId: 'issue-8', type: 'blocks' } })
  })

  it('refuses a self-link without calling Linear', async () => {
    const { ctx, requests } = linearContext({})
    expect(await createLinearTracker(ctx).linkParent(linearSubject, { target, parent: 7, child: 7 })).toMatchObject({ result: { kind: 'invalid' } })
    expect(requests).toEqual([])
  })
})
