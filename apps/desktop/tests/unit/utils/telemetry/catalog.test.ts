import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { CATALOG, DASHBOARDS, EVENT_NAMES, type EventName } from '@/utils/telemetry/catalog'
import {
  COUNT_BUCKETS,
  DURATION_BUCKETS,
  bucketOf,
  commonPropertiesSchema,
  telemetryKinds,
} from '@/utils/telemetry/properties'

const DOC = new URL('../../../../../../docs/TELEMETRY.md', import.meta.url)

const COMMON = {
  app_version: '1.2.3',
  os_family: 'linux',
  os_version: '6.1',
  cpu_arch: 'x64',
  channel: 'release',
  electron_version: '33.0.0',
  install_id: '3f2b8c1e-9d4a-4e6b-8a1f-0c7d5e2b9a14',
}

function unwrap(schema: z.ZodType): z.ZodType {
  const def = (schema as unknown as { _zod: { def: { type: string; innerType?: z.ZodType } } })._zod.def
  if ((def.type === 'nullable' || def.type === 'catch') && def.innerType) {
    return unwrap(def.innerType)
  }
  return schema
}

function violations(shape: Record<string, z.ZodType>): string[] {
  const found: string[] = []
  for (const [key, schema] of Object.entries(shape)) {
    const inner = unwrap(schema)
    const kind = telemetryKinds.get(schema)?.kind ?? telemetryKinds.get(inner)?.kind
    if (!kind) found.push(`${key}: not built through a telemetry builder`)
    else if (inner instanceof z.ZodString && kind !== 'version' && kind !== 'id') {
      found.push(`${key}: bare string`)
    }
  }
  return found
}

describe('telemetry catalog', () => {
  it.each(EVENT_NAMES)('%s carries every common property', (name) => {
    const keys = Object.keys(CATALOG[name].properties.shape)
    for (const key of Object.keys(commonPropertiesSchema.shape)) expect(keys).toContain(key)
  })

  it.each(EVENT_NAMES)('%s has no bare string property', (name) => {
    expect(violations(CATALOG[name].properties.shape as Record<string, z.ZodType>)).toEqual([])
  })

  it('the walker reports a bare string', () => {
    expect(violations({ message: z.string() })).toHaveLength(1)
  })

  const stageFinished = {
    ...COMMON,
    stage: 'impl',
    outcome: 'handed_back',
    duration: '1-5m',
    review_cycle: 0,
  }

  it('parses a valid payload and rejects a broken one', () => {
    const schema = CATALOG.stage_finished.properties
    expect(schema.safeParse(stageFinished).success).toBe(true)
    const without = Object.fromEntries(
      Object.entries(stageFinished).filter(([key]) => key !== 'app_version'),
    )
    expect(schema.safeParse(without).success).toBe(false)
    expect(schema.safeParse({ ...stageFinished, message: 'hi' }).success).toBe(false)
    expect(schema.safeParse({ ...stageFinished, install_id: 'alice' }).success).toBe(false)
  })

  it('maps an unknown enum-or-other value to other', () => {
    const parsed = CATALOG.command_denied.properties.parse({
      ...COMMON,
      binary: 'rsync',
      rule: 'deny_list',
      tool: 'Bash',
      stage: 'impl',
    })
    expect(parsed.binary).toBe('other')
  })

  it('restricts top_frame to app-relative frames', () => {
    const parse = (top_frame: string) =>
      CATALOG.app_error.properties.safeParse({
        ...COMMON,
        area: 'main',
        source: 'uncaught_exception',
        error_class: 'Error',
        fingerprint: '0123456789abcdef',
        top_frame,
      }).success
    expect(parse('/home/x/src/a.ts:1')).toBe(false)
    expect(parse('C:/a.ts:1')).toBe(false)
    expect(parse('../a.ts:1')).toBe(false)
    expect(parse('main/app/index.ts:12')).toBe(true)
  })

  it('buckets values at the edges', () => {
    expect(bucketOf(COUNT_BUCKETS, 0)).toBe('0')
    expect(bucketOf(COUNT_BUCKETS, 1)).toBe('1')
    expect(bucketOf(COUNT_BUCKETS, 5)).toBe('2-5')
    expect(bucketOf(COUNT_BUCKETS, 6)).toBe('6-20')
    expect(bucketOf(COUNT_BUCKETS, 100)).toBe('21-100')
    expect(bucketOf(COUNT_BUCKETS, 101)).toBe('100+')
    expect(bucketOf(COUNT_BUCKETS, 1e12)).toBe('100+')
    expect(bucketOf(DURATION_BUCKETS, 0)).toBe('<10s')
    expect(bucketOf(DURATION_BUCKETS, 10)).toBe('10s-1m')
    expect(bucketOf(DURATION_BUCKETS, 60)).toBe('10s-1m')
    expect(bucketOf(DURATION_BUCKETS, 61)).toBe('1-5m')
    expect(bucketOf(DURATION_BUCKETS, 1e9)).toBe('4h+')
  })

  it('docs/TELEMETRY.md documents exactly the catalog events', () => {
    const doc = readFileSync(DOC, 'utf8')
    const documented = [...doc.matchAll(/^### `([a-z_]+)`$/gm)].map((m) => m[1])
    expect([...documented].sort()).toEqual([...EVENT_NAMES].sort())
  })

  it('docs/TELEMETRY.md dashboards match the catalog tags', () => {
    const doc = readFileSync(DOC, 'utf8')
    const section = doc.slice(doc.indexOf('\n## Dashboards\n'))
    const headings = [...section.matchAll(/^### (.+)$/gm)].map((m) => (m[1] ?? '').toLowerCase())
    expect([...headings].sort()).toEqual([...DASHBOARDS].sort())

    const documented = new Set<string>()
    for (const block of section.split(/^### /m).slice(1)) {
      const dashboard = block.slice(0, block.indexOf('\n')).toLowerCase()
      const rows = block.split('\n').filter((line) => line.startsWith('|'))
      const header = (rows[0] ?? '').split('|').map((cell) => cell.trim())
      const column = header.indexOf('Events')
      expect(column).toBeGreaterThan(0)
      for (const row of rows.slice(2)) {
        const names = [...(row.split('|')[column] ?? '').matchAll(/`([a-z_]+)`/g)].map((m) => m[1])
        expect(names.length).toBeGreaterThan(0)
        for (const name of names) {
          expect(EVENT_NAMES).toContain(name)
          expect(CATALOG[name as EventName].dashboards).toContain(dashboard)
          documented.add(`${name}:${dashboard}`)
        }
      }
    }

    const tagged = EVENT_NAMES.flatMap((name) => CATALOG[name].dashboards.map((d) => `${name}:${d}`))
    expect([...documented].sort()).toEqual([...tagged].sort())
  })
})
