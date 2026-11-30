import { describe, expect, it } from 'vitest'
import { createPrecheck } from '@/main/linear/tracker/precheck'
import type { RepoId } from '@/utils/repos'
import { issueNode, linearContext, linearSubject, reply } from '../../../../support/linear-issue'

const repoId = 'r1' as RepoId
const target = { repoId, repo: { owner: 'o', name: 'a' } }
const page = (...nodes: { id: string; updatedAt: string }[]) => reply({ issues: { nodes: nodes.map((node) => issueNode(node)), pageInfo: { hasNextPage: false, endCursor: null } } })

describe('createPrecheck', () => {
  it('primes on the first call and reports no change', async () => {
    const { ctx } = linearContext({ IssuesUpdatedSince: () => page({ id: 'a', updatedAt: '2026-01-01T00:00:00.000Z' }) })
    expect(await createPrecheck(ctx).precheck(linearSubject, target)).toMatchObject({ ok: true, changed: false })
  })

  it('reports a change when an issue was updated after the cursor', async () => {
    let answer = page({ id: 'a', updatedAt: '2026-01-01T00:00:00.000Z' })
    const { ctx } = linearContext({ IssuesUpdatedSince: () => answer })
    const { precheck } = createPrecheck(ctx)
    await precheck(linearSubject, target)
    answer = page({ id: 'b', updatedAt: '2026-01-01T00:00:05.000Z' })
    expect(await precheck(linearSubject, target)).toMatchObject({ ok: true, changed: true })
  })

  it('does not report the issue at the cursor again', async () => {
    const { ctx } = linearContext({ IssuesUpdatedSince: () => page({ id: 'a', updatedAt: '2026-01-01T00:00:00.000Z' }) })
    const { precheck } = createPrecheck(ctx)
    await precheck(linearSubject, target)
    expect(await precheck(linearSubject, target)).toMatchObject({ ok: true, changed: false })
  })

  it('fails when Linear cannot be read and keeps the cursor', async () => {
    let answer: ReturnType<typeof page> | { ok: false; kind: 'network'; message: string; resetAt: null } = page({ id: 'a', updatedAt: '2026-01-01T00:00:00.000Z' })
    const { ctx } = linearContext({ IssuesUpdatedSince: () => answer })
    const { precheck } = createPrecheck(ctx)
    await precheck(linearSubject, target)
    answer = { ok: false, kind: 'network', message: 'down', resetAt: null }
    expect(await precheck(linearSubject, target)).toMatchObject({ ok: false })
    answer = page({ id: 'b', updatedAt: '2026-01-01T00:00:05.000Z' })
    expect(await precheck(linearSubject, target)).toMatchObject({ ok: true, changed: true })
  })

  it('primes again after forget', async () => {
    const { ctx } = linearContext({ IssuesUpdatedSince: () => page({ id: 'a', updatedAt: '2026-01-01T00:00:05.000Z' }) })
    const { precheck, forget } = createPrecheck(ctx)
    await precheck(linearSubject, target)
    forget(repoId)
    expect(await precheck(linearSubject, target)).toMatchObject({ ok: true, changed: false })
  })
})
