import { describe, expect, it } from 'vitest'
import { mockupArrows, stepMockup } from '@/renderer/session/mockup-viewer-model'

describe('stepMockup', () => {
  it.each([
    [1, 1, 3, 2],
    [1, -1, 3, 0],
    [0, -1, 3, 0],
    [2, 1, 3, 2],
    [0, 1, 1, 0],
    [0, -1, 1, 0],
  ] as const)('index %i, delta %i of %i gives %i', (index, delta, count, expected) => {
    expect(stepMockup(index, delta, count)).toBe(expected)
  })
})

describe('mockupArrows', () => {
  it('hides both arrows for a single mockup', () => {
    expect(mockupArrows(0, 1)).toEqual({ previous: 'hidden', next: 'hidden' })
  })

  it('disables previous at the first mockup', () => {
    expect(mockupArrows(0, 3)).toEqual({ previous: 'disabled', next: 'enabled' })
  })

  it('disables next at the last mockup', () => {
    expect(mockupArrows(2, 3)).toEqual({ previous: 'enabled', next: 'disabled' })
  })

  it('enables both in the middle', () => {
    expect(mockupArrows(1, 3)).toEqual({ previous: 'enabled', next: 'enabled' })
  })
})
