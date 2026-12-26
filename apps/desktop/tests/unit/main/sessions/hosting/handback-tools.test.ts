import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { handbackHandler, handbackShape, handbackToolDefinitions, reportBlockedHandler, type PendingRecord } from '@/main/sessions/hosting/handback-tools'
import type { StageMode } from '@/types/stage-labels'
import { HANDBACK_TOKENS } from '@/utils/stage/handback-tokens'

const MODES = Object.keys(HANDBACK_TOKENS) as StageMode[]

function run(mode: StageMode, token: string, arg?: string) {
  const records: PendingRecord[] = []
  const result = handbackHandler(mode, (record) => records.push(record))({ token, ...(arg === undefined ? {} : { arg }) })
  return { records, result }
}

describe('handback schema', () => {
  it.each(MODES)('%s accepts its own tokens only', (mode) => {
    const schema = z.object(handbackShape(mode))
    for (const token of HANDBACK_TOKENS[mode]) expect(schema.safeParse({ token }).success).toBe(true)
    for (const other of MODES.filter((m) => m !== mode)) {
      for (const token of HANDBACK_TOKENS[other].filter((t) => !HANDBACK_TOKENS[mode].includes(t))) expect(schema.safeParse({ token }).success).toBe(false)
    }
  })
})

describe('handback handler', () => {
  it.each([
    ['impl', 'pr-opened', undefined, false],
    ['impl', 'pr-opened', 'abc', false],
    ['impl', 'pr-opened', '#12', true],
    ['impl', 'pr-opened', '12', true],
    ['refresh', 'refreshed', 'clean', true],
    ['refresh', 'refreshed', 'resolved', true],
    ['refresh', 'refreshed', 'other', false],
    ['refresh', 'refreshed', undefined, false],
    ['refresh', 'escalated', undefined, true],
    ['plan', 'plan-written', undefined, true],
    ['review', 'approved', undefined, true],
  ] as const)('%s %s with arg %s records: %s', (mode, token, arg, records) => {
    const outcome = run(mode, token, arg)
    expect(outcome.records).toHaveLength(records ? 1 : 0)
    expect(outcome.result.isError === true).toBe(!records)
  })

  it('trims the arg and records null when it is blank', () => {
    expect(run('impl', 'pr-opened', ' #12 ').records).toEqual([{ kind: 'handback', token: 'pr-opened', arg: '#12' }])
    expect(run('plan', 'plan-written', '  ').records).toEqual([{ kind: 'handback', token: 'plan-written', arg: null }])
  })
})

describe('handbackToolDefinitions', () => {
  const sdk = { tool: (name: string) => ({ name }) } as never

  it('gives a plan session a hand-back only when a stronger model is offered, and the other stages always', () => {
    expect(handbackToolDefinitions(sdk, 'plan', () => undefined)).toEqual([{ name: 'report_blocked' }])
    expect(handbackToolDefinitions(sdk, 'plan', () => undefined, true)).toEqual([{ name: 'handback' }, { name: 'report_blocked' }])
    expect(handbackToolDefinitions(sdk, 'impl', () => undefined)).toEqual([{ name: 'handback' }, { name: 'report_blocked' }])
  })
})

describe('report_blocked handler', () => {
  it.each([
    [{ reason: 'no access' }, { kind: 'blocked', reason: 'no access', command: null }],
    [{ reason: 'denied', command: 'gh api x' }, { kind: 'blocked', reason: 'denied', command: 'gh api x' }],
  ])('records %j', (input, expected) => {
    const records: PendingRecord[] = []
    const result = reportBlockedHandler((record) => records.push(record))(input)
    expect(records).toEqual([expected])
    expect(result.isError).toBeUndefined()
  })
})
