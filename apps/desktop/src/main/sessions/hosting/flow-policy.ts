// Pure routing for a flow session's tool calls: reads, read-only shell search and the flow's own tools are allowed, questions pause, edits are allowed only under the flow's write paths, and everything else is denied. The fail direction is deny.
import type { PathOps } from '@/types/platform'
import type { StagePolicyDecision } from '@/types/hosting'
import type { FlowCardSpec } from '@/types/flow'
import type { StageAgentDefinition } from '@/types/stage'
import { invalidCardMessage, validateCardInput } from '@/utils/flow/cards'
import { readOnlyShell } from '@/main/sessions/hosting/readonly-shell'
import { EDIT_TOOLS, INTERACTION_TOOLS, editPathOf, globToRegExp } from '@/main/sessions/hosting/stage-policy'

export const FLOW_MCP_SERVER = 'port_flow'

export const FLOW_READ_TOOLS: ReadonlySet<string> = new Set(['Read', 'Glob', 'Grep', 'TodoWrite', 'TaskCreate', 'TaskUpdate', 'ToolSearch'])

/** What every flow needs to read the repository and load its own tools; Grep and Glob are not defined in this build. */
export const FLOW_REQUIRED_TOOLS: readonly string[] = ['Read', 'Bash', 'ToolSearch']

export const flowToolName = (name: string): string => `mcp__${FLOW_MCP_SERVER}__${name}`

/** The tools a flow needs that its agent definition hides, in the order they are needed. */
export function hiddenFlowTools(definition: StageAgentDefinition, params: { readonly toolNames: readonly string[]; readonly builtInTools?: readonly string[] }): string[] {
  const needed = [...FLOW_REQUIRED_TOOLS, ...(params.builtInTools ?? []), ...params.toolNames.map(flowToolName)]
  return needed.filter((name) => (definition.tools !== undefined && !definition.tools.includes(name)) || (definition.disallowedTools ?? []).includes(name))
}

export const flowShellDenyMessage = (reason: string): string => `This flow can only run read-only search commands: ${reason}.`

export const flowToolDenyMessage = (tool: string): string => `This flow can't use ${tool}.`

export const flowEditDenyMessage = (writePaths: readonly string[], fenceHint?: string): string =>
  writePaths.length > 0 ? `This flow can only edit ${writePaths.join(', ')}.` : `This flow can't edit files.${fenceHint === undefined ? '' : ` ${fenceHint}`}`

export type FlowCardTool = FlowCardSpec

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
      const bare = toolName.slice(flowToolName('').length)
      const validated = validateCardInput(card.kind, input)
      if (!validated.ok) return { kind: 'deny', message: invalidCardMessage(bare, validated.problems) }
      const refusal = card.ready?.(validated.input) ?? null
      return refusal === null ? { kind: 'ask', protectedPath: null } : { kind: 'deny', message: refusal }
    }
    if (FLOW_READ_TOOLS.has(toolName) || builtIn.has(toolName) || declared.has(toolName)) return { kind: 'allow' }
    if (toolName === 'Bash') {
      const verdict = readOnlyShell(input.command)
      return verdict.ok ? { kind: 'allow' } : { kind: 'deny', message: flowShellDenyMessage(verdict.reason) }
    }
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
