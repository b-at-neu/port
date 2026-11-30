import { describe, expect, it } from 'vitest'
import { readLedger, writeLedger } from '@/main/linear/tracker/ledger'
import { issueNode, linearContext, linearSubject, reply } from '../../../../support/linear-issue'

const table = '## Pipeline Cost\n\n| Stage | Seconds |\n| --- | --- |\n| plan | 60 |\n'
const comments = (nodes: unknown[], hasNextPage = false) => reply({ issues: { nodes: [{ id: 'i1', comments: { nodes, pageInfo: { hasNextPage } } }] } })
const params = { owner: 'o', name: 'a', issue: 7 }

describe('readLedger', () => {
  it('reports no ledger when none of the viewer comments carries the heading', async () => {
    const { ctx } = linearContext({ LedgerComments: () => comments([{ id: 'c1', body: table, user: { isMe: false } }]) })
    expect(await readLedger(ctx, linearSubject, params)).toEqual({ ok: true, rows: [], seconds: 0, ref: null })
  })

  it('holds dispatch when the comment page is truncated', async () => {
    const { ctx } = linearContext({ LedgerComments: () => comments([], true) })
    expect(await readLedger(ctx, linearSubject, params)).toMatchObject({ ok: false })
  })

  it('holds dispatch when the issue is missing', async () => {
    const { ctx } = linearContext({ LedgerComments: () => reply({ issues: { nodes: [] } }) })
    expect(await readLedger(ctx, linearSubject, params)).toMatchObject({ ok: false })
  })

  it('holds dispatch when the viewer comment does not parse', async () => {
    const { ctx } = linearContext({ LedgerComments: () => comments([{ id: 'c1', body: '## Pipeline Cost\nnonsense', user: { isMe: true } }]) })
    expect(await readLedger(ctx, linearSubject, params)).toMatchObject({ ok: false })
  })
})

describe('writeLedger', () => {
  it('updates the comment it was given', async () => {
    const { ctx, requests } = linearContext({ CommentUpdate: () => reply({ commentUpdate: { success: true } }) })
    expect(await writeLedger(ctx, linearSubject, { ...params, ref: 'c1', body: table, scratchDir: '/tmp' })).toEqual({ ok: true })
    expect(requests[0]?.variables).toMatchObject({ id: 'c1', input: { body: table } })
  })

  it('creates the comment on the resolved issue when there is no ref', async () => {
    const { ctx, requests } = linearContext({
      IssuesByNumber: () => reply({ issues: { nodes: [issueNode()], pageInfo: { hasNextPage: false } } }),
      CommentCreate: () => reply({ commentCreate: { success: true, comment: { url: 'u' } } }),
    })
    expect(await writeLedger(ctx, linearSubject, { ...params, ref: null, body: table, scratchDir: '/tmp' })).toEqual({ ok: true })
    expect(requests.at(-1)?.variables).toMatchObject({ input: { issueId: 'issue-7', body: table } })
  })

  it('fails when Linear refuses the update', async () => {
    const { ctx } = linearContext({ CommentUpdate: () => reply({ commentUpdate: { success: false } }) })
    expect(await writeLedger(ctx, linearSubject, { ...params, ref: 'c1', body: table, scratchDir: '/tmp' })).toMatchObject({ ok: false })
  })
})
