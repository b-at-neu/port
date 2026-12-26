import { describe, expect, it, vi } from 'vitest'
import { createStageLauncher } from '@/main/dispatch/stage/launcher'
import { handbackNudgePromptOf } from '@/main/pipeline/handback'
import type { StageLaunchContext } from '@/main/dispatch/context'
import type { HostedSessionSnapshot, SessionKey } from '@/types/hosting'
import type { InterruptedStage } from '@/types/stage'
import type { StageOutcome } from '@/types/stage-session'
import type { Run } from '@/utils/pipeline/ticket'
import type { RepoId } from '@/utils/repos'
import { runOf } from '../../../../support/tickets'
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

const ROOT = { path: '/repo', sessionRequiredPaths: [], ticketPrefix: '#', models: { plan: 'opus', impl: 'sonnet', review: 'sonnet', revise: 'sonnet' } }

const AGENT_FILE = '---\nname: impl-agent\ndescription: implements\n---\nbody'

async function resumedLauncher(status: { stdout: string } = { stdout: '' }) {
  const interrupt = vi.fn(() => Promise.resolve())
  const close = vi.fn(() => Promise.resolve({ ok: true as const }))
  const recordOutcome = vi.fn()
  const dismiss = vi.fn(() => Promise.resolve({ ok: true as const }))
  const record = vi.fn(() => Promise.resolve())
  const send = vi.fn<(key: SessionKey, text: string) => { ok: true } | { ok: false; kind: string }>(() => ({ ok: true }))
  const start = vi.fn<(request: StartRequest) => Promise<{ ok: true; snapshot: HostedSessionSnapshot }>>(() => Promise.resolve({ ok: true, snapshot: sessionSnapshot({ sessionKey: KEY }) }))
  const track = vi.fn()
  const ctx = {
    telemetry: { track },
    // --is-inside-work-tree must return 'true' so resume's git-checkout guard passes; every other call returns status.stdout.
    git: (args: readonly string[]) => Promise.resolve({ ok: true as const, stdout: args.includes('--is-inside-work-tree') ? 'true' : status.stdout, stderr: '' }),
    fs: { readText: (file: string) => Promise.resolve(file.endsWith('impl-agent.md') ? { ok: true as const, value: AGENT_FILE } : { ok: false as const, kind: 'not-found' as const, message: 'missing' }) },
    paths: { userData: '/user' },
    clock: { now: () => new Date('2026-01-01T00:02:00Z') },
    stores: { runs: { resumed: () => Promise.resolve(), session: () => Promise.resolve(), interrupt, denied: vi.fn(() => Promise.resolve()) }, denialLedger: { record } },
    live: {
      hostedStore: {
        start,
        send,
        close,
        list: () => [],
        dismiss,
      },
      dispatcher: { recordOutcome, recordResumedTurn: vi.fn() },
    },
  } as unknown as StageLaunchContext
  const launcher = createStageLauncher(ctx, '/bundle', '/bundle/artifacts.mjs')
  const started = await launcher.resume({ entry: ENTRY, root: ROOT, prompt: 'continue' })
  expect(started.ok).toBe(true)
  return { launcher, interrupt, close, recordOutcome, dismiss, record, start, send, track }
}

function closedAfter(lastResult: HostedSessionSnapshot['lastResult']): HostedSessionSnapshot {
  return sessionSnapshot({ sessionKey: KEY, phase: 'ended', end: { reason: 'closed', exitCode: null, signal: null, message: null, diagnosis: null }, lastResult })
}

const RESULT = { subtype: 'success', isError: false, text: 'done', at: '2026-01-01T00:03:00Z' }
const STOPPED_RESULT = { subtype: 'error_during_execution', isError: true, text: 'interrupted', at: '2026-01-01T00:03:00Z', stoppedByOperator: true as const }

function readyAfter(at: string): HostedSessionSnapshot {
  return sessionSnapshot({ sessionKey: KEY, phase: 'ready', lastResult: { ...RESULT, at } })
}

function stoppedAt(at: string): HostedSessionSnapshot {
  return sessionSnapshot({ sessionKey: KEY, phase: 'ready', lastResult: { ...STOPPED_RESULT, at } })
}

describe('stage launcher — an operator close', () => {
  it.each([
    { name: 'blocked', recordedHandback: { kind: 'blocked', reason: 'denied command xyz', command: null, runId: 'run-1', at: 1 } as const },
    { name: 'bare completion', recordedHandback: null },
  ])('classifies a session closed after a $name result as interrupted', async ({ recordedHandback }) => {
    const { launcher, interrupt, recordOutcome } = await resumedLauncher()

    launcher.observe({ ...closedAfter(RESULT), recordedHandback })

    await vi.waitFor(() => expect(recordOutcome).toHaveBeenCalledTimes(1))
    const outcome = recordOutcome.mock.calls[0]?.[2] as StageOutcome
    expect(outcome).toMatchObject({ kind: 'interrupted', detail: 'closed', worktree: 'kept' })
    expect(interrupt).toHaveBeenCalledWith(REPO, 'run-1', expect.objectContaining({ reason: 'stopped', detail: 'closed' }))
  })
})

