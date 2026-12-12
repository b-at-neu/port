// Pure mappers from a session write's result to the outcome or toast the operator sees.
import type { SessionEditResendResult } from '@/types/session-results'
import type { SessionCloseResult, SessionKey, SessionMarkResult, SessionSendResult, SessionStartResult, SessionTaskStopResult, WorktreeChoice } from '@/types/hosting'
import type { RenderableStartFailure, StartFailureCopy } from '@/types/session'
import type { ActionToast } from '@/types/toast'
import type { SessionQueueResult } from '@/types/send-queue'
import { UNDO_LABEL } from '@/renderer/lib/copy'
import { QUEUED_ALREADY_SENT, QUEUED_UNKNOWN_SESSION } from '@/renderer/session/queue/copy'
import { CLOSE_REMOVE_FAILED, CLOSE_UNKNOWN_SESSION, closeSuccessToast, EDIT_FOLDER_BUSY_SELF, EDIT_NOT_READY, EDIT_PROMPT_MISSING, EDIT_UNKNOWN_SESSION, markFailureToast, markSuccessToast, START_UNREACHABLE, startFailureCopy, TASK_STOP_SUCCESS, TASK_STOP_UNKNOWN, TASK_STOP_UNKNOWN_SESSION, taskStopFailed } from '@/renderer/session/copy'

export interface SendOutcome {
  readonly ok: boolean
  readonly error: string | null
  /** The blocked command's own name, set only when `error` is `'blocked-command'`. */
  readonly blockedCommandName: string | null
}

export type StartInFolderOutcome = { readonly kind: 'started' } | { readonly kind: 'failed'; readonly copy: StartFailureCopy; readonly result: RenderableStartFailure | null }

function plain(tone: ActionToast['tone'], title: string): ActionToast {
  return { tone, title, description: null, action: null, cancel: null }
}

export function sendOutcome(result: SessionSendResult | 'unreachable'): SendOutcome {
  if (result === 'unreachable') return { ok: false, error: 'unreachable', blockedCommandName: null }
  if (result.ok) return { ok: true, error: null, blockedCommandName: null }
  if (result.kind === 'blocked-command') return { ok: false, error: 'blocked-command', blockedCommandName: result.name }
  return { ok: false, error: 'unknown-session', blockedCommandName: null }
}

export function startOutcome(result: SessionStartResult | 'unreachable'): StartInFolderOutcome {
  if (result === 'unreachable') return { kind: 'failed', copy: { title: 'Could not start a session', body: START_UNREACHABLE, detail: null }, result: null }
  if (result.ok || result.kind === 'already-open') return { kind: 'started' }
  return { kind: 'failed', copy: startFailureCopy(result), result }
}

/** The message the prompt editor shows, or `null` once the fork started. */
export function editResendError(result: SessionEditResendResult | 'unreachable', sourceKey: SessionKey): string | null {
  if (result === 'unreachable') return START_UNREACHABLE
  if (result.ok) return null
  switch (result.kind) {
    case 'prompt-missing':
      return EDIT_PROMPT_MISSING
    case 'not-ready':
      return EDIT_NOT_READY
    case 'unknown-session':
      return EDIT_UNKNOWN_SESSION
    case 'already-open':
      throw new Error('a fork-at start never reports already-open')
    case 'folder-busy':
      return result.sessionKey === sourceKey ? EDIT_FOLDER_BUSY_SELF : startFailureCopy(result).body
    default:
      return startFailureCopy(result).body
  }
}

/** `null` for a dirty worktree: the close dialog reopens instead of toasting. */
export function closeToast(result: SessionCloseResult, choice: WorktreeChoice, stage: boolean): ActionToast | null {
  if (result.ok) return plain('success', closeSuccessToast(choice, stage))
  if (result.kind === 'worktree-dirty') return null
  return plain('error', result.kind === 'worktree-remove-failed' ? CLOSE_REMOVE_FAILED : CLOSE_UNKNOWN_SESSION)
}

export function taskStopToast(result: SessionTaskStopResult): ActionToast {
  if (result.ok) return plain('success', TASK_STOP_SUCCESS)
  if (result.kind === 'unknown-task') return plain('info', TASK_STOP_UNKNOWN)
  if (result.kind === 'stop-failed') return plain('error', taskStopFailed(result.message))
  return plain('error', TASK_STOP_UNKNOWN_SESSION)
}

/** `null` on success — the chip leaves as the snapshot updates. `blockedCommandCopy` is the page's own blocked-command line. */
export function queueToast(result: SessionQueueResult, blockedCommandCopy: string): ActionToast | null {
  if (result.ok) return null
  if (result.kind === 'not-queued') return plain('info', QUEUED_ALREADY_SENT)
  if (result.kind === 'blocked-command') return plain('error', blockedCommandCopy)
  return plain('error', QUEUED_UNKNOWN_SESSION)
}

export function markToast(kind: 'pinned' | 'archived', on: boolean, result: SessionMarkResult, undo: () => void): ActionToast {
  if (!result.ok) return plain('error', markFailureToast(kind))
  return { ...plain('success', markSuccessToast(kind, on)), action: { label: UNDO_LABEL, onClick: undo } }
}
