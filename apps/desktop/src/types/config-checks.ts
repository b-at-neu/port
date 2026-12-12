/** A planned file; `content` is null for a deletion. */
export interface CheckedFile {
  readonly path: string
  readonly content: string | null
}

export interface FailingCheck {
  readonly run: string
  readonly outcome: 'failed' | 'timed-out' | 'not-run'
}

/** What running the repository's own checks over port's files found. */
export type ConfigChecksReport =
  | { readonly kind: 'none' }
  | { readonly kind: 'passed' }
  | { readonly kind: 'failing'; readonly checks: readonly FailingCheck[] }
  | { readonly kind: 'skipped'; readonly reason: string }
