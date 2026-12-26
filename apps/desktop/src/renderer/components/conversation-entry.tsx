// DESIGN §3 Conversation — one shared row per `TranscriptEntry`, reused by
// the live session view and the on-disk transcript view.
import { useState } from 'react'
import { Check, ChevronRight, Pencil } from 'lucide-react'
import { IconButton } from '@/renderer/components/icon-button'
import { PromptEditor } from '@/renderer/components/prompt-editor'
import { EDIT_PROMPT_LABEL, EDIT_PROMPT_TOOLTIP, FLOW_INSTRUCTIONS, STAGE_EYEBROW, STAGE_INSTRUCTIONS, flowStepTick } from '@/renderer/components/conversation-copy'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/renderer/components/ui/collapsible'
import { Markdown } from '@/renderer/components/markdown'
import { PromptCard } from '@/renderer/components/prompt-card'
import { FlowSummaryCard } from '@/renderer/components/flow-summary-card'
import { ToolCallRow } from '@/renderer/components/tool-call-row'
import { ToolGroupRow } from '@/renderer/components/tool-group-row'
import { buildRow, PROMPT_CLAMP_LINES, stageCardTitle } from '@/renderer/components/conversation-model'
import { groupToolCalls } from '@/renderer/components/conversation-groups'
import type { ConversationItem, GroupedNode, PromptEditInfo, PromptEditing, RowMarks, RowView } from '@/types/components'

interface PromptTextProps {
  readonly row: Extract<RowView, { readonly kind: 'user-text' }>
  readonly editInfo: PromptEditInfo | null
  readonly onSubmit: PromptEditing['onSubmit'] | null
}

function PromptText({ row, editInfo, onSubmit }: PromptTextProps) {
  const [expanded, setExpanded] = useState(false)
  const [editing, setEditing] = useState(false)
  const lines = row.text.text.split('\n')
  const clamped = lines.length > PROMPT_CLAMP_LINES
  const shown = !expanded && clamped ? lines.slice(0, PROMPT_CLAMP_LINES).join('\n') : row.text.text

  if (editing && editInfo !== null && onSubmit !== null) {
    return <PromptEditor initialText={row.text.text} withAttachments={editInfo.withAttachments} onSubmit={(text) => onSubmit(row.uuid, text)} onCancel={() => setEditing(false)} />
  }

  return (
    <div className="group rounded-lg bg-muted px-3 py-2 text-foreground">
      <div className="mb-1 flex items-center justify-between">
        <span className="text-meta font-medium text-muted-foreground">Prompt</span>
        {editInfo !== null ? (
          <span className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
            <IconButton label={EDIT_PROMPT_LABEL} tooltip={EDIT_PROMPT_TOOLTIP} slot="prompt-edit" onClick={() => setEditing(true)}>
              <Pencil aria-hidden="true" />
            </IconButton>
          </span>
        ) : null}
      </div>
      <pre className="wrap-anywhere font-sans text-body leading-[1.6] whitespace-pre-wrap">{shown}</pre>
      {clamped && !expanded ? (
        <button type="button" onClick={() => setExpanded(true)} className="mt-1 text-meta text-primary-text hover:underline">
          Show all
        </button>
      ) : null}
      {row.text.omittedChars > 0 ? <p className="mt-1 text-meta text-muted-foreground">{row.text.omittedChars} characters not shown</p> : null}
    </div>
  )
}

function ThinkingRow({ row }: { readonly row: Extract<RowView, { readonly kind: 'thinking' }> }) {
  return (
    <Collapsible data-slot="thinking-row">
      <CollapsibleTrigger className="flex h-7 items-center gap-1.5 rounded-md px-1 text-left text-small text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
        <ChevronRightIcon />
        Thinking · {row.wordCount} words
      </CollapsibleTrigger>
      <CollapsibleContent className="px-1 py-1 text-small text-muted-foreground">
        <pre className="wrap-anywhere font-sans whitespace-pre-wrap">{row.text.text}</pre>
      </CollapsibleContent>
    </Collapsible>
  )
}

function ChevronRightIcon() {
  return <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground transition-transform [[data-state=open]_&]:rotate-90" />
}

interface EntryProps {
  readonly node: GroupedNode
  readonly marks: RowMarks
  /** Passed only to a top-level entry; a tool call's own children never get it, so a subagent prompt is never editable. */
  readonly editing?: PromptEditing
}

function EntryBody({ node, marks, editing }: EntryProps) {
  const row = buildRow(node.entry)
  switch (row.kind) {
    case 'user-text':
      return <PromptText row={row} editInfo={editing?.editable.get(node.entry) ?? null} onSubmit={editing?.onSubmit ?? null} />
    case 'stage-prompt':
      return <PromptCard eyebrow={STAGE_EYEBROW} title={stageCardTitle(row)} instructionsLabel={STAGE_INSTRUCTIONS} instructions={row.instructions} source={row.source} />
    case 'flow-prompt':
      return <PromptCard eyebrow={row.label} title={row.message} instructionsLabel={FLOW_INSTRUCTIONS} instructions={row.instructions} source={null} />
    case 'assistant-text':
      return (
        <div>
          <span className="mb-1 block text-meta font-medium text-muted-foreground">Claude</span>
          <Markdown source={row.text.text} />
        </div>
      )
    case 'thinking':
      return <ThinkingRow row={row} />
    case 'tool-call':
      return (
        <ToolCallRow row={row} childCount={node.children.length} marks={marks}>
          <ConversationItems items={groupToolCalls(node.children)} marks={marks} />
        </ToolCallRow>
      )
    case 'flow-summary':
      return <FlowSummaryCard summary={row.summary} />
    case 'flow-step':
      return (
        <div data-slot="flow-step" className="flex min-w-0 items-center gap-1.5 text-small wrap-anywhere text-foreground-secondary">
          <Check aria-hidden="true" size={14} className="shrink-0 text-success" />
          {flowStepTick(row.result.step, row.result.outcome, row.result.note)}
        </div>
      )
    case 'meta':
      return <div className="text-meta wrap-anywhere text-muted-foreground">System · {row.label}</div>
  }
}

export function ConversationEntry({ node, marks, editing }: EntryProps) {
  if (!node.orphanSubagent) return <EntryBody node={node} marks={marks} editing={editing} />
  return (
    <div>
      <p className="mb-1 text-meta text-muted-foreground">Subagent · parent call not shown</p>
      <EntryBody node={node} marks={marks} editing={editing} />
    </div>
  )
}

export function ConversationItems({ items, marks, editing }: { readonly items: readonly ConversationItem[]; readonly marks: RowMarks; readonly editing?: PromptEditing }) {
  return items.map((item) =>
    item.kind === 'entry' ? (
      <ConversationEntry key={item.node.entry.uuid} node={item.node} marks={marks} editing={editing} />
    ) : (
      <ToolGroupRow key={item.key} group={item} marks={marks}>
        {item.nodes.map((node) => (
          <ConversationEntry key={node.entry.uuid} node={node} marks={marks} />
        ))}
      </ToolGroupRow>
    ),
  )
}
