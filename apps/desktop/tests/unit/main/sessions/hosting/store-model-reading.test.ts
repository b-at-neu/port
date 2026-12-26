import { describe, expect, it, vi } from 'vitest'
import type { McpSdkServerConfigWithInstance, SdkModule } from '@/main/platform/sdk'
import { createHostedStore } from '@/main/sessions/hosting/store'
import type { StartSessionParams } from '@/types/hosting'
import type { ModelReading } from '@/utils/runtime/models'
import { hostingCtx, storeOptions, REPO_ID } from '../../../../fixtures/hosting/store'
import { createFakePlatform, fakeSdk } from '../../../../support/fake-platform'

const INIT = { type: 'system', subtype: 'init', session_id: 'sdk-1', permissionMode: 'default', model: 'claude-sonnet-4-6', claude_code_version: '2.1.3' }

/** Streams `init` twice, as a later turn repeats it, then stays open. */
function initQuery() {
  const messages: unknown[] = [INIT, INIT]
  return {
    interrupt: vi.fn(() => Promise.resolve({ still_queued: [] })),
    setPermissionMode: vi.fn(() => Promise.resolve()),
    close: vi.fn(),
    [Symbol.asyncIterator]: () => ({
      next: (): Promise<IteratorResult<unknown>> => (messages.length === 0 ? new Promise(() => undefined) : Promise.resolve({ done: false, value: messages.shift() })),
    }),
  }
}

const STAGE = {
  tag: { agent: 'impl', number: 1, kind: 'issue' },
  agent: { name: 'impl-agent', definition: { description: 'implements', prompt: 'body' }, selfContained: false },
  instructionsRoot: '/bundle',
  artifactsScript: '/bundle/artifacts.mjs',
  runId: 'run-1',
  model: 'sonnet',
  sessionRequiredPaths: [],
}

describe('hosted store model reading', () => {
  it("reports one reading at a stage session's first init, with the session's own start time", async () => {
    const sdk = fakeSdk({
      query: (() => initQuery()) as unknown as SdkModule['query'],
      renameSession: () => Promise.resolve(),
      tool: ((name: string) => ({ name })) as unknown as SdkModule['tool'],
      createSdkMcpServer: ((options: { name: string }) => ({ type: 'sdk', name: options.name, instance: null })) as unknown as (options: { name: string }) => McpSdkServerConfigWithInstance,
    })
    const readings: ModelReading[] = []
    const ctx = { ...hostingCtx({ sdk }), run: createFakePlatform().run }
    const store = createHostedStore(ctx, storeOptions({ onModelReading: (reading) => void readings.push(reading) }))

    const started = await store.start({
      repoId: REPO_ID,
      mode: { kind: 'fresh' },
      workspace: { folder: '/work', root: '/work', worktree: null, base: null },
      stage: STAGE as unknown as StartSessionParams['stage'],
    })
    expect(started.ok).toBe(true)
    await vi.waitFor(() => expect(readings).toHaveLength(1))
    await new Promise((resolve) => setTimeout(resolve, 0))

    const [session] = store.list()
    expect(readings).toEqual([{ requested: 'sonnet', reported: 'claude-sonnet-4-6', cliVersion: '2.1.3', startedAt: session?.startedAt }])
  })
})
