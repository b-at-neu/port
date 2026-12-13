import { describe, expect, it } from 'vitest'
import type { AskQuestion } from '@/utils/hosting/controls'
import { initialState, isComplete, setOther, toAnswers, toggleOption } from '@/renderer/session/question-model'

function question(multiSelect: boolean): AskQuestion {
  return {
    question: 'Pick',
    header: 'Pick',
    multiSelect,
    options: [
      { label: 'A', description: null },
      { label: 'B', description: null },
    ],
  }
}

describe('single-select Other', () => {
  const q = question(false)
  const answer = (state: ReturnType<typeof initialState>): string | undefined => toAnswers([q], state)['Pick']

  it('typing in Other deselects the picked option', () => {
    const state = setOther(toggleOption(initialState([q]), 0, false, 'A'), 0, false, 'x')
    expect(answer(state)).toBe('x')
    expect(state[0]?.selected.size).toBe(0)
  })

  it('picking an option after typing clears Other', () => {
    const state = toggleOption(setOther(initialState([q]), 0, false, 'x'), 0, false, 'A')
    expect(answer(state)).toBe('A')
    expect(state[0]?.other).toBe('')
  })

  it('clearing the text does not restore the earlier option', () => {
    const typed = setOther(toggleOption(initialState([q]), 0, false, 'A'), 0, false, 'x')
    const state = setOther(typed, 0, false, '')
    expect(answer(state)).toBe('')
    expect(isComplete([q], state)).toBe(false)
  })

  it('whitespace-only text keeps the picked option', () => {
    const state = setOther(toggleOption(initialState([q]), 0, false, 'A'), 0, false, '   ')
    expect(answer(state)).toBe('A')
  })
})

describe('multi-select Other', () => {
  it('keeps checked options alongside the typed text', () => {
    const q = question(true)
    const state = setOther(toggleOption(initialState([q]), 0, true, 'A'), 0, true, 'x')
    expect(toAnswers([q], state)['Pick']).toBe('A, x')
  })
})
