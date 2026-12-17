// Fixture mode's canned hosted-session data — the Session screen's own states. Transcript entries live in `./entries`.
import type { SessionControls, SessionModels } from '@/utils/hosting/controls'
import type { HostedSessionSnapshot, SessionAttachResult, SessionEnd, SessionHistory, SessionKey } from '@/types/hosting'
import type { FixtureScenario } from '@/types/fixtures'
import type { SessionWorkspace } from '@/types/workspace'
import { WIDGETS_ID } from './repos'
import { analyzeCardSnapshots } from './analyze-sessions'
import { scopeCardSnapshots } from './scope-sessions'
import { worktreeSessionSnapshot } from './worktree-sessions'
import { LONG_QUESTION_KEY, longQuestionSnapshot } from './question-sessions'
import { RELEASE_NOTES_KEY, releaseNotesEntries, releaseNotesSnapshot } from './release-notes-session'
import { fixtureAttachEntries, fixtureHistoryEntries, fixtureStageEntries } from './entries'

/** Matches the board fixture's `fixture-stage-impl-38` dispatch record, so that item's current-phase line shows live elapsed time and cost. */
export const STAGE_IMPL_38_KEY = 'fixture-stage-impl-38' as SessionKey

/** A live implementation session for the board fixture's blocked item, carrying its blocked report. */
export const STAGE_IMPL_51_KEY = 'fixture-stage-impl-51' as SessionKey
/** A live plan session for the board fixture's queued item, dispatched before its agent swaps a label. */
export const STAGE_PLAN_44_KEY = 'fixture-stage-plan-44' as SessionKey

export const STREAMING_KEY = 'fixture-session-streaming' as SessionKey
export const PERMISSION_KEY = 'fixture-session-permission' as SessionKey
export const EDIT_PERMISSION_KEY = 'fixture-session-edit-permission' as SessionKey
export const PROTECTED_PERMISSION_KEY = 'fixture-session-protected-permission' as SessionKey
export const ENDED_KEY = 'fixture-session-ended' as SessionKey
export const STARTING_KEY = 'fixture-session-starting' as SessionKey
export const QUESTION_KEY = 'fixture-session-question' as SessionKey
export const PLAN_KEY = 'fixture-session-plan' as SessionKey
export const DOCUMENTS_KEY = 'fixture-session-documents' as SessionKey
export const RESUMED_KEY = 'fixture-session-resumed' as SessionKey

const NON_WORKTREE_WORKSPACE: SessionWorkspace = { folder: '/home/you/src/widgets', root: '/home/you/src/widgets', worktree: null, base: null }
const WORKTREE_WORKSPACE: SessionWorkspace = {
  folder: '/home/you/src/widgets/.claude/worktrees/session-ab12cd',
  root: '/home/you/src/widgets',
  worktree: { path: '/home/you/src/widgets/.claude/worktrees/session-ab12cd', branch: 'session/ab12cd' },
  base: { sha: '3eb526c', label: 'session/ab12cd' },
}

const FIXTURE_CONTROLS: SessionControls = { permissionMode: 'default', model: 'sonnet', effort: null }

