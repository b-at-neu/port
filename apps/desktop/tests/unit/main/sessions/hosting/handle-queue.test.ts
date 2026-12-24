import { describe, expect, it } from 'vitest'
import { createHostedHandle } from '@/main/sessions/hosting/handle'
import type { HostedQueryFn, SDKUserMessage } from '@/main/platform/sdk'
import { baseParams, fakeQuery, flush } from '@/../tests/fixtures/hosting/handle'

const INIT = { type: 'system', subtype: 'init', session_id: 'sdk-1', permissionMode: 'default' }
const RESULT = { type: 'result', subtype: 'success', is_error: false, result: 'done' }
const ERROR_RESULT = { type: 'result', subtype: 'error_during_execution', is_error: true, result: 'interrupted' }

/** A handle whose CLI input is recorded, so a test can read exactly what was pushed. */
function setup() {
  const fake = fakeQuery()
  const pushed: unknown[] = []
  const queryFn = ((args: { prompt: AsyncIterable<SDKUserMessage> }) => {
    void (async () => {
      for await (const message of args.prompt) pushed.push(message.message.content)
    })()
    return fake.query
  }) as unknown as HostedQueryFn
  const handle = createHostedHandle(baseParams(), queryFn)
  return { fake, pushed, handle }
}

async function startTurn(context: ReturnType<typeof setup>): Promise<void> {
  context.fake.push(INIT)
  await flush()
  context.handle.send('first')
  await flush()
}

describe('handle send queue', () => {
  it('holds sends made mid-turn and pushes nothing to the CLI', async () => {
    const context = setup()
    await startTurn(context)

    const one = context.handle.send('second')
    const two = context.handle.send('third')
    await flush()

    expect(one).toMatchObject({ ok: true, queued: true })
    expect(two).toMatchObject({ ok: true, queued: true })
    expect(context.pushed).toEqual(['first'])
    expect(context.handle.snapshot().queuedSends.map((send) => send.text)).toEqual(['second', 'third'])
  })

  it('delivers only the edited message, one per turn end, after a cancel', async () => {
    const context = setup()
    await startTurn(context)
    const first = context.handle.send('second')
    const second = context.handle.send('third')
    if (!first.ok || !second.ok) throw new Error('send refused')

    expect(context.handle.editQueued(first.uuid, 'second, edited')).toEqual({ ok: true })
    expect(context.handle.cancelQueued(second.uuid)).toEqual({ ok: true })

    context.fake.push(RESULT)
    await flush()
    await flush()

    expect(context.pushed).toEqual(['first', 'second, edited'])
    expect(context.handle.snapshot().queuedSends).toEqual([])
    expect(context.handle.snapshot().phase).toBe('streaming')
  })

  it('reports an id that is gone as not-queued', async () => {
    const context = setup()
    await startTurn(context)
    const held = context.handle.send('second')
    if (!held.ok) throw new Error('send refused')

    context.fake.push(RESULT)
    await flush()
    await flush()

    expect(context.handle.cancelQueued(held.uuid)).toEqual({ ok: false, kind: 'not-queued' })
    expect(context.handle.editQueued(held.uuid, 'late')).toEqual({ ok: false, kind: 'not-queued' })
  })

  it('counts held messages in the interrupt note', async () => {
    const context = setup()
    await startTurn(context)
    context.handle.send('second')

    await expect(context.handle.interrupt()).resolves.toBe(3)
  })

  it('marks a result that arrives while interrupting as stoppedByOperator and delivers the queued message', async () => {
    const context = setup()
    await startTurn(context)
    context.handle.send('second')
    await flush()

    void context.handle.interrupt()
    await flush()

    context.fake.push(ERROR_RESULT)
    await flush()
    await flush()

    expect(context.handle.snapshot().lastResult?.stoppedByOperator).toBe(true)
    expect(context.handle.snapshot().phase).toBe('streaming')
    expect(context.pushed).toEqual(['first', 'second'])
  })

  it('clears the queue when the stream ends', async () => {
    const context = setup()
    await startTurn(context)
    context.handle.send('second')

    context.fake.finish()
    await flush()
    await flush()

    expect(context.handle.snapshot().phase).toBe('ended')
    expect(context.handle.snapshot().queuedSends).toEqual([])
  })
})
