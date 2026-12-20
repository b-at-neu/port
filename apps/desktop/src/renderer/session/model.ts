// Pure page, composer and controls decisions for the Session screen — no DOM, no IPC.
import type { HostedSessionSnapshot, PendingPermission, SessionPhase } from '@/types/hosting'
import type { RepoId, RepositoryEntry } from '@/utils/repos'
import { firstReadyRepo } from '@/renderer/app/repo-nav-model'
import type { PhaseTone } from '@/types/components'
import type { PendingInteraction } from '@/utils/hosting/controls'
import { agentStage, stageRowOf } from '@/utils/pipeline/stages'
import { folderLabel } from '@/utils/workspace/label'
import { NEEDS_YOU_TONE } from '@/renderer/pipeline/phase-model'
import { CONTROLS_CLOSING_REASON, CONTROLS_ENDED_REASON, CONTROLS_STAGE_REASON, CONTROLS_STARTING_REASON } from '@/renderer/session/controls-copy'
import {
  COMPOSER_CARD_PLACEHOLDER,
  COMPOSER_DOCUMENTS_PLACEHOLDER,
  COMPOSER_PLAN_PLACEHOLDER,
  COMPOSER_PROPOSAL_PLACEHOLDER,
  COMPOSER_QUESTION_PLACEHOLDER,
  NEEDS_YOU_PILL,
  PHASE_COPY,
  PIPELINE_SEND_BLOCKED,
  SEND_FAILED_UNKNOWN_SESSION,
  SEND_FAILED_UNREACHABLE,
  sidebarDotLabel,
  STAGE_COMMAND_BLOCKED,
} from '@/renderer/session/copy'

export type SessionPageState =
  | { readonly kind: 'empty' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'error' }
  | { readonly kind: 'ready'; readonly snapshot: HostedSessionSnapshot }

interface SessionsQuery {
  readonly data: readonly HostedSessionSnapshot[] | undefined
  readonly status: 'pending' | 'error' | 'success'
}

/** A key that is in hand beats a later error, so a refetch failure never hides a session already on screen. */
export function sessionPageOf(key: string | null, sessions: SessionsQuery): SessionPageState {
  if (key === null) return { kind: 'empty' }
  const snapshot = sessions.data?.find((candidate) => candidate.sessionKey === key)
  if (snapshot !== undefined) return { kind: 'ready', snapshot }
  if (sessions.data === undefined && sessions.status === 'pending') return { kind: 'loading' }
  if (sessions.data === undefined && sessions.status === 'error') return { kind: 'error' }
  return { kind: 'empty' }
}

export function repoLabelFor(repos: readonly RepositoryEntry[] | undefined, snapshot: HostedSessionSnapshot): string {
  if (snapshot.repoId === null) return folderLabel(snapshot.workspace.folder)
  const entry = repos?.find((candidate) => candidate.id === snapshot.repoId)
  if (entry === undefined) return snapshot.repoId
  return 'config' in entry ? entry.config.repo : entry.displayName
}

export function isWorking(phase: SessionPhase): boolean {
  return phase === 'streaming' || phase === 'interrupting'
}

/** The oldest pending permission that carries a question or plan, or `null` when none does. */
export function oldestInteraction(pendingPermissions: readonly PendingPermission[]): (PendingPermission & { readonly interaction: PendingInteraction }) | null {
  let oldest: (PendingPermission & { readonly interaction: PendingInteraction }) | null = null
  for (const permission of pendingPermissions) {
    if (permission.interaction === null) continue
    if (oldest === null || permission.requestedAt.localeCompare(oldest.requestedAt) < 0) oldest = { ...permission, interaction: permission.interaction }
  }
  return oldest
}

export type NeedsYou = { readonly kind: 'permission'; readonly permission: PendingPermission } | { readonly kind: 'interaction'; readonly permission: PendingPermission; readonly interaction: PendingInteraction }

/** The one pending item the needs-you slot shows: the oldest by `requestedAt`, then `permissionId`, whatever its kind. */
export function needsYouOf(snapshot: Pick<HostedSessionSnapshot, 'pendingPermissions'>): NeedsYou | null {
  const [first] = [...snapshot.pendingPermissions].sort((a, b) => a.requestedAt.localeCompare(b.requestedAt) || a.permissionId.localeCompare(b.permissionId))
  if (first === undefined) return null
  return first.interaction === null ? { kind: 'permission', permission: first } : { kind: 'interaction', permission: first, interaction: first.interaction }
}

/** What a session is waiting on, from its oldest pending question or plan, else a bare permission prompt; `null` when it waits on nothing. */
export function waitingLabelOf(session: Pick<HostedSessionSnapshot, 'pendingPermissions'>): string | null {
  const oldest = oldestInteraction(session.pendingPermissions)
  if (oldest !== null) return sidebarDotLabel(oldest.interaction.kind)
  return session.pendingPermissions.length > 0 ? 'Waiting for your permission' : null
}

