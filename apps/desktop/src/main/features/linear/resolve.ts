// The Linear connection's operations. Every outcome is a value; the key is never in a return.
import { LINEAR_KEY_SECRET, linearKeyStatus, type LinearKeyRefusal, type LinearKeySource } from '@/main/linear/credential'
import { readTeam, readTeams, readViewer, type LinearTeam } from '@/main/linear/reads'
import { creatablesOf, createMissing } from '@/main/linear/setup-create'
import type { LinearContext, LinearFailure } from '@/main/linear/client'
import type { AppContext } from '@/main/app/context'
import type { LinearCreateReply, LinearSetupResult, LinearSetupSubject, LinearTeamList } from '@/types/linear'
import { resolveDisplayVocabulary, withTrackerDefaults } from '@/utils/labels/display'
import type { RepoId } from '@/utils/repos'

type LinearActionContext = Pick<AppContext, keyof LinearContext | 'linearSetup'>

type LinearSetupContext = Pick<AppContext, 'repos' | 'linearSetup'> & { readonly live: Pick<AppContext['live'], 'watcher'> }

export interface LinearStatus {
  readonly source: LinearKeySource | null
  readonly refusal: LinearKeyRefusal | null
}

interface ViewerSummary {
  readonly name: string
  readonly organization: string
}

export type LinearSaveResult = { readonly ok: true; readonly viewer: ViewerSummary } | LinearFailure

export type LinearClearResult = { readonly ok: true } | LinearFailure

export type LinearCheckResult = { readonly ok: true; readonly viewer: ViewerSummary; readonly team: LinearTeam } | LinearFailure

export type LinearSetupReply =
  | { readonly ok: true; readonly result: LinearSetupResult }
  | { readonly ok: false; readonly kind: 'unlistable' | 'not-registered' | 'not-ready' | 'not-linear'; readonly message: string }

export function linearStatus(ctx: LinearActionContext): Promise<LinearStatus> {
  return linearKeyStatus(ctx)
}

/** A key Linear rejects is never stored, and a backend that cannot store one is never sent it. */
export async function saveLinearKey(ctx: LinearActionContext, apiKey: string): Promise<LinearSaveResult> {
  const refused = ctx.secrets.canStore()
  if (refused !== null) return refused
  const viewer = await readViewer(ctx, apiKey)
  if (!viewer.ok) return viewer
  const written = await ctx.secrets.write(LINEAR_KEY_SECRET, apiKey)
  if (!written.ok) return written
  ctx.linearSetup.invalidate()
  return { ok: true, viewer: { name: viewer.value.name, organization: viewer.value.organization.name } }
}

export async function clearLinearKey(ctx: LinearActionContext): Promise<LinearClearResult> {
  const removed = await ctx.secrets.remove(LINEAR_KEY_SECRET)
  if (!removed.ok) return removed
  ctx.linearSetup.invalidate()
  return { ok: true }
}

type SubjectResolution = { readonly ok: true; readonly subject: LinearSetupSubject } | Extract<LinearSetupReply, { ok: false }>

/** An unmanaged registered repository has no vocabulary yet, so a check against it uses the defaults adoption would write. */
async function unmanagedSubjectOf(ctx: Pick<AppContext, 'repos'>, repoId: RepoId, teamKey: string): Promise<LinearSetupSubject | null> {
  const list = await ctx.repos.list()
  if (!list.ok) return null
  const entry = list.repositories.find((repository) => repository.id === repoId)
  if (entry === undefined || 'config' in entry || entry.problem.kind !== 'not-port-managed') return null
  return { tracker: 'linear', ticketPrefix: teamKey, displayVocabulary: resolveDisplayVocabulary({ tracker: 'linear' }) }
}

/** With a `teamKey` the subject is a candidate: the repository's vocabulary re-cased for Linear, whatever its tracker is now. */
async function subjectOf(ctx: Pick<AppContext, 'repos'>, repoId: RepoId, teamKey: string | undefined, options: { readonly unmanaged: boolean }): Promise<SubjectResolution> {
  const resolution = await ctx.repos.resolve(repoId)
  if (!resolution.ok) {
    if (options.unmanaged && teamKey !== undefined && resolution.kind === 'not-ready') {
      const subject = await unmanagedSubjectOf(ctx, repoId, teamKey)
      if (subject !== null) return { ok: true, subject }
    }
    return { ok: false, kind: resolution.kind, message: resolution.message }
  }
  const { config } = resolution.entry
  if (teamKey !== undefined) return { ok: true, subject: { tracker: 'linear', ticketPrefix: teamKey, displayVocabulary: withTrackerDefaults(config.displayVocabulary, 'linear') } }
  if (config.tracker !== 'linear') return { ok: false, kind: 'not-linear', message: `${config.repo} uses GitHub for tickets, not Linear.` }
  return { ok: true, subject: config }
}

/** Forces a fresh check and republishes, so the Board banner follows the result on its next pass. */
export async function runLinearSetup(ctx: LinearSetupContext, repoId: RepoId, teamKey?: string): Promise<LinearSetupReply> {
  const resolved = await subjectOf(ctx, repoId, teamKey, { unmanaged: true })
  if (!resolved.ok) return resolved
  const result = await ctx.linearSetup.run(resolved.subject)
  ctx.live.watcher.republish()
  return { ok: true, result }
}

export async function listLinearTeams(ctx: LinearActionContext): Promise<LinearTeamList> {
  const teams = await readTeams(ctx)
  return teams.ok ? { ok: true, teams: teams.value.teams, complete: teams.value.complete } : { ok: false, kind: teams.kind, message: teams.message }
}

/** Creates only what a fresh check reports missing, so a stale renderer cannot make it create something that exists. */
export async function createLinearMissing(ctx: LinearActionContext & LinearSetupContext, repoId: RepoId, teamKey: string): Promise<LinearCreateReply> {
  const resolved = await subjectOf(ctx, repoId, teamKey, { unmanaged: false })
  if (!resolved.ok) return { ok: false, kind: resolved.kind, message: resolved.message }
  const { subject } = resolved
  const creatables = creatablesOf(subject, await ctx.linearSetup.run(subject))
  const { created, failure } = creatables.length === 0 ? { created: [], failure: null } : await createMissing(ctx, subject, creatables)
  const result = await ctx.linearSetup.run(subject)
  ctx.live.watcher.republish()
  return { ok: true, created, failure, result }
}

export async function checkLinear(ctx: LinearActionContext, teamKey: string): Promise<LinearCheckResult> {
  const viewer = await readViewer(ctx)
  if (!viewer.ok) return viewer
  const team = await readTeam(ctx, teamKey)
  if (!team.ok) return team
  return { ok: true, viewer: { name: viewer.value.name, organization: viewer.value.organization.name }, team: team.value }
}
