// A resumed stage session through the real hosted store and the real launcher, over a fake SDK that captures the port server's tools.
import { vi } from 'vitest'
import { createStageLauncher } from '@/main/dispatch/stage/launcher'
import type { McpSdkServerConfigWithInstance, SdkModule } from '@/main/platform/sdk'
import { createHostedStore } from '@/main/sessions/hosting/store'
import type { HostedSessionSnapshot, SessionKey } from '@/types/hosting'
import type { Run } from '@/utils/pipeline/ticket'
import { fakeSdk, fakeGit, fakeWhich } from './fake-platform'
import { createTestContext } from './context'
import { storeOptions } from '../fixtures/hosting/store'
import { runOf, REPO, ticketOf } from './tickets'

const BUNDLE = '/bundle'
const WORKTREE = '/wt/run-1'
const AGENT_FILE = '---\nname: impl-agent\ndescription: implements\n---\nbody'

type ToolResult = { readonly content: readonly { readonly type: 'text'; readonly text: string }[]; readonly isError?: boolean }
type Handler = (args: unknown, extra: unknown) => Promise<ToolResult>

/** A query that streams nothing and ends once its input does, as a closed session does. */
function endingQuery(prompt: AsyncIterable<unknown>) {
  let finish: (result: IteratorResult<unknown>) => void = () => undefined
  const done = new Promise<IteratorResult<unknown>>((resolve) => {
    finish = resolve
  })
  void (async () => {
    for await (const message of prompt) void message
    finish({ done: true, value: undefined })
  })()
  return {
    interrupt: vi.fn(() => Promise.resolve({ still_queued: [] })),
    setPermissionMode: vi.fn(() => Promise.resolve()),
    close: () => finish({ done: true, value: undefined }),
    [Symbol.asyncIterator]: () => ({ next: () => done }),
  }
}

/** A query that answers every message it is sent with a bare successful turn, never calling a hand-back tool. */
function bareTurnQuery(prompt: AsyncIterable<unknown>, received: unknown[], tick: () => void) {
  const results: unknown[] = []
  let wake: () => void = () => undefined
  let closed = false
  void (async () => {
    for await (const message of prompt) {
      if (received.length === 0) results.push({ type: 'system', subtype: 'init', session_id: 'sdk-1', permissionMode: 'default' })
      received.push(message)
      tick()
      results.push({ type: 'result', subtype: 'success', is_error: false, result: 'done', session_id: 'sdk-1' })
      wake()
    }
    closed = true
    wake()
  })()
  return {
    interrupt: vi.fn(() => Promise.resolve({ still_queued: [] })),
    setPermissionMode: vi.fn(() => Promise.resolve()),
    close: () => {
      closed = true
      wake()
    },
    [Symbol.asyncIterator]: () => ({
      next: async (): Promise<IteratorResult<unknown>> => {
        while (results.length === 0 && !closed) await new Promise<void>((resolve) => (wake = resolve))
        if (closed) return { done: true, value: undefined }
        return { done: false, value: results.shift() }
      },
    }),
  }
}

/** A query that emits init then blocks; when interrupted, emits an error result (operator stop); subsequent turns emit a bare success. */
function stoppingQuery(prompt: AsyncIterable<unknown>, received: unknown[], tick: () => void) {
  const results: unknown[] = []
  let wake: () => void = () => undefined
  let closed = false
  let interrupted = false
  let interruptWake: () => void = () => undefined

  void (async () => {
    let firstMessage = true
    for await (const message of prompt) {
      if (firstMessage) {
        firstMessage = false
        results.push({ type: 'system', subtype: 'init', session_id: 'sdk-1', permissionMode: 'default' })
        received.push(message)
        tick()
        wake()
        while (!interrupted) await new Promise<void>((resolve) => { interruptWake = resolve })
        results.push({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'interrupted', session_id: 'sdk-1' })
      } else {
        received.push(message)
        tick()
        results.push({ type: 'result', subtype: 'success', is_error: false, result: 'done', session_id: 'sdk-1' })
      }
      wake()
    }
    closed = true
    wake()
  })()

  return {
    interrupt: vi.fn(() => {
      interrupted = true
      interruptWake()
      return Promise.resolve({ still_queued: [] })
    }),
    setPermissionMode: vi.fn(() => Promise.resolve()),
    close: () => { closed = true; wake() },
    [Symbol.asyncIterator]: () => ({
      next: async (): Promise<IteratorResult<unknown>> => {
        while (results.length === 0 && !closed) await new Promise<void>((resolve) => { wake = resolve })
        if (results.length > 0) return { done: false, value: results.shift() }
        return { done: true, value: undefined }
      },
    }),
  }
}

