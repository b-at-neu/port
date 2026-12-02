import type { SessionKey } from '@/types/hosting'

/** One message port is holding until the running turn ends. Renderer-safe: carries attachment names, never their bytes. */
export interface QueuedSend {
  readonly id: string
  readonly text: string
  readonly attachmentNames: readonly string[]
  readonly queuedAt: string
}

/** `session.queueCancel`/`session.queueEdit`'s response — `not-queued` is the message having been delivered (or cancelled) already. */
export type SessionQueueResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly kind: 'unknown-session' | 'not-queued' }
  | { readonly ok: false; readonly kind: 'blocked-command'; readonly name: string }

export interface HandleQueue {
  cancelQueued(id: string): SessionQueueResult
  editQueued(id: string, text: string): SessionQueueResult
}

export interface StoreQueue {
  cancelQueued(sessionKey: SessionKey, id: string): SessionQueueResult
  editQueued(sessionKey: SessionKey, id: string, text: string): SessionQueueResult
}
