import type { ZodRawShape } from 'zod'
import type { StageAgentDefinition } from '@/types/stage'

/** Identifies a flow session: `name` keys the registry, `label` titles the row (`Scope`), `subject` is what it works on. Serialisable, so it rides the snapshot, the persisted open entry and the session index. */
export interface FlowTag {
  readonly name: string
  readonly label: string
  readonly subject: string
}

export interface FlowToolResult {
  readonly content: { readonly type: 'text'; readonly text: string }[]
  readonly isError?: boolean
}

/** One in-process tool a flow declares; it is served to the session as `mcp__port_flow__<name>`. */
export interface FlowTool {
  readonly name: string
  readonly description: string
  readonly shape: ZodRawShape
  readonly handler: (args: Record<string, unknown>) => Promise<FlowToolResult>
}

/** What a flow session runs with: its identity, the inline agent, the edit globs it may write and the in-process tools it declares. */
export interface FlowLaunch {
  readonly tag: FlowTag
  readonly agent: string
  readonly definition: StageAgentDefinition
  readonly writePaths: readonly string[]
  readonly tools: readonly FlowTool[]
}
