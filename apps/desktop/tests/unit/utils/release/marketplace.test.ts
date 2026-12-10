import { describe, expect, it } from 'vitest'
import { withMarketplaceRef } from '@/utils/release/marketplace'

const pinned = (ref: string): string => JSON.stringify({ name: 'port', plugins: [{ name: 'port', source: { source: 'git-subdir', url: 'b-at-neu/port', path: 'plugins/port', ref } }] })

const CASES: readonly { name: string; text: string; expected: string | null | undefined }[] = [
  { name: 'moves a tag pin to the new version', text: pinned('v1.6.2'), expected: `${JSON.stringify(JSON.parse(pinned('v1.6.3')), null, 2)}\n` },
  { name: 'adds no write when the entry is a relative path', text: JSON.stringify({ plugins: [{ name: 'port', source: './plugins/port' }] }), expected: undefined },
  { name: 'adds no write when the ref is a branch', text: pinned('main'), expected: undefined },
  { name: 'fails closed on invalid JSON', text: '{', expected: null },
]

describe('withMarketplaceRef', () => {
  it.each(CASES)('$name', ({ text, expected }) => {
    expect(withMarketplaceRef(text, '1.6.3')).toBe(expected)
  })
})
