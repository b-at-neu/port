// Pure routing for a flow session's tool calls: reads and the flow's own tools are allowed, questions pause, edits are allowed only under the flow's write paths, and everything else is denied. The fail direction is deny.
import type { PathOps } from '@/types/platform'
import type { StagePolicyDecision } from '@/types/hosting'
import { EDIT_TOOLS, INTERACTION_TOOLS, editPathOf, globToRegExp } from '@/main/sessions/hosting/stage-policy'

export const FLOW_MCP_SERVER = 'port_flow'

export const FLOW_READ_TOOLS: ReadonlySet<string> = new Set(['Read', 'Glob', 'Grep', 'TodoWrite'])

export const flowToolName = (name: string): string => `mcp__${FLOW_MCP_SERVER}__${name}`

export const flowToolDenyMessage = (tool: string): string => `This flow can't use ${tool}.`

export const flowEditDenyMessage = (writePaths: readonly string[]): string => `This flow can only edit ${writePaths.length > 0 ? writePaths.join(', ') : 'nothing'}.`

export interface FlowPolicyParams {
  readonly cwd: string
  readonly writePaths: readonly string[]
  /** The bare names of the in-process tools the flow declares. */
  readonly toolNames: readonly string[]
  readonly pathOps: Pick<PathOps, 'contains' | 'resolveFrom' | 'toPosix'>
}

export type FlowDecide = (toolName: string, input: Readonly<Record<string, unknown>>) => StagePolicyDecision

export function flowPolicy(params: FlowPolicyParams): FlowDecide {
  const declared = new Set(params.toolNames.map(flowToolName))
  const patterns = params.writePaths.map(globToRegExp)
  return (toolName, input) => {
    if (FLOW_READ_TOOLS.has(toolName) || declared.has(toolName)) return { kind: 'allow' }
    if (INTERACTION_TOOLS.has(toolName)) return { kind: 'ask', protectedPath: null }
    if (!EDIT_TOOLS.has(toolName)) return { kind: 'deny', message: flowToolDenyMessage(toolName) }

    const denied: StagePolicyDecision = { kind: 'deny', message: flowEditDenyMessage(params.writePaths) }
    const rawPath = editPathOf(toolName, input)
    if (rawPath === null) return denied
    const resolved = params.pathOps.resolveFrom(params.cwd, rawPath)
    if (!params.pathOps.contains(params.cwd, resolved)) return denied
    const relPath = params.pathOps.toPosix(resolved).slice(params.pathOps.toPosix(params.cwd).length + 1)
    return patterns.some((pattern) => pattern.test(relPath)) ? { kind: 'allow' } : denied
  }
}