const FIXTURE_MODELS: SessionModels = {
  kind: 'ready',
  models: [
    { value: 'opus', displayName: 'Opus', description: 'Most capable, for complex work', efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
    { value: 'sonnet', displayName: 'Sonnet', description: 'Balanced for everyday work', efforts: ['low', 'medium', 'high'] },
    { value: 'haiku', displayName: 'Haiku', description: 'Fastest, for simple tasks', efforts: [] },
  ],
}

const MINUTE = 60_000

/** Kept out of `fixtureSessionSnapshots` — these add Needs you rows, so only the `attention` scenario lists them. */
export function fixturePermissionSnapshots(now: Date): readonly HostedSessionSnapshot[] {
  const t = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * MINUTE).toISOString()
  const capabilities = { kind: 'ready', commands: [], agents: [], slashCommands: [] } as const

  const first: HostedSessionSnapshot = {
      sessionKey: PERMISSION_KEY,
      claudeSessionId: 'fixture-claude-2',
      repoId: WIDGETS_ID,
      workspace: NON_WORKTREE_WORKSPACE,
      phase: 'ready',
      origin: { kind: 'fresh' },
      startedAt: t(12),
      queuedAfterInterrupt: null,
      end: null,
      titled: null,
      pendingPermissions: [
        { permissionId: 'fixture-permission-1', toolName: 'Bash', input: { command: 'pnpm remove left-pad' }, title: null, displayName: null, description: null, decisionReason: null, blockedPath: null, protectedPath: null, agentReason: null, agentId: null, requestedAt: t(0), sessionGrant: null, interaction: null },
      ],
      capabilities,
      title: 'Remove an unused dependency',
      rateLimit: null,
      controls: FIXTURE_CONTROLS,
      models: FIXTURE_MODELS,
      usage: null,
      backgroundTasks: [],
      stage: null,
      flow: null,
      lastResult: null,
      recordedHandback: null,
      operatorJoinedAt: null,
      queuedSends: [],
  }

  const editInput = {
    file_path: `${WORKTREE_WORKSPACE.folder}/src/lib/rounding.ts`,
    old_string: 'export function round(value: number, digits = 0): number {\n  return Math.round(value)\n}',
    new_string: 'export function round(value: number, digits = 0): number {\n  const factor = 10 ** digits\n  return Math.round(value * factor) / factor\n}',
  }
  const edit: HostedSessionSnapshot = {
    ...first,
    sessionKey: EDIT_PERMISSION_KEY,
    claudeSessionId: 'fixture-claude-3',
    workspace: WORKTREE_WORKSPACE,
    title: 'Round to a given precision',
    pendingPermissions: [
      { permissionId: 'fixture-permission-edit', toolName: 'Edit', input: editInput, title: null, displayName: null, description: null, decisionReason: null, blockedPath: null, protectedPath: null, agentReason: null, agentId: null, requestedAt: t(0), sessionGrant: null, interaction: null },
    ],
  }
  return [first, edit]
}

const FIXTURE_USAGE = {
  costUsd: 0.42,
  inputTokens: 180_000,
  outputTokens: 12_000,
  cacheReadTokens: 15_000,
  cacheWriteTokens: 3_000,
  contextTokens: 84_000,
  contextWindow: 200_000,
  observedAt: new Date(0).toISOString(),
} as const

