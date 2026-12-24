// Pure: what a session is doing, its todo list, running work and recent calls, read from the snapshot and the transcript — no DOM, no IPC.
import type { BackgroundTask, HostedSessionSnapshot, LiveBlock } from '@/types/hosting'
import type { ToolCallEntry, TranscriptEntry } from '@/utils/sessions/transcript'
import { isWorking, waitingLabelOf } from '@/renderer/session/model'
import { matchesCheck } from '@/renderer/session/pane/checks-model'
import type { TabCount } from '@/renderer/session/pane/model'
import { NOW_CLOSING, NOW_ENDED, NOW_IDLE, NOW_RUNNING_CHECKS, NOW_STARTING, NOW_STOPPING, NOW_THINKING, NOW_WORKING, NOW_WRITING, toolVerb } from '@/renderer/session/pane/activity-copy'

const RECENT_CAP = 5
const EDIT_TOOLS: ReadonlySet<string> = new Set(['Edit', 'MultiEdit', 'NotebookEdit', 'Write'])
const SUBAGENT_TOOLS: ReadonlySet<string> = new Set(['Task', 'Agent'])
const TODO_TOOLS: ReadonlySet<string> = new Set(['TodoWrite', 'TaskCreate', 'TaskUpdate'])

export interface NowView {
  readonly label: string
  readonly detail: string | null
  readonly since: string | null
  readonly tone: 'working' | 'needs-you' | 'idle'
}

export type TodoItem = { readonly content: string; readonly status: 'pending' | 'in_progress' | 'completed' }

export type TodosView = { readonly kind: 'list'; readonly items: readonly TodoItem[]; readonly droppedCount: number } | { readonly kind: 'none' } | { readonly kind: 'evicted' }

export type RunningRow =
  | { readonly kind: 'subagent'; readonly key: string; readonly description: string; readonly subagentType: string | null }
  | { readonly kind: 'task'; readonly key: string; readonly task: BackgroundTask }

export type RecentKind = 'edit' | 'read' | 'search' | 'command' | 'web' | 'subagent' | 'tool'

export interface RecentRow {
  readonly key: string
  readonly kind: RecentKind
  readonly toolName: string
  readonly count: number
  /** Distinct files touched — meaningful for `edit` and `read`. */
  readonly files: number
  readonly additions: number
  readonly deletions: number
  readonly failed: number
  readonly description: string | null
  readonly at: string
}

function topLevelCalls(entries: readonly TranscriptEntry[]): readonly ToolCallEntry[] {
  return entries.filter((entry): entry is ToolCallEntry => entry.type === 'tool-call' && entry.parentToolUseId === undefined)
}

function lastTimestampOf(entries: readonly TranscriptEntry[], fallback: string): string {
  return entries.at(-1)?.timestamp ?? fallback
}

function oldestRequestedAt(snapshot: HostedSessionSnapshot): string | null {
  let oldest: string | null = null
  for (const permission of snapshot.pendingPermissions) if (oldest === null || permission.requestedAt < oldest) oldest = permission.requestedAt
  return oldest
}

function runningCallLabel(call: ToolCallEntry, checks: readonly string[]): string {
  if (call.name === 'Bash' && call.detail?.kind === 'bash') {
    const command = call.detail.command
    if (checks.some((run) => matchesCheck(command, run))) return NOW_RUNNING_CHECKS
  }
  return toolVerb(call.name)
}

export function nowOf(snapshot: HostedSessionSnapshot, entries: readonly TranscriptEntry[], live: LiveBlock | null, checks: readonly string[]): NowView {
  const { phase } = snapshot
  if (phase === 'ended') return { label: NOW_ENDED, detail: null, since: null, tone: 'idle' }
  if (phase === 'starting') return { label: NOW_STARTING, detail: null, since: snapshot.startedAt, tone: 'working' }
  const waiting = waitingLabelOf(snapshot)
  if (waiting !== null) return { label: waiting, detail: null, since: oldestRequestedAt(snapshot), tone: 'needs-you' }
  if (phase === 'interrupting') return { label: NOW_STOPPING, detail: null, since: lastTimestampOf(entries, snapshot.startedAt), tone: 'working' }
  if (phase === 'closing') return { label: NOW_CLOSING, detail: null, since: lastTimestampOf(entries, snapshot.startedAt), tone: 'working' }
  const since = lastTimestampOf(entries, snapshot.startedAt)
  if (phase === 'ready') return { label: NOW_IDLE, detail: null, since, tone: 'idle' }
  const running = topLevelCalls(entries).filter((call) => call.result === null).at(-1)
  if (running !== undefined) return { label: runningCallLabel(running, checks), detail: running.headline, since: running.timestamp, tone: 'working' }
  const label = live?.kind === 'thinking' ? NOW_THINKING : live?.kind === 'text' ? NOW_WRITING : NOW_WORKING
  return { label, detail: null, since, tone: 'working' }
}

/** Derives the current todo list from the top-level calls in the loaded window.
 *  When any `task-item` calls are present the incremental path folds them in order;
 *  otherwise the legacy path takes the newest `TodoWrite` snapshot. */
