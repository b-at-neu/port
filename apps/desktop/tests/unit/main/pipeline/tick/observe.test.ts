import { describe, expect, it } from 'vitest'
import { createRefreshMemo, createRerunMemo, createStackLinkMemo } from '@/main/pipeline/tick/ledger'
import { observationsOf } from '@/main/pipeline/tick/observe'
import type { StackBase } from '@/types/github'
import type { StackLinkMemo, TickClaim, TickHeld } from '@/types/tick'
import type { RepoId } from '@/utils/repos'
import { reconciledItem } from '../../../../support/board-snapshot'
import { NOW, queuedAt, ticketAt, ticketOf } from '../../../../support/tickets'

const REPO = 'repo-a' as RepoId
const PR = { number: 7, kind: 'pull-request', stage: 'revise' } as const
const held = (reason: TickHeld['reason'], escalation: TickHeld['escalation'] = null, base: Pick<TickHeld, 'number' | 'kind' | 'stage'> = PR): TickHeld => ({ ...base, reason, contention: null, recommend: null, escalation })
const claim = (number: number): TickClaim => ({ number, kind: 'issue', stage: 'implement', class: 'stalled-confirmed', retryable: true })

function observeParams(items: Parameters<typeof reconciledItem>[0][], over: { readonly claims?: TickClaim[]; readonly held?: TickHeld[] } = {}) {
  return {
    repoId: REPO,
    items: items.map((o) => reconciledItem(o)),
    claims: over.claims ?? [],
    held: over.held ?? [],
    viewer: 'op',
    refreshMemo: createRefreshMemo(),
    checkDispositions: {},
    adopted: new Set<number>(),
    rerunMemo: createRerunMemo(),
    now: new Date(NOW),
  }
}

function observe(over: { readonly items?: Parameters<typeof reconciledItem>[0][]; readonly claims?: TickClaim[]; readonly held?: TickHeld[] }) {
  return observationsOf(observeParams(over.items ?? [], over))
}

const pr = (over: Parameters<typeof reconciledItem>[0] = {}) => ({ kind: 'pull-request' as const, number: 7, ...over })
const CHECK_HOLD = { kind: 'check-hold', state: 'red', checks: ['build'] } as unknown as TickHeld['escalation']

describe('observationsOf — skipped candidates', () => {
  it.each([
    { name: 'a stalled claim whose item is gone', input: { claims: [claim(3)] } },
    { name: 'a stalled claim on an item the viewer does not hold', input: { claims: [claim(3)], items: [{ number: 3, assignees: ['other'] }] } },
    { name: 'a cycle-cap hold whose item is gone', input: { held: [held('cycle-cap')] } },
    { name: 'a zero-diff hold with no head', input: { items: [pr({ headRefOid: null })], held: [held('zero-diff')] } },
    { name: 'a red check hold whose item is gone', input: { held: [held('check-hold', CHECK_HOLD)] } },
    { name: 'a conflicting hold whose item is gone', input: { held: [held('conflicting')] } },
  ])('emits nothing for $name', ({ input }) => {
    expect(observe(input)).toEqual([])
  })
})

