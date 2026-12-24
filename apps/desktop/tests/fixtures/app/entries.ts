// Fixture mode's canned transcript entries — the streaming session's own
// replay, plus the resumed session's history backfill.
import type { TranscriptEntry } from '@/utils/sessions/transcript'

const MINUTE = 60_000

function payload(text: string) {
  return { text, omittedChars: 0 }
}

export function fixtureAttachEntries(now: Date): readonly TranscriptEntry[] {
  const t = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * MINUTE).toISOString()
  return [
    { type: 'user-text', uuid: 'fixture-1', timestamp: t(4), text: payload('Add a loading state to the repositories table.') },
    { type: 'assistant-text', uuid: 'fixture-2', timestamp: t(3), text: payload("I'll add a `Skeleton` row while the query is pending.") },
    {
      type: 'tool-call',
      uuid: 'fixture-3',
      timestamp: t(2),
      name: 'Edit',
      headline: 'src/renderer/repositories/screen.tsx',
      input: payload('{"file_path":"src/renderer/repositories/screen.tsx"}'),
      result: { isError: false, payload: payload('Edit applied.') },
      diff: {
        path: 'src/renderer/repositories/screen.tsx',
        isNewFile: false,
        additions: 2,
        deletions: 1,
        hunks: [
          {
            oldStart: 10,
            oldLines: 1,
            newStart: 10,
            newLines: 2,
            lines: [
              { sign: 'del', text: '-  if (loading) return null' },
              { sign: 'add', text: '+  if (loading) return <Skeleton className="h-9 w-full" />' },
              { sign: 'add', text: '+  // loading state' },
            ],
          },
        ],
      },
    },
    { type: 'thinking', uuid: 'fixture-4', timestamp: t(1), text: payload('Checking whether any other screen already renders this pattern.') },
    {
      type: 'tool-call',
      uuid: 'fixture-5',
      timestamp: t(1),
      name: 'Bash',
      headline: 'pnpm --filter @port/desktop test',
      input: payload('{"command":"pnpm --filter @port/desktop test"}'),
      result: { isError: false, payload: payload('42 passed'), at: t(0) },
      diff: null,
      toolUseId: 'fixture-tool-bash-ok',
      detail: { kind: 'bash', command: 'pnpm --filter @port/desktop test', exitCode: 0, interrupted: false },
    },
    {
      type: 'tool-call',
      uuid: 'fixture-6',
      timestamp: t(1),
      name: 'Bash',
      headline: 'pnpm lint',
      input: payload('{"command":"pnpm lint"}'),
      result: { isError: true, payload: payload('1 problem (1 error, 0 warnings)') },
      diff: null,
      toolUseId: 'fixture-tool-bash-fail',
      detail: { kind: 'bash', command: 'pnpm lint', exitCode: 1, interrupted: false },
    },
    {
      type: 'tool-call',
      uuid: 'fixture-7',
      timestamp: t(1),
      name: 'Read',
      headline: 'src/renderer/repositories/screen.tsx',
      input: payload('{"file_path":"src/renderer/repositories/screen.tsx"}'),
      result: { isError: false, payload: payload('120 lines') },
      diff: null,
      toolUseId: 'fixture-tool-read',
      detail: { kind: 'lookup', count: 120 },
    },
    {
      type: 'tool-call',
      uuid: 'fixture-8',
      timestamp: t(1),
      name: 'Grep',
      headline: 'Skeleton src/renderer',
      input: payload('{"pattern":"Skeleton","path":"src/renderer"}'),
      result: { isError: false, payload: payload('14 matches') },
      diff: null,
      toolUseId: 'fixture-tool-grep',
      detail: { kind: 'lookup', count: 14 },
    },
    {
      type: 'tool-call',
      uuid: 'fixture-9',
      timestamp: t(1),
      name: 'Glob',
      headline: '**/*.test.ts',
      input: payload('{"pattern":"**/*.test.ts"}'),
      result: { isError: false, payload: payload('No files') },
      diff: null,
      toolUseId: 'fixture-tool-glob',
      detail: { kind: 'lookup', count: 0 },
    },
    {
      type: 'tool-call',
      uuid: 'fixture-10',
      timestamp: t(1),
      name: 'TodoWrite',
      headline: '3 todos',
      input: payload('{"todos":[]}'),
      result: { isError: false, payload: payload('ok') },
      diff: null,
      toolUseId: 'fixture-tool-todos',
      detail: {
        kind: 'todos',
        items: [
          { content: 'Add the Skeleton row', status: 'completed' },
          { content: 'Add a regression test', status: 'in_progress' },
          { content: 'Update the screenshot', status: 'pending' },
        ],
        droppedCount: 0,
      },
    },
    {
      type: 'tool-call',
      uuid: 'fixture-11',
      timestamp: t(1),
      name: 'Task',
      headline: 'Read the two config files',
      input: payload('{"description":"Read the two config files","subagent_type":"general"}'),
      result: { isError: false, payload: payload('Both files use the same schema version.') },
      diff: null,
      toolUseId: 'fixture-tool-task',
      detail: { kind: 'task', description: 'Read the two config files', subagentType: 'general' },
    },
    {
      type: 'tool-call',
      uuid: 'fixture-12',
      parentToolUseId: 'fixture-tool-task',
      timestamp: t(1),
      name: 'Read',
      headline: 'apps/desktop/package.json',
      input: payload('{"file_path":"apps/desktop/package.json"}'),
      result: { isError: false, payload: payload('40 lines') },
      diff: null,
      toolUseId: 'fixture-tool-task-child-read',
      detail: { kind: 'lookup', count: 40 },
    },
    { type: 'assistant-text', uuid: 'fixture-13', parentToolUseId: 'fixture-tool-task', timestamp: t(1), text: payload('Both files use the same schema version.') },
    {
      type: 'assistant-text',
      uuid: 'fixture-14',
      timestamp: t(0),
      text: payload('Here is the updated loading state:\n\n```ts\nif (loading) return <Skeleton className="h-9 w-full" />\n```'),
    },
  ]
}