export function todosOf(entries: readonly TranscriptEntry[], firstIndex: number): TodosView {
  const calls = topLevelCalls(entries)
  const taskItemCalls = calls.filter((call) => call.detail?.kind === 'task-item')

  if (taskItemCalls.length === 0) {
    // Legacy path: newest TodoWrite snapshot wins.
    const latest = calls.filter((call) => call.name === 'TodoWrite' && call.detail?.kind === 'todos').at(-1)
    if (latest?.detail?.kind === 'todos') return { kind: 'list', items: latest.detail.items, droppedCount: latest.detail.droppedCount }
    return firstIndex > 0 ? { kind: 'evicted' } : { kind: 'none' }
  }

  // Incremental path: gather the ids created in this window, then check for eviction.
  const createdIds = new Set<string>()
  for (const call of taskItemCalls) {
    const detail = call.detail
    if (detail?.kind === 'task-item' && detail.op === 'create' && detail.taskId !== null) createdIds.add(detail.taskId)
  }

  if (firstIndex > 0) {
    for (const call of taskItemCalls) {
      const detail = call.detail
      if (detail?.kind === 'task-item' && detail.op === 'update' && detail.taskId !== null && !createdIds.has(detail.taskId)) {
        return { kind: 'evicted' }
      }
    }
  }

  // Fold in order into an insertion-ordered map.
  const taskMap = new Map<string, { content: string; status: 'pending' | 'in_progress' | 'completed' }>()
  for (const call of taskItemCalls) {
    const detail = call.detail
    if (detail?.kind !== 'task-item') continue
    if (detail.op === 'create') {
      if (detail.taskId === null) continue
      taskMap.set(detail.taskId, { content: detail.subject ?? '', status: 'pending' })
    } else {
      if (detail.taskId === null) continue
      if (detail.status === 'deleted') {
        taskMap.delete(detail.taskId)
      } else {
        const existing = taskMap.get(detail.taskId)
        if (existing !== undefined) {
          taskMap.set(detail.taskId, {
            content: detail.subject !== null ? detail.subject : existing.content,
            status: detail.status !== null ? detail.status : existing.status,
          })
        }
      }
    }
  }

  return { kind: 'list', items: [...taskMap.values()], droppedCount: 0 }
}

export function todoCountOf(todos: TodosView): TabCount {
  if (todos.kind !== 'list' || todos.items.length === 0) return null
  const done = todos.items.filter((item) => item.status === 'completed').length
  return { text: `${String(done)}/${String(todos.items.length)}`, tone: 'default' }
}

function isSubagentCall(call: ToolCallEntry): boolean {
  return SUBAGENT_TOOLS.has(call.name) || call.detail?.kind === 'task'
}

export function runningOf(snapshot: HostedSessionSnapshot, entries: readonly TranscriptEntry[]): readonly RunningRow[] {
  const backgrounded = new Set(snapshot.backgroundTasks.map((task) => task.toolUseId).filter((id): id is string => id !== null))
  const subagents: RunningRow[] = []
  if (isWorking(snapshot.phase)) {
    for (const call of topLevelCalls(entries)) {
      if (call.result !== null || !isSubagentCall(call)) continue
      if (call.toolUseId !== undefined && backgrounded.has(call.toolUseId)) continue
      const detail = call.detail?.kind === 'task' ? call.detail : null
      subagents.push({ kind: 'subagent', key: call.uuid, description: detail?.description ?? call.headline, subagentType: detail?.subagentType ?? null })
    }
  }
  return [...subagents, ...snapshot.backgroundTasks.map((task): RunningRow => ({ kind: 'task', key: task.taskId, task }))]
}

function kindOf(call: ToolCallEntry): RecentKind {
  if (call.diff !== null || EDIT_TOOLS.has(call.name)) return 'edit'
  if (isSubagentCall(call)) return 'subagent'
  switch (call.name) {
    case 'Read':
      return 'read'
    case 'Grep':
    case 'Glob':
      return 'search'
    case 'Bash':
      return 'command'
    case 'WebFetch':
    case 'WebSearch':
      return 'web'
    default:
      return 'tool'
  }
}

function failedOf(call: ToolCallEntry): boolean {
  if (kindOf(call) !== 'command' || call.result === null) return false
  const detail = call.detail?.kind === 'bash' ? call.detail : null
  return detail?.interrupted === true || (detail?.exitCode ?? 0) !== 0 || call.result.isError
}

interface RecentGroup {
  readonly kind: RecentKind
  readonly toolName: string
  readonly calls: ToolCallEntry[]
}

/** The newest finished top-level calls, consecutive ones of one kind folded into a row, newest first. */
export function recentOf(entries: readonly TranscriptEntry[]): readonly RecentRow[] {
  const finished = topLevelCalls(entries).filter((call) => call.result !== null && !TODO_TOOLS.has(call.name))
  const groups: RecentGroup[] = []
  for (const call of finished.toReversed()) {
    const kind = kindOf(call)
    const toolName = kind === 'tool' ? call.name : kind
    const group = groups.at(-1)
    if (group !== undefined && group.kind === kind && group.toolName === toolName) group.calls.push(call)
    else groups.push({ kind, toolName, calls: [call] })
  }
  return groups.slice(0, RECENT_CAP).map(({ kind, toolName, calls }): RecentRow => {
    const newest = calls[0]
    const paths = new Set(calls.map((call) => call.diff?.path ?? call.headline))
    return {
      key: newest?.uuid ?? toolName,
      kind,
      toolName: kind === 'tool' ? toolName : '',
      count: calls.length,
      files: paths.size,
      additions: calls.reduce((sum, call) => sum + (call.diff?.additions ?? 0), 0),
      deletions: calls.reduce((sum, call) => sum + (call.diff?.deletions ?? 0), 0),
      failed: calls.filter(failedOf).length,
      description: calls.length === 1 && newest?.detail?.kind === 'task' ? newest.detail.description : null,
      at: newest?.timestamp ?? '',
    }
  })
}
