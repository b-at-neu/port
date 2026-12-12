import type { ComposerAttachment } from '@/utils/hosting/attachments'
import type { QueuedSend } from '@/types/send-queue'

interface HeldSend {
  readonly send: QueuedSend
  readonly attachments: readonly ComposerAttachment[]
}

export interface SendQueue {
  hold(text: string, attachments: readonly ComposerAttachment[], at: string): QueuedSend
  cancel(id: string): boolean
  edit(id: string, text: string): boolean
  /** Removes and returns the oldest held message with its attachments. */
  shift(): { readonly text: string; readonly attachments: readonly ComposerAttachment[] } | null
  size(): number
  current(): readonly QueuedSend[]
  clear(): void
}

/** The messages sent while a turn runs, held by port until the turn ends so each can still be edited or withdrawn. */
export function createSendQueue(): SendQueue {
  let held: readonly HeldSend[] = []

  return {
    hold(text, attachments, at) {
      const send: QueuedSend = { id: crypto.randomUUID(), text, attachmentNames: attachments.map((attachment) => attachment.name), queuedAt: at }
      held = [...held, { send, attachments }]
      return send
    },
    cancel(id) {
      if (!held.some((entry) => entry.send.id === id)) return false
      held = held.filter((entry) => entry.send.id !== id)
      return true
    },
    edit(id, text) {
      if (!held.some((entry) => entry.send.id === id)) return false
      held = held.map((entry) => (entry.send.id === id ? { ...entry, send: { ...entry.send, text } } : entry))
      return true
    },
    shift() {
      const [head, ...rest] = held
      if (head === undefined) return null
      held = rest
      return { text: head.send.text, attachments: head.attachments }
    },
    size: () => held.length,
    current: () => held.map((entry) => entry.send),
    clear() {
      held = []
    },
  }
}
