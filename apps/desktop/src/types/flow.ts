import type { ZodRawShape } from 'zod'
import type { StageAgentDefinition } from '@/types/stage'
import type { CardKind, FlowCard } from '@/utils/flow/cards'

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

export type PreparedCard = { readonly ok: true; readonly card: FlowCard; readonly allowed?: true } | { readonly ok: false; readonly message: string }

export interface FlowCardSpec {
  readonly kind: CardKind
  readonly ready?: (input: unknown) => string | null
  readonly prepare?: (input: unknown, signal: AbortSignal) => Promise<PreparedCard>
}

/** One in-process tool a flow declares; it is served to the session as `mcp__port_flow__<name>`. */
export interface FlowTool {
  readonly name: string
  readonly description: string
  readonly shape: ZodRawShape
  /** True when a call waits for the operator: the broker turns it into a pending interaction and the handler runs only once it is allowed. */
  readonly pause?: boolean
  /** Declares the call a card: the broker validates its input against the kind's schema and `ready` may refuse it, with the validated input, before the operator is asked. `prepare` turns that input into the card when the card is not the input itself. Implies a pause. */
  readonly card?: FlowCardSpec
  readonly handler: (args: Record<string, unknown>) => Promise<FlowToolResult>
}

/** Whether a flow can start for a repository: `hidden` offers no entry point, `disabled` explains why with a code the renderer words. */
export type FlowAvailability = { readonly kind: 'hidden' } | { readonly kind: 'disabled'; readonly reason: 'linear-key' | 'not-ready' } | { readonly kind: 'ready' }

/** What the operator approved on a card; `overruled` is true when they overruled the flow's own call. */
export interface CardApproval {
  readonly card: FlowCard
  readonly overruled: boolean
}

/** A flow's in-process tools, plus the callback fired when the operator approves a card. */
export interface FlowToolset {
  readonly tools: readonly FlowTool[]
  readonly onApproved?: (approval: CardApproval) => void
  /** True once the flow has nothing left to do; the session ends at the next turn end. */
  readonly finished?: () => boolean
  /** Fires once per launch, on the first `init`, with the Claude session id the launch runs under. */
  readonly onSessionId?: (claudeSessionId: string) => void
}

/** What a flow session runs with: its identity, the inline agent, the edit globs it may write and the in-process tools it declares. */
export interface FlowLaunch {
  readonly tag: FlowTag
  readonly agent: string
  readonly definition: StageAgentDefinition
  readonly writePaths: readonly string[]
  /** Appended to the edit-deny message when the flow may not edit at all. */
  readonly fenceHint?: string
  /** The session shows its bundled prompt on a card at the top of the conversation. */
  readonly showsPrompt?: true
  /** Built-in SDK tools the flow may call beyond the read tools, e.g. `WebSearch`. */
  readonly builtInTools?: readonly string[]
  readonly tools: readonly FlowTool[]
  readonly onApproved?: (approval: CardApproval) => void
  readonly finished?: () => boolean
  readonly onSessionId?: (claudeSessionId: string) => void
}
