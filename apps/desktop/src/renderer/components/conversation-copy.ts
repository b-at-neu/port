// Every string the grouped conversation rows show.
import type { ToolGroupKind } from '@/types/components'

export const RUNNING = 'Running'
export const NEW_FILE = 'New file'

export const EDIT_PROMPT_LABEL = 'Edit prompt'
export const EDIT_PROMPT_TOOLTIP = 'Edit and send as a new session'
export const EDIT_HELPER = 'Sends as a new session from just before this prompt. This session stays as it is.'
export const EDIT_ATTACHMENTS_NOTE = "Attachments aren't resent."
export const EDIT_CANCEL = 'Cancel'
export const EDIT_SEND = 'Send as new session'
export const EDIT_SENDING = 'Starting…'
export const EDIT_EMPTY_TOOLTIP = 'Type a prompt to send'

export const STAGE_EYEBROW = 'Stage'
export const STAGE_INSTRUCTIONS = 'Stage instructions'
export const FLOW_INSTRUCTIONS = 'Flow instructions'

export const FLOW_SUMMARY_HEADING = 'Tickets created'
export const FLOW_SUMMARY_STOPPED_HEADING = 'Stopped after a failed write'
export const FLOW_SUMMARY_EPIC_TAG = 'Epic'
export const FLOW_SUMMARY_OPEN_BACKLOG = 'Open Backlog'

export function flowSummaryStopped(reason: string): string {
  return `${reason}. Nothing after this was written.`
}

export function flowSummaryUpdated(keys: readonly string[]): string {
  return `Updated: ${keys.join(', ')}`
}

export function flowStepTick(step: 'reading' | 'build' | 'mockups' | 'tickets', outcome: 'confirmed' | 'approved' | 'skipped', note: string | null): string {
  if (step === 'reading') return 'Reading confirmed'
  if (step === 'mockups') return note === null ? 'Mockups approved' : `Mockups approved · ${note}`
  if (step === 'tickets') return 'Tickets approved'
  if (outcome === 'skipped') return note === null ? 'Build step skipped' : `Build step skipped · ${note}`
  return 'Build proposal approved'
}

export function groupTitle(kind: ToolGroupKind, count: number): string {
  switch (kind) {
    case 'read':
      return `Read ${String(count)} files`
    case 'search':
      return `Ran ${String(count)} searches`
    case 'command':
      return `Ran ${String(count)} commands`
    case 'web':
      return `Ran ${String(count)} web lookups`
    default:
      return `${kind.slice('tool:'.length)} · ${String(count)} calls`
  }
}

export function editCountsLabel(additions: number, deletions: number): string {
  return `${String(additions)} lines added, ${String(deletions)} removed`
}

export function moreCount(count: number): string {
  return `+${String(count)}`
}
