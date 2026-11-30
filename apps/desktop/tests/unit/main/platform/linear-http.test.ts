import { describe, expect, it } from 'vitest'
import { createLinearTransport } from '@/main/platform/linear-http'

const KEY = 'lin_api_SECRET'
const request = { query: 'query { viewer { id } }', variables: {}, apiKey: KEY }

interface Reply {
  readonly status?: number
  readonly headers?: Record<string, string>
  readonly body?: string
}

function setup(replies: (Reply | Error)[], maxBytes = 1024) {
  const calls: { url: string; headers: Record<string, string>; body: string }[] = []
  let time = 0
  const transport = createLinearTransport({
    fetch: (url, init) => {
      calls.push({ url, headers: init.headers, body: init.body })
      const next = replies.shift()
      if (next === undefined) throw new Error('unscripted fetch')
      if (next instanceof Error) return Promise.reject(next)
      const headers = next.headers ?? {}
      return Promise.resolve({
        status: next.status ?? 200,
        headers: { forEach: (callback) => Object.entries(headers).forEach(([key, value]) => callback(value, key)) },
        text: () => Promise.resolve(next.body ?? '{"data":{"ok":true}}'),
      })
    },
    now: () => time,
    endpoint: 'https://example.test/graphql',
    timeoutMs: 1000,
    maxBytes,
  })
  return { transport, calls, setTime: (value: number) => (time = value) }
}

describe('createLinearTransport', () => {
  it.each([
    ['a timeout', Object.assign(new Error('boom'), { name: 'TimeoutError' }), 'timeout'],
    ['an abort', Object.assign(new Error('boom'), { name: 'AbortError' }), 'timeout'],
    ['a thrown fetch', new Error(`connect failed for ${KEY}`), 'network'],
    ['an oversize body', { body: 'x'.repeat(2000) }, 'output-too-large'],
  ] as const)('%s → %s with no key in the message', async (_name, reply, kind) => {
    const { transport } = setup([reply])
    const result = await transport(request)
    expect(result).toMatchObject({ ok: false, kind })
    expect(JSON.stringify(result)).not.toContain(KEY)
  })

  it('sends the key only in the Authorization header', async () => {
    const { transport, calls } = setup([{}])
    await transport(request)
    expect(calls[0]?.headers['Authorization']).toBe(KEY)
    expect(calls[0]?.body).not.toContain(KEY)
    expect(Object.entries(calls[0]?.headers ?? {}).filter(([, value]) => value.includes(KEY)).map(([name]) => name)).toEqual(['Authorization'])
  })

  it('holds calls until the reset after a rate-limited reply', async () => {
    const { transport, calls, setTime } = setup([{ status: 429, headers: { 'x-ratelimit-requests-reset': '5000' } }, {}])
    expect(await transport(request)).toMatchObject({ ok: false, kind: 'rate-limited', resetAt: 5_000_000 })
    setTime(1000)
    expect(await transport(request)).toMatchObject({ ok: false, kind: 'rate-limited' })
    expect(calls).toHaveLength(1)
    setTime(5_000_000)
    expect(await transport(request)).toMatchObject({ ok: true })
    expect(calls).toHaveLength(2)
  })

  it('holds after a success that used the last request', async () => {
    const { transport, calls } = setup([{ headers: { 'x-ratelimit-requests-remaining': '0', 'x-ratelimit-requests-reset': '5000' } }])
    await transport(request)
    expect(await transport(request)).toMatchObject({ ok: false, kind: 'rate-limited' })
    expect(calls).toHaveLength(1)
  })
})
