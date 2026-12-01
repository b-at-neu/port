import { describe, expect, it } from 'vitest'
import { matchedKeysOf } from '@/utils/labels/vocabulary'

const DEFAULT = { labels: [{ key: 'port', name: 'port' }, { key: 'needsYou', name: 'needs-you' }] }
const LEGACY = { labels: [{ key: 'port', name: 'claude' }, { key: 'needsYou', name: 'needs-you' }] }

describe('matchedKeysOf — the marker', () => {
  it.each([
    ['default vocabulary, lower case', DEFAULT, ['port'], ['port']],
    ['default vocabulary, upper case', DEFAULT, ['PORT'], ['port']],
    ['default vocabulary, title case', DEFAULT, ['Port'], ['port']],
    ['default vocabulary, legacy name', DEFAULT, ['claude'], []],
    ['legacy vocabulary, title case', LEGACY, ['Claude'], ['port']],
    ['legacy vocabulary, the default name', LEGACY, ['port'], []],
    ['no labels', DEFAULT, [], []],
  ] as const)('%s', (_name, vocabulary, labels, expected) => {
    expect(matchedKeysOf(labels, vocabulary).filter((key) => key === 'port')).toEqual(expected)
  })
})
