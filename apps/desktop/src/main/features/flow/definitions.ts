// The registry of flows the app can start. A flow is a user-visible hosted session with a bundled prompt, a write policy and its own tools.
import type { AppContext } from '@/main/app/context'
import { analyzeDefinition } from '@/main/features/analyze/definition'
import { scopeDefinition } from '@/main/features/flow/scope/definition'
import { releaseNotesDefinition } from '@/main/features/release/notes/definition'
import type { ReadyEntry } from '@/types/actions'
import type { FlowAvailability, FlowToolset } from '@/types/flow'

/** What a flow's tools are built against: the repository the session works for and the folder it runs in. */
export interface FlowRun {
  readonly entry: ReadyEntry
  readonly cwd: string
  /** The Claude session id this launch resumes; absent for a fresh launch. */
  readonly resumeId?: string
}

export interface FlowDefinition {
  readonly name: string
  /** Titles the session row and the Needs you item, e.g. `Scope`. */
  readonly label: string
  /** `main` works in the repository's own folder and may not edit; `worktree` gets its own branch and may edit `writePaths`. */
  readonly target: 'main' | 'worktree'
  readonly writePaths: readonly string[]
  /** Several sessions of this flow may run in one repository at once. Absent means a second start opens the running one. */
  readonly concurrent?: true
  /** Appended to the edit-deny message of a flow with no write paths, saying where its writes go instead. */
  readonly fenceHint?: string
  /** The session shows its bundled prompt on a card at the top of the conversation. */
  readonly showsPrompt?: true
  /** Built-in SDK tools the flow may call beyond the read tools. */
  readonly builtInTools?: readonly string[]
  readonly tools: (ctx: AppContext, run: FlowRun) => FlowToolset | Promise<FlowToolset>
  /** Absent means always ready. */
  readonly available?: (ctx: AppContext, entry: ReadyEntry) => Promise<FlowAvailability>
}

export const FLOW_DEFINITIONS: Readonly<Record<string, FlowDefinition>> = { analyze: analyzeDefinition, scope: scopeDefinition, 'release-notes': releaseNotesDefinition }

/** A definition that can never run is a programming error, so it throws instead of returning a value. */
export function validateDefinition(definition: FlowDefinition): void {
  if (definition.target === 'main' && definition.writePaths.length > 0) {
    throw new Error(`flow '${definition.name}' targets the main folder and so may not declare write paths`)
  }
}
