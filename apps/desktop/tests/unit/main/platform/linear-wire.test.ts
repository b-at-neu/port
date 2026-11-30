import { describe, expect, it } from 'vitest'
import { classifyLinear, redact } from '@/main/platform/linear-wire'

const ok = JSON.stringify({ data: { viewer: { id: '1' } } })
const withCode = (code: string, status = 400): [number, Record<string, string>, string] => [status, {}, JSON.stringify({ errors: [{ message: 'm', extensions: { code } }] })]

describe('classifyLinear', () => {
  it.each([
    ['401', 401, {}, '', 'unauthenticated'],
    ['400 with AUTHENTICATION_ERROR', ...withCode('AUTHENTICATION_ERROR'), 'unauthenticated'],
    ['429', 429, {}, '', 'rate-limited'],
    ['RATELIMITED code', ...withCode('RATELIMITED'), 'rate-limited'],
    ['403', 403, {}, '', 'forbidden'],
    ['FORBIDDEN code', ...withCode('FORBIDDEN'), 'forbidden'],
    ['502', 502, {}, '', 'network'],
    ['non-JSON', 200, {}, '<html>', 'unparseable'],
    ['a JSON array', 200, {}, '[]', 'unparseable'],
    ['errors beside data', 200, {}, JSON.stringify({ data: { a: 1 }, errors: [{ message: 'x' }] }), 'graphql'],
    ['data null', 200, {}, JSON.stringify({ data: null }), 'unparseable'],
    ['data absent', 200, {}, '{}', 'unparseable'],
  ] as const)('%s → %s', (_name, status, headers, body, kind) => {
    const result = classifyLinear(status, headers, body)
    expect(result.ok ? 'ok' : result.kind).toBe(kind)
  })

  it('returns data with the rate-limit headers on success', () => {
    const result = classifyLinear(200, { 'x-ratelimit-requests-remaining': '7', 'x-ratelimit-requests-reset': '1000' }, ok)
    expect(result).toEqual({ ok: true, data: { viewer: { id: '1' } }, rateLimit: { remaining: 7, resetAt: 1_000_000 } })
  })

  it('takes the later of the two reset headers', () => {
    const result = classifyLinear(429, { 'x-ratelimit-requests-reset': '1000', 'x-ratelimit-complexity-reset': '2000' }, '')
    expect(result).toMatchObject({ ok: false, kind: 'rate-limited', resetAt: 2_000_000 })
  })

  it.each([
    ['epoch seconds', '1780000000', 1_780_000_000_000],
    ['epoch milliseconds', '1780000000000', 1_780_000_000_000],
  ])('reads a reset in %s as epoch milliseconds', (_name, header, resetAt) => {
    expect(classifyLinear(429, { 'x-ratelimit-requests-reset': header }, '')).toMatchObject({ resetAt })
  })

  it('prefers the user-presentable message', () => {
    const body = JSON.stringify({ errors: [{ message: 'raw', extensions: { userPresentableMessage: 'friendly' } }] })
    expect(classifyLinear(200, {}, body)).toMatchObject({ kind: 'graphql', message: 'Linear reported an error: friendly' })
  })
})

describe('redact', () => {
  it('removes every occurrence of the key', () => {
    expect(redact('a KEY b KEY', 'KEY')).toBe('a [redacted] b [redacted]')
  })

  it('leaves the text alone for an empty key', () => {
    expect(redact('abc', '')).toBe('abc')
  })
})
