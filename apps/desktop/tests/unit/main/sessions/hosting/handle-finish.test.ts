import { describe, expect, it } from 'vitest'
import { createHostedHandle } from '@/main/sessions/hosting/handle'
import type { HostedQueryFn, SDKUserMessage } from '@/main/platform/sdk'
import { baseParams, fakeQuery, flush } from '@/../tests/fixtures/hosting/handle'

type FlowParam = NonNullable<Parameters<typeof baseParams>[0]>['flow']

const INIT = { type: 'system', subtype: 'init', session_id: 'sdk-1', permissionMode: 'default' }
const RESULT = { type: 'result', subtype: 'success', is_error: false, result: 'done' }

/** A handle whose flow reports `finished` through a mutable flag, and whose CLI input is recorded. */
function setup(finished: boolean) {
  const fake = fakeQuery()
  const state = { finished, inputDone: false, pushed: [] as unknown[] }
  const queryFn = ((args: { prompt: AsyncIterable<SDKUserMessage> }) => {
    void (async () => {
      for await (const message of args.prompt) state.pushed.push(message.message.content)
      state.inputDone = true
    })()
    return fake.query
  }) as unknown as HostedQueryFn
  const flow = { tag: 'scope', agent: 'scope', definition: {}, writePaths: [], tools: [], mcpServer: null, finished: () => state.finished } as unknown as FlowParam
  const handle = createHostedHandle(baseParams({ flow }), queryFn)
  return { fake, state, handle }
}

async function startTurn(context: ReturnType<typeof setup>): Promise<void> {
  context.fake.push(INIT)
  await flush()
  context.handle.send('first')
  await flush()
}

describe('handle flow finish', () => {
  it('closes the input at a turn end once the flow is finished, then ends as completed', async () => {
    const context = setup(true)
    await startTurn(context)
    context.fake.push(RESULT)
    await flush()
    await flush()

    expect(context.handle.snapshot().phase).toBe('closing')
    expect(context.state.inputDone).toBe(true)

    context.fake.finish()
    await flush()
    await flush()
    expect(context.handle.snapshot().phase).toBe('ended')
    expect(context.handle.snapshot().end).toMatchObject({ reason: 'completed' })
  })

  it('stays open at a turn end while the flow is not finished', async () => {
    const context = setup(false)
    await startTurn(context)
    context.fake.push(RESULT)
    await flush()
    await flush()

    expect(context.handle.snapshot().phase).toBe('ready')
    expect(context.state.inputDone).toBe(false)
  })

  it('delivers a held message first and closes at the next turn end with an empty queue', async () => {
    const context = setup(true)
    await startTurn(context)
    context.handle.send('second')
    context.fake.push(RESULT)
    await flush()
    await flush()

    expect(context.state.pushed).toEqual(['first', 'second'])
    expect(context.handle.snapshot().phase).toBe('streaming')

    context.fake.push(RESULT)
    await flush()
    await flush()
    expect(context.handle.snapshot().phase).toBe('closing')
    expect(context.state.inputDone).toBe(true)
  })
})
