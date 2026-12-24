import type { RecentRow } from '@/renderer/session/pane/activity-model'

export const ACTIVITY_NOW_LABEL = 'Now'
export const ACTIVITY_TODOS_LABEL = 'Todos'
export const ACTIVITY_RECENT_LABEL = 'Recent'

export const NOW_ENDED = 'Session ended'
export const NOW_STARTING = 'Starting'
export const NOW_STOPPING = 'Stopping'
export const NOW_CLOSING = 'Closing'
export const NOW_THINKING = 'Thinking'
export const NOW_WRITING = 'Writing a reply'
export const NOW_WORKING = 'Working'
export const NOW_IDLE = 'Idle'
export const NOW_RUNNING_CHECKS = 'Running checks'

export const TODOS_NONE = 'Claude made no todo list.'
export const TODOS_EVICTED = "Claude's todo list is older than the loaded conversation."

export const TODO_STATUS_LABEL = {
  completed: 'Done',
  in_progress: 'In progress',
  pending: 'Pending',
} as const

export const SUBAGENT_FALLBACK_TAG = 'subagent'

export function runningLabel(count: number): string {
  return `Running · ${String(count)}`
}

export function todosDropped(count: number): string {
  return `${String(count)} item${count === 1 ? '' : 's'} not shown`
}

const TOOL_VERBS: Readonly<Record<string, string>> = {
  Bash: 'Running a command',
  Read: 'Reading a file',
  Grep: 'Searching the code',
  Glob: 'Searching the code',
  Edit: 'Editing a file',
  MultiEdit: 'Editing a file',
  NotebookEdit: 'Editing a file',
  Write: 'Writing a file',
  Task: 'Running a subagent',
  Agent: 'Running a subagent',
  WebFetch: 'Looking something up',
  WebSearch: 'Looking something up',
  TodoWrite: 'Updating the todo list',
  TaskCreate: 'Updating the todo list',
  TaskUpdate: 'Updating the todo list',
}

export function toolVerb(name: string): string {
  return TOOL_VERBS[name] ?? `Using ${name}`
}

function plural(count: number, noun: string): string {
  return `${String(count)} ${noun}${count === 1 ? '' : 's'}`
}

export function editCountsLabel(additions: number, deletions: number): string {
  return `${String(additions)} lines added, ${String(deletions)} removed`
}

/** The summary text of a Recent row, without the edit's `+N −M` figures, which render coloured beside it. */
export function recentSummary(row: RecentRow): string {
  const failed = row.failed > 0 ? ` · ${String(row.failed)} failed` : ''
  switch (row.kind) {
    case 'edit':
      return `Edited ${plural(row.files, 'file')}`
    case 'read':
      return `Read ${plural(row.files, 'file')}`
    case 'search':
      return `Ran ${plural(row.count, 'search')}`
    case 'command':
      return `Ran ${plural(row.count, 'command')}${failed}`
    case 'web':
      return `Looked up ${plural(row.count, 'page')}`
    case 'subagent':
      return row.description !== null && row.count === 1 ? `Ran a subagent: ${row.description}` : `Ran ${plural(row.count, 'subagent')}`
    case 'tool':
      return `Used ${row.toolName} ${plural(row.count, 'time')}`
  }
}
