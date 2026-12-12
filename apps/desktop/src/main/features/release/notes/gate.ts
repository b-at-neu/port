// The publish gate for a release-notes session: it holds the version the agent read and the notes the operator approved, and hands them out once. Pure, and approved only from the broker's approval path, never from a tool the agent calls.
export interface Approved {
  readonly version: string
  readonly notes: string
}

export interface NotesGate {
  recordRead(version: string): void
  /** The refusal for a card raised before `read_release`, or `null` when the card may be shown. */
  ready(): string | null
  approve(notes: string): void
  /** One-shot, so a single approval publishes at most once. */
  take(): Approved | null
}

export function createNotesGate(): NotesGate {
  let version: string | null = null
  let notes: string | null = null

  return {
    recordRead(next) {
      version = next
    },

    ready() {
      return version === null ? 'Call read_release first.' : null
    },

    approve(next) {
      notes = next
    },

    take() {
      if (version === null || notes === null) return null
      const approved = { version, notes }
      notes = null
      return approved
    },
  }
}
