// Pure title resolution, composed before spawn so the rail never shows a bare session id while init is in flight.
import { sanitize } from '@/main/sessions/transcript-entries'
import type { RawSession, SessionReader } from '@/types/sessions'
import { forkTitle } from '@/main/sessions/hosting/fork'
import type { SessionStartMode } from '@/types/hosting'

const MAX_TITLE_LENGTH = 60

/** Sanitized, whitespace-collapsed, capped at `MAX_TITLE_LENGTH` with `…` —
 *  `null` when nothing is left after trimming, never an empty string. */
function normalize(text: string): string | null {
  const collapsed = sanitize(text).replace(/\s+/g, ' ').trim()
  if (collapsed === '') return null
  return collapsed.length > MAX_TITLE_LENGTH ? `${collapsed.slice(0, MAX_TITLE_LENGTH)}…` : collapsed
}

/** A fresh session's title source: the first prompt sent, or its first attachment's name when the text is empty. */
export function promptTitle(text: string, firstAttachmentName: string | null = null): string | null {
  const fromText = normalize(text)
  if (fromText !== null) return fromText
  return firstAttachmentName === null ? null : normalize(firstAttachmentName)
}

/** A stage session's title source: the ticket label the dispatcher resolved, same normalization. */
export function stageTitle(text: string): string | null {
  return normalize(text)
}

/** A resumed or forked session's title source: the disk record's own
 *  `customTitle ?? summary ?? firstPrompt`, same normalization. */
export function recordTitle(record: Pick<RawSession, 'customTitle' | 'summary' | 'firstPrompt'>): string | null {
  const raw = record.customTitle ?? record.summary ?? record.firstPrompt
  return raw === null ? null : normalize(raw)
}

/** `fresh` always resolves `null`. A reader failure, or a target the reader no longer lists,
 *  resolves `null` rather than throwing — a missing title is never fatal to starting the session. */
export async function resolveStartTitle(mode: SessionStartMode, listSessions: SessionReader): Promise<string | null> {
  if (mode.kind === 'fresh') return null
  try {
    const result = await listSessions()
    if (!result.ok) return null
    const target = result.sessions.find((session) => session.sessionId === mode.sessionId)
    if (target === undefined) return null
    if (mode.kind === 'fork' || mode.kind === 'fork-at') {
      const parentTitle = recordTitle(target)
      return parentTitle === null ? null : forkTitle(parentTitle)
    }
    return recordTitle(target)
  } catch {
    return null
  }
}