function lookup(uuid: string, timestamp: string, name: string, headline: string, count: number): TranscriptEntry {
  return {
    type: 'tool-call',
    uuid,
    timestamp,
    name,
    headline,
    input: payload(`{"target":"${headline}"}`),
    result: { isError: false, payload: payload(`${String(count)} results`) },
    diff: null,
    toolUseId: `${uuid}-tool`,
    detail: { kind: 'lookup', count },
  }
}

function bash(uuid: string, timestamp: string, command: string, exitCode: number | null, output = exitCode === 0 ? 'ok' : 'failed', seconds = 0): TranscriptEntry {
  const finishedAt = new Date(new Date(timestamp).getTime() + seconds * 1000).toISOString()
  return {
    type: 'tool-call',
    uuid,
    timestamp,
    name: 'Bash',
    headline: command,
    input: payload(`{"command":"${command}"}`),
    result: exitCode === null ? null : { isError: exitCode !== 0, payload: payload(output), at: finishedAt },
    diff: null,
    toolUseId: `${uuid}-tool`,
    detail: { kind: 'bash', command, exitCode, interrupted: false },
  }
}

function taskCreate(uuid: string, timestamp: string, taskId: string, subject: string): TranscriptEntry {
  return {
    type: 'tool-call',
    uuid,
    timestamp,
    name: 'TaskCreate',
    headline: subject,
    input: payload(JSON.stringify({ subject })),
    result: { isError: false, payload: payload(JSON.stringify({ task: { id: taskId, subject } })) },
    diff: null,
    toolUseId: `${uuid}-tool`,
    detail: { kind: 'task-item', op: 'create', taskId, subject, status: null },
  }
}

function taskUpdate(uuid: string, timestamp: string, taskId: string, subject: string | null, status: 'pending' | 'in_progress' | 'completed' | 'deleted'): TranscriptEntry {
  return {
    type: 'tool-call',
    uuid,
    timestamp,
    name: 'TaskUpdate',
    headline: subject ?? taskId,
    input: payload(JSON.stringify({ taskId, ...(subject !== null ? { subject } : {}), status })),
    result: { isError: false, payload: payload(JSON.stringify({ success: true, taskId, updatedFields: ['status'], statusChange: status })) },
    diff: null,
    toolUseId: `${uuid}-tool`,
    detail: { kind: 'task-item', op: 'update', taskId, subject, status },
  }
}

function todoWrite(uuid: string, timestamp: string, items: readonly { readonly content: string; readonly status: 'pending' | 'in_progress' | 'completed' }[]): TranscriptEntry {
  return {
    type: 'tool-call',
    uuid,
    timestamp,
    name: 'TodoWrite',
    headline: `${String(items.length)} todos`,
    input: payload(JSON.stringify({ todos: items })),
    result: { isError: false, payload: payload('Todos updated') },
    diff: null,
    toolUseId: `${uuid}-tool`,
    detail: { kind: 'todos', items, droppedCount: 0 },
  }
}

