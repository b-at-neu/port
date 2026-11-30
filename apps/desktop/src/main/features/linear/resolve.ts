// The Linear connection's four operations. Every outcome is a value; the key is never in a return.
import { LINEAR_KEY_SECRET, linearKeyStatus, type LinearKeyRefusal, type LinearKeySource } from '@/main/linear/credential'
import { readTeam, readViewer, type LinearTeam } from '@/main/linear/reads'
import type { LinearContext, LinearFailure } from '@/main/linear/client'
import type { AppContext } from '@/main/app/context'

type LinearActionContext = Pick<AppContext, keyof LinearContext>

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
  return { ok: true, viewer: { name: viewer.value.name, organization: viewer.value.organization.name } }
}

export async function clearLinearKey(ctx: LinearActionContext): Promise<LinearClearResult> {
  const removed = await ctx.secrets.remove(LINEAR_KEY_SECRET)
  return removed.ok ? { ok: true } : removed
}

export async function checkLinear(ctx: LinearActionContext, teamKey: string): Promise<LinearCheckResult> {
  const viewer = await readViewer(ctx)
  if (!viewer.ok) return viewer
  const team = await readTeam(ctx, teamKey)
  if (!team.ok) return team
  return { ok: true, viewer: { name: viewer.value.name, organization: viewer.value.organization.name }, team: team.value }
}