describe('stage launcher — an operator stop', () => {
  it('a stopped result keeps the session open with no recorded outcome', async () => {
    const { launcher, interrupt, recordOutcome } = await resumedLauncher()

    launcher.observe(stoppedAt('2026-01-01T00:03:00Z'))
    await Promise.resolve()

    expect(interrupt).not.toHaveBeenCalled()
    expect(recordOutcome).not.toHaveBeenCalled()
  })

  it('a close after a stop ends the run as interrupted/stopped', async () => {
    const { launcher, interrupt, recordOutcome } = await resumedLauncher()

    launcher.observe(stoppedAt('2026-01-01T00:03:00Z'))
    await Promise.resolve()

    launcher.observe({ ...closedAfter(STOPPED_RESULT), phase: 'ended' })

    await vi.waitFor(() => expect(recordOutcome).toHaveBeenCalledTimes(1))
    const outcome = recordOutcome.mock.calls[0]?.[2] as StageOutcome
    expect(outcome).toMatchObject({ kind: 'interrupted', detail: 'closed', worktree: 'kept' })
    expect(interrupt).toHaveBeenCalledWith(REPO, 'run-1', expect.objectContaining({ reason: 'stopped', detail: 'closed' }))
  })
})

describe('stage launcher — a missing hand-back', () => {
  it('nudges a ready bare result once and records no outcome', async () => {
    const { launcher, send, interrupt, recordOutcome } = await resumedLauncher()

    launcher.observe(readyAfter('2026-01-01T00:03:00Z'))
    await Promise.resolve()

    expect(send).toHaveBeenCalledTimes(2)
    expect(send).toHaveBeenLastCalledWith(KEY, handbackNudgePromptOf('impl'))
    expect(interrupt).not.toHaveBeenCalled()
    expect(recordOutcome).not.toHaveBeenCalled()
  })

  it('interrupts with no-handback after a second bare result, keeping the worktree and closing the session', async () => {
    const { launcher, send, interrupt, close, recordOutcome } = await resumedLauncher()

    launcher.observe(readyAfter('2026-01-01T00:03:00Z'))
    launcher.observe(readyAfter('2026-01-01T00:04:00Z'))

    await vi.waitFor(() => expect(recordOutcome).toHaveBeenCalledTimes(1))
    expect(send).toHaveBeenCalledTimes(2)
    expect(interrupt).toHaveBeenCalledWith(REPO, 'run-1', expect.objectContaining({ reason: 'no-handback' }))
    expect(recordOutcome.mock.calls[0]?.[2]).toMatchObject({ kind: 'interrupted', worktree: 'kept', handback: null })
    expect(close).toHaveBeenCalledWith(KEY)
  })

  it('interrupts at once when the nudge cannot be sent', async () => {
    const { launcher, send, interrupt } = await resumedLauncher()
    send.mockReturnValue({ ok: false, kind: 'unknown-session' })

    launcher.observe(readyAfter('2026-01-01T00:03:00Z'))

    await vi.waitFor(() => expect(interrupt).toHaveBeenCalledWith(REPO, 'run-1', expect.objectContaining({ reason: 'no-handback' })))
  })
})

describe('stage launcher — a hand-back with a dirty worktree', () => {
  const handedBack = (at: string): HostedSessionSnapshot => ({ ...readyAfter(at), recordedHandback: { kind: 'handback', token: 'pr-opened', arg: '#8', runId: 'run-1', at: 1 } })

  it('prompts with the dirty paths and records no outcome', async () => {
    const { launcher, send, recordOutcome } = await resumedLauncher({ stdout: ' M src/a.ts\n M pnpm-lock.yaml\n' })

    launcher.observe(handedBack('2026-01-01T00:03:00Z'))

    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2))
    expect(send.mock.calls[1]?.[1]).toContain('src/a.ts')
    expect(send.mock.calls[1]?.[1]).not.toContain('pnpm-lock.yaml')
    expect(recordOutcome).not.toHaveBeenCalled()
  })

  it('settles a second hand-back once the tree is clean', async () => {
    const status = { stdout: '?? scratch.txt\n' }
    const { launcher, send, recordOutcome } = await resumedLauncher(status)

    launcher.observe(handedBack('2026-01-01T00:03:00Z'))
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2))
    status.stdout = ''
    launcher.observe(handedBack('2026-01-01T00:04:00Z'))

    await vi.waitFor(() => expect(recordOutcome).toHaveBeenCalledTimes(1))
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('settles when the tree is still dirty after the prompt cap', async () => {
    const { launcher, send, recordOutcome } = await resumedLauncher({ stdout: '?? scratch.txt\n' })

    launcher.observe(handedBack('2026-01-01T00:03:00Z'))
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2))
    launcher.observe(handedBack('2026-01-01T00:04:00Z'))
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(3))
    launcher.observe(handedBack('2026-01-01T00:05:00Z'))

    await vi.waitFor(() => expect(recordOutcome).toHaveBeenCalledTimes(1))
    expect(send).toHaveBeenCalledTimes(3)
  })

  it('settles a lockfile-only tree without a prompt', async () => {
    const { launcher, send, recordOutcome } = await resumedLauncher({ stdout: ' M pnpm-lock.yaml\n' })

    launcher.observe(handedBack('2026-01-01T00:03:00Z'))

    await vi.waitFor(() => expect(recordOutcome).toHaveBeenCalledTimes(1))
    expect(send).toHaveBeenCalledTimes(1)
  })
})