describe('observationsOf — stacked pull requests', () => {
  const stacked = (stackBase: StackBase) => pr({ number: 900, assignees: ['op'], headRefOid: 'sha1', stackBase, ticket: ticketAt('review', queuedAt(), { stackedOn: 1, stackBaseOid: 'old' }) })

  it('refreshes a stale stacked pull request with the stack-base cause', () => {
    expect(observe({ items: [stacked({ oid: 'new', status: 'DIVERGED' })] })).toEqual([
      expect.objectContaining({ kind: 'refresh', number: 900, cause: 'stack-base', from: 'review' }),
    ])
  })

  it.each([
    { mergeable: 'MERGEABLE' as const, expected: [] },
    { mergeable: 'UNKNOWN' as const, expected: [] },
    { mergeable: 'CONFLICTING' as const, expected: [expect.objectContaining({ kind: 'refresh', number: 900, cause: 'conflict', from: 'merge' })] },
  ])('an approved stacked pull request reading $mergeable gives $expected', ({ mergeable, expected }) => {
    const approved = pr({ number: 900, assignees: ['op'], headRefOid: 'sha1', mergeable, stackBase: { oid: 'new', status: 'DIVERGED' }, ticket: ticketAt('merge', { kind: 'waiting-on-you', gate: 'merge', detail: '' }, { stackedOn: 1, stackBaseOid: 'old', pr: { number: 900, approvedAt: NOW } }) })
    expect(observe({ items: [approved] })).toEqual(expected)
  })

  it('reports the same head twice as stuck instead of refreshing again', () => {
    const refreshMemo = createRefreshMemo()
    refreshMemo.set(REPO, 900, { sha: 'sha1', count: 1 })
    const items = [reconciledItem(stacked({ oid: 'new', status: 'DIVERGED' }))]
    const out = observationsOf({ repoId: REPO, items, claims: [], held: [], viewer: 'op', refreshMemo, checkDispositions: {}, adopted: new Set(), rerunMemo: createRerunMemo(), now: new Date(NOW) })
    expect(out).toEqual([expect.objectContaining({ kind: 'refresh-stuck', number: 900, reason: 'same-sha' })])
  })

  it('waits while the head a refresh pushed is not yet visible', () => {
    const refreshMemo = createRefreshMemo()
    refreshMemo.set(REPO, 900, { sha: 'sha1', count: 1 })
    refreshMemo.landed(REPO, 900, 'sha2', Date.parse(NOW))
    const items = [reconciledItem(stacked({ oid: 'new', status: 'DIVERGED' }))]
    const out = observationsOf({ repoId: REPO, items, claims: [], held: [], viewer: 'op', refreshMemo, checkDispositions: {}, adopted: new Set(), rerunMemo: createRerunMemo(), now: new Date(NOW) })
    expect(out).toEqual([])
  })

  it('records an advanced base the pull request already contains', () => {
    expect(observe({ items: [stacked({ oid: 'new', status: 'AHEAD' })] })).toEqual([{ kind: 'stack-base', number: 900, itemKind: 'pull-request', oid: 'new' }])
  })
})

describe('observationsOf — stack links', () => {
  const base = pr({ number: 800, assignees: ['op'], headRefName: '1-base', baseRefName: 'dev', ticket: ticketOf({ ticket: 1, stage: 'review', pr: { number: 800, approvedAt: null } }) })
  const upper = pr({ number: 900, assignees: ['op'], baseRefName: '1-base', ticket: ticketAt('review', queuedAt(), { stackedOn: 1 }) })
  const link = (memo: StackLinkMemo) => observationsOf({ ...observeParams([base, upper]), stackLinkMemo: memo })

  it('links a chained pair once', () => {
    const memo = createStackLinkMemo()
    expect(link(memo)).toEqual([{ kind: 'stack-link', number: 900, itemKind: 'pull-request', base: 800, bottomBase: 'dev' }])
    memo.set(REPO, 900, 800, null)
    expect(link(memo)).toEqual([])
  })

  it('links again once the operator clears a failure', () => {
    const memo = createStackLinkMemo()
    memo.set(REPO, 900, 800, { number: 900, base: 800, cause: 'write-failed', message: 'boom', at: 'then' })
    expect(link(memo)).toEqual([])
    memo.clear(REPO, 900)
    expect(link(memo)).toHaveLength(1)
  })

  it('drops the memo entry of a pull request that is no longer open', () => {
    const memo = createStackLinkMemo()
    memo.set(REPO, 999, 800, { number: 999, base: 800, cause: 'write-failed', message: 'boom', at: 'then' })
    link(memo)
    expect(memo.failures(REPO)).toEqual([])
  })
})

describe('observationsOf — defaults', () => {
  it('reports a cycle-cap hold with no escalation as count 0 of cap 0', () => {
    expect(observe({ items: [pr()], held: [held('cycle-cap')] })).toEqual([{ kind: 'cycle-cap', number: 7, itemKind: 'pull-request', count: 0, cap: 0 }])
  })

  it('reports a zero-diff hold with no review count as 0', () => {
    expect(observe({ items: [pr({ headRefOid: 'sha1', reviewCycleCount: undefined })], held: [held('zero-diff')] })).toEqual([{ kind: 'zero-diff', number: 7, itemKind: 'pull-request', count: 0, headRefOid: 'sha1' }])
  })
})
