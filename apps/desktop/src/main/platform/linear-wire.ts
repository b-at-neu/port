// Pure: classifies a Linear GraphQL reply into the app's result shapes. A partial reply is a failure, never partial data.
import type { LinearFailureKind, LinearHttpResult, RateLimitInfo } from '@/types/linear'

interface GraphqlError {
  readonly message: string | null
  readonly userMessage: string | null
  readonly code: string | null
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

function errorsOf(body: Record<string, unknown>): readonly GraphqlError[] | null {
  const raw = body['errors']
  if (!Array.isArray(raw) || raw.length === 0) return null
  return raw.map((entry: unknown) => {
    const error = typeof entry === 'object' && entry !== null ? (entry as { message?: unknown; extensions?: unknown }) : {}
    const extensions = typeof error.extensions === 'object' && error.extensions !== null ? (error.extensions as { code?: unknown; userPresentableMessage?: unknown }) : {}
    return { message: text(error.message), userMessage: text(extensions.userPresentableMessage), code: text(extensions.code) }
  })
}

function number(headers: Readonly<Record<string, string>>, name: string): number | null {
  const raw = headers[name]
  if (raw === undefined) return null
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : null
}

// Epoch seconds are ~1.7e9 and epoch milliseconds ~1.7e12, so a value under 1e11 is seconds whichever unit Linear sends.
function resetTime(headers: Readonly<Record<string, string>>, name: string): number | null {
  const value = number(headers, name)
  return value === null ? null : value < 1e11 ? value * 1000 : value
}

function resetOf(headers: Readonly<Record<string, string>>): number | null {
  const times = [resetTime(headers, 'x-ratelimit-requests-reset'), resetTime(headers, 'x-ratelimit-complexity-reset')].filter((value): value is number => value !== null)
  return times.length === 0 ? null : Math.max(...times)
}

export function rateLimitOf(headers: Readonly<Record<string, string>>): RateLimitInfo {
  return { remaining: number(headers, 'x-ratelimit-requests-remaining'), resetAt: resetTime(headers, 'x-ratelimit-requests-reset') }
}

function parseObject(body: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(body)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** The user-facing copy for a failure; `detail` is Linear's own message, or the local reset time for `rate-limited`. */
export function messageOf(kind: LinearFailureKind, detail: string): string {
  switch (kind) {
    case 'unauthenticated':
      return "Linear rejected the API key. Check that it hasn't been revoked."
    case 'forbidden':
      return `The Linear API key isn't allowed to read this: ${detail}`
    case 'rate-limited':
      return `Linear's rate limit is used up until ${detail}. port waits until then.`
    case 'unparseable':
      return "Linear's reply wasn't in the expected shape."
    case 'graphql':
      return `Linear reported an error: ${detail}`
    case 'network':
      return `Linear is unreachable: ${detail}`
    case 'timeout':
      return 'Linear did not answer in time.'
    case 'output-too-large':
      return 'Linear replied with more data than this app will read.'
  }
}

/** Replaces every occurrence of the key; every message passes through it before it leaves the transport. */
export function redact(value: string, secret: string): string {
  return secret === '' ? value : value.split(secret).join('[redacted]')
}

function failure(kind: LinearFailureKind, detail: string, resetAt: number | null = null): LinearHttpResult {
  return { ok: false, kind, message: messageOf(kind, detail), resetAt }
}

function localTime(resetAt: number | null): string {
  return resetAt === null ? 'it resets' : new Date(resetAt).toLocaleTimeString()
}

/** First match wins. Linear often sends its errors with HTTP 400, so the `extensions.code` counts as much as the status. */
export function classifyLinear(status: number, headers: Readonly<Record<string, string>>, body: string): LinearHttpResult {
  const parsed = parseObject(body)
  const errors = parsed === null ? null : errorsOf(parsed)
  const hasCode = (code: string): boolean => errors?.some((error) => error.code === code) ?? false
  const first = errors?.[0]
  const detail = first?.userMessage ?? first?.message ?? `HTTP ${String(status)}`

  if (status === 401 || hasCode('AUTHENTICATION_ERROR')) return failure('unauthenticated', detail)
  if (status === 429 || hasCode('RATELIMITED')) {
    const resetAt = resetOf(headers)
    return failure('rate-limited', localTime(resetAt), resetAt)
  }
  if (status === 403 || hasCode('FORBIDDEN')) return failure('forbidden', detail)
  if (status >= 500 && status < 600) return failure('network', `HTTP ${String(status)}`)
  if (parsed === null) return failure('unparseable', '')
  if (errors !== null) return failure('graphql', detail)
  const data = parsed['data']
  if (data === undefined || data === null) return failure('unparseable', '')
  return { ok: true, data, rateLimit: rateLimitOf(headers) }
}
