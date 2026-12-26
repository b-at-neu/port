// The `port` server's hand-back tools: the agent reports how its stage ended through a tool call instead of a final-message line.
import { z } from 'zod'
import type { SdkModule } from '@/main/platform/sdk'
import { ASK_HUMAN_TOOL } from '@/main/sessions/hosting/ask-human-tool'
import { CHECK_ARTIFACT_TOOL, type ToolResult } from '@/main/sessions/hosting/artifact-tool'
import { EXPLAIN_PROTECTED_EDIT_TOOL } from '@/main/sessions/hosting/explain-tool'
import { PUSH_TOOL } from '@/main/sessions/hosting/push-tool'
import type { StageMode } from '@/types/stage-labels'
import { HANDBACK_TOKENS, handbackArgProblem } from '@/utils/stage/handback-tokens'

export const HANDBACK_TOOL = 'mcp__port__handback'
export const REPORT_BLOCKED_TOOL = 'mcp__port__report_blocked'

/** Every tool name the app's `port` server exposes — the exact names `stagePolicy` allows. */
export const PORT_TOOLS: ReadonlySet<string> = new Set([CHECK_ARTIFACT_TOOL, ASK_HUMAN_TOOL, EXPLAIN_PROTECTED_EDIT_TOOL, HANDBACK_TOOL, REPORT_BLOCKED_TOOL, PUSH_TOOL])

/** What a handler records; the session wrapper adds the run and the time. */
export type PendingRecord = { readonly kind: 'handback'; readonly token: string; readonly arg: string | null } | { readonly kind: 'blocked'; readonly reason: string; readonly command: string | null }

export type RecordHandback = (record: PendingRecord) => void

function text(value: string, isError: boolean): ToolResult {
  return { content: [{ type: 'text', text: value }], ...(isError ? { isError: true } : {}) }
}

/** A bad token fails zod before the handler runs; the arg rules run in the handler so the agent can retry in the same turn. */
export function handbackShape(mode: StageMode) {
  const tokens = HANDBACK_TOKENS[mode]
  return {
    token: z.enum(tokens).describe(`How this stage ended. One of: ${tokens.join(', ')}.`),
    arg: z.string().optional().describe('The token\'s argument: the pull request number (#123) for pr-opened, clean or resolved for refreshed.'),
  }
}

export const reportBlockedShape = {
  reason: z.string().min(1).describe('What blocked the stage and the decision needed.'),
  command: z.string().min(1).optional().describe('The exact command that was denied, when one was.'),
}

export function handbackHandler(mode: StageMode, record: RecordHandback): (input: { token: string; arg?: string | undefined }) => ToolResult {
  return ({ token, arg }) => {
    const cleaned = arg?.trim() || null
    const problem = handbackArgProblem(mode, token, cleaned)
    if (problem !== null) return text(problem, true)
    record({ kind: 'handback', token, arg: cleaned })
    return text(`Recorded hand-back ${token}. End your turn now.`, false)
  }
}

export function reportBlockedHandler(record: RecordHandback): (input: { reason: string; command?: string | undefined }) => ToolResult {
  return ({ reason, command }) => {
    record({ kind: 'blocked', reason, command: command ?? null })
    return text('Recorded as blocked. End your turn now; port shows the reason to the operator.', false)
  }
}

/** A plan session's only hand-back, so `plan-written` stays out of its reach. */
export const strongerModelShape = {
  token: z.enum(['needs-stronger-model']).describe('The plan needs a stronger model than this one.'),
  arg: z.string().trim().min(1).describe('One line saying why, shown to the operator and to the next planner.'),
}

export function handbackToolDefinitions(sdk: Pick<SdkModule, 'tool'>, mode: StageMode, record: RecordHandback, offerStrongerModel = false) {
  const onHandback = handbackHandler(mode, record)
  const onBlocked = reportBlockedHandler(record)
  const blocked = sdk.tool('report_blocked', 'Reports that something outside the plan blocks this stage and a human must decide. Call it last, then end your turn.', reportBlockedShape, (args) => Promise.resolve(onBlocked(args)), { alwaysLoad: true })
  const handback = (description: string, shape: ReturnType<typeof handbackShape> | typeof strongerModelShape) => sdk.tool('handback', description, shape, (args) => Promise.resolve(onHandback(args)), { alwaysLoad: true })
  // A plan session otherwise leaves only through `present_plan` and the operator's approval.
  if (mode === 'plan') return offerStrongerModel ? [handback('Hands this ticket to a stronger model before the plan is written. Call it last, then end your turn.', strongerModelShape), blocked] : [blocked]
  return [handback(`Reports that this stage is finished. Call it last, then end your turn. Tokens for this stage: ${HANDBACK_TOKENS[mode].join(', ')}.`, handbackShape(mode)), blocked]
}
