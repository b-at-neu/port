// Every string the Denials view renders — pure, no DOM.
import { exactTime, formatAgoSince } from '@/renderer/lib/time'
import type { DenialGroup, DenialSort } from '@/types/denial-ledger'
import type { AttributionTally, DenialActor, DenialSummary, SessionAttribution } from '@/types/local'

export const DENIALS_EXPLAINER = 'A denial is a tool call a stage session was not allowed to make.'
export const ALL_REPOSITORIES = 'All repositories'
export const REPOSITORY_FILTER_LABEL = 'Filter by repository'
export const GROUP_FILTER_LABEL = 'Group denials'
export const SORT_FILTER_LABEL = 'Sort denials'
export const REFRESH_LABEL = 'Refresh'
export const SHOW_ALL_ACTION = 'Show all denials'
export const EMPTY_UNFILTERED = "No denials recorded. port counts a rule here each time a stage session's policy denies a tool call."
export const EMPTY_LOG = 'No denial log yet. The guard hook writes .port/denials.log the first time it blocks a call.'
export const INVOKE_ERROR = "Couldn't load the denials. Refresh to try again."
export const RESET_FOOTNOTE = "The denial ledger couldn't be read, so port started a new one. Earlier counts are lost."
export const RECENT_HITS_HEADING = 'Recent hits'
export const CLOSE_PANE_LABEL = 'Close details'
export const NO_VALUE = '—'

export const GROUP_LABEL: Readonly<Record<DenialGroup, string>> = {
  rule: 'By rule',
  command: 'By command',
  actor: 'By actor',
}

export const SORT_LABEL: Readonly<Record<DenialSort, string>> = {
  lastSeen: 'Last seen',
  count: 'Most hits',
}

export const COLUMN_HEADER = {
  command: 'Denied command',
  stage: 'Stage',
  repository: 'Repository',
  count: 'Count',
  lastSeen: 'Last seen',
  lastTicket: 'Last ticket',
  shape: 'Command shape',
  denied: 'Denied',
  missed: 'Missed',
  actors: 'Actors',
  actor: 'Actor',
  attribution: 'Attribution',
  commands: 'Commands',
} as const

export const FIELD_LABEL = {
  repository: 'Repository',
  stage: 'Stage',
  count: 'Count',
  firstSeen: 'First seen',
  lastSeen: 'Last seen',
  lastTicket: 'Last ticket',
  lastActive: 'Last active',
  attribution: 'Attribution',
  sample: 'Sample',
  burst: 'Burst window',
  breakdown: 'Breakdown',
} as const

export function emptyFilteredCopy(repo: string): string {
  return `No denials in ${repo}.`
}

export function unreadableCopy(message: string): string {
  return `Couldn't read the denial ledger: ${message}. New denials aren't counted until port can read it.`
}

export function cappedHitsCopy(shown: number, count: number): string {
  return `Showing the newest ${String(shown)} of ${String(count)} hits.`
}

export function readFailedCopy(repo: string, message: string): string {
  return `Couldn't read ${repo}'s denial log: ${message}`
}

export function cappedLineCopy(repo: string, analysed: number, summary: DenialSummary): string {
  const deniedWholeLog = summary.agentDenials + summary.railDenials
  return `${repo}: showing the newest ${String(analysed)} of ${String(summary.total)} log lines. Totals for the whole log: ${String(deniedWholeLog)} denials, ${String(summary.misses)} misses.`
}

export function attributionLineCopy(repo: string, tally: AttributionTally): string | null {
  const unresolved = tally.sessionUnresolved + tally.attributionUnavailable
  if (unresolved === 0) return null
  return `${repo}: ${String(unresolved)} entries come from sessions port couldn't identify.`
}

/** The board's own burst copy (`project.ts`) is the full sentence; this is the row pill's short form, same count and window. */
export function burstPillCopy(count: number, startedAt: string, endedAt: string): string {
  const minutes = Math.max(1, Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 60_000))
  return `Burst: ${String(count)} in ${String(minutes)}m`
}

type AttributionPillTone = 'attention' | 'idle'

interface AttributionPill {
  readonly label: string
  readonly tone: AttributionPillTone
}

/** The by-actor row's own pill — stage agent / subagent name, an attributed session's role and label, or one of the three fallback states. */
export function actorAttributionPill(actor: DenialActor | null, attribution: SessionAttribution | null): AttributionPill {
  if (actor === null) return { label: 'Unattributed', tone: 'idle' }
  switch (actor.kind) {
    case 'stage-agent':
      return { label: actor.agent, tone: 'idle' }
    case 'subagent':
      return { label: actor.agentType, tone: 'idle' }
    case 'subagent-signal':
      return { label: actor.signal, tone: 'idle' }
    case 'unattributed':
      return { label: 'Unattributed', tone: 'idle' }
    case 'session':
      if (attribution === null) return { label: 'Unattributed', tone: 'idle' }
      switch (attribution.kind) {
        case 'attributed':
          return { label: `${attribution.role}${attribution.label !== null ? ` · ${attribution.label}` : ''}`, tone: 'idle' }
        case 'unknown-session':
          return { label: 'Unknown session', tone: 'attention' }
        case 'attribution-unavailable':
          return { label: attribution.reason === 'not-scanned' ? 'Sessions not scanned' : 'Session scan failed', tone: 'idle' }
      }
  }
}

export function lastSeenCopy(iso: string | null, now: Date): string {
  return iso === null ? NO_VALUE : formatAgoSince(iso, now)
}

export function exactOrDash(iso: string | null): string {
  return iso === null ? NO_VALUE : exactTime(iso)
}

export function breakdownCopy(counts: { readonly deny: number; readonly miss: number; readonly gateClear: number; readonly hookError: number; readonly undecided: number }): string {
  return `${String(counts.deny)} denied · ${String(counts.miss)} missed · ${String(counts.gateClear)} gate-clear · ${String(counts.hookError)} hook error · ${String(counts.undecided)} undecided`
}

export function burstWindowCopy(startedAt: string, endedAt: string): string {
  return `${exactOrDash(startedAt)} – ${exactOrDash(endedAt)}`
}
