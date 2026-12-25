import type { HostedSessionSnapshot, SessionKey } from '@/types/hosting'
import type { RepoId } from '@/utils/repos'
import type { DispatchOwner } from '@/types/dispatch'
import type { HoldCause } from '@/utils/repo-hold'
import type { PhaseTone, PillStatus } from '@/types/components'

export interface KeyboardDeps {
  readonly openPalette: (page: 'root') => void
  readonly openNewSessionDialog: () => void
  readonly liveSessionKeys: () => readonly SessionKey[]
  readonly currentSessionKey: () => SessionKey | null
  readonly selectSession: (key: SessionKey) => void
  readonly openNeedsYou: (focus: string | null, repo: string | null) => void
  readonly toggleSidebar: () => void
  readonly startRename: () => void
  readonly checkForUpdates: () => void
  readonly currentListNavigator: () => { next(): void; prev(): void; open(): void; close?(): void } | undefined
}

export interface PipelineSessionRow {
  readonly key: string
  readonly repoId: RepoId
  readonly number: number
  readonly label: string
  readonly tone: PhaseTone
  /** The dot's screen-reader text: `Needs you`, or the phase name. */
  readonly statusText: string
  /** The phase name, kept even when `statusText` reads `Needs you`. */
  readonly phaseName: string
  /** Non-`null` for a row backed by one of this app's own stage sessions — the row then links to that session, not the board. */
  readonly sessionKey: SessionKey | null
  /** Non-`null` for a detected row (no app-hosted session) — the row then links to that session's live Transcript. Exactly one of `sessionKey`/`transcript` is non-null. */
  readonly transcript: { readonly sessionId: string; readonly agentId: string | null } | null
}

/** What the operator sees for a repo's run state: a drain with nothing left in flight reads `stopped`. */
export type RunStateDisplay = 'dispatching' | 'draining' | 'stopped'

/** `loading` and `error` are pre-read states, never a run state. */
export type RepoPill = { readonly status: PillStatus; readonly label: string } & (
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly timedOut: boolean; readonly reason: string }
  | { readonly kind: 'run-state'; readonly display: RunStateDisplay }
)

export interface ReadyPipelineRow {
  readonly ready: true
  readonly repoId: RepoId
  /** The full identifier (`owner/repo`) — tooltips, toasts and confirm copy. */
  readonly name: string
  /** The text shown in the sidebar header. */
  readonly label: string
  readonly pill: RepoPill
  /** This repository's own cockpit ownership — `'none'` before the first read. */
  readonly owner: DispatchOwner
  /** Why dispatch is held for this repository's config version, or `null`. */
  readonly held: HoldCause | null
  /** A Linear repository with no API key, so it can't run. Never true before the key status has loaded. */
  readonly needsKey: boolean
  /** The GitHub App is not installed on this repository. */
  readonly appNotInstalled: boolean
  readonly unreadableMessage: string | null
  readonly inFlight: number
  /** How many Needs you items belong to this repository — the same count its filtered screen lists. */
  readonly needsYouCount: number
  readonly sessions: readonly PipelineSessionRow[]
  /** The operator's own open sessions in this repository, pinned first. */
  readonly userSessions: readonly HostedSessionSnapshot[]
}

export type NotReadyNotice = 'adopt' | 'config-error' | 'not-ready'

interface NotReadyPipelineRow {
  readonly ready: false
  readonly repoId: RepoId
  /** The full identifier — see `ReadyPipelineRow.name`. */
  readonly name: string
  /** The text shown in the sidebar header. */
  readonly label: string
  /** What the row says and where it leads: `adopt` opens the adopt page, the others open the repository's entry in Settings. */
  readonly notice: NotReadyNotice
  readonly sessions: readonly PipelineSessionRow[]
  readonly userSessions: readonly HostedSessionSnapshot[]
}

export type PipelineRow = ReadyPipelineRow | NotReadyPipelineRow

export interface SidebarModel {
  readonly repos: readonly PipelineRow[]
  /** Open user sessions whose repository is `null` or not registered. */
  readonly otherSessions: readonly HostedSessionSnapshot[]
}

export type RepoScreenKey = 'board' | 'needsYou' | 'backlog' | 'releases'

/** The repo-scoped screen the route is showing. */
export interface ActiveRepoScreen {
  readonly repoId: RepoId
  readonly screen: RepoScreenKey
}

/** The session the routed screen shows, as far as the sidebar can mark its row. */
export type SidebarSelection =
  | { readonly kind: 'session'; readonly sessionKey: SessionKey }
  | { readonly kind: 'transcript'; readonly sessionId: string; readonly agentId: string | null }
  | null
