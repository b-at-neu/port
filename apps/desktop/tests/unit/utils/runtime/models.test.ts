import { describe, expect, it } from 'vitest'
import type { RuntimePreflight } from '@/types/runtime'
import { olderModels, parseModelId, withReading, type ModelReading, type ModelReadings } from '@/utils/runtime/models'

const EARLY = '2026-12-01T10:00:00.000Z'
const LATE = '2026-12-01T11:00:00.000Z'

function reading(overrides: Partial<ModelReading> = {}): ModelReading {
  return { requested: 'sonnet', reported: 'claude-sonnet-4-6', cliVersion: '2.1.3', startedAt: EARLY, ...overrides }
}

function preflight(overrides: Partial<RuntimePreflight> = {}): RuntimePreflight {
  return { diagnosis: 'unverified', version: { raw: '2.1.3', belowMinimum: false }, ...overrides } as RuntimePreflight
}

function warned(readings: ModelReadings, check: RuntimePreflight | undefined = preflight()): string[] {
  return olderModels(readings, check).map(({ reported }) => `${reported.family} ${String(reported.major)}.${String(reported.minor)}`)
}

describe('parseModelId', () => {
  it.each([
    { id: 'claude-sonnet-4-6', parsed: { family: 'sonnet', major: 4, minor: 6 } },
    { id: 'claude-haiku-4-5-20251001', parsed: { family: 'haiku', major: 4, minor: 5 } },
    { id: 'claude-sonnet-4-6[1m]', parsed: { family: 'sonnet', major: 4, minor: 6 } },
    { id: 'claude-3-5-sonnet-20241022', parsed: { family: 'sonnet', major: 3, minor: 5 } },
    { id: 'claude-opus-4-20250514', parsed: { family: 'opus', major: 4, minor: 0 } },
    { id: 'us.anthropic.claude-sonnet-4-6', parsed: null },
    { id: 'sonnet', parsed: null },
  ])('reads $id', ({ id, parsed }) => {
    expect(parseModelId(id)).toEqual(parsed)
  })
})

describe('what a reading warns about', () => {
  it.each([
    { name: 'an older model', overrides: {}, families: ['sonnet 4.6'] },
    { name: 'the current model', overrides: { reported: 'claude-sonnet-5-6' }, families: [] },
    { name: 'a newer model', overrides: { reported: 'claude-sonnet-6-0' }, families: [] },
    { name: 'a pinned ID', overrides: { requested: 'claude-sonnet-4-6' }, families: [] },
    { name: 'an inherited request', overrides: { requested: 'inherit' }, families: [] },
    { name: 'a 1m nickname', overrides: { requested: 'sonnet[1m]', reported: 'claude-sonnet-4-6[1m]' }, families: ['sonnet 4.6'] },
    { name: 'an unreadable ID', overrides: { reported: 'mystery' }, families: [] },
    { name: 'an unknown family', overrides: { requested: 'fable', reported: 'claude-fable-1-0' }, families: [] },
    { name: 'a dated old-order ID', overrides: { reported: 'claude-3-5-sonnet-20241022' }, families: ['sonnet 3.5'] },
  ])('$name', ({ overrides, families }) => {
    expect(warned(withReading({}, reading(overrides)))).toEqual(families)
  })

  it('names families in the list order', () => {
    const sonnet = withReading({}, reading())
    const both = withReading(sonnet, reading({ requested: 'opus', reported: 'claude-opus-4-8' }))
    expect(warned(both)).toEqual(['opus 4.8', 'sonnet 4.6'])
  })

  it.each([
    { name: 'the CLI changed', check: preflight({ version: { raw: '2.2.0', belowMinimum: false } }), families: [] },
    { name: 'the CLI did not change', check: preflight(), families: ['sonnet 4.6'] },
    { name: 'the installed version is unreadable', check: preflight({ version: null }), families: ['sonnet 4.6'] },
    { name: 'the preflight is not loaded', check: undefined, families: [] },
    { name: 'the CLI is missing', check: preflight({ diagnosis: 'cli-missing' }), families: [] },
  ])('warns only while it still applies: $name', ({ check, families }) => {
    expect(olderModels(withReading({}, reading()), check)).toHaveLength(families.length)
  })

  it('lets the most recently started session decide', () => {
    const current = withReading({}, reading({ reported: 'claude-sonnet-5-6', startedAt: LATE }))
    expect(withReading(current, reading())).toBe(current)
    expect(warned(withReading(current, reading({ startedAt: LATE })))).toEqual(['sonnet 4.6'])
  })
})
