// Every string the Incidents tab renders — pure, no DOM.
import type { IncidentBucket, IncidentPruned, IncidentReadFailureKind } from '@/types/incidents'

export const ALL_REPOSITORIES = 'All repositories'
export const REPOSITORY_FILTER_LABEL = 'Repository'
export const REFRESH_LABEL = 'Refresh'
export const EXPORT_LABEL = 'Export JSON'
export const SHOW_ALL_ACTION = 'Show all incidents'
export const CLOSE_PANE_LABEL = 'Close details'
export const OPEN_WORKTREES_LINK = 'Open worktrees'
export const INCIDENTS_EXPLAINER = 'An incident is something port noticed and handled. Most need nothing from you.'
export const RECORDS_HEADING = 'Records'
export const WHAT_HAPPENED_HEADING = 'What happened'
export const WHAT_PORT_DID_HEADING = 'What port did'

export const COLUMN_HEADER = {
  lastSeen: 'Last seen',
  repository: 'Repository',
  bucket: 'Bucket',
  happened: 'What happened and what port did',
  stage: 'Stage',
  count: 'Count',
  tickets: 'Tickets',
  firstSeen: 'First seen',
} as const

export const FIELD_LABEL = {
  stage: 'Stage',
  condition: 'Condition',
  firstSeen: 'First seen',
  lastSeen: 'Last seen',
  tickets: 'Tickets',
} as const

export const BUCKET_MEANING: Readonly<Record<IncidentBucket, { readonly happened: string; readonly did: string }>> = {
  'stale-snapshot': { happened: 'The pull request changed between the read a decision used and its write.', did: 'port logged both heads; the next poll decides again.' },
  'liveness-reset': { happened: 'A stage session stopped showing activity.', did: 'port confirmed the stall and queued the stage to run again.' },
  'duplicate-head': { happened: 'A pull request reached its second review of the same commit.', did: 'port moved it to Needs you; a new commit is the way past it.' },
  'existing-work': { happened: 'An implement session stopped for a human while its branch already had an open pull request.', did: 'port filed it against that pull request.' },
  'leftover-worktree': { happened: "A stage couldn't start because a worktree from an earlier run was still on disk.", did: 'port undid the launch; the ticket waits for its next turn. If the worktree has uncommitted changes, discard it from Needs you or Settings → Worktrees.' },
  'network-interrupt': { happened: 'A stage session stopped on a network error before handing back.', did: 'port logged it as a transient failure.' },
  'refused-write': { happened: "A write to GitHub was refused by its check, or a hand-back or stack link didn't apply.", did: 'port left GitHub as it was and logged why.' },
  'launch-failed': { happened: "A stage session didn't start, or ended within 15 seconds.", did: 'port undid any claim and recorded the failure on the ticket.' },
  escalation: { happened: "port hit a limit it can't decide past: a review cap, a red integration branch, a stuck refresh, the budget, or a stage asking for you.", did: 'port moved the ticket to Needs you.' },
  unknown: { happened: "A stage session stopped without handing back, for a reason port couldn't classify.", did: 'port logged it for later analysis.' },
}

export function incidentCounts(groups: number, records: number): string {
  return `${String(groups)} group${groups === 1 ? '' : 's'} · ${String(records)} record${records === 1 ? '' : 's'}`
}

export function reposCount(count: number): string {
  return `${String(count)} repositories`
}
export const EMPTY_UNFILTERED = "No incidents recorded. port logs a decision here when it escalates, resets or refuses something."
export const INVOKE_ERROR = "Couldn't load the incidents."
export const LIST_ERROR = "Couldn't load this group's incidents."

export const BUCKET_LABEL: Readonly<Record<IncidentBucket, string>> = {
  'stale-snapshot': 'Stale snapshot',
  'liveness-reset': 'Liveness reset',
  'duplicate-head': 'Duplicate head',
  'existing-work': 'Existing work',
  'leftover-worktree': 'Leftover worktree',
  'network-interrupt': 'Network interrupt',
  'refused-write': 'Refused write',
  'launch-failed': 'Launch failed',
  escalation: 'Escalation',
  unknown: 'Unknown',
}

export function emptyFilteredCopy(repo: string): string {
  return `No incidents in ${repo}.`
}

export function failureCopy(kind: IncidentReadFailureKind, message: string): string {
  switch (kind) {
    case 'permission-denied':
      return "Couldn't read the incident log: permission denied. Check access to the app's data folder."
    case 'too-large':
      return 'The incident log is too large to read. Move `incidents.jsonl` aside to start a fresh one.'
    case 'io':
      return `Couldn't read the incident log: ${message}`
  }
}

export function footnotes(malformed: number, pruned: IncidentPruned | null): readonly string[] {
  const notes: string[] = []
  if (malformed > 0) notes.push(`${String(malformed)} line${malformed === 1 ? '' : 's'} couldn't be read and aren't shown.`)
  if (pruned !== null) notes.push(`${String(pruned.count)} older incident${pruned.count === 1 ? ' was' : 's were'} dropped to stay within 90 days and 32 MB.`)
  return notes
}

export function exportedToast(path: string): string {
  return `Exported incidents to ${path.split(/[\\/]/).pop() ?? path}.`
}

export function exportFailedToast(message: string): string {
  return `Couldn't export incidents: ${message}`
}
