// The in-process `explain_protected_edit` tool: the agent states why it needs a protected edit before the approval opens, and the broker shows that reason on the card.
import { z } from 'zod'
import type { SdkModule } from '@/main/platform/sdk'
import type { ToolResult } from '@/main/sessions/hosting/artifact-tool'

export const EXPLAIN_PROTECTED_EDIT_TOOL = 'mcp__port__explain_protected_edit'

export const explainShape = {
  path: z.string().min(1).describe('The file you are about to edit.'),
  reason: z.string().trim().min(1).max(500).describe('One or two sentences on why this ticket needs the edit.'),
}

export interface ExplainParams {
  /** The worktree-relative path for a raw one, or `null` when it lies outside the worktree. */
  readonly relPathOf: (rawPath: string) => string | null
  readonly record: (relPath: string, reason: string) => void
}

function text(value: string, isError: boolean): ToolResult {
  return { content: [{ type: 'text', text: value }], ...(isError ? { isError: true } : {}) }
}

export function explainHandler({ relPathOf, record }: ExplainParams): (args: { path: string; reason: string }) => ToolResult {
  return ({ path, reason }) => {
    const relPath = relPathOf(path)
    if (relPath === null) return text('That path is outside this worktree, so port would deny the edit anyway.', true)
    record(relPath, reason)
    return text(`Recorded. Make the edit to \`${relPath}\` now; the operator sees your reason.`, false)
  }
}

export function explainToolDefinition(sdk: Pick<SdkModule, 'tool'>, params: ExplainParams) {
  const handle = explainHandler(params)
  return sdk.tool(
    'explain_protected_edit',
    'Call this right before editing a protected file. States why, in one or two sentences; the operator sees it when approving.',
    explainShape,
    (args) => Promise.resolve(handle(args)),
    { alwaysLoad: true },
  )
}
