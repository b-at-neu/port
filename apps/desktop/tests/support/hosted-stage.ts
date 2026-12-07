// A resumed stage session through the real hosted store and the real launcher, over a fake SDK that captures the port server's tools.
import { vi } from 'vitest'
import { createStageLauncher } from '@/main/dispatch/stage/launcher'
import type { McpSdkServerConfigWithInstance, SdkModule } from '@/main/platform/sdk'
import { createHostedStore } from '@/main/sessions/hosting/store'
import type { HostedSessionSnapshot, SessionKey } from '@/types/hosting'
import type { Run } from '@/utils/pipeline/ticket'
import { fakeSdk, fakeWhich } from './fake-platform'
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

/** One interrupted impl run, resumed. `askHuman` calls the `ask_human` handler the session's port server registered. */
export async function resumedImplSession() {
  const handlers = new Map<string, Handler>()
  const sdk: Partial<SdkModule> = {
    query: ((params: { prompt: AsyncIterable<unknown> }) => endingQuery(params.prompt)) as unknown as SdkModule['query'],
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
    platform: { sdk: fakeSdk(sdk), which: fakeWhich(() => Promise.resolve({ ok: true, path: '/usr/local/bin/claude' })) },
    tickets: { repoId: REPO, tickets: [ticketOf({ ticket: 52, stage: 'implement', status: { kind: 'running', runId: 'run-1' }, runs: [interrupted] })] },
    live,
  })
  await ctx.ready
  await ctx.fs.writeText(`${BUNDLE}/agents/impl-agent.md`, AGENT_FILE)
  await ctx.fs.ensureDir(WORKTREE)

  const launcher = createStageLauncher(ctx, BUNDLE, `${BUNDLE}/artifacts.mjs`)
  const hostedStore = createHostedStore(ctx, storeOptions({ onStatus: (snapshot: HostedSessionSnapshot) => launcher.observe(snapshot) }))
  live['hostedStore'] = hostedStore

  const entry = ctx.stores.runs.list(REPO)[0]
  if (entry === undefined) throw new Error('the seeded run was not read as interrupted')
  const started = await launcher.resume({ entry, root: { path: '/repo', sessionRequiredPaths: [], ticketPrefix: '#' }, prompt: 'continue' })
  if (!started.ok) throw new Error(`the resume failed: ${started.kind}`)
  const sessionKey: SessionKey = started.sessionKey

  return {
    ctx,
    hostedStore,
    sessionKey,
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
