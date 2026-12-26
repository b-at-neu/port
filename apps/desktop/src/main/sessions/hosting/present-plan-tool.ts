// The in-process `present_plan` tool for plan stage sessions: the call pauses on the plan review card, and the handler runs only once the operator approves.
import type { SdkModule } from '@/main/platform/sdk'
import type { ToolResult } from '@/main/sessions/hosting/artifact-tool'
import type { FlowCardSpec } from '@/types/flow'
import { planReviewShape, type PlanReviewInput } from '@/utils/stage/plan-review'

export const PRESENT_PLAN_TOOL = 'mcp__port__present_plan'

/** The stage session's card tools by full tool name, the same registry shape a flow declares. */
export const STAGE_CARDS: Readonly<Record<string, FlowCardSpec>> = { [PRESENT_PLAN_TOOL]: { kind: 'plan-review' } }

/** The card tools of a stage session. With `presentPlan` the plan card is prepared first: a refusal denies the call and no card opens. An `allowed` result skips the card and resolves allow immediately (auto-plan tickets). */
export function stageCardsOf(stage: { readonly presentPlan?: () => Promise<{ readonly ok: true; readonly allowed?: true; readonly replanModel?: string } | { readonly ok: false; readonly message: string }> }): Readonly<Record<string, FlowCardSpec>> {
  const { presentPlan } = stage
  if (presentPlan === undefined) return STAGE_CARDS
  return {
    [PRESENT_PLAN_TOOL]: {
      kind: 'plan-review',
      prepare: async (input) => {
        const result = await presentPlan()
        if (!result.ok) return result
        const card = { kind: 'plan-review', input: input as PlanReviewInput, ...(result.replanModel === undefined ? {} : { replanModel: result.replanModel }) } as const
        return { ok: true, card, ...(result.allowed === true ? { allowed: true as const } : {}) }
      },
    },
  }
}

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
