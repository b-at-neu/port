import { describe, expect, it } from 'vitest'
import { createImageFetcher } from '@/main/platform/github-http'
import { createImageLru } from '@/main/platform/image-wire'
import type { ImageFetchResult } from '@/types/platform'

const TOKEN = 'ghp_SECRET'
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const PNG_BUFFER = PNG_BYTES.buffer.slice(PNG_BYTES.byteOffset, PNG_BYTES.byteOffset + PNG_BYTES.byteLength) as ArrayBuffer

interface FakeReply {
  readonly status: number
  readonly headers?: Record<string, string>
  readonly body?: ArrayBuffer
  readonly error?: Error
}

function setup(replies: FakeReply[], maxBytes = 5 * 1024 * 1024) {
  const calls: { url: string; headers: Record<string, string>; redirect: string }[] = []
  const lru = createImageLru({ maxEntries: 10, maxBytes: 1_000_000 })
  const fetcher = createImageFetcher({
    fetch: (url, init) => {
      calls.push({ url, headers: init.headers, redirect: init.redirect })
      const next = replies.shift()
      if (next === undefined) throw new Error('unscripted fetch')
      if (next.error !== undefined) return Promise.reject(next.error)
      const headers = next.headers ?? { 'content-type': 'image/png' }
      return Promise.resolve({
        status: next.status,
        headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
        arrayBuffer: () => Promise.resolve(next.body ?? PNG_BUFFER),
      })
    },
    token: () => Promise.resolve({ ok: true, token: TOKEN }),
    lru,
    maxBytes,
    timeoutMs: 5000,
  })
  return { fetcher, calls, lru }
}

describe('createImageFetcher — host allowlist', () => {
  it('blocks a non-https URL', async () => {
    const { fetcher } = setup([])
    expect(await fetcher('http://raw.githubusercontent.com/a/b.png')).toMatchObject({ ok: false, kind: 'blocked' })
  })

  it('blocks a non-allowlisted host', async () => {
    const { fetcher } = setup([])
    expect(await fetcher('https://evil.example.com/a.png')).toMatchObject({ ok: false, kind: 'blocked' })
  })

  it('fetches from an allowed host', async () => {
    const { fetcher } = setup([{ status: 200 }])
    const result = await fetcher('https://raw.githubusercontent.com/owner/repo/main/img.png')
    expect(result).toMatchObject({ ok: true, contentType: 'image/png' })
  })
})

describe('createImageFetcher — token policy', () => {
  it('attaches the token only to github.com', async () => {
    const { fetcher, calls } = setup([{ status: 200 }])
    await fetcher('https://raw.githubusercontent.com/owner/repo/main/img.png')
    expect(calls[0]?.headers['Authorization']).toBeUndefined()
  })

  it('attaches the token to github.com', async () => {
    const { fetcher, calls } = setup([{ status: 200 }])
    await fetcher('https://github.com/owner/repo/raw/main/img.png')
    expect(calls[0]?.headers['Authorization']).toBe(`Bearer ${TOKEN}`)
  })

  it('does not carry the token on redirect from github.com to raw.githubusercontent.com', async () => {
    const { fetcher, calls } = setup([
      { status: 301, headers: { location: 'https://raw.githubusercontent.com/owner/repo/main/img.png' } },
      { status: 200 },
    ])
    await fetcher('https://github.com/owner/repo/raw/main/img.png')
    expect(calls[0]?.headers['Authorization']).toBe(`Bearer ${TOKEN}`)
    expect(calls[1]?.headers['Authorization']).toBeUndefined()
  })
})

