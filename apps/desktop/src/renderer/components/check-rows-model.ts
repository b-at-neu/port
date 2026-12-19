// Pure: the check rows' draft, which rows lack a run command, and the config entries a draft becomes.
export interface CheckDraft {
  readonly run: string
  readonly fix: string
}

export interface CheckEntry {
  readonly run: string
  readonly fix: string | null
}

export function checkDraftsOf(checks: readonly CheckEntry[]): readonly CheckDraft[] {
  return checks.map((check) => ({ run: check.run, fix: check.fix ?? '' }))
}

/** A fix alone never makes a row valid. */
export function blankRunRows(drafts: readonly CheckDraft[]): readonly number[] {
  return drafts.flatMap((draft, index) => (draft.run.trim() === '' ? [index] : []))
}

export function checksOf(drafts: readonly CheckDraft[]): CheckEntry[] {
  return drafts.map((draft) => {
    const fix = draft.fix.trim()
    return { run: draft.run.trim(), fix: fix === '' ? null : fix }
  })
}
