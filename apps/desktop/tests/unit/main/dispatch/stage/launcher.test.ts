import { describe, expect, it, vi } from 'vitest'
import { createStageLauncher } from '@/main/dispatch/stage/launcher'
import type { StageLaunchContext } from '@/main/dispatch/context'
import type { HostedSessionSnapshot, SessionKey } from '@/types/hosting'
import type { InterruptedStage } from '@/types/stage'
import type { StageOutcome } from '@/types/stage-session'
import type { RepoId } from '@/utils/repos'
import { sessionSnapshot } from '../../../../support/session-snapshot'

const REPO = 'repo-a' as RepoId
const KEY = 'hosted-1' as SessionKey

const ENTRY: InterruptedStage = {
  id: 'run-1',
  repoId: REPO,
  agent: 'impl',
  number: 7,
  kind: 'issue',
  stage: 'implement',
  model: 'sonnet',
  claudeSessionId: 'sdk-1',
  worktree: { path: '/wt/1', branch: null, baseSha: 'abc' },
  startedAt: '2026-01-01T00:00:00Z',
  interruptedAt: '2026-01-01T00:01:00Z',
  reason: 'error',
  detail: null,
  resetsAt: null,
  costUsd: null,
  networkRetries: 0,
}

interface StartRequest {
  readonly stage: { readonly onDeny: (toolName: string, input: Readonly<Record<string, unknown>>) => void }
}

const AGENT_FILE ='---\nname: impl-agent\ndescription: implements\n---\nbody'

async function resumedLauncher() {
  const interrupt = vi.fn(() => Promise.resolve())
  const close = vi.fn(() => Promise.resolve({ ok: true as const }))
  const recordOutcome = vi.fn()
  const dismiss = vi.fn(() => Promise.resolve({ ok: true as const }))
  const record = vi.fn(() => Promise.resolve())
  const start = vi.fn<(request: StartRequest) => Promise<{ ok: true; snapshot: HostedSessionSnapshot }>>(() => Promise.resolve({ ok: true, snapshot: sessionSnapshot({ sessionKey: KEY }) }))
  const ctx = {
    fs: { readText: (file: string) => Promise.resolve(file.endsWith('impl-agent.md') ? { ok: true as const, value: AGENT_FILE } : { ok: false as const, kind: 'not-found' as const, message: 'missing' }) },
    paths: { userData: '/user' },
    clock: { now: () => new Date('2026-01-01T00:02:00Z') },
    stores: { runs: { resumed: () => Promise.resolve(), session: () => Promise.resolve(), interrupt, denied: vi.fn(() => Promise.resolve()) }, denialLedger: { record } },
    live: {
      hostedStore: {
        start,
        send: () => ({ ok: true as const }),
        close,
        list: () => [],
        dismiss,
      },
      dispatcher: { recordOutcome, recordResumedTurn: vi.fn() },
    },
  } as unknown as StageLaunchContext
  const launcher = createStageLauncher(ctx, '/bundle', '/bundle/artifacts.mjs')
  const started = await launcher.resume({ entry: ENTRY, root: { path: '/repo', sessionRequiredPaths: [], ticketPrefix: '#' }, prompt: 'continue' })
  expect(started.ok).toBe(true)
  return { launcher, interrupt, close, recordOutcome, dismiss, record, start }
}

function closedAfter(lastResult: HostedSessionSnapshot['lastResult']): HostedSessionSnapshot {
  return sessionSnapshot({ sessionKey: KEY, phase: 'ended', end: { reason: 'closed', exitCode: null, signal: null, message: null, diagnosis: null }, lastResult })
}

describe('stage launcher — an operator close', () => {
  it.each([
    { name: 'questions', text: 'QUESTIONS FOR HUMAN:\n- which branch?' },
    { name: 'blocked', text: 'BLOCKED: denied command xyz' },
  ])('classifies a session closed after a $name result as interrupted', async ({ text }) => {
    const { launcher, interrupt, recordOutcome } = await resumedLauncher()

    launcher.observe(closedAfter({ subtype: 'success', isError: false, text, at: '2026-01-01T00:03:00Z' }))

    await vi.waitFor(() => expect(recordOutcome).toHaveBeenCalledTimes(1))
    const outcome = recordOutcome.mock.calls[0]?.[2] as StageOutcome
    expect(outcome).toMatchObject({ kind: 'interrupted', detail: 'closed', worktree: 'kept' })
    expect(interrupt).toHaveBeenCalledWith(REPO, 'run-1', expect.objectContaining({ reason: 'error', detail: 'closed' }))
  })
})

describe('stage launcher — denials', () => {
  it('records a denied tool call into the ledger with its repository, rule, agent and number', async () => {
    const { record, start } = await resumedLauncher()

    start.mock.calls[0]?.[0].stage.onDeny('Bash', { command: 'curl example.com' })

    expect(record).toHaveBeenCalledWith(REPO, expect.objectContaining({ rule: 'Bash(curl example.com *)', toolName: 'Bash', agent: 'impl', number: 7, at: '2026-01-01T00:02:00.000Z' }))
  })
})

describe('stage launcher — supersede', () => {
  it('records the run as superseded and closes its session, then settles without an outcome or a second interruption', async () => {
    const { launcher, interrupt, close, recordOutcome, dismiss } = await resumedLauncher()

    await launcher.supersede(REPO, 'run-1')
    expect(interrupt).toHaveBeenCalledWith(REPO, 'run-1', expect.objectContaining({ reason: 'superseded-by-merge' }))
    expect(close).toHaveBeenCalledWith(KEY)

    launcher.observe(closedAfter(null))
    await vi.waitFor(() => expect(dismiss).toHaveBeenCalledTimes(1))
    expect(recordOutcome).not.toHaveBeenCalled()
    expect(interrupt).toHaveBeenCalledTimes(1)
  })
})
