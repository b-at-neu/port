import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LINEAR_TEAM_KEY, buildConfigJsonSchema, validateConfig } from '@/main/repos/config/schema'

const FIXTURES = new URL('../../../../../../../schema/fixtures/', import.meta.url)

const fixtureNames = (prefix: string): string[] => readdirSync(FIXTURES).filter((name) => name.startsWith(prefix) && name.endsWith('.json'))
const load = (name: string): unknown => JSON.parse(readFileSync(new URL(name, FIXTURES), 'utf8')) as unknown

describe('schema fixtures', () => {
  it.each(fixtureNames('valid.'))('%s has no violations', (name) => {
    expect(validateConfig(load(name)).violations).toEqual([])
  })

  it.each(fixtureNames('invalid.'))('%s has at least one violation', (name) => {
    expect(validateConfig(load(name)).violations.length).toBeGreaterThan(0)
  })
})

describe('the tracker and ticketPrefix pair', () => {
  it.each([
    ['invalid.linear-missing-prefix.json', 'must be set to the Linear team key (for example ENG) when tracker is linear'],
    ['invalid.linear-hash-prefix.json', "'#' is not a Linear team key: use 1–7 uppercase letters or digits, starting with a letter (for example ENG)"],
    ['invalid.linear-lowercase-prefix.json', "'eng' is not a Linear team key: use 1–7 uppercase letters or digits, starting with a letter (for example ENG)"],
  ])('%s names /ticketPrefix', (name, message) => {
    expect(validateConfig(load(name)).violations).toEqual([{ path: '/ticketPrefix', message }])
  })

  it('refuses an unknown tracker with the allowed values', () => {
    expect(validateConfig(load('invalid.unknown-tracker.json')).violations).toEqual([{ path: '/tracker', message: 'must be one of: github, linear' }])
  })

  it('carries the team-key pattern into the generated schema', () => {
    const allOf = buildConfigJsonSchema().allOf as readonly { then: { properties: { ticketPrefix?: { pattern: string } } } }[]
    expect(allOf[1]?.then.properties.ticketPrefix?.pattern).toBe(LINEAR_TEAM_KEY.source)
  })
})
