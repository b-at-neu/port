// The in-process `present_plan` tool for plan stage sessions: the call pauses on the plan review card, and the handler runs only once the operator approves.
import type { SdkModule } from '@/main/platform/sdk'
import type { ToolResult } from '@/main/sessions/hosting/artifact-tool'
import type { FlowCardSpec } from '@/types/flow'
import { planReviewShape } from '@/utils/stage/plan-review'

export const PRESENT_PLAN_TOOL = 'mcp__port__present_plan'

/** The stage session's card tools by full tool name, the same registry shape a flow declares. */
export const STAGE_CARDS: Readonly<Record<string, FlowCardSpec>> = { [PRESENT_PLAN_TOOL]: { kind: 'plan-review' } }

export function presentPlanHandler(): () => Promise<ToolResult> {
  return () => Promise.resolve({ content: [{ type: 'text', text: 'The operator approved the plan.' }] })
}

export function presentPlanToolDefinition(sdk: Pick<SdkModule, 'tool'>) {
  return sdk.tool(
    'present_plan',
    'Shows the operator your plan on a review card and waits. It returns only if the operator approved; otherwise you get their requested changes as the result. Revise and call present_plan again.',
    planReviewShape,
    presentPlanHandler(),
    { alwaysLoad: true },
  )
}
