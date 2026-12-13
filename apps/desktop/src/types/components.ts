// Shared view-model types for components/ and their renderer callers — multi-file or test-only.
import type { ReactNode } from 'react'
import type { PipelineItemKind } from '@/types/github'
import type { StageAgent } from '@/types/tick'
import type { Palette } from '@/types/board'
import type { FileDiff, ToolDetail, TranscriptEntry } from '@/utils/sessions/transcript'
import type { ScopeSummary } from '@/utils/scope/proposal'
import type { StepResult } from '@/utils/scope/steps'

export interface ComposerAttachmentChip {
  readonly key: string
  readonly name: string
  readonly kind: 'image' | 'pdf' | 'text'
  readonly sizeLabel: string
}

export interface PayloadView {
  readonly text: string
  readonly omittedChars: number
}

export type ToolResultView = { readonly kind: 'none' } | { readonly kind: 'ok'; readonly payload: PayloadView } | { readonly kind: 'error'; readonly payload: PayloadView }

export type RowView =
  | { readonly kind: 'user-text'; readonly uuid: string; readonly text: PayloadView }
  | { readonly kind: 'flow-prompt'; readonly uuid: string; readonly label: string; readonly message: string; readonly instructions: PayloadView }
  | { readonly kind: 'stage-prompt'; readonly uuid: string; readonly stage: StageAgent | 'refresh'; readonly itemKind: PipelineItemKind; readonly number: number; readonly instructions: PayloadView | null; readonly source: string | null }
  | { readonly kind: 'assistant-text'; readonly uuid: string; readonly text: PayloadView }
  | { readonly kind: 'thinking'; readonly uuid: string; readonly wordCount: number; readonly text: PayloadView }
  | {
      readonly kind: 'tool-call'
      readonly uuid: string
      readonly name: string
      readonly headline: string
      readonly input: PayloadView
      readonly result: ToolResultView
      readonly diff: FileDiff | null
      readonly detail: ToolDetail | null
    }
  | { readonly kind: 'flow-summary'; readonly uuid: string; readonly summary: ScopeSummary }
  | { readonly kind: 'flow-step'; readonly uuid: string; readonly result: StepResult }
  | { readonly kind: 'meta'; readonly uuid: string; readonly label: string }

/** One grouped row — a tool call's own children, nested recursively, by `parentToolUseId` matching an earlier row's `toolUseId`. */
export interface GroupedNode {
  readonly entry: TranscriptEntry
  readonly children: readonly GroupedNode[]
  /** `true` when this node's own `parentToolUseId` named a row no longer in the window — its own children still render, just without their parent's row. */
  readonly orphanSubagent: boolean
}

export type ToolGroupKind = 'read' | 'search' | 'command' | 'web' | `tool:${string}`

/** What one level of the conversation renders: a single entry, or 2 or more consecutive calls of one kind. */
export type ConversationItem =
  | { readonly kind: 'entry'; readonly node: GroupedNode }
  | { readonly kind: 'tool-group'; readonly key: string; readonly groupKind: ToolGroupKind; readonly nodes: readonly GroupedNode[]; readonly callCount: number; readonly memberUuids: readonly string[] }

/** `withAttachments` is `true` when the message also carried attachments, which an edit does not resend. */
export interface PromptEditInfo {
  readonly withAttachments: boolean
}

/** Which prompts offer Edit, and the send. `onSubmit` resolves to an error message, or `null` once the new session has opened. */
export interface PromptEditing {
  readonly editable: ReadonlyMap<TranscriptEntry, PromptEditInfo>
  readonly onSubmit: (uuid: string, text: string) => Promise<string | null>
}

/** The three rows the list singles out, by entry uuid. */
export interface RowMarks {
  readonly runningUuid: string | null
  readonly newestEditUuid: string | null
  readonly focusUuid: string | null
}

export interface SuggestionRow {
  readonly key: string
  /** A row that cannot be selected still renders, but is skipped by selection — see `selectableKeys`. */
  readonly content: ReactNode
  readonly title?: string
}

export type PillStatus = 'working' | 'attention' | 'success' | 'danger' | 'idle'

/** How a phase indicator paints: a palette, a ring for queued versus filled for in flight, and whether it pulses for the operator. */
export interface PhaseTone {
  readonly palette: Palette
  readonly fill: 'queued' | 'active'
  readonly pulse: boolean
}