describe('stage launcher — denials', () => {
  it('records a denied tool call into the ledger with its repository, rule, agent and number', async () => {
    const { record, start, track } = await resumedLauncher()

    start.mock.calls[0]?.[0].stage.onDeny('Bash', { command: 'curl example.com' })

    expect(track).toHaveBeenCalledTimes(1)
    expect(track).toHaveBeenCalledWith('command_denied', { binary: 'curl', rule: 'not_allowlisted', tool: 'Bash', stage: 'impl' })
    expect(JSON.stringify(track.mock.calls)).not.toContain('example.com')
    expect(record).toHaveBeenCalledWith(REPO, expect.objectContaining({ rule: 'Bash(curl example.com *)', toolName: 'Bash', agent: 'impl', number: 7, at: '2026-01-01T00:02:00.000Z' }))
  })
})

describe('stage launcher — a session whose run already finished', () => {
  const stale = (): HostedSessionSnapshot => sessionSnapshot({ sessionKey: KEY, repoId: REPO, phase: 'ready', stage: { agent: 'impl', number: 7, kind: 'issue' }, pendingPermissions: [{} as never] })

  function launcherWith(run: Partial<Run>) {
    const close = vi.fn(() => Promise.resolve({ ok: true as const }))
    const ctx = {
      stores: { runs: { runsOf: () => [runOf({ sessionKey: KEY, ...run })] } },
      live: { hostedStore: { close, list: () => [] } },
    } as unknown as StageLaunchContext
    return { launcher: createStageLauncher(ctx, '/bundle', '/bundle/artifacts.mjs'), close }
  }

  it('is closed when its run is completed', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { launcher, close } = launcherWith({ outcome: 'completed', endedAt: '2026-01-01T00:00:00Z' })

    launcher.observe(stale())

    await vi.waitFor(() => expect(close).toHaveBeenCalledWith(KEY))
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('1 pending permission(s)'))
    warn.mockRestore()
  })

  it('is left alone while its run is open', async () => {
    const { launcher, close } = launcherWith({})

    launcher.observe(stale())
    await Promise.resolve()

    expect(close).not.toHaveBeenCalled()
  })
})

describe('stage launcher — resume into emptied worktree', () => {
  it('returns failed with the git-checkout message when the worktree path is not a git checkout', async () => {
    const start = vi.fn()
    const ctx = {
      git: () => Promise.resolve({ ok: true as const, stdout: 'false', stderr: '' }),
      fs: { readText: () => Promise.resolve({ ok: false as const, kind: 'not-found' as const, message: 'missing' }) },
      paths: { userData: '/user' },
      clock: { now: () => new Date('2026-01-01T00:02:00Z') },
      stores: { runs: { resumed: () => Promise.resolve(), session: () => Promise.resolve(), interrupt: vi.fn(() => Promise.resolve()), denied: vi.fn(() => Promise.resolve()) }, denialLedger: { record: vi.fn(() => Promise.resolve()) } },
      telemetry: { track: vi.fn() },
      live: {
        hostedStore: { start, send: vi.fn(() => ({ ok: true })), close: vi.fn(() => Promise.resolve({ ok: true as const })), list: () => [], dismiss: vi.fn(() => Promise.resolve({ ok: true as const })) },
        dispatcher: { recordOutcome: vi.fn(), recordResumedTurn: vi.fn() },
      },
    } as unknown as StageLaunchContext
    const launcher = createStageLauncher(ctx, '/bundle', '/bundle/artifacts.mjs')

    const result = await launcher.resume({ entry: ENTRY, root: ROOT, prompt: 'continue' })

    expect(result).toEqual({ ok: false, kind: 'failed', message: 'the worktree is no longer a git checkout', cause: 'resume' })
    expect(start).not.toHaveBeenCalled()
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
