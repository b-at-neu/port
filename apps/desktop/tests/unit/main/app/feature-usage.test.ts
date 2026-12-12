import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { featureUsage, succeeded, UNTRACKED_MUTATIONS } from '@/main/app/feature-usage'
import { actions, type AnyAction } from '@/main/app/router'
import { runAction } from '@/main/app/run-action'
import { defineAction } from '@/main/app/define'
import { ACTION_NAME } from '@/utils/telemetry/properties'
import { createTestContext } from '../../../support/context'
import { recordingTelemetry } from '../../../support/telemetry'

const untracked: readonly string[] = UNTRACKED_MUTATIONS

describe('feature usage policy', () => {
  it('names every router action in the catalog shape', () => {
    for (const action of actions) expect(action.name, action.name).toMatch(ACTION_NAME)
  })

  it('tracks exactly the mutations outside the exclusion list', () => {
    for (const action of actions) {
      const expected = action.kind === 'mutation' && !untracked.includes(action.name)
      expect(featureUsage(action, true) !== null, action.name).toBe(expected)
    }
  })

  it('keeps the exclusion list explicit', () => {
    for (const name of UNTRACKED_MUTATIONS) {
      expect(actions.find((action) => action.name === name)?.kind, name).toBe('mutation')
    }
    expect(new Set(UNTRACKED_MUTATIONS).size).toBe(UNTRACKED_MUTATIONS.length)
  })
})

describe('succeeded', () => {
  it('is false only for an { ok: false } reply', () => {
    expect(succeeded({ ok: false, message: 'no' })).toBe(false)
    expect(succeeded({ ok: true })).toBe(true)
    expect(succeeded(undefined)).toBe(true)
    expect(succeeded([])).toBe(true)
    expect(succeeded({ status: 'x' })).toBe(true)
  })
})

describe('runAction', () => {
  /** A stand-in the router never registered, so its name and kind are the test's own. */
  const routed = (action: unknown) => action as AnyAction
  const write = (reply: () => unknown) => routed(defineAction({ name: 'test.write', kind: 'mutation', input: z.strictObject({ secret: z.string() }), run: reply }))
  const setup = () => {
    const telemetry = recordingTelemetry()
    return { telemetry, ctx: createTestContext({ telemetry }) }
  }

  it('records one feature_used with ok true', async () => {
    const { ctx, telemetry } = setup()
    await runAction(ctx, write(() => ({ ok: true })), { secret: 'value' })
    expect(telemetry.sent.map((sent) => sent.event)).toEqual(['feature_used'])
    expect(telemetry.sent[0]?.props).toMatchObject({ action: 'test.write', kind: 'mutation', ok: true })
  })

  it('records ok false for a typed failure reply', async () => {
    const { ctx, telemetry } = setup()
    await runAction(ctx, write(() => ({ ok: false, message: 'no' })), { secret: 'value' })
    expect(telemetry.sent[0]?.props.ok).toBe(false)
  })

  it('records ok false and rethrows when the action throws', async () => {
    const { ctx, telemetry } = setup()
    await expect(runAction(ctx, write(() => { throw new Error('boom') }), { secret: 'value' })).rejects.toThrow('boom')
    expect(telemetry.sent[0]?.props.ok).toBe(false)
  })

  it('records ok false for invalid input and sends only action, kind and ok', async () => {
    const { ctx, telemetry } = setup()
    await expect(runAction(ctx, write(() => ({ ok: true })), { secret: 1 })).rejects.toThrow()
    const props = telemetry.sent[0]?.props ?? {}
    expect(props.ok).toBe(false)
    expect(Object.keys(props)).toEqual(expect.arrayContaining(['action', 'kind', 'ok']))
    expect(JSON.stringify(props)).not.toContain('secret')
  })

  it('records nothing for a query or an untracked mutation', async () => {
    const { ctx, telemetry } = setup()
    const query = routed(defineAction({ name: 'test.read', kind: 'query', input: z.strictObject({}), run: () => 1 }))
    const poll = routed(defineAction({ name: 'transcript.tailPoll', kind: 'mutation', input: z.strictObject({}), run: () => 1 }))
    await runAction(ctx, query, {})
    await runAction(ctx, poll, {})
    expect(telemetry.sent).toEqual([])
  })
})
