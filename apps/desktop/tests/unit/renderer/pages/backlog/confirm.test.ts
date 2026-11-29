import { describe, expect, it } from 'vitest'
import type { BacklogRowView } from '@/types/backlog'
import { blockedStateOf, workOnReasons } from '@/renderer/pages/backlog/confirm'
import { backlogRow } from '../../../../support/backlog-row'

const BLOCKER = { number: 43, title: 'Rate-limit search', url: 'u43', state: 'OPEN' }
const blockers = (open: readonly (typeof BLOCKER)[], shown = open.length, total = open.length): BacklogRowView['blockers'] => ({ ok: true, open, shown, total })

describe('blockedStateOf', () => {
  it.each([
    ['an unreadable read', backlogRow(45, { blockers: { ok: false, reason: 'malformed' } }), null],
    ['no blockers', backlogRow(45), null],
    ['only closed blockers, complete', backlogRow(45, { blockers: blockers([], 2, 2) }), null],
    ['an open blocker', backlogRow(45, { blockers: blockers([BLOCKER]) }), { kind: 'blocked', blockers: [BLOCKER], truncation: null }],
    ['an open blocker and a truncated read', backlogRow(45, { blockers: blockers([BLOCKER], 100, 120) }), { kind: 'blocked', blockers: [BLOCKER], truncation: { shown: 100, total: 120 } }],
    ['a truncated read with no open blocker', backlogRow(45, { blockers: blockers([], 100, 120) }), { kind: 'unknown', shown: 100, total: 120 }],
  ])('is decided by %s', (_name, row, expected) => {
    expect(blockedStateOf(row)).toEqual(expected)
  })
})

describe('workOnReasons', () => {
  it.each([
    ['an unblocked row', backlogRow(45), null],
    ['sub-issues and no blockers', backlogRow(45, { subIssueCount: 3 }), null],
    ['an unreadable blocker read, since blocked is advisory', backlogRow(45, { blockers: { ok: false, reason: 'malformed' } }), null],
    ['only closed blockers fetched', backlogRow(45, { blockers: blockers([], 2, 2) }), null],
    ['an open blocker', backlogRow(45, { blockers: blockers([BLOCKER]) }), { blockers: [BLOCKER], truncation: null }],
    ['more blockers than were fetched', backlogRow(45, { blockers: blockers([BLOCKER], 10, 14) }), { blockers: [BLOCKER], truncation: { shown: 10, total: 14 } }],
    ['a truncated read with no open blocker', backlogRow(45, { blockers: blockers([], 100, 120) }), { blockers: [], truncation: { shown: 100, total: 120 } }],
  ])('is decided by %s', (_name, row, expected) => {
    expect(workOnReasons(row)).toEqual(expected)
  })
})
