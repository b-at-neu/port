import { describe, expect, it } from 'vitest'
import { marketplaceRefs, withMarketplaceRef } from '@/utils/release/marketplace'

const pinned = (ref: string): string => JSON.stringify({ name: 'port', plugins: [{ name: 'port', source: { source: 'git-subdir', url: 'port-ai-app/port', path: 'plugins/port', ref } }] })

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

const REF_CASES: readonly { name: string; text: string; expected: readonly { name: string; ref: string }[] | null }[] = [
  { name: 'lists a tag pin', text: pinned('v1.6.2'), expected: [{ name: 'port', ref: 'v1.6.2' }] },
  { name: 'lists a prerelease tag pin', text: pinned('v1.7.0-beta.1'), expected: [{ name: 'port', ref: 'v1.7.0-beta.1' }] },
  { name: 'ignores a branch pin', text: pinned('main'), expected: [] },
  { name: 'ignores a relative path entry', text: JSON.stringify({ plugins: [{ name: 'port', source: './plugins/port' }] }), expected: [] },
  { name: 'is null on invalid JSON', text: '{', expected: null },
]

describe('marketplaceRefs', () => {
  it.each(REF_CASES)('$name', ({ text, expected }) => {
    expect(marketplaceRefs(text)).toEqual(expected)
  })
})
