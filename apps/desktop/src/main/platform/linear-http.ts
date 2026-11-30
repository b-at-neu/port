// The second and last `fetch` caller under apps/desktop/src/main/. The key goes only in the Authorization header and in no result, message or log.
import { linearTransport } from '#app-route'
import { classifyLinear, messageOf, redact } from '@/main/platform/linear-wire'

import type { LinearHttpResult, LinearRequest, LinearTransport } from '@/types/linear'

const ENDPOINT = 'https://api.linear.app/graphql'
const TIMEOUT_MS = 30_000
const MAX_BYTES = 8 * 1024 * 1024

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{
  readonly status: number
  readonly headers: { forEach(callback: (value: string, key: string) => void): void }
  text(): Promise<string>
}>

interface LinearTransportOptions {
  readonly fetch: FetchLike
  readonly now: () => number
  readonly endpoint: string
  readonly timeoutMs: number
  readonly maxBytes: number
}

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && ((error as { name?: unknown }).name === 'TimeoutError' || (error as { name?: unknown }).name === 'AbortError')
}

/** After a rate-limited reply, or a success with nothing left, calls before the reset make no request. */
export function createLinearTransport(options: LinearTransportOptions): LinearTransport {
  let heldUntil = 0

  function hold(resetAt: number | null): void {
    if (resetAt !== null) heldUntil = resetAt
  }

  async function send(request: LinearRequest): Promise<LinearHttpResult> {
    try {
      const response = await options.fetch(options.endpoint, {
        method: 'POST',
        headers: { Authorization: request.apiKey, 'Content-Type': 'application/json', 'User-Agent': 'port-desktop' },
        body: JSON.stringify({ query: request.query, variables: request.variables }),
        signal: AbortSignal.timeout(options.timeoutMs),
      })
      const body = await response.text()
      if (Buffer.byteLength(body) > options.maxBytes) return { ok: false, kind: 'output-too-large', message: messageOf('output-too-large', ''), resetAt: null }
      const headers: Record<string, string> = {}
      response.headers.forEach((value, key) => {
        headers[key.toLowerCase()] = value
      })
      const result = classifyLinear(response.status, headers, body)
      return result.ok ? result : { ...result, message: redact(result.message, request.apiKey) }
    } catch (error) {
      if (isAbort(error)) return { ok: false, kind: 'timeout', message: messageOf('timeout', ''), resetAt: null }
      const detail = error instanceof Error ? error.message : String(error)
      return { ok: false, kind: 'network', message: redact(messageOf('network', detail), request.apiKey), resetAt: null }
    }
  }

  return async (request) => {
    if (options.now() < heldUntil) {
      return { ok: false, kind: 'rate-limited', message: messageOf('rate-limited', new Date(heldUntil).toLocaleTimeString()), resetAt: heldUntil }
    }
    const result = await send(request)
    if (result.ok) {
      if (result.rateLimit.remaining === 0) hold(result.rateLimit.resetAt)
    } else if (result.kind === 'rate-limited') hold(result.resetAt)
    return result
  }
}

export const linearHttp: LinearTransport = linearTransport(createLinearTransport({ fetch, now: Date.now, endpoint: ENDPOINT, timeoutMs: TIMEOUT_MS, maxBytes: MAX_BYTES }))