interface ImplSessionOptions {
  /** Every turn the session runs ends bare, and the messages it was sent are collected in `sent`. */
  readonly bareTurns?: boolean
  /** First turn blocks until the session is interrupted, then emits an error result; subsequent turns end bare. */
  readonly stopping?: boolean
}

/** One interrupted impl run, resumed. `askHuman` calls the `ask_human` handler the session's port server registered. */
export async function resumedImplSession(options: ImplSessionOptions = {}) {
  const handlers = new Map<string, Handler>()
  const sent: unknown[] = []
  // Each result must carry its own timestamp, as real turns do, or the launcher reads the second as the first again.
  let tick: () => void = () => undefined
  const sdk: Partial<SdkModule> = {
    renameSession: () => Promise.resolve(),
    query: ((params: { prompt: AsyncIterable<unknown> }) => (options.bareTurns === true ? bareTurnQuery(params.prompt, sent, () => tick()) : options.stopping === true ? stoppingQuery(params.prompt, sent, () => tick()) : endingQuery(params.prompt))) as unknown as SdkModule['query'],
    tool: ((name: string, _description: string, _shape: unknown, handler: Handler) => {
      handlers.set(name, handler)
      return { name }
    }) as unknown as SdkModule['tool'],
    createSdkMcpServer: ((options: { name: string }) => ({ type: 'sdk', name: options.name, instance: null })) as unknown as (options: { name: string }) => McpSdkServerConfigWithInstance,
  }
  const interrupted = runOf({
    id: 'run-1',
    sessionKey: null,
    claudeSessionId: 'sdk-1',
    worktree: { path: WORKTREE, branch: null, baseSha: 'abc' },
    endedAt: '2026-11-23T12:01:00.000Z',
    outcome: 'interrupted',
    interruption: { reason: 'crash', detail: null, at: '2026-11-23T12:01:00.000Z', resetsAt: null },
  })
  const live: Record<string, unknown> = { dispatcher: { recordOutcome: vi.fn(), recordResumedTurn: vi.fn() } }
  const ctx = createTestContext({
    platform: {
      sdk: fakeSdk(sdk),
      which: fakeWhich(() => Promise.resolve({ ok: true, path: '/usr/local/bin/claude' })),
      // isWorktreeCheckout (called during resume) needs git rev-parse --is-inside-work-tree to return 'true'.
      git: fakeGit((args, cwd) => {
        if (args.includes('--is-inside-work-tree')) return Promise.resolve({ ok: true as const, stdout: 'true', stderr: '' })
        throw new Error(`unscripted git call: ${[...args, `(cwd ${cwd})`].join(' ')}`)
      }),
    },
    tickets: { repoId: REPO, tickets: [ticketOf({ ticket: 52, stage: 'implement', status: { kind: 'running', runId: 'run-1' }, runs: [interrupted] })] },
    live,
  })
  await ctx.ready
  tick = () => ctx.clock.advance(1000)
  await ctx.fs.writeText(`${BUNDLE}/agents/impl-agent.md`, AGENT_FILE)
  await ctx.fs.ensureDir(WORKTREE)

  const launcher = createStageLauncher(ctx, BUNDLE, `${BUNDLE}/artifacts.mjs`)
  const hostedStore = createHostedStore(ctx, storeOptions({ onStatus: (snapshot: HostedSessionSnapshot) => launcher.observe(snapshot) }))
  live['hostedStore'] = hostedStore

  const entry = ctx.stores.runs.list(REPO)[0]
  if (entry === undefined) throw new Error('the seeded run was not read as interrupted')
  const started = await launcher.resume({ entry, root: { path: '/repo', sessionRequiredPaths: [], ticketPrefix: '#', models: { plan: 'opus', impl: 'sonnet', review: 'sonnet', revise: 'sonnet' } }, prompt: 'continue' })
  if (!started.ok) throw new Error(`the resume failed: ${started.kind}`)
  const sessionKey: SessionKey = started.sessionKey

  return {
    ctx,
    hostedStore,
    sessionKey,
    sent,
    run: (): Run => {
      const found = ctx.stores.runs.runsOf(REPO, 'issue', 52)[0]
      if (found === undefined) throw new Error('the run is gone')
      return found
    },
    askHuman: (args: unknown, extra: unknown = null): Promise<ToolResult> => {
      const handler = handlers.get('ask_human')
      if (handler === undefined) throw new Error('the port server registered no ask_human tool')
      return handler(args, extra)
    },
  }
}
