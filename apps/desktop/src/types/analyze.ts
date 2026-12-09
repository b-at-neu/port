import type { SessionKey } from '@/types/hosting'

export type DocKind = 'engineering' | 'design'

/** One document the analyze agent proposes; `content` still carries its tier markers. */
export interface ProposedDocument {
  readonly kind: DocKind
  readonly path: string
  readonly content: string
}

/** `unset` means `docs.<kind>` is null, `missing` means it is set but the file is not on the integration branch. */
export interface DocState {
  readonly path: string | null
  readonly state: 'unset' | 'missing' | 'present'
  readonly updatedAt: string | null
}

export type AnalyzeStatusReply =
  | { readonly ok: true; readonly engineering: DocState; readonly design: DocState; readonly running: SessionKey | null }
  | { readonly ok: false; readonly message: string }

export type AnalyzeStartReply =
  | { readonly ok: true; readonly sessionKey: SessionKey; readonly reused: boolean }
  | { readonly ok: false; readonly kind: 'repo-unavailable' | 'at-capacity' | 'start-failed' | 'unsafe-path'; readonly reason: string }
