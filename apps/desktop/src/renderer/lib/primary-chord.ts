interface ChordKey {
  readonly key: string
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly shiftKey: boolean
  readonly altKey: boolean
  readonly isComposing: boolean
}

/** Pure. True only for Enter with the platform modifier alone: Cmd on macOS, Ctrl elsewhere. */
export function isPrimaryChord(event: ChordKey, mac: boolean): boolean {
  if (event.key !== 'Enter' || event.isComposing || event.shiftKey || event.altKey) return false
  return mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
}

/** Pure. The chip text drawn on a primary button. */
export function primaryChordLabel(mac: boolean): string {
  return mac ? '⌘ ↵' : 'Ctrl ↵'
}

/** Pure. Which action is primary in a card with a feedback box: revising once the feedback has text. */
export function feedbackPrimary(feedback: string): 'revise' | 'approve' {
  return feedback.trim() !== '' ? 'revise' : 'approve'
}
