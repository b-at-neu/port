import { describe, expect, it } from 'vitest'
import { readBoardIssues } from '@/main/linear/tracker/board'
import { issueNode, LINEAR_VOCABULARY, linearContext, linearSubject, reply } from '../../../../support/linear-issue'

const params = { repo: { owner: 'o', name: 'a' }, vocabulary: LINEAR_VOCABULARY }
const withComments = (node: ReturnType<typeof issueNode>) => ({ ...node, parent: null, comments: { nodes: [] } })
const labelsReply = reply({ teams: { nodes: [{ states: { nodes: [{ name: 'Planning' }], pageInfo: { hasNextPage: false } } }] }, issueLabels: { nodes: [], pageInfo: { hasNextPage: false } } })

describe('readBoardIssues', () => {
  it('sweeps the open issues of the team in a stage state', async () => {
    const { ctx, requests } = linearContext({
      BoardSweep: () => reply({ issues: { nodes: [withComments(issueNode())], pageInfo: { hasNextPage: false, endCursor: null } } }),
      BoardLabels: () => labelsReply,
    })
    const read = await readBoardIssues(ctx, linearSubject, { ...params, tracked: null })
    expect(read).toMatchObject({ ok: true, swept: [{ number: 7 }], read: [], closed: [] })
    expect(JSON.stringify(requests[0]?.variables)).toContain('ENG')
  })

  it('fails the board when a node has more labels than were read', async () => {
    const truncated = withComments(issueNode({ labels: { nodes: [], pageInfo: { hasNextPage: true } } }))
    const { ctx } = linearContext({
      BoardSweep: () => reply({ issues: { nodes: [truncated], pageInfo: { hasNextPage: false, endCursor: null } } }),
      BoardLabels: () => labelsReply,
    })
    expect(await readBoardIssues(ctx, linearSubject, { ...params, tracked: null })).toMatchObject({ ok: false })
  })

  it('reports a tracked number Linear did not return as closed', async () => {
    const { ctx } = linearContext({
      BoardByNumber: () => reply({ issues: { nodes: [withComments(issueNode())], pageInfo: { hasNextPage: false } } }),
      BoardLabels: () => labelsReply,
    })
    const read = await readBoardIssues(ctx, linearSubject, { ...params, tracked: [{ kind: 'issue', number: 7 }, { kind: 'issue', number: 8 }] })
    expect(read).toMatchObject({ ok: true, read: [{ number: 7 }], closed: [8] })
  })
})
