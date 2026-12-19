import { describe, expect, it } from 'vitest'
import { feedbackPrimary, isPrimaryChord, primaryChordLabel } from '@/renderer/lib/primary-chord'

const NONE = { key: 'Enter', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, isComposing: false }

describe('isPrimaryChord', () => {
  it.each([
    ['Ctrl+Enter off mac', { ...NONE, ctrlKey: true }, false, true],
    ['Ctrl+Enter on mac', { ...NONE, ctrlKey: true }, true, false],
    ['Cmd+Enter on mac', { ...NONE, metaKey: true }, true, true],
    ['Cmd+Enter off mac', { ...NONE, metaKey: true }, false, false],
    ['plain Enter', NONE, false, false],
    ['Shift+Ctrl+Enter', { ...NONE, ctrlKey: true, shiftKey: true }, false, false],
    ['Alt+Ctrl+Enter', { ...NONE, ctrlKey: true, altKey: true }, false, false],
    ['composing Ctrl+Enter', { ...NONE, ctrlKey: true, isComposing: true }, false, false],
    ['Ctrl+other key', { ...NONE, key: 'a', ctrlKey: true }, false, false],
  ])('%s', (_name, key, mac, expected) => {
    expect(isPrimaryChord(key, mac)).toBe(expected)
  })
})

describe('primaryChordLabel', () => {
  it.each([
    [true, '⌘ ↵'],
    [false, 'Ctrl ↵'],
  ])('mac=%s', (mac, expected) => {
    expect(primaryChordLabel(mac)).toBe(expected)
  })
})

describe('feedbackPrimary', () => {
  it.each([
    ['', 'approve'],
    ['   ', 'approve'],
    ['\n', 'approve'],
    ['fix x', 'revise'],
    ['  fix  ', 'revise'],
  ])('%j', (feedback, expected) => {
    expect(feedbackPrimary(feedback)).toBe(expected)
  })
})
