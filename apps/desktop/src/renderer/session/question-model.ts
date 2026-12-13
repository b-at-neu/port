// Pure selection state for the question card, folded into the answers record the SDK itself expects.
import type { AskQuestion } from '@/utils/hosting/controls'
import type { QuestionsState, QuestionState } from '@/types/session'

export function initialState(questions: readonly AskQuestion[]): QuestionsState {
  return questions.map(() => ({ selected: new Set<string>(), other: '' }))
}

/** Single-select replaces the selection and clears Other; multi-select toggles membership. */
export function toggleOption(state: QuestionsState, questionIndex: number, multiSelect: boolean, label: string): QuestionsState {
  return state.map((entry, index) => {
    if (index !== questionIndex) return entry
    if (!multiSelect) return { selected: new Set([label]), other: '' }
    const next = new Set(entry.selected)
    if (next.has(label)) next.delete(label)
    else next.add(label)
    return { ...entry, selected: next }
  })
}

/** In single-select, typed text takes over from the picked option; multi-select keeps both. */
export function setOther(state: QuestionsState, questionIndex: number, multiSelect: boolean, value: string): QuestionsState {
  return state.map((entry, index) => {
    if (index !== questionIndex) return entry
    if (!multiSelect && value.trim() !== '') return { selected: new Set<string>(), other: value }
    return { ...entry, other: value }
  })
}

function answerFor(question: AskQuestion, entry: QuestionState): string {
  // Option order, never Set insertion order, so toggling out of order still joins consistently.
  const parts = question.options.map((option) => option.label).filter((label) => entry.selected.has(label))
  const other = entry.other.trim()
  if (other !== '') parts.push(other)
  return parts.join(', ')
}

// Single-select is the label or the Other text; multi-select joins labels and Other with ", ".
export function toAnswers(questions: readonly AskQuestion[], state: QuestionsState): Record<string, string> {
  const answers: Record<string, string> = {}
  questions.forEach((question, index) => {
    const entry = state[index]
    if (entry === undefined) return
    answers[question.question] = answerFor(question, entry)
  })
  return answers
}

// Every question has a non-empty answer.
export function isComplete(questions: readonly AskQuestion[], state: QuestionsState): boolean {
  return questions.every((question, index) => answerFor(question, state[index] ?? { selected: new Set(), other: '' }) !== '')
}
