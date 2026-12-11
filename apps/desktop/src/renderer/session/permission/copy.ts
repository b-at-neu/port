// Every string the permission card renders lives here, one function per
// concern — a new tool kind or grant kind is a compile error rather than a
// silently blank line, the same rule `claim/copy.ts`'s own header states.
// Pure string functions; no DOM here.
import type { PendingPermission, SessionGrantItem } from '@/types/hosting'
import { relativeToRoot } from '@/renderer/session/permission/edit-diff'

export const DENY_MESSAGE_LABEL = 'Tell Claude why (optional)'
export const DENY_MESSAGE_PLACEHOLDER = 'Sent back to Claude with your denial.'
export const DENY_MESSAGE_MAXLENGTH = 2000

export const INPUT_UNRENDERABLE_MESSAGE = "This request's input can't be displayed, so it can only be denied."
export const IPC_FAILURE_MESSAGE = "Couldn't reach the main process — your answer wasn't sent. Try again."

export const WHY_LABEL = 'Why:'
export const DENY_LABEL = 'Deny'
export const ALLOW_ONCE_LABEL = 'Allow once'
export const ALLOW_SESSION_LABEL = 'Allow for this session'
export const SENDING_LABEL = 'Sending…'

export const PROTECTED_HEADING = 'Edit a protected file'
export const EMPTY_WRITE_LINE = 'Writes an empty file.'
export const REPLACE_ALL_LINE = 'Replaces every match in the file.'
export const CARD_SHOW_REASON = 'Add a reason for denying'
export const CARD_HIDE_REASON = 'Hide reason'

/** A protected path, else `title` when the CLI supplied one, else "Claude wants to use
 *  <displayName ?? toolName>". */
export function headingText(permission: PendingPermission): string {
  if (permission.protectedPath !== null) return PROTECTED_HEADING
  if (permission.title !== null && permission.title !== '') return permission.title
  return `Claude wants to use ${permission.displayName ?? permission.toolName}`
}

export function decisionReasonLine(decisionReason: string): string {
  return `Why you're being asked: ${decisionReason}`
}

export function blockedPathLine(blockedPath: string): string {
  return `Outside the allowed directories: ${blockedPath}`
}

const FILE_PATH_TOOLS = new Set(['Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit'])

function stringField(input: Readonly<Record<string, unknown>>, key: string): string | null {
  const value = input[key]
  return typeof value === 'string' ? value : null
}

/** Picks the one field worth reading first, by tool — `null` for any other
 *  tool, or when the field is missing or not a string. A file path is shown relative to `root`. */
export function primaryLine(toolName: string, input: Readonly<Record<string, unknown>>, root: string): string | null {
  if (toolName === 'Bash') return stringField(input, 'command')
  if (FILE_PATH_TOOLS.has(toolName)) {
    const path = stringField(input, 'file_path') ?? stringField(input, 'notebook_path')
    return path === null ? null : relativeToRoot(root, path)
  }
  if (toolName === 'WebFetch') return stringField(input, 'url')
  if (toolName === 'WebSearch') return stringField(input, 'query')
  if (toolName === 'Glob' || toolName === 'Grep') return stringField(input, 'pattern')
  return null
}

export type FormattedInput = { readonly ok: true; readonly text: string } | { readonly ok: false }

/** The full input is never truncated — it scrolls instead, because the
 *  operator is approving exactly those bytes. `ok: false` only when
 *  `JSON.stringify` itself throws (a circular structure, which the SDK
 *  should never produce, but the card must never crash on it). */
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
