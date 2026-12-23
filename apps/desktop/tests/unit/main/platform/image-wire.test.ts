import { describe, expect, it } from 'vitest'
import { createImageLru, imageContentType, isAllowedImageHost, sendsToken, toImageDataUrl } from '@/main/platform/image-wire'

describe('isAllowedImageHost', () => {
  it.each([
    ['github.com', true],
    ['raw.githubusercontent.com', true],
    ['user-images.githubusercontent.com', true],
    ['private-user-images.githubusercontent.com', true],
    ['githubusercontent.com', false],
    ['notgithub.com', false],
    ['evil.githubusercontent.com.example.com', false],
    ['example.com', false],
    ['', false],
  ])('%s → %s', (host, expected) => {
    expect(isAllowedImageHost(host)).toBe(expected)
  })
})

describe('sendsToken', () => {
  it('is true only for github.com', () => {
    expect(sendsToken('github.com')).toBe(true)
  })

  it.each(['raw.githubusercontent.com', 'user-images.githubusercontent.com', 'example.com'])('is false for %s', (host) => {
    expect(sendsToken(host)).toBe(false)
  })
})

describe('imageContentType', () => {
  it.each([
    ['image/png', 'image/png'],
    ['image/jpeg', 'image/jpeg'],
    ['image/gif', 'image/gif'],
    ['image/webp', 'image/webp'],
    ['image/png; charset=utf-8', 'image/png'],
    ['IMAGE/PNG', 'image/png'],
    ['image/svg+xml', null],
    ['text/html', null],
    ['', null],
    ['application/octet-stream', null],
  ])('%s → %s', (header, expected) => {
    expect(imageContentType(header)).toBe(expected)
  })
})

describe('toImageDataUrl', () => {
  it('assembles a data URL', () => {
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47])
    const result = toImageDataUrl('image/png', bytes)
    expect(result).toBe(`data:image/png;base64,${bytes.toString('base64')}`)
  })
})

describe('createImageLru', () => {
  const success = (bytes: number) => ({ ok: true as const, dataUrl: 'data:image/png;base64,abc', contentType: 'image/png', bytes })
  const blocked = { ok: false as const, kind: 'blocked' as const }

  it('returns undefined for a missing key', () => {
    const lru = createImageLru({ maxEntries: 10, maxBytes: 1000 })
    expect(lru.get('https://example.com/a.png')).toBeUndefined()
  })

  it('returns a stored value', () => {
    const lru = createImageLru({ maxEntries: 10, maxBytes: 1000 })
    const result = success(100)
    lru.set('https://example.com/a.png', result)
    expect(lru.get('https://example.com/a.png')).toStrictEqual(result)
  })

  it('evicts the least recently used entry when maxEntries is exceeded', () => {
    const lru = createImageLru({ maxEntries: 2, maxBytes: 10_000 })
    lru.set('https://a.com/a.png', success(10))
    lru.set('https://b.com/b.png', success(10))
    lru.set('https://c.com/c.png', success(10))
    expect(lru.get('https://a.com/a.png')).toBeUndefined()
    expect(lru.get('https://b.com/b.png')).toBeDefined()
    expect(lru.get('https://c.com/c.png')).toBeDefined()
  })

  it('promotes an accessed entry above eviction', () => {
    const lru = createImageLru({ maxEntries: 2, maxBytes: 10_000 })
    lru.set('https://a.com/a.png', success(10))
    lru.set('https://b.com/b.png', success(10))
    lru.get('https://a.com/a.png')
    lru.set('https://c.com/c.png', success(10))
    expect(lru.get('https://a.com/a.png')).toBeDefined()
    expect(lru.get('https://b.com/b.png')).toBeUndefined()
  })

  it('evicts entries when total bytes would exceed maxBytes', () => {
    const lru = createImageLru({ maxEntries: 100, maxBytes: 150 })
    lru.set('https://a.com/a.png', success(100))
    lru.set('https://b.com/b.png', success(100))
    expect(lru.get('https://a.com/a.png')).toBeUndefined()
    expect(lru.get('https://b.com/b.png')).toBeDefined()
  })

  it('stores failure results without counting toward maxBytes', () => {
    const lru = createImageLru({ maxEntries: 100, maxBytes: 50 })
    lru.set('https://a.com/a.png', blocked)
    lru.set('https://b.com/b.png', success(50))
    expect(lru.get('https://a.com/a.png')).toBeDefined()
    expect(lru.get('https://b.com/b.png')).toBeDefined()
  })

  it('does not double-count bytes when the same URL is set twice', () => {
    const lru = createImageLru({ maxEntries: 100, maxBytes: 200 })
    lru.set('https://a.com/a.png', success(100))
    lru.set('https://a.com/a.png', success(100))
    lru.set('https://b.com/b.png', success(100))
    expect(lru.get('https://a.com/a.png')).toBeDefined()
    expect(lru.get('https://b.com/b.png')).toBeDefined()
  })
})
