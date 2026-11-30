import { describe, expect, it } from 'vitest'
import { emptyStateOf } from '@/renderer/pages/needs-you/model'

describe('emptyStateOf', () => {
  it.each([
    ['dismissed items stay hidden', { dismissedCount: 2, dismissedShown: false }, 'show-dismissed'],
    ['dismissed items are already shown', { dismissedCount: 2, dismissedShown: true }, 'nothing'],
    ['nothing was dismissed', { dismissedCount: 0, dismissedShown: false }, 'nothing'],
  ] as const)('%s', (_name, state, expected) => {
    expect(emptyStateOf(state)).toBe(expected)
  })
})
