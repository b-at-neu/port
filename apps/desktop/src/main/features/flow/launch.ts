// Turns a registry entry and its bundled prompt into what the hosted store starts a flow session with.
import type { AppContext } from '@/main/app/context'
import { loadFlowDefinition } from '@/main/dispatch/stage/bundle'
import type { FlowDefinition, FlowRun } from '@/main/features/flow/definitions'
import type { FlowLaunch, FlowTag } from '@/types/flow'

type LaunchResult = { readonly ok: true; readonly launch: FlowLaunch } | { readonly ok: false; readonly message: string }

export async function buildFlowLaunch(ctx: AppContext, definition: FlowDefinition, tag: FlowTag, run: FlowRun): Promise<LaunchResult> {
  const loaded = await loadFlowDefinition(ctx, { root: ctx.stagePrompts, flow: definition.name })
  if (!loaded.ok) return { ok: false, message: loaded.message }
  const toolset = definition.tools(ctx, run)
  return {
    ok: true,
    launch: {
      tag,
      agent: loaded.name,
      definition: loaded.definition,
      writePaths: definition.writePaths,
      ...(definition.fenceHint !== undefined ? { fenceHint: definition.fenceHint } : {}),
      ...(definition.showsPrompt === true ? { showsPrompt: true as const } : {}),
      ...(definition.builtInTools !== undefined ? { builtInTools: definition.builtInTools } : {}),
      tools: toolset.tools,
      ...(toolset.onApproved !== undefined ? { onApproved: toolset.onApproved } : {}),
      ...(toolset.finished !== undefined ? { finished: toolset.finished } : {}),
    },
  }
}
