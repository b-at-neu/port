import { describe, expect, it } from 'vitest'
import { createRefreshMemo, createRerunMemo } from '@/main/pipeline/tick/ledger'
import { observationsOf } from '@/main/pipeline/tick/observe'
import type { StackBase } from '@/types/github'
import type { TickClaim, TickHeld } from '@/types/tick'
import type { RepoId } from '@/utils/repos'
import { reconciledItem } from '../../../../support/board-snapshot'
import { queuedAt, ticketAt } from '../../../../support/tickets'

const REPO = 'repo-a' as RepoId
const PR = { number: 7, kind: 'pull-request', stage: 'revise' } as const
const held = (reason: TickHeld['reason'], escalation: TickHeld['escalation'] = null, base: Pick<TickHeld, 'number' | 'kind' | 'stage'> = PR): TickHeld => ({ ...base, reason, contention: null, escalation })
const claim = (number: number): TickClaim => ({ number, kind: 'issue', stage: 'implement', class: 'stalled-confirmed', retryable: true })

function observe(over: { readonly items?: Parameters<typeof reconciledItem>[0][]; readonly claims?: TickClaim[]; readonly held?: TickHeld[] }) {
  return observationsOf({
    repoId: REPO,
    items: (over.items ?? []).map((o) => reconciledItem(o)),
    claims: over.claims ?? [],
    held: over.held ?? [],
    viewer: 'op',
    refreshMemo: createRefreshMemo(),
    checkDispositions: {},
    adopted: new Set(),
    rerunMemo: createRerunMemo(),
  })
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

  it('reports the same head twice as stuck instead of refreshing again', () => {
    const refreshMemo = createRefreshMemo()
    refreshMemo.set(REPO, 900, { sha: 'sha1', count: 1 })
    const items = [reconciledItem(stacked({ oid: 'new', status: 'DIVERGED' }))]
    const out = observationsOf({ repoId: REPO, items, claims: [], held: [], viewer: 'op', refreshMemo, checkDispositions: {}, adopted: new Set(), rerunMemo: createRerunMemo() })
    expect(out).toEqual([expect.objectContaining({ kind: 'refresh-stuck', number: 900, reason: 'same-sha' })])
  })

  it('records an advanced base the pull request already contains', () => {
    expect(observe({ items: [stacked({ oid: 'new', status: 'AHEAD' })] })).toEqual([{ kind: 'stack-base', number: 900, itemKind: 'pull-request', oid: 'new' }])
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
