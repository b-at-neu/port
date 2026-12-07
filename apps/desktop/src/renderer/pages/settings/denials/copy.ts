// Every string the Denials tab renders — pure, no DOM.
import type { DenialSort } from '@/types/denial-ledger'

export const DENIALS_TITLE = 'Denials'
export const DENIALS_DESCRIPTION = "Every tool call a stage session's policy denied, counted per rule. A repository's own Denials tab shows its guard hook log."
export const ALL_REPOSITORIES = 'All repositories'
export const REPOSITORY_FILTER_LABEL = 'Filter by repository'
export const SORT_FILTER_LABEL = 'Sort denials'
export const REFRESH_LABEL = 'Refresh'
export const SHOW_ALL_ACTION = 'Show all denials'
export const EMPTY_UNFILTERED = "No denials recorded. port counts a rule here each time a stage session's policy denies a tool call."
export const INVOKE_ERROR = "Couldn't load the denials. Refresh to try again."
export const RESET_FOOTNOTE = "The denial ledger couldn't be read, so port rebuilt it from the denials runs still hold. Older counts may be lower."
export const RECENT_HITS_HEADING = 'Recent hits'
export const NO_COMMAND = '—'

export const SORT_LABEL: Readonly<Record<DenialSort, string>> = {
  lastSeen: 'Last seen',
  count: 'Most hits',
}

export function emptyFilteredCopy(repo: string): string {
  return `No denials in ${repo}.`
}

export function unreadableCopy(message: string): string {
  return `Couldn't read the denial ledger: ${message}. New denials aren't counted until port can read it.`
}

export function cappedHitsCopy(shown: number, count: number): string {
  return `Showing the newest ${String(shown)} of ${String(count)} hits.`
}
