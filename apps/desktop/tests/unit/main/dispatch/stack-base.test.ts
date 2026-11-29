import { describe, expect, it } from 'vitest'
import type { ResolvedItem } from '@/types/github'
import { stackBaseOf, stackBasePr } from '@/main/dispatch/stack-base'

const pr = (overrides: Partial<ResolvedItem> = {}): ResolvedItem => ({ number: 8, kind: 'pull-request', state: 'OPEN', mergedAt: null, closedAt: null, title: 'base', url: 'u', labels: [], assignees: [], headRefName: '52-ticket', author: null, ...overrides })
const hasPr = { pr: { number: 8, approvedAt: null } }

describe('stackBaseOf', () => {
  const stacked = { stackedOn: 52 }
  const common = { number: 53, integration: 'dev', unavailable: false }
  it.each([
    ['an unstacked ticket', { ticket: { stackedOn: null }, base: null, resolved: undefined }, { kind: 'integration' }],
    ['no ticket', { ticket: null, base: null, resolved: undefined }, { kind: 'integration' }],
    ['an open base pull request', { ticket: stacked, base: hasPr, resolved: pr() }, { kind: 'stacked', branch: '52-ticket' }],
  ])('%s', (_name, input, expected) => {
    expect(stackBaseOf({ ...common, ...input })).toEqual(expected)
  })

  it.each([
    ['a base ticket port does not track', { base: null, resolved: undefined }, "isn't tracking"],
    ['a base ticket without a pull request', { base: { pr: null }, resolved: undefined }, 'no pull request yet'],
    ['a base pull request the re-read did not return', { base: hasPr, resolved: undefined }, "#8 isn't open"],
    ['a closed base pull request', { base: hasPr, resolved: pr({ state: 'CLOSED' }) }, "#8 isn't open"],
    ['a merged base pull request', { base: hasPr, resolved: pr({ state: 'MERGED' }) }, "#8 isn't open"],
    ['a base number that resolved to an issue', { base: hasPr, resolved: pr({ kind: 'issue' }) }, "#8 isn't open"],
    ['a base pull request with no head branch', { base: hasPr, resolved: pr({ headRefName: null }) }, "#8 isn't open"],
  ])('fails visibly for %s', (_name, input, reason) => {
    const result = stackBaseOf({ ...common, ticket: stacked, ...input })
    expect(result.kind).toBe('missing')
    expect(result.kind === 'missing' ? result.message : '').toContain(reason)
  })

  it('fails for an unavailable base pull request even when a stale copy resolved', () => {
    expect(stackBaseOf({ ...common, ticket: stacked, base: hasPr, resolved: pr(), unavailable: true }).kind).toBe('missing')
  })

  it('names the ticket, its base and the integration branch', () => {
    const result = stackBaseOf({ ...common, ticket: stacked, base: { pr: null }, resolved: undefined })
    expect(result).toEqual({ kind: 'missing', message: "#53 wasn't implemented: it is stacked on #52, which has no pull request yet. port won't start it from dev instead." })
  })
})

describe('stackBasePr', () => {
  it.each([
    ['unstacked', { stackedOn: null }, hasPr, null],
    ['no ticket', null, hasPr, null],
    ['a base with a pull request', { stackedOn: 52 }, hasPr, 8],
    ['a base without one', { stackedOn: 52 }, { pr: null }, null],
    ['an untracked base', { stackedOn: 52 }, null, null],
  ])('%s', (_name, ticket, base, expected) => {
    expect(stackBasePr(ticket, base)).toBe(expected)
  })
})
