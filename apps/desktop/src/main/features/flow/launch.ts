// Turns a registry entry and its bundled prompt into what the hosted store starts a flow session with.
import type { AppContext } from '@/main/app/context'
import { loadFlowDefinition } from '@/main/dispatch/stage/bundle'
import type { FlowDefinition } from '@/main/features/flow/definitions'
import type { FlowTag } from '@/types/flow'
import type { FlowLaunch } from '@/types/hosting'

type LaunchResult = { readonly ok: true; readonly launch: FlowLaunch } | { readonly ok: false; readonly message: string }

export async function buildFlowLaunch(ctx: AppContext, definition: FlowDefinition, tag: FlowTag): Promise<LaunchResult> {
  const loaded = await loadFlowDefinition(ctx, { root: ctx.stagePrompts, flow: definition.name })
  if (!loaded.ok) return { ok: false, message: loaded.message }
  return { ok: true, launch: { tag, agent: loaded.name, definition: loaded.definition, writePaths: definition.writePaths, tools: definition.tools(ctx) } }
}