describe('createImageFetcher — redirects', () => {
  it('follows a redirect to an allowed host', async () => {
    const { fetcher } = setup([
      { status: 302, headers: { location: 'https://raw.githubusercontent.com/owner/repo/main/img.png' } },
      { status: 200 },
    ])
    const result = await fetcher('https://github.com/owner/repo/raw/main/img.png')
    expect(result).toMatchObject({ ok: true })
  })

  it('blocks a redirect to a non-allowlisted host', async () => {
    const { fetcher } = setup([
      { status: 302, headers: { location: 'https://evil.example.com/img.png' } },
    ])
    const result = await fetcher('https://raw.githubusercontent.com/owner/repo/main/img.png')
    expect(result).toMatchObject({ ok: false, kind: 'blocked' })
  })

  it('blocks a redirect to http', async () => {
    const { fetcher } = setup([
      { status: 302, headers: { location: 'http://raw.githubusercontent.com/owner/repo/main/img.png' } },
    ])
    expect(await fetcher('https://raw.githubusercontent.com/a.png')).toMatchObject({ ok: false, kind: 'blocked' })
  })

  it('returns network after too many redirects', async () => {
    const redirectReply: FakeReply = { status: 302, headers: { location: 'https://raw.githubusercontent.com/owner/repo/main/img.png' } }
    const { fetcher } = setup([redirectReply, redirectReply, redirectReply, redirectReply, redirectReply, redirectReply])
    expect(await fetcher('https://raw.githubusercontent.com/owner/repo/main/img.png')).toMatchObject({ ok: false, kind: 'network' })
  })
})

describe('createImageFetcher — content type', () => {
  it.each(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])('accepts %s', async (ct) => {
    const { fetcher } = setup([{ status: 200, headers: { 'content-type': ct } }])
    expect(await fetcher('https://raw.githubusercontent.com/a.png')).toMatchObject({ ok: true, contentType: ct })
  })

  it('rejects SVG', async () => {
    const { fetcher } = setup([{ status: 200, headers: { 'content-type': 'image/svg+xml' } }])
    expect(await fetcher('https://raw.githubusercontent.com/a.svg')).toMatchObject({ ok: false, kind: 'not-image' })
  })

  it('rejects text/html', async () => {
    const { fetcher } = setup([{ status: 200, headers: { 'content-type': 'text/html' } }])
    expect(await fetcher('https://raw.githubusercontent.com/a.png')).toMatchObject({ ok: false, kind: 'not-image' })
  })
})

describe('createImageFetcher — size limits', () => {
  it('rejects oversized body by content-length', async () => {
    const { fetcher } = setup([{ status: 200, headers: { 'content-type': 'image/png', 'content-length': String(6 * 1024 * 1024) } }])
    expect(await fetcher('https://raw.githubusercontent.com/a.png')).toMatchObject({ ok: false, kind: 'too-large' })
  })

  it('rejects oversized body by actual bytes', async () => {
    const big = new ArrayBuffer(10)
    const { fetcher } = setup([{ status: 200, body: big }], 5)
    expect(await fetcher('https://raw.githubusercontent.com/a.png')).toMatchObject({ ok: false, kind: 'too-large' })
  })
})

describe('createImageFetcher — status codes', () => {
  it('maps 404 → not-found', async () => {
    const { fetcher } = setup([{ status: 404, headers: { 'content-type': 'text/html' } }])
    expect(await fetcher('https://raw.githubusercontent.com/a.png')).toMatchObject({ ok: false, kind: 'not-found' })
  })

  it('maps 5xx → network', async () => {
    const { fetcher } = setup([{ status: 503, headers: { 'content-type': 'text/html' } }])
    expect(await fetcher('https://raw.githubusercontent.com/a.png')).toMatchObject({ ok: false, kind: 'network' })
  })
})

describe('createImageFetcher — data URL', () => {
  it('returns a valid data URL with correct bytes count', async () => {
    const { fetcher } = setup([{ status: 200, body: PNG_BUFFER }])
    const result = (await fetcher('https://raw.githubusercontent.com/a.png')) as Extract<ImageFetchResult, { ok: true }>
    expect(result.ok).toBe(true)
    expect(result.dataUrl).toMatch(/^data:image\/png;base64,/)
    expect(result.bytes).toBe(PNG_BYTES.byteLength)
  })
})

describe('createImageFetcher — LRU cache', () => {
  it('returns cached result on the second call without fetching', async () => {
    const { fetcher, calls } = setup([{ status: 200 }])
    await fetcher('https://raw.githubusercontent.com/a.png')
    await fetcher('https://raw.githubusercontent.com/a.png')
    expect(calls).toHaveLength(1)
  })

  it('fetches different URLs independently', async () => {
    const { fetcher, calls } = setup([{ status: 200 }, { status: 200 }])
    await fetcher('https://raw.githubusercontent.com/a.png')
    await fetcher('https://raw.githubusercontent.com/b.png')
    expect(calls).toHaveLength(2)
  })
})
