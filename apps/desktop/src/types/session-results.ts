// Responses of the session actions that are not part of a handle's own lifecycle.
import type { HostedSessionSnapshot, SessionSendResult, SessionStartResult } from '@/types/hosting'

/** `session.editResend`'s response — `sent` is the send into the new session, which can fail (a blocked command) after the start succeeded. `prompt-missing` is a fork point that can't be established, never a guess. */
export type SessionEditResendResult =
  | { readonly ok: true; readonly snapshot: HostedSessionSnapshot; readonly sent: SessionSendResult }
  | Exclude<SessionStartResult, { readonly ok: true }>
  | { readonly ok: false; readonly kind: 'unknown-session' | 'not-ready' | 'prompt-missing' }

/** `'session:files'`'s response — `files` are forward-slashed, relative to `cwd`; a failed read is `unreadable`, never an empty list. */
export type SessionFilesResult =
  | { readonly ok: true; readonly files: readonly string[]; readonly truncated: boolean }
  | { readonly ok: false; readonly kind: 'unknown-session' }
  | { readonly ok: false; readonly kind: 'unreadable'; readonly message: string }