export interface HeaderPill {
  readonly tone: PhaseTone
  readonly label: string
}

/** Needs you whenever the session waits on the operator, else a stage session's phase; an own session shows nothing. */
export function headerPillOf(snapshot: Pick<HostedSessionSnapshot, 'pendingPermissions' | 'stage'>): HeaderPill | null {
  if (waitingLabelOf(snapshot) !== null) return { tone: NEEDS_YOU_TONE, label: NEEDS_YOU_PILL }
  if (snapshot.stage === null) return null
  const row = stageRowOf({ stage: snapshot.stage.stage ?? agentStage(snapshot.stage.agent), status: { kind: 'running' } })
  return { tone: { palette: row.palette, fill: 'active', pulse: false }, label: row.name }
}

export type CloseFlow = 'stage-confirm' | 'worktree-choice' | 'working-confirm' | 'immediate'

/** Which question Close session asks first, if any. An ended stage session has nothing left to interrupt. */
export function closeFlowOf(snapshot: Pick<HostedSessionSnapshot, 'stage' | 'phase' | 'workspace'>): CloseFlow {
  if (snapshot.stage !== null) return snapshot.phase === 'ended' ? 'immediate' : 'stage-confirm'
  if (snapshot.workspace.worktree !== null) return 'worktree-choice'
  return isWorking(snapshot.phase) ? 'working-confirm' : 'immediate'
}

/** Where a finished close sends the user: the Board of a ready repository, or `null` to stay put because the closed session was not on screen. */
export function closeLandingOf(input: {
  readonly closedKey: string
  readonly onScreenKey: string | null
  readonly closedRepo: string | null
  readonly lastRepo: string | null
  readonly readyRepoIds: readonly RepoId[]
}): { readonly repo: RepoId | null } | null {
  if (input.onScreenKey !== input.closedKey) return null
  return { repo: firstReadyRepo([input.closedRepo, input.lastRepo], input.readyRepoIds) }
}

interface ComposerState {
  readonly disabled: boolean
  readonly placeholder: string
}

const COMPOSER_PLACEHOLDERS = { question: COMPOSER_QUESTION_PLACEHOLDER, plan: COMPOSER_PLAN_PLACEHOLDER, documents: COMPOSER_DOCUMENTS_PLACEHOLDER, reading: COMPOSER_CARD_PLACEHOLDER, build: COMPOSER_CARD_PLACEHOLDER, mockups: COMPOSER_CARD_PLACEHOLDER, proposal: COMPOSER_PROPOSAL_PLACEHOLDER, 'release-notes': COMPOSER_CARD_PLACEHOLDER, 'plan-review': COMPOSER_PLAN_PLACEHOLDER, plugins: COMPOSER_CARD_PLACEHOLDER, 'plugin-install': COMPOSER_CARD_PLACEHOLDER, skill: COMPOSER_CARD_PLACEHOLDER, 'wrap-up': COMPOSER_CARD_PLACEHOLDER } as const

/** `sessionGone` disables the composer whatever the phase says, since nothing tells the phase machine the session died. */
export function composerState(phase: SessionPhase, sessionGone: boolean, interaction: PendingInteraction | null): ComposerState {
  const copy = PHASE_COPY[phase]
  const disabled = copy.composerDisabled || sessionGone || interaction !== null
  if (interaction === null) return { disabled, placeholder: copy.composerPlaceholder }
  return { disabled, placeholder: COMPOSER_PLACEHOLDERS[interaction.kind] }
}

interface ComposerActions {
  readonly send: 'send' | 'queue' | null
  readonly stop: 'enabled' | 'stopping' | null
}

/** Send, Queue and Stop from the phase alone: a working session offers Stop, and Queue only once there is a draft. */
export function composerActions(phase: SessionPhase, hasDraft: boolean): ComposerActions {
  switch (phase) {
    case 'starting':
    case 'ready':
      return { send: 'send', stop: null }
    case 'streaming':
      return { send: hasDraft ? 'queue' : null, stop: 'enabled' }
    case 'interrupting':
      return { send: hasDraft ? 'queue' : null, stop: 'stopping' }
    case 'closing':
    case 'ended':
      return { send: null, stop: null }
  }
}

export function controlsDisabledReason(phase: SessionPhase, stage: HostedSessionSnapshot['stage']): string | null {
  if (stage !== null) return CONTROLS_STAGE_REASON
  if (phase === 'starting') return CONTROLS_STARTING_REASON
  if (phase === 'closing') return CONTROLS_CLOSING_REASON
  if (phase === 'ended') return CONTROLS_ENDED_REASON
  return null
}

export function sendErrorOf(error: string | null, inStage: boolean): string {
  if (error === 'unknown-session') return SEND_FAILED_UNKNOWN_SESSION
  if (error === 'blocked-command') return inStage ? STAGE_COMMAND_BLOCKED : PIPELINE_SEND_BLOCKED
  return SEND_FAILED_UNREACHABLE
}
