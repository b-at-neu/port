// Pure routing for a flow session's tool calls: reads and the flow's own tools are allowed, questions pause, edits are allowed only under the flow's write paths, and everything else is denied. The fail direction is deny.
import type { PathOps } from '@/types/platform'
import type { StagePolicyDecision } from '@/types/hosting'
import { parseCard, type CardKind } from '@/utils/flow/cards'
import { EDIT_TOOLS, INTERACTION_TOOLS, editPathOf, globToRegExp } from '@/main/sessions/hosting/stage-policy'

export const FLOW_MCP_SERVER = 'port_flow'

export const FLOW_READ_TOOLS: ReadonlySet<string> = new Set(['Read', 'Glob', 'Grep', 'TodoWrite'])

export const flowToolName = (name: string): string => `mcp__${FLOW_MCP_SERVER}__${name}`

export const flowToolDenyMessage = (tool: string): string => `This flow can't use ${tool}.`

export const flowEditDenyMessage = (writePaths: readonly string[], fenceHint?: string): string =>
  writePaths.length > 0 ? `This flow can only edit ${writePaths.join(', ')}.` : `This flow can't edit files.${fenceHint === undefined ? '' : ` ${fenceHint}`}`

export interface FlowCardTool {
  readonly kind: CardKind
  readonly ready?: () => string | null
}

export interface FlowPolicyParams {
  readonly cwd: string
  readonly writePaths: readonly string[]
  readonly fenceHint?: string
  /** The bare names of the in-process tools the flow declares. */
  readonly toolNames: readonly string[]
  /** Built-in tools allowed alongside the read tools. */
  readonly builtInTools?: readonly string[]
  /** The subset of `toolNames` whose calls wait for the operator instead of running. */
  readonly pauseToolNames: readonly string[]
  /** The card tools by full tool name: each call's input is validated, and `ready` may refuse it, before the operator is asked. */
  readonly cards?: Readonly<Record<string, FlowCardTool>>
  readonly pathOps: Pick<PathOps, 'contains' | 'resolveFrom' | 'toPosix'>
}

export type FlowDecide = (toolName: string, input: Readonly<Record<string, unknown>>) => StagePolicyDecision

export function flowPolicy(params: FlowPolicyParams): FlowDecide {
  const declared = new Set(params.toolNames.map(flowToolName))
  const paused = new Set(params.pauseToolNames.map(flowToolName))
  const builtIn = new Set(params.builtInTools ?? [])
  const patterns = params.writePaths.map(globToRegExp)
  return (toolName, input) => {
    if (paused.has(toolName)) {
      const card = params.cards?.[toolName]
      if (card === undefined) return { kind: 'ask', protectedPath: null }
      const refusal = card.ready?.() ?? null
      if (refusal !== null) return { kind: 'deny', message: refusal }
      const parsed = parseCard(card.kind, input)
      const bare = toolName.slice(flowToolName('').length)
      return parsed.ok ? { kind: 'ask', protectedPath: null } : { kind: 'deny', message: `The ${bare} input is invalid: ${parsed.problems}. Fix it and call ${bare} again.` }
    }
    if (FLOW_READ_TOOLS.has(toolName) || builtIn.has(toolName) || declared.has(toolName)) return { kind: 'allow' }
    if (INTERACTION_TOOLS.has(toolName)) return { kind: 'ask', protectedPath: null }
    if (!EDIT_TOOLS.has(toolName)) return { kind: 'deny', message: flowToolDenyMessage(toolName) }

    const denied: StagePolicyDecision = { kind: 'deny', message: flowEditDenyMessage(params.writePaths, params.fenceHint) }
    const rawPath = editPathOf(toolName, input)
    if (rawPath === null) return denied
    const resolved = params.pathOps.resolveFrom(params.cwd, rawPath)
    if (!params.pathOps.contains(params.cwd, resolved)) return denied
    const relPath = params.pathOps.toPosix(resolved).slice(params.pathOps.toPosix(params.cwd).length + 1)
    return patterns.some((pattern) => pattern.test(relPath)) ? { kind: 'allow' } : denied
  }
}