/** Under `attention` the ended session crashed and a blocked stage session carries a blocked report; every other scenario ends cleanly with neither. */
export function fixtureSessionSnapshots(now: Date, scenario: FixtureScenario = 'populated'): readonly HostedSessionSnapshot[] {
  const attention = scenario === 'attention'
  const endedWith: SessionEnd = attention
    ? { reason: 'exit-nonzero', exitCode: 1, signal: null, message: 'Error: ENOENT, no such file or directory', diagnosis: 'cli-missing' }
    : { reason: 'completed', exitCode: 0, signal: null, message: null, diagnosis: null }
  const t = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * MINUTE).toISOString()
  const capabilities = { kind: 'ready', commands: [], agents: [], slashCommands: [] } as const
  const commandCapabilities = {
    ...capabilities,
    slashCommands: [
      { name: 'compact', description: 'Clear history but keep a summary', argumentHint: '' },
      { name: 'port:scope', description: 'Break an idea into tickets', argumentHint: '<idea>' },
      { name: 'review', description: 'Review a pull request', argumentHint: '' },
      { name: 'init', description: 'Create a CLAUDE.md for this repository', argumentHint: '' },
    ],
  } as const

  const stageImpl38: HostedSessionSnapshot = {
    sessionKey: STAGE_IMPL_38_KEY,
    claudeSessionId: 'fixture-session-impl-38',
    repoId: WIDGETS_ID,
    workspace: WORKTREE_WORKSPACE,
    phase: 'streaming',
    origin: { kind: 'fresh' },
    startedAt: t(2),
    queuedAfterInterrupt: null,
    end: null,
    titled: null,
    pendingPermissions: [],
    capabilities: commandCapabilities,
    title: '#38 retry failed webhook deliveries',
    rateLimit: null,
    controls: FIXTURE_CONTROLS,
    models: FIXTURE_MODELS,
    usage: { ...FIXTURE_USAGE, costUsd: 0.42, observedAt: t(0) },
    backgroundTasks: [],
    stage: { agent: 'impl', number: 38, kind: 'issue' },
    flow: null,
    lastResult: null,
    recordedHandback: null,
    operatorJoinedAt: t(1),
    queuedSends: [],
  }

  const snapshots: HostedSessionSnapshot[] = [
    {
      sessionKey: STREAMING_KEY,
      claudeSessionId: 'fixture-claude-1',
      repoId: WIDGETS_ID,
      workspace: WORKTREE_WORKSPACE,
      phase: 'streaming',
      origin: { kind: 'fresh' },
      startedAt: t(5),
      queuedAfterInterrupt: null,
      end: null,
      titled: null,
      pendingPermissions: [],
      capabilities: commandCapabilities,
      title: 'Add a loading state to the repositories table',
      rateLimit: attention ? { status: 'rejected', window: 'weekly', resetsAt: t(-3000), observedAt: t(0) } : { status: 'warning', window: 'five-hour', resetsAt: t(-90), observedAt: t(0) },
      controls: FIXTURE_CONTROLS,
      models: FIXTURE_MODELS,
      usage: { ...FIXTURE_USAGE, observedAt: t(0) },
      backgroundTasks: [
        { taskId: 'fixture-task-1', type: 'bash', description: 'pnpm --filter @port/desktop screenshots', toolUseId: null },
        { taskId: 'fixture-task-2', type: 'agent', description: 'Checking the release checklist', toolUseId: null },
      ],
      stage: null,
      flow: null,
      lastResult: null,
      recordedHandback: null,
      operatorJoinedAt: null,
      queuedSends: [
        { id: 'fixture-queued-1', text: 'Also add a skeleton for the empty state', attachmentNames: [], queuedAt: t(1) },
        { id: 'fixture-queued-2', text: 'Compare against the current table layout', attachmentNames: ['table-layout.png'], queuedAt: t(0) },
      ],
    },
    {
      sessionKey: ENDED_KEY,
      claudeSessionId: 'fixture-claude-3',
      repoId: WIDGETS_ID,
      workspace: NON_WORKTREE_WORKSPACE,
      phase: 'ended',
      origin: { kind: 'fresh' },
      startedAt: t(30),
      queuedAfterInterrupt: null,
      end: endedWith,
      titled: null,
      pendingPermissions: [],
      capabilities,
      title: 'Fix the release script',
      rateLimit: null,
      controls: FIXTURE_CONTROLS,
      models: FIXTURE_MODELS,
      usage: { costUsd: 1.18, inputTokens: 420_000, outputTokens: 28_000, cacheReadTokens: 35_000, cacheWriteTokens: 8_000, contextTokens: 190_000, contextWindow: 200_000, observedAt: t(29) },
      backgroundTasks: [],
      stage: null,
      flow: null,
      lastResult: null,
      recordedHandback: null,
      operatorJoinedAt: null,
      queuedSends: [],
    },
    {
      sessionKey: STARTING_KEY,
      claudeSessionId: null,
      repoId: WIDGETS_ID,
      workspace: NON_WORKTREE_WORKSPACE,
      phase: 'starting',
      origin: { kind: 'fresh' },
      startedAt: t(0),
      queuedAfterInterrupt: null,
      end: null,
      titled: null,
      pendingPermissions: [],
      capabilities: { kind: 'pending' },
      title: null,
      rateLimit: null,
      controls: FIXTURE_CONTROLS,
      models: { kind: 'pending' },
      usage: null,
      backgroundTasks: [],
      stage: null,
      flow: null,
      lastResult: null,
      recordedHandback: null,
      operatorJoinedAt: null,
      queuedSends: [],
    },
    {
      sessionKey: QUESTION_KEY,
      claudeSessionId: 'fixture-claude-4',
      repoId: WIDGETS_ID,
      workspace: NON_WORKTREE_WORKSPACE,
      phase: 'streaming',
      origin: { kind: 'fresh' },
      startedAt: t(2),
      queuedAfterInterrupt: null,
      end: null,
      titled: null,
      pendingPermissions: [
        {
          permissionId: 'fixture-permission-question',
          toolName: 'AskUserQuestion',
          input: {},
          title: null,
          displayName: null,
          description: null,
          decisionReason: null,
          blockedPath: null,
          protectedPath: null,
          agentReason: null,
          agentId: null,
          requestedAt: t(0),
          sessionGrant: null,
          interaction: {
            kind: 'question',
            questions: [
              {
                question: 'Which approach should we take for the loading state?',
                header: 'Approach',
                multiSelect: false,
                options: [
                  { label: 'Skeleton rows', description: 'Matches the existing table pattern' },
                  { label: 'Spinner overlay', description: 'Simpler, less layout shift' },
                ],
              },
            ],
          },
        },
      ],
      capabilities,
      title: 'Add a loading state to the repositories table',
      rateLimit: null,
      controls: FIXTURE_CONTROLS,
      models: FIXTURE_MODELS,
      usage: null,
      backgroundTasks: [],
      stage: null,
      flow: null,
      lastResult: null,
      recordedHandback: null,
      operatorJoinedAt: null,
      queuedSends: [],
    },
    {
      sessionKey: PLAN_KEY,
      claudeSessionId: 'fixture-claude-5',
      repoId: WIDGETS_ID,
      workspace: NON_WORKTREE_WORKSPACE,
      phase: 'streaming',
      origin: { kind: 'fresh' },
      startedAt: t(3),
      queuedAfterInterrupt: null,
      end: null,
      titled: null,
      pendingPermissions: [
        {
          permissionId: 'fixture-permission-plan',
          toolName: 'ExitPlanMode',
          input: {},
          title: null,
          displayName: null,
          description: null,
          decisionReason: null,
          blockedPath: null,
          protectedPath: null,
          agentReason: null,
          agentId: null,
          requestedAt: t(0),
          sessionGrant: null,
          interaction: {
            kind: 'plan',
            plan: '1. Add a `Skeleton` row while the repositories query is pending.\n2. Add a regression test covering the loading state.',
          },
        },
      ],
      capabilities,
      title: 'Add a loading state to the repositories table',
      rateLimit: null,
      controls: { permissionMode: 'plan', model: 'sonnet', effort: null },
      models: FIXTURE_MODELS,
      usage: null,
      backgroundTasks: [],
      stage: null,
      flow: null,
      lastResult: null,
      recordedHandback: null,
      operatorJoinedAt: null,
      queuedSends: [],
    },
    {
      sessionKey: DOCUMENTS_KEY,
      claudeSessionId: 'fixture-claude-documents',
      repoId: WIDGETS_ID,
      workspace: WORKTREE_WORKSPACE,
      phase: 'streaming',
      origin: { kind: 'fresh' },
      startedAt: t(3),
      queuedAfterInterrupt: null,
      end: null,
      titled: null,
      pendingPermissions: [
        {
          permissionId: 'fixture-permission-documents',
          toolName: 'mcp__port_flow__propose_documents',
          input: {},
          title: null,
          displayName: null,
          description: null,
          decisionReason: null,
          blockedPath: null,
          protectedPath: null,
          agentReason: null,
          agentId: null,
          requestedAt: t(0),
          sessionGrant: null,
          interaction: {
            kind: 'documents',
            documents: [
              {
                kind: 'engineering',
                path: 'docs/ENGINEERING.md',
                content: '# Engineering standards\n\n## Layering\n\n- Renderer code never imports from `main/`. {observed}\n- Pure rules live in `utils/` and are unit tested. {decided}\n- Every action declares its input with zod. {observed}\n- Copy lives in a `copy.ts` beside its screen. {proposed}\n',
              },
            ],
            report: '## Analysis\n\nSampled 24 files across `main/`, `renderer/` and `utils/`. No user-interface classification applies to a design document here, so none is proposed.\n\n- 2 observed, 1 decided, 1 proposed.\n\nReview will cite this document from the next cycle on.\n',
          },
        },
      ],
      capabilities,
      title: 'Analyze Widgets',
      rateLimit: null,
      controls: FIXTURE_CONTROLS,
      models: FIXTURE_MODELS,
      usage: null,
      backgroundTasks: [],
      stage: null,
      flow: null,
      lastResult: null,
      recordedHandback: null,
      operatorJoinedAt: null,
      queuedSends: [],
    },
    stageImpl38,
    ...(attention
      ? [
          {
            ...stageImpl38,
            sessionKey: STAGE_IMPL_51_KEY,
            claudeSessionId: 'fixture-session-impl-51',
            phase: 'ready',
            title: '#51 backfill order totals for Q3',
            usage: null,
            stage: { agent: 'impl', number: 51, kind: 'issue' },
            lastResult: { subtype: 'success', isError: false, text: 'Stopped: the Q3 ledger export has no currency column.', at: t(1) },
            recordedHandback: {
              kind: 'blocked',
              reason: "The Q3 ledger export has no currency column. Should totals use the account's default currency or skip mixed-currency orders?",
              command: null,
              runId: 'fixture-run-impl-51',
              at: 1,
            },
            operatorJoinedAt: null,
          } satisfies HostedSessionSnapshot,
          {
            ...stageImpl38,
            sessionKey: PROTECTED_PERMISSION_KEY,
            claudeSessionId: 'fixture-claude-protected',
            title: '#50 add a command agents may run',
            usage: null,
            stage: { agent: 'impl', number: 50, kind: 'issue' },
            operatorJoinedAt: null,
            pendingPermissions: [
              {
                permissionId: 'fixture-permission-protected',
                toolName: 'Edit',
                input: { file_path: `${WORKTREE_WORKSPACE.folder}/CLAUDE.md`, old_string: '- Run checks before every commit.', new_string: '- Run checks before every commit.\n- Agents may run `pnpm screenshots`.' },
                title: null,
                displayName: null,
                description: null,
                decisionReason: null,
                blockedPath: null,
                protectedPath: 'CLAUDE.md',
                agentReason: 'The plan adds the new check to the list of commands agents may run, and that list lives in CLAUDE.md.',
                agentId: null,
                requestedAt: t(0),
                sessionGrant: null,
                interaction: null,
              },
            ],
          } satisfies HostedSessionSnapshot,
        ]
      : []),
    {
      ...stageImpl38,
      sessionKey: STAGE_PLAN_44_KEY,
      claudeSessionId: 'fixture-session-plan-44',
      startedAt: t(0),
      title: '#44 show the build number in the footer',
      usage: null,
      backgroundTasks: [{ taskId: 'fixture-task-plan-44', type: 'bash', description: 'pnpm --filter @port/desktop dev', toolUseId: null }],
      stage: { agent: 'plan', number: 44, kind: 'issue' },
      operatorJoinedAt: null,
    },
    {
      sessionKey: RESUMED_KEY,
      claudeSessionId: 'fixture-claude-6',
      repoId: WIDGETS_ID,
      workspace: NON_WORKTREE_WORKSPACE,
      phase: 'ready',
      origin: { kind: 'resumed', from: 'fixture-history-1' },
      startedAt: t(1),
      queuedAfterInterrupt: null,
      end: null,
      titled: null,
      pendingPermissions: [],
      capabilities,
      title: 'Build the Worktrees tab',
      rateLimit: null,
      controls: FIXTURE_CONTROLS,
      models: FIXTURE_MODELS,
      usage: null,
      backgroundTasks: [],
      stage: null,
      flow: null,
      lastResult: null,
      recordedHandback: null,
      operatorJoinedAt: null,
      queuedSends: [],
    },
  ]
  const documents = snapshots.find((snapshot) => snapshot.sessionKey === DOCUMENTS_KEY)
  return documents === undefined ? snapshots : [...snapshots, ...analyzeCardSnapshots(documents), ...scopeCardSnapshots(documents), ...longQuestionSnapshot(documents), releaseNotesSnapshot(documents), worktreeSessionSnapshot(documents, now)]
}

export function fixtureSessionAttach(sessionKey: SessionKey, now: Date, scenario: FixtureScenario = 'populated'): SessionAttachResult {
  const snapshot = [...fixtureSessionSnapshots(now, scenario), ...fixturePermissionSnapshots(now)].find((candidate) => candidate.sessionKey === sessionKey)
  if (snapshot === undefined) return { ok: false, kind: 'unknown-session' }
  const entries = sessionKey === STREAMING_KEY || sessionKey === LONG_QUESTION_KEY ? fixtureAttachEntries(now) : sessionKey === STAGE_IMPL_38_KEY ? fixtureStageEntries(now) : sessionKey === RELEASE_NOTES_KEY ? releaseNotesEntries(now) : []
  const history: SessionHistory = sessionKey === RESUMED_KEY ? { kind: 'loaded', entries: fixtureHistoryEntries(now), omittedBefore: 0, sourceSessionId: 'fixture-history-1' } : { kind: 'none' }
  return { ok: true, snapshot, replay: [], droppedBefore: 0, entries, firstIndex: 0, partial: null, pendingSends: [], revision: entries.length, history }
}
