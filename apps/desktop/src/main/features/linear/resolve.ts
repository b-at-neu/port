// The Linear connection's four operations. Every outcome is a value; the key is never in a return.
import { LINEAR_KEY_SECRET, linearKeyStatus, type LinearKeyRefusal, type LinearKeySource } from '@/main/linear/credential'
import { readTeam, readViewer, type LinearTeam } from '@/main/linear/reads'
import type { LinearContext, LinearFailure } from '@/main/linear/client'
import type { AppContext } from '@/main/app/context'
import type { LinearSetupResult } from '@/types/linear'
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

/** Forces a fresh check and republishes, so the Board banner follows the result on its next pass. */
export async function runLinearSetup(ctx: LinearSetupContext, repoId: RepoId): Promise<LinearSetupReply> {
  const resolution = await ctx.repos.resolve(repoId)
  if (!resolution.ok) return { ok: false, kind: resolution.kind, message: resolution.message }
  const { config } = resolution.entry
  if (config.tracker !== 'linear') return { ok: false, kind: 'not-linear', message: `${config.repo} uses GitHub for tickets, not Linear.` }
  const result = await ctx.linearSetup.run(config)
  ctx.live.watcher.republish()
  return { ok: true, result }
}

export async function checkLinear(ctx: LinearActionContext, teamKey: string): Promise<LinearCheckResult> {
  const viewer = await readViewer(ctx)
  if (!viewer.ok) return viewer
  const team = await readTeam(ctx, teamKey)
  if (!team.ok) return team
  return { ok: true, viewer: { name: viewer.value.name, organization: viewer.value.organization.name }, team: team.value }
}
