import { describe, expect, it } from 'vitest'
import { readClaimPreflight, readItemsByNumber, readItemStates } from '@/main/linear/tracker/reads'
import type { LinearHttpResult } from '@/types/linear'
import { issueNode, linearContext, linearSubject, reply } from '../../../../support/linear-issue'

const issues = (...nodes: ReturnType<typeof issueNode>[]) => reply({ issues: { nodes, pageInfo: { hasNextPage: false } } })
const refs = (...numbers: number[]) => numbers.map((number) => ({ kind: 'issue' as const, number }))

describe('readItemsByNumber', () => {
  it('batches fifty numbers per request', async () => {
    const { ctx, requests } = linearContext({ IssuesByNumber: () => issues() })
    await readItemsByNumber(ctx, linearSubject, { repo: { owner: 'o', name: 'a' }, refs: refs(...Array.from({ length: 60 }, (_, index) => index + 1)) })
    expect(requests.map((request) => (request.variables['numbers'] as number[]).length)).toEqual([50, 10])
    expect(requests[0]?.variables['key']).toBe('ENG')
  })

  it('reports a number Linear did not return as unavailable', async () => {
    const { ctx } = linearContext({ IssuesByNumber: () => issues(issueNode({ number: 7 })) })
    const read = await readItemsByNumber(ctx, linearSubject, { repo: { owner: 'o', name: 'a' }, refs: refs(7, 8) })
    expect(read).toMatchObject({ ok: true, resolved: [{ number: 7, kind: 'issue' }], unavailable: [{ kind: 'issue', number: 8 }] })
  })

  it('treats an issue with truncated labels as unavailable, never as unlabelled', async () => {
    const node = issueNode({ labels: { nodes: [], pageInfo: { hasNextPage: true } } })
    const { ctx } = linearContext({ IssuesByNumber: () => issues(node) })
    const read = await readItemsByNumber(ctx, linearSubject, { repo: { owner: 'o', name: 'a' }, refs: refs(7) })
    expect(read).toMatchObject({ ok: true, resolved: [], unavailable: [{ number: 7 }] })
  })

  it('translates an assignee through the GitHub viewer', async () => {
    const { ctx } = linearContext({ IssuesByNumber: () => issues(issueNode({ assignee: { id: 'u', displayName: 'Ann', isMe: true } })) }, 'octo')
    const read = await readItemsByNumber(ctx, linearSubject, { repo: { owner: 'o', name: 'a' }, refs: refs(7) })
    expect(read).toMatchObject({ ok: true, resolved: [{ assignees: ['octo'] }] })
  })

  it.each([
    ['unauthenticated', 'unauthenticated'],
    ['forbidden', 'forbidden'],
    ['rate-limited', 'rate-limited'],
    ['network', 'network'],
    ['timeout', 'timeout'],
    ['output-too-large', 'output-too-large'],
    ['graphql', 'unknown'],
  ] as const)('maps a %s failure to %s', async (kind, expected) => {
    const failure: LinearHttpResult = { ok: false, kind, message: 'nope', resetAt: null }
    const { ctx } = linearContext({ IssuesByNumber: () => failure })
    expect(await readItemsByNumber(ctx, linearSubject, { repo: { owner: 'o', name: 'a' }, refs: refs(7) })).toMatchObject({ ok: false, kind: expected })
  })

  it('reports a schema mismatch as unparseable', async () => {
    const { ctx } = linearContext({ IssuesByNumber: () => reply({ issues: 'nope' }) })
    expect(await readItemsByNumber(ctx, linearSubject, { repo: { owner: 'o', name: 'a' }, refs: refs(7) })).toMatchObject({ ok: false, kind: 'unparseable' })
  })

  it('never carries the key in a failure message', async () => {
    const { ctx } = linearContext({ IssuesByNumber: () => ({ ok: false, kind: 'network', message: 'could not reach Linear', resetAt: null }) })
    const read = await readItemsByNumber(ctx, linearSubject, { repo: { owner: 'o', name: 'a' }, refs: refs(7) })
    expect(JSON.stringify(read)).not.toContain('lin_api_key')
  })
})

describe('readItemStates', () => {
  it('keys each state by ref and leaves a missing issue null', async () => {
    const { ctx } = linearContext({ IssuesByNumber: () => issues(issueNode({ number: 7, state: { id: 's', name: 'Done', type: 'completed' } })) })
    const read = await readItemStates(ctx, linearSubject, { repo: { owner: 'o', name: 'a' }, refs: refs(7, 8) })
    expect(read.ok && [...read.states]).toEqual([
      ['issue:7', 'CLOSED'],
      ['issue:8', null],
    ])
  })
})

describe('readClaimPreflight', () => {
  it('returns the item with the GitHub viewer', async () => {
    const { ctx } = linearContext({ IssuesByNumber: () => issues(issueNode()) }, 'octo')
    expect(await readClaimPreflight(ctx, linearSubject, { repo: { owner: 'o', name: 'a' }, number: 7 })).toMatchObject({ ok: true, viewer: 'octo', item: { number: 7, state: 'OPEN', labels: ['Planning'] } })
  })

  it('returns a null item for an issue that does not exist', async () => {
    const { ctx } = linearContext({ IssuesByNumber: () => issues() })
    expect(await readClaimPreflight(ctx, linearSubject, { repo: { owner: 'o', name: 'a' }, number: 7 })).toMatchObject({ ok: true, item: null })
  })
})
