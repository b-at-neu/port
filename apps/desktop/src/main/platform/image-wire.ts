// Pure: host allowlist, token-sending rule, content-type gate, data-URL assembly, LRU. No fetch, no node:*.
import type { ImageFetchResult } from '@/types/platform'

const EXACT_ALLOWED = new Set(['github.com', 'raw.githubusercontent.com'])
const SUBDOMAIN_SUFFIX = '.githubusercontent.com'

export function isAllowedImageHost(host: string): boolean {
  if (EXACT_ALLOWED.has(host)) return true
  return host.length > SUBDOMAIN_SUFFIX.length && host.endsWith(SUBDOMAIN_SUFFIX)
}

export function sendsToken(host: string): boolean {
  return host === 'github.com'
}

const ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])

export function imageContentType(header: string): string | null {
  const type = (header.split(';')[0] ?? '').trim().toLowerCase()
  return ALLOWED_TYPES.has(type) ? type : null
}

export function toImageDataUrl(contentType: string, bytes: Buffer): string {
  return `data:${contentType};base64,${bytes.toString('base64')}`
}

export interface ImageLru {
  get(url: string): ImageFetchResult | undefined
  set(url: string, result: ImageFetchResult): void
}

interface LruEntry {
  readonly result: ImageFetchResult
  readonly bytes: number
}

export function createImageLru(options: { readonly maxEntries: number; readonly maxBytes: number }): ImageLru {
  const map = new Map<string, LruEntry>()
  let totalBytes = 0

  return {
    get(url: string): ImageFetchResult | undefined {
      const entry = map.get(url)
      if (entry === undefined) return undefined
      map.delete(url)
      map.set(url, entry)
      return entry.result
    },
    set(url: string, result: ImageFetchResult): void {
      const bytes = result.ok ? result.bytes : 0
      const existing = map.get(url)
      if (existing !== undefined) {
        map.delete(url)
        totalBytes -= existing.bytes
      }
      while (map.size > 0 && (map.size >= options.maxEntries || totalBytes + bytes > options.maxBytes)) {
        const key = map.keys().next()
        if (key.done) break
        const entry = map.get(key.value)
        map.delete(key.value)
        if (entry !== undefined) totalBytes -= entry.bytes
      }
      map.set(url, { result, bytes })
      totalBytes += bytes
    },
  }
}
