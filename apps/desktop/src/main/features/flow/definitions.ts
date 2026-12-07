// The registry of flows the app can start. A flow is a user-visible hosted session with a bundled prompt, a write policy and its own tools; it ships empty until a flow lands.
import type { AppContext } from '@/main/app/context'
import type { FlowTool } from '@/types/flow'

export interface FlowDefinition {
  readonly name: string
  /** Titles the session row and the Needs you item, e.g. `Scope`. */
  readonly label: string
  /** `main` works in the repository's own folder and may not edit; `worktree` gets its own branch and may edit `writePaths`. */
  readonly target: 'main' | 'worktree'
  readonly writePaths: readonly string[]
  readonly tools: (ctx: AppContext) => readonly FlowTool[]
}

export const FLOW_DEFINITIONS: Readonly<Record<string, FlowDefinition>> = {}

/** A definition that can never run is a programming error, so it throws instead of returning a value. */
export function validateDefinition(definition: FlowDefinition): void {
  if (definition.target === 'main' && definition.writePaths.length > 0) {
    throw new Error(`flow '${definition.name}' targets the main folder and so may not declare write paths`)
  }
}
