// Every string the permission dialog renders lives here, one function per
// concern — a new tool kind or grant kind is a compile error rather than a
// silently blank line, the same rule `claim/copy.ts`'s own header states.
// Pure string functions; no DOM here.
import type { PendingPermission, SessionGrantItem } from '@/types/hosting'

export const DENY_MESSAGE_LABEL = 'Tell Claude why (optional)'
export const DENY_MESSAGE_PLACEHOLDER = 'Sent back to Claude with your denial.'
export const DENY_MESSAGE_MAXLENGTH = 2000

export const INPUT_UNRENDERABLE_MESSAGE = "This request's input can't be displayed, so it can only be denied."
export const IPC_FAILURE_MESSAGE = "Couldn't reach the main process — your answer wasn't sent. Try again."

export const DENY_LABEL = 'Deny'
export const ALLOW_ONCE_LABEL = 'Allow once'
export const ALLOW_SESSION_LABEL = 'Allow for this session'
export const SENDING_LABEL = 'Sending…'

/** `title` when the CLI supplied one, else "Claude wants to use
 *  <displayName ?? toolName>". */
export function headingText(permission: PendingPermission): string {
  if (permission.title !== null && permission.title !== '') return permission.title
  return `Claude wants to use ${permission.displayName ?? permission.toolName}`
}

/** `<sessionDisplayLabel> · started 14:02`, plus ` · subagent <agentId>` when
 *  a subagent asked, plus a `<index> of <total> waiting` counter once more
 *  than one request is queued across every hosted session. The raw
 *  `sessionKey` is never shown — `sessionLabel` is `sessionDisplayLabel`'s
 *  own output (`utils/hosting/label.ts`), the same label the rail shows. */
export function contextLine(sessionLabel: string, started: string, agentId: string | null, index: number, total: number): string {
  const parts = [`${sessionLabel} · started ${started}`]
  if (agentId !== null) parts.push(`subagent ${agentId}`)
  if (total > 1) parts.push(`${String(index)} of ${String(total)} waiting`)
  return parts.join(' · ')
}

/** #103: the warning row shown above the heading when the prompt's own
 *  session differs from the one currently selected in Sessions — the
 *  operator's only defence against answering a prompt meant for a session
 *  they are not looking at. */
export const OTHER_SESSION_LINE = '⚠ This request is from a different session than the one selected in Sessions.'

export function decisionReasonLine(decisionReason: string): string {
  return `Why you're being asked: ${decisionReason}`
}

export function blockedPathLine(blockedPath: string): string {
  return `Outside the allowed directories: ${blockedPath}`
}

/** The lead line for a stage session's protected-path pause — rendered above the normal heading, never in place of it. */
export function protectedPathLine(protectedPath: string): string {
  return `This stage wants to edit a protected path: ${protectedPath}`
}

const FILE_PATH_TOOLS = new Set(['Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit'])

function stringField(input: Readonly<Record<string, unknown>>, key: string): string | null {
  const value = input[key]
  return typeof value === 'string' ? value : null
}

/** Picks the one field worth reading first, by tool — `null` for any other
 *  tool, or when the field is missing or not a string. */
export function primaryLine(toolName: string, input: Readonly<Record<string, unknown>>): string | null {
  if (toolName === 'Bash') return stringField(input, 'command')
  if (FILE_PATH_TOOLS.has(toolName)) return stringField(input, 'file_path') ?? stringField(input, 'notebook_path')
  if (toolName === 'WebFetch') return stringField(input, 'url')
  if (toolName === 'WebSearch') return stringField(input, 'query')
  if (toolName === 'Glob' || toolName === 'Grep') return stringField(input, 'pattern')
  return null
}

export type FormattedInput = { readonly ok: true; readonly text: string } | { readonly ok: false }

/** The full input is never truncated — it scrolls instead, because the
 *  operator is approving exactly those bytes. `ok: false` only when
 *  `JSON.stringify` itself throws (a circular structure, which the SDK
 *  should never produce, but this dialog must never crash on it). */
export function formatInput(input: Readonly<Record<string, unknown>>): FormattedInput {
  try {
    return { ok: true, text: JSON.stringify(input, null, 2) }
  } catch {
    return { ok: false }
  }
}

/** One line per `SessionGrantItem` kind — the plan's own **Grant lines**. */
export function grantLines(summary: readonly SessionGrantItem[]): readonly string[] {
  return summary.map((item) => {
    switch (item.kind) {
      case 'rule':
        return item.ruleContent !== null ? `${item.toolName}(${item.ruleContent})` : `${item.toolName} — every call`
      case 'directory':
        return `Access to ${item.path}`
      case 'accept-edits':
        return 'Every file edit'
    }
  })
}

/** The line under **Allow for this session** — "Also allows, until this
 *  session ends: <grantLines>". */
export function grantSummaryLine(summary: readonly SessionGrantItem[]): string {
  return `Also allows, until this session ends: ${grantLines(summary).join(', ')}`
}

export const CARD_SHOW_INPUT = 'Show full input'
export const CARD_HIDE_INPUT = 'Hide full input'

/** The inline card's context line: "1 of 2 waiting" once more than one prompt is pending for the session. */
export function cardContextLine(agentId: string | null, total: number): string | null {
  const parts: string[] = []
  if (agentId !== null) parts.push(`subagent ${agentId}`)
  if (total > 1) parts.push(`1 of ${String(total)} waiting`)
  return parts.length === 0 ? null : parts.join(' · ')
}

/** `document.title` while the queue is non-empty — "port" otherwise. A
 *  prompt waits with no deadline, so an unfocused window must still show
 *  that something is blocked. */
export function documentTitle(count: number): string {
  if (count === 0) return 'port'
  return `port — ${String(count)} permission request${count === 1 ? '' : 's'} waiting`
}
