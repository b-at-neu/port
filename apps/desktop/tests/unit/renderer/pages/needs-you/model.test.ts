import { describe, expect, it } from 'vitest'
import type { ItemOverrideResult } from '@/types/actions'
import type { WriteOutcome } from '@/types/writes'
import type { NeedsYouItem } from '@/types/board'
import { actionFor, emptyStateOf, intentOf, overrideToastOf, retryLinkToastOf } from '@/renderer/pages/needs-you/model'
import { overrideRestartedTitle } from '@/renderer/pages/needs-you/copy'

describe('stack-unlinked row', () => {
  const item = {
    kind: 'stack-unlinked',
    repoId: 'repo-a',
    repo: 'o/r',
    number: 9,
    title: null,
    url: 'https://example.test/pr/9',
    ticket: null,
    at: null,
    matchedRow: null,
    failure: { number: 9, base: 8, cause: 'extension-missing', message: 'm', at: 'then' },
  } as NeedsYouItem

  it('offers a retry as the primary action', () => {
    expect(actionFor(item).kind).toBe('retry-link')
    expect(intentOf(item)).toEqual({ kind: 'retry-link', repoId: 'repo-a', number: 9 })
  })

  it.each([
    ['ok', 'success'],
    ['not-failed', 'info'],
    ['not-owned', 'error'],
  ] as const)('reads a %s result as %s', (kind, tone) => {
    expect(retryLinkToastOf(9, { kind }).tone).toBe(tone)
  })
})

describe('dispatch-failed row', () => {
  const row = (leftover: { path: string; discarded: boolean } | null) =>
    ({ kind: 'dispatch-failed', repoId: 'repo-a', repo: 'o/r', number: 4, title: null, url: 'https://example.test/4', ticket: null, at: null, matchedRow: null, record: { leftover } }) as unknown as NeedsYouItem

  it('offers discarding the worktree when a leftover blocks the launch', () => {
    const item = row({ path: '/w/4-x', discarded: false })
    expect(actionFor(item).kind).toBe('discard-leftover')
    expect(intentOf(item)).toEqual({ kind: 'discard-leftover', repoId: 'repo-a', path: '/w/4-x' })
  })

  it.each([
    ['no leftover', null],
    ['a discarded leftover', { path: '/w/4-x', discarded: true }],
  ] as const)('does not offer a discard for %s', (_name, leftover) => {
    expect(actionFor(row(leftover)).kind).not.toBe('discard-leftover')
  })
})

describe('plan-review row', () => {
  function planReviewItem(overrides: { sessionKey?: string; permissionId?: string } = {}): NeedsYouItem {
    return {
      kind: 'plan-review',
      repoId: 'repo-a',
      repo: 'o/r',
      number: 7,
      title: null,
      url: 'https://example.test/7',
      ticket: null,
      at: null,
      matchedRow: null,
      row: null,
      ...overrides,
    } as unknown as NeedsYouItem
  }

  it('opens the live session when a session key is present', () => {
    const item = planReviewItem({ sessionKey: 'session-key-1', permissionId: 'perm-1' })
    expect(actionFor(item).kind).toBe('open')
    expect(intentOf(item)).toEqual({ kind: 'session', sessionKey: 'session-key-1' })
  })

  it('falls back to the issue URL when no session key is present', () => {
    const item = planReviewItem()
    expect(intentOf(item)).toEqual({ kind: 'open', url: 'https://example.test/7' })
  })
})

describe('emptyStateOf', () => {
  it.each([
    ['dismissed items stay hidden', { dismissedCount: 2, dismissedShown: false }, 'show-dismissed'],
    ['dismissed items are already shown', { dismissedCount: 2, dismissedShown: true }, 'nothing'],
    ['nothing was dismissed', { dismissedCount: 0, dismissedShown: false }, 'nothing'],
  ] as const)('%s', (_name, state, expected) => {
    expect(emptyStateOf(state)).toBe(expected)
  })
})

describe('overrideToastOf', () => {
  const now = new Date('2026-01-01T00:00:00Z')
  const ok = (outcome: WriteOutcome): ItemOverrideResult => ({ ok: true, outcome, ended: false, startsNow: true })

  it.each([
    ['no-op', ok({ kind: 'no-op' })],
    ['applied', ok({ kind: 'applied', argv: [] })],
  ] as const)('%s is a success', (_name, result) => {
    expect(overrideToastOf('7', result, now)).toMatchObject({ tone: 'success', title: overrideRestartedTitle('7') })
  })

  it('reports a stale label as info', () => {
    const toast = overrideToastOf('7', ok({ kind: 'mirror-failed', mirror: { kind: 'item-unavailable' } }), now)
    expect(toast.tone).toBe('info')
    expect(toast.title).toContain("label couldn't be updated")
  })

  it.each([
    ['moved', { ok: false, reason: 'moved', expected: 'a', observed: 'b' }],
    ['precondition-failed', ok({ kind: 'precondition-failed', conflict: { kind: 'precondition-failed', expected: ['a'], observed: ['b'], readAt: '2026-01-01T00:00:00Z' } })],
  ] as const)('%s is an error', (_name, result) => {
    expect(overrideToastOf('7', result, now).tone).toBe('error')
  })
})
