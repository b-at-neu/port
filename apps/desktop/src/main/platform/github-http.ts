// The only `fetch` caller under apps/desktop/src/main/. The token comes only from `gh auth token` and lives in process memory for a short TTL, so a `gh auth logout` is noticed; one transport reads public data with no token at all.
import { runCommand } from '@/main/platform/run'
import { githubClient, imageTransport } from '#app-route'
import { toConditionalResult, toResult, type Exchange, type HttpFailure } from '@/main/platform/github-wire'
import { isAllowedImageHost, imageContentType, createImageLru, sendsToken, toImageDataUrl, type ImageLru } from '@/main/platform/image-wire'

import type { ConditionalTransport, GitHubClient, GitHubTransport, ImageFetchResult, ImageTransport } from '@/types/platform'

export const DEFAULT_ACCEPT = 'application/vnd.github+json'
const API_BASE = 'https://api.github.com'
const TIMEOUT_MS = 30_000
const MAX_BYTES = 32 * 1024 * 1024
const TOKEN_TIMEOUT_MS = 8_000
const TOKEN_TTL_MS = 30_000
const IMAGE_MAX_BYTES = 5 * 1024 * 1024
const IMAGE_MAX_ENTRIES = 50
const IMAGE_TIMEOUT_MS = 30_000
const MAX_REDIRECTS = 5

type TokenRead = { readonly ok: true; readonly token: string } | HttpFailure

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal }) => Promise<{
  readonly status: number
  readonly headers: { forEach(callback: (value: string, key: string) => void): void }
  text(): Promise<string>
}>

type BinaryFetchLike = (url: string, init: { method: string; headers: Record<string, string>; signal: AbortSignal; redirect: 'manual' }) => Promise<{
  readonly status: number
  readonly headers: { get(name: string): string | null }
  arrayBuffer(): Promise<ArrayBuffer>
}>

interface TransportOptions {
  readonly fetch: FetchLike
  readonly token: (refresh: boolean) => Promise<TokenRead>
  readonly apiBase: string
  readonly timeoutMs: number
  readonly maxBytes: number
}

interface ImageFetcherOptions {
  readonly fetch: BinaryFetchLike
  readonly token: (refresh: boolean) => Promise<TokenRead>
  readonly lru: ImageLru
  readonly maxBytes: number
  readonly timeoutMs: number
}

function unauthenticated(message: string): HttpFailure {
  return { ok: false, kind: 'unauthenticated', status: null, body: '', message }
}

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && ((error as { name?: unknown }).name === 'TimeoutError' || (error as { name?: unknown }).name === 'AbortError')
}

async function readGhToken(): Promise<TokenRead> {
  const result = await runCommand('gh', ['auth', 'token', '--hostname', 'github.com'], { timeoutMs: TOKEN_TIMEOUT_MS })
  if (result.ok) {
    const token = result.stdout.trim()
    return token === '' ? unauthenticated("gh isn't signed in to github.com") : { ok: true, token }
  }
  if (result.kind === 'nonzero') return unauthenticated("gh isn't signed in to github.com")
  return result
}

function createGhTokenMemo(now: () => number, ttlMs: number): (refresh: boolean) => Promise<TokenRead> {
  let pending: Promise<TokenRead> | null = null
  let readAt = 0

  return function readToken(refresh: boolean): Promise<TokenRead> {
    if (refresh || pending === null || now() - readAt >= ttlMs) {
      const p = readGhToken()
      pending = p
      readAt = now()
      void p.then((r) => { if (!r.ok && pending === p) pending = null })
    }
    return pending
  }
}

const ghToken = createGhTokenMemo(Date.now, TOKEN_TTL_MS)

interface WireRequest {
  readonly method: 'GET' | 'POST'
  readonly path: string
  readonly accept?: string
  readonly body?: string
  readonly ifNoneMatch?: string
}

/** `request` and `conditional` share the token memo and one 401 re-read-and-retry-once; `public` sends no token at all. */
export function createGitHubClient(options: TransportOptions): GitHubClient {
  async function send(request: WireRequest, bearer: string | null): Promise<Exchange> {
    const headers: Record<string, string> = {
      'User-Agent': 'port-desktop',
      'X-GitHub-Api-Version': '2022-11-28',
      Accept: request.accept ?? DEFAULT_ACCEPT,
    }
    if (bearer !== null) headers.Authorization = `Bearer ${bearer}`
    if (request.body !== undefined) headers['Content-Type'] = 'application/json'
    if (request.ifNoneMatch !== undefined) headers['If-None-Match'] = request.ifNoneMatch
    try {
      const response = await options.fetch(`${options.apiBase}/${request.path}`, {
        method: request.method,
        headers,
        body: request.body,
        signal: AbortSignal.timeout(options.timeoutMs),
      })
      const text = await response.text()
      if (Buffer.byteLength(text) > options.maxBytes) return { ok: false, kind: 'output-too-large', maxBytes: options.maxBytes }
      const lowered: Record<string, string> = {}
      response.headers.forEach((value, key) => {
        lowered[key.toLowerCase()] = value
      })
      return { ok: true, status: response.status, headers: lowered, body: text }
    } catch (error) {
      if (isAbort(error)) return { ok: false, kind: 'timeout', timeoutMs: options.timeoutMs, stderr: '' }
      const detail = error instanceof Error ? error.message : String(error)
      return { ok: false, kind: 'network', status: null, body: '', message: `GitHub is unreachable: ${detail}` }
    }
  }

  async function exchange(request: WireRequest): Promise<Exchange> {
    const first = await options.token(false)
    if (!first.ok) return first
    const result = await send(request, first.token)
    if (!result.ok || result.status !== 401) return result

    const second = await options.token(true)
    if (!second.ok) return second
    return send(request, second.token)
  }

  return {
    request: async (request) => {
      const result = await exchange(request)
      return result.ok ? toResult(result.status, result.headers, result.body) : result
    },
    conditional: async (request) => toConditionalResult(await exchange(request), request.ifNoneMatch !== undefined),
    public: async (request) => {
      const result = await send(request, null)
      return result.ok ? toResult(result.status, result.headers, result.body) : result
    },
  }
}

