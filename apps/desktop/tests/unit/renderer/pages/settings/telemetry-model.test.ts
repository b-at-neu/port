import { describe, expect, it } from 'vitest'
import { cardView, collectedGroups, noticeOpen } from '@/renderer/pages/settings/telemetry-model'
import { CATALOG } from '@/utils/telemetry/catalog'

describe('collectedGroups', () => {
  it('lists each group the catalog uses exactly once', () => {
    const groups = collectedGroups(CATALOG)
    expect(new Set(groups).size).toBe(groups.length)
    expect([...groups].sort()).toEqual([...new Set(Object.values(CATALOG).map((entry) => entry.group))].sort())
  })
})

describe('cardView', () => {
  it.each([
    { sends: false, readable: true, enabled: true, view: 'never' },
    { sends: true, readable: false, enabled: false, view: 'unreadable' },
    { sends: true, readable: true, enabled: true, view: 'on' },
    { sends: true, readable: true, enabled: false, view: 'off' },
  ])('$view', ({ view, ...state }) => {
    expect(cardView(state)).toBe(view)
  })
})

describe('noticeOpen', () => {
  it.each([
    { name: 'pending', query: { status: 'pending', data: undefined }, open: false },
    { name: 'error', query: { status: 'error', data: undefined }, open: false },
    { name: 'due', query: { status: 'success', data: { noticeDue: true } }, open: true },
    { name: 'not due', query: { status: 'success', data: { noticeDue: false } }, open: false },
  ] as const)('$name', ({ query, open }) => {
    expect(noticeOpen(query)).toBe(open)
  })
})
