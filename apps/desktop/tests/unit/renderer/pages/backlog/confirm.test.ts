import { describe, expect, it } from 'vitest'
import { blockedStateOf, workOnReasons } from '@/renderer/pages/backlog/confirm'
import { backlogRow, blockedBy } from '../../../../support/backlog-row'

const open = (number: number) => ({ number, title: `#${number}`, url: `u${number}`, state: 'OPEN' })

describe('blockedStateOf', () => {
  it('is stackable when stackOn names an open blocker', () => {
    expect(blockedStateOf(backlogRow(1, { blockers: blockedBy(5, 6), stackOn: 6 }))).toEqual({ kind: 'stackable', base: open(6) })
  })

  it.each([
    { name: 'stackOn is null', stackOn: null },
    { name: 'stackOn is not an open blocker', stackOn: 9 },
  ])('stays blocked when $name', ({ stackOn }) => {
    expect(blockedStateOf(backlogRow(1, { blockers: blockedBy(5), stackOn }))).toEqual({ kind: 'blocked', blockers: [open(5)], truncation: null })
  })

  it('keeps unknown and unblocked states', () => {
    expect(blockedStateOf(backlogRow(1, { blockers: { ok: true, open: [], shown: 0, total: 2 } }))).toEqual({ kind: 'unknown', shown: 0, total: 2 })
    expect(blockedStateOf(backlogRow(1))).toBeNull()
  })
})

describe('workOnReasons', () => {
  it('is null for a stackable row', () => {
    expect(workOnReasons(backlogRow(1, { blockers: blockedBy(5), stackOn: 5 }))).toBeNull()
  })

  it('still lists the blockers of a blocked row', () => {
    expect(workOnReasons(backlogRow(1, { blockers: blockedBy(5) }))).toEqual({ blockers: [open(5)], truncation: null })
  })
})