export function createGitHubTransport(options: TransportOptions): GitHubTransport {
  return createGitHubClient(options).request
}

/** Binary-fetches a GitHub image URL, following redirects manually without leaking the token to other hosts. */
export function createImageFetcher(options: ImageFetcherOptions): ImageTransport {
  return async function fetchImage(url: string): Promise<ImageFetchResult> {
    const hit = options.lru.get(url)
    if (hit !== undefined) return hit

    let currentUrl = url
    let hops = 0

    while (true) {
      let parsed: URL
      try {
        parsed = new URL(currentUrl)
      } catch {
        return { ok: false, kind: 'blocked' }
      }

      if (parsed.protocol !== 'https:') return { ok: false, kind: 'blocked' }
      if (!isAllowedImageHost(parsed.hostname)) return { ok: false, kind: 'blocked' }

      const headers: Record<string, string> = { 'User-Agent': 'port-desktop' }
      if (sendsToken(parsed.hostname)) {
        const tokenResult = await options.token(false)
        if (!tokenResult.ok) return { ok: false, kind: 'network' }
        headers.Authorization = `Bearer ${tokenResult.token}`
      }

      let response
      try {
        response = await options.fetch(currentUrl, { method: 'GET', headers, redirect: 'manual', signal: AbortSignal.timeout(options.timeoutMs) })
      } catch (error) {
        return isAbort(error) ? { ok: false, kind: 'network' } : { ok: false, kind: 'network' }
      }

      if (response.status >= 301 && response.status <= 308) {
        if (hops >= MAX_REDIRECTS) return { ok: false, kind: 'network' }
        const location = response.headers.get('location')
        if (location === null || location === '') return { ok: false, kind: 'network' }
        let next: URL
        try {
          next = new URL(location, currentUrl)
        } catch {
          return { ok: false, kind: 'blocked' }
        }
        if (next.protocol !== 'https:') return { ok: false, kind: 'blocked' }
        if (!isAllowedImageHost(next.hostname)) return { ok: false, kind: 'blocked' }
        currentUrl = next.href
        hops++
        continue
      }

      if (response.status === 404) return { ok: false, kind: 'not-found' }
      if (response.status < 200 || response.status >= 300) return { ok: false, kind: 'network' }

      const ctHeader = response.headers.get('content-type') ?? ''
      const contentType = imageContentType(ctHeader)
      if (contentType === null) return { ok: false, kind: 'not-image' }

      const lengthHeader = response.headers.get('content-length')
      if (lengthHeader !== null) {
        const declared = parseInt(lengthHeader, 10)
        if (!isNaN(declared) && declared > options.maxBytes) return { ok: false, kind: 'too-large' }
      }

      let buffer: ArrayBuffer
      try {
        buffer = await response.arrayBuffer()
      } catch (error) {
        return isAbort(error) ? { ok: false, kind: 'network' } : { ok: false, kind: 'network' }
      }

      if (buffer.byteLength > options.maxBytes) return { ok: false, kind: 'too-large' }

      const dataUrl = toImageDataUrl(contentType, Buffer.from(buffer))
      const result: ImageFetchResult = { ok: true, dataUrl, contentType, bytes: buffer.byteLength }
      options.lru.set(url, result)
      return result
    }
  }
}

const imageLru = createImageLru({ maxEntries: IMAGE_MAX_ENTRIES, maxBytes: IMAGE_MAX_BYTES })

const client = githubClient(createGitHubClient({ fetch, token: ghToken, apiBase: API_BASE, timeoutMs: TIMEOUT_MS, maxBytes: MAX_BYTES }), runCommand)

export const githubHttp: GitHubTransport = client.request

export const githubConditional: ConditionalTransport = client.conditional

/** No token, no 401 retry: only for reads of public data such as the app's own releases. */
export const githubPublic: GitHubTransport = client.public

export const imageFetch: ImageTransport = imageTransport(createImageFetcher({ fetch: fetch as BinaryFetchLike, token: ghToken, lru: imageLru, maxBytes: IMAGE_MAX_BYTES, timeoutMs: IMAGE_TIMEOUT_MS }))
