// Pure routing for a flow session's tool calls: reads and the flow's own tools are allowed, questions pause, edits are allowed only under the flow's write paths, and everything else is denied. The fail direction is deny.
import type { PathOps } from '@/types/platform'
import type { StagePolicyDecision } from '@/types/hosting'
import { proposalProblems, ticketProposal } from '@/utils/scope/proposal'
import { EDIT_TOOLS, INTERACTION_TOOLS, editPathOf, globToRegExp } from '@/main/sessions/hosting/stage-policy'

export const FLOW_MCP_SERVER = 'port_flow'

export const FLOW_READ_TOOLS: ReadonlySet<string> = new Set(['Read', 'Glob', 'Grep', 'TodoWrite'])

/** The scope flow's pausing tool: its input is validated against the ticket proposal before the operator is asked. */
export const PROPOSE_TOOL = 'propose_tickets'

export const flowToolName = (name: string): string => `mcp__${FLOW_MCP_SERVER}__${name}`

export const flowToolDenyMessage = (tool: string): string => `This flow can't use ${tool}.`

export const flowEditDenyMessage = (writePaths: readonly string[], fenceHint?: string): string =>
  writePaths.length > 0 ? `This flow can only edit ${writePaths.join(', ')}.` : `This flow can't edit files.${fenceHint === undefined ? '' : ` ${fenceHint}`}`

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
      if (toolName !== flowToolName(PROPOSE_TOOL)) return { kind: 'ask', protectedPath: null }
      const parsed = ticketProposal.safeParse(input)
      return parsed.success ? { kind: 'ask', protectedPath: null } : { kind: 'deny', message: `The proposal is invalid: ${proposalProblems(parsed.error)}. Fix it and call propose_tickets again.` }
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
