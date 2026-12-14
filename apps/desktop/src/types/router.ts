// Shared route search-param types for renderer/app/ — multi-file. The route ids and parsers
// themselves stay in renderer/app/routes.ts, the one literal spelling router.tsx reads.
import type { RepoId } from '@/utils/repos'

export interface BoardItemRef {
  readonly repoId: RepoId
  readonly number: number
}

export type BoardView = 'list' | 'board'

/** Every field optional at the type level — `navigate({ to: ROUTE_IDS.board })`
 *  with no `search` still type-checks. */
export interface BoardSearch {
  readonly item?: BoardItemRef | null
  readonly repo?: RepoId | null
  /** `null` means the URL carries no choice, so the remembered one applies. */
  readonly view?: BoardView | null
}

export const SETTINGS_SECTIONS = ['general', 'repositories', 'connections', 'usage', 'logs'] as const
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]

export const LOG_VIEWS = ['audit', 'incidents', 'denials'] as const
export type LogView = (typeof LOG_VIEWS)[number]

/** The key is `section`, not `tab`, because `RepoSearch.tab` already owns `tab` with another type across the route tree. `log` only means something with `section: 'logs'`, and `repo` and `number` only with `log: 'audit'`. */
export interface SettingsSearch {
  readonly section?: SettingsSection
  readonly log?: LogView
  readonly repo?: RepoId | null
  readonly number?: number | null
}

export type RepoTab = 'overview' | 'worktrees' | 'denials' | 'tickets'
export type DenialsGroup = 'command' | 'actor'

export interface RepoSearch {
  readonly tab?: RepoTab
  /** The Denials tab's own tabs-in-tab, persisted so a reload keeps the chosen grouping. Irrelevant outside `tab=denials`, but harmless to carry. TanStack Router's search params are typed across the whole route tree, so two routes sharing a key must share its type. */
  readonly denialsGroup?: DenialsGroup
  /** The Tickets tab's chosen Linear team key, kept in the URL so a reload keeps it. */
  readonly team?: string | null
}

export interface HistorySearch {
  readonly repo?: RepoId | null
  readonly archived?: boolean
}

/** The key is `number`, not `item`, because `BoardSearch.item` already owns `item` with another type across the route tree. `number` only means something alongside `repo`. */
export interface AuditSearch {
  readonly repo?: RepoId | null
  readonly number?: number | null
}

export interface NeedsYouSearch {
  /** The selected row's `dismissKeyOf` key. */
  readonly focus?: string | null
  readonly repo?: RepoId | null
}

export interface BacklogSearch {
  readonly repo?: RepoId | null
}

export interface ReleasesSearch {
  readonly repo?: RepoId | null
}

export interface SearchSearch {
  readonly repo?: RepoId | null
}

export interface SessionSearch {
  readonly key?: string | null
  /** The pane tab that is open. Unknown values read as `activity`; the legacy `changes` reads as `files`. */
  readonly pane?: SessionPaneTab
}

export type SessionPaneTab = 'activity' | 'files' | 'checks'

export interface TranscriptSearch {
  readonly agentId: string | null
  readonly from: 'history' | 'search' | 'board' | 'pipeline'
  readonly focusIndex: number | null
  readonly title: string
  /** The ticket this transcript belongs to — set only from a pipeline sidebar row, so the Transcript screen can show its phase list. `null` elsewhere. */
  readonly item: BoardItemRef | null
}