function edit(uuid: string, timestamp: string, path: string, additions: number, deletions: number, isNewFile: boolean): TranscriptEntry {
  const lines = [
    ...Array.from({ length: deletions }, (_, i) => ({ sign: 'del' as const, text: `-  removed line ${String(i + 1)}` })),
    ...Array.from({ length: additions }, (_, i) => ({ sign: 'add' as const, text: `+  added line ${String(i + 1)}` })),
  ]
  return {
    type: 'tool-call',
    uuid,
    timestamp,
    name: isNewFile ? 'Write' : 'Edit',
    headline: path,
    input: payload(`{"file_path":"${path}"}`),
    result: { isError: false, payload: payload('Applied.') },
    diff: { path, isNewFile, additions, deletions, hunks: [{ oldStart: isNewFile ? 0 : 10, oldLines: deletions, newStart: isNewFile ? 1 : 10, newLines: additions, lines }] },
    toolUseId: `${uuid}-tool`,
  }
}

/** A stage transcript: grouped reads and searches, two edits, a passing and a failing command, a read after a gap, a todo list, and one call still running. */
export function fixtureStageEntries(now: Date): readonly TranscriptEntry[] {
  const t = (secondsAgo: number) => new Date(now.getTime() - secondsAgo * 1000).toISOString()
  const reads = ['apps/desktop/src/renderer/pipeline/board/sort.ts', 'apps/desktop/src/renderer/pipeline/phase-model.ts', 'apps/desktop/src/renderer/pipeline/board/columns.ts', 'apps/desktop/src/renderer/sessions/sort.ts']
  return [
    { type: 'assistant-text', uuid: 'fixture-stage-1', timestamp: t(120), text: payload("I'll start by reading how the board sorts its cards.") },
    ...reads.map((path, i) => lookup(`fixture-stage-read-${String(i)}`, t(118 - i * 3), 'Read', path, 80)),
    lookup('fixture-stage-grep-1', t(100), 'Grep', 'sortCards apps/desktop/src', 6),
    lookup('fixture-stage-grep-2', t(98), 'Grep', 'phaseOf apps/desktop/src', 11),
    lookup('fixture-stage-glob', t(96), 'Glob', 'apps/desktop/tests/**/sort*.test.ts', 2),
    { type: 'assistant-text', uuid: 'fixture-stage-2', timestamp: t(90), text: payload('Now the edits.') },
    edit('fixture-stage-edit-1', t(80), 'apps/desktop/src/renderer/pipeline/board/sort.ts', 12, 3, false),
    edit('fixture-stage-edit-2', t(70), 'apps/desktop/tests/unit/renderer/pipeline/sort.test.ts', 4, 0, true),
    bash('fixture-stage-check', t(75), 'node scripts/checks.ts', 0, 'ok    212 checks passed', 14),
    bash('fixture-stage-lint', t(60), 'pnpm lint', 1, 'Exit code 1\nFAIL  src/renderer/pipeline/board/sort.ts  no-unused-vars  "unused" is assigned but never used\nFAIL  src/renderer/pipeline/board/sort.ts  prefer-const  "order" is never reassigned', 9),
    lookup('fixture-stage-read-late', t(5), 'Read', 'apps/desktop/src/renderer/pipeline/board/sort.ts', 80),
    taskCreate('fixture-stage-task-create-1', t(115), 'fixture-task-id-1', 'Read the board sort code'),
    taskCreate('fixture-stage-task-create-2', t(114), 'fixture-task-id-2', 'Sort cards by phase'),
    taskCreate('fixture-stage-task-create-3', t(113), 'fixture-task-id-3', 'Add the sort regression test'),
    taskCreate('fixture-stage-task-create-4', t(112), 'fixture-task-id-4', 'Run the checks and open the PR'),
    taskUpdate('fixture-stage-task-update-1', t(111), 'fixture-task-id-1', null, 'completed'),
    taskUpdate('fixture-stage-task-update-2', t(110), 'fixture-task-id-2', null, 'completed'),
    taskUpdate('fixture-stage-task-update-3', t(109), 'fixture-task-id-3', null, 'in_progress'),
    bash('fixture-stage-running', t(2), 'pnpm --filter @port/desktop test', null),
  ]
}

export function fixtureHistoryEntries(now: Date): readonly TranscriptEntry[] {
  const t = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * MINUTE).toISOString()
  return [
    { type: 'user-text', uuid: 'fixture-history-entry-1', timestamp: t(95), text: payload('Build the Worktrees tab.') },
    { type: 'assistant-text', uuid: 'fixture-history-entry-2', timestamp: t(93), text: payload("I'll add a Worktrees tab to the Repositories screen.") },
    { type: 'meta', uuid: 'fixture-history-entry-3', timestamp: t(91), label: 'Turn complete · 120.0 s' },
  ]
}
