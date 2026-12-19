// Every string the Audit log tab renders — pure, no DOM.
import type { AuditReadFailureKind, AuditTarget } from '@/types/writes'
import { AUDIT_LIST_LIMIT } from '@/types/writes'

export const ALL_REPOSITORIES = 'All repositories'
export const REFRESH_LABEL = 'Refresh'
export const SHOW_ALL_ACTION = 'Show all writes'
export const NO_COMMAND = 'No command ran'
export const EMPTY_UNFILTERED = "port hasn't written to GitHub yet. Writes appear here as you act on tickets."
export const INVOKE_ERROR = "Couldn't load the audit log."
export const REMOVE_TICKET_FILTER = 'Clear ticket filter'

export const ACTOR_LABEL = { you: 'You', port: 'port' } as const

export const ALL_RESULTS = 'All results'
export const REPOSITORY_FILTER_LABEL = 'Repository'
export const RESULT_FILTER_LABEL = 'Result'
export const CLOSE_PANE_LABEL = 'Close details'
export const COMMAND_HEADING = 'Command'
export const DETAIL_HEADING = 'Detail'
export const NO_VALUE = '—'

export const COLUMN_HEADER = {
  time: 'Time',
  repository: 'Repository',
  ticket: 'Ticket',
  action: 'Action',
  target: 'Target',
  result: 'Result',
  detail: 'Detail',
} as const

export const FIELD_LABEL = {
  time: 'Time',
  repository: 'Repository',
  ticket: 'Ticket',
  target: 'Target',
  by: 'By',
  result: 'Result',
} as const

export const RESULT_FILTER_LABELS = { all: ALL_RESULTS, success: 'Applied', attention: 'Needs a look', danger: 'Failed', idle: 'No change' } as const

export function targetLabel(target: AuditTarget): string {
  switch (target.kind) {
    case 'ticket':
      return 'Ticket'
    case 'pull-request':
      return `PR #${String(target.number)}`
    case 'worktree':
      return 'Worktree'
    case 'release':
      return 'Release'
    case 'repository':
      return 'Repository'
  }
}

export function writesCount(visible: number, total: number): string {
  const noun = total === 1 ? 'write' : 'writes'
  return visible === total ? `${String(total)} ${noun}` : `${String(visible)} of ${String(total)} ${noun}`
}

export function emptyFilteredCopy(repo: string, number: number | null): string {
  return number === null ? `No writes in ${repo}.` : `No writes for #${String(number)} in ${repo}.`
}

export function failureCopy(kind: AuditReadFailureKind, message: string): string {
  switch (kind) {
    case 'permission-denied':
      return "Couldn't read the audit log: permission denied. Check access to the app's data folder."
    case 'too-large':
      return 'The audit log is too large to read. Move `writes.jsonl` aside to start a fresh one.'
    case 'io':
      return `Couldn't read the audit log: ${message}`
  }
}

export function footnotes(malformed: number, previousPath: string | null, shown: number): readonly string[] {
  const notes: string[] = []
  if (malformed > 0) notes.push(`${String(malformed)} line${malformed === 1 ? '' : 's'} couldn't be read and aren't shown.`)
  if (previousPath !== null) notes.push("Older entries were rotated to writes.prev.jsonl and aren't shown.")
  if (shown === AUDIT_LIST_LIMIT) notes.push(`Showing the latest ${String(AUDIT_LIST_LIMIT)} writes.`)
  return notes
}
