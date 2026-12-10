import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CATALOG, EVENT_NAMES } from '@/utils/telemetry/catalog'

const DOC = new URL('../../../../../../docs/PRIVACY.md', import.meta.url)

function section(text: string): string {
  const start = text.indexOf('## What we collect')
  const rest = text.slice(start + 1)
  const next = rest.search(/\n## /)
  return next === -1 ? rest : rest.slice(0, next)
}

function mentioned(text: string): Set<string> {
  return new Set([...text.matchAll(/`([^`]+)`/g)].flatMap((m) => (m[1] === undefined ? [] : [m[1]])))
}

function missing(expected: Iterable<string>, found: Set<string>): string[] {
  return [...expected].filter((name) => !found.has(name))
}

const text = section(readFileSync(DOC, 'utf8'))
const found = mentioned(text)
const expected = new Set<string>(EVENT_NAMES)
for (const name of EVENT_NAMES) {
  for (const key of Object.keys(CATALOG[name].properties.shape)) expected.add(key)
}

describe('privacy policy', () => {
  it('mentions every catalog event and property', () => {
    expect(missing(expected, found)).toEqual([])
  })

  it('mentions nothing that is not in the catalog', () => {
    expect(missing(found, expected)).toEqual([])
  })

  it('reports a property whose mention was removed', () => {
    const without = mentioned(text.replaceAll('`cpu_arch`', ''))
    expect(missing(expected, without)).toEqual(['cpu_arch'])
  })
})
