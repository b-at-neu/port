import { describe, expect, it } from 'vitest'
import { runLinear, type LinearContext } from '@/main/linear/client'
import { createLinearSetupGate } from '@/main/linear/setup-gate'
import type { LinearHttpResult, LinearSetupSubject } from '@/types/linear'
import { resolveDisplayVocabulary } from '@/utils/labels/display'
import { z } from 'zod'

const rateLimit = { remaining: null, resetAt: null }
const NAMES = ['Planning', 'Implementing', 'Reviewing', 'Revising', 'Approved']
const GOOD = {
  teams: { nodes: [{ id: 't', key: 'ENG', name: 'Eng', states: { nodes: NAMES.map((name) => ({ id: name, name, type: 'started' })), pageInfo: { hasNextPage: false } } }] },
  issueLabels: { nodes: ['Port', 'Needs you'].map((name) => ({ id: name, name, isGroup: false, team: null })) },
}
const MISSING = { ...GOOD, issueLabels: { nodes: [] } }

function rig(subjectStates: Record<string, string> = {}) {
  let now = 0
  let requests = 0
  let reply: LinearHttpResult = { ok: true, data: GOOD, rateLimit }
  const base: LinearContext & { clock: { now: () => Date } } = {
    env: { LINEAR_API_KEY: 'key' },
    secrets: { read: () => Promise.resolve({ ok: true, value: null }), canStore: () => null, write: () => Promise.resolve({ ok: true }), remove: () => Promise.resolve({ ok: true }) },
    // The automation read fails, which only ever warns.
    linearHttp: (request) => {
      requests += 1
      return Promise.resolve(request.query.includes('GitAutomation') ? { ok: false, kind: 'graphql', message: 'no field', resetAt: null } : reply)
    },
    clock: { now: () => new Date(now) },
  }
  const gate = createLinearSetupGate(base)
  const subject = (states = subjectStates): LinearSetupSubject => ({ tracker: 'linear', ticketPrefix: 'ENG', displayVocabulary: resolveDisplayVocabulary({ tracker: 'linear', states }) })
  return {
    gate,
    subject,
    checks: () => requests,
    advance: (ms: number) => {
      now += ms
    },
    reply: (next: LinearHttpResult) => {
      reply = next
    },
    callThrough: (next: LinearHttpResult) => {
      reply = next
      return runLinear({ ...base, linearSetup: gate }, 'query X { x }', {}, z.unknown())
    },
  }
}

const ok = (data: unknown): LinearHttpResult => ({ ok: true, data, rateLimit })

describe('createLinearSetupGate', () => {
  it('does not check a GitHub repository', async () => {
    const t = rig()
    expect(await t.gate.verdict({ ...t.subject(), tracker: 'github' })).toBeNull()
    expect(t.checks()).toBe(0)
  })

  it('reuses a passed result until invalidated', async () => {
    const t = rig()
    await t.gate.verdict(t.subject())
    const first = t.checks()
    await t.gate.verdict(t.subject())
    expect(t.checks()).toBe(first)
    t.gate.invalidate()
    await t.gate.verdict(t.subject())
    expect(t.checks()).toBeGreaterThan(first)
  })

  it.each([
    ['failed', ok(MISSING), 5 * 60_000],
    ['unavailable', { ok: false, kind: 'timeout', message: 'slow', resetAt: null }, 60_000],
  ] as const)('re-checks a %s result once it expires', async (kind, reply, ttl) => {
    const t = rig()
    t.reply(reply)
    expect((await t.gate.verdict(t.subject()))?.kind).toBe(kind)
    const first = t.checks()
    t.advance(ttl - 1)
    await t.gate.verdict(t.subject())
    expect(t.checks()).toBe(first)
    t.advance(1)
    await t.gate.verdict(t.subject())
    expect(t.checks()).toBeGreaterThan(first)
  })

  it('re-checks when a vocabulary name changes', async () => {
    const t = rig()
    await t.gate.verdict(t.subject())
    const first = t.checks()
    await t.gate.verdict(t.subject({ reviewing: 'In Review' }))
    expect(t.checks()).toBeGreaterThan(first)
  })

  it('shares one check between concurrent callers', async () => {
    const t = rig()
    await Promise.all([t.gate.verdict(t.subject()), t.gate.verdict(t.subject())])
    const concurrent = t.checks()
    const solo = rig()
    await solo.gate.verdict(solo.subject())
    expect(concurrent).toBe(solo.checks())
  })

  it.each([
    ['unauthenticated', true],
    ['forbidden', true],
    ['graphql', true],
    ['unparseable', true],
    ['timeout', false],
  ])('failed(%s) forces a re-check: %s', async (kind, forces) => {
    const t = rig()
    await t.gate.verdict(t.subject())
    const first = t.checks()
    t.gate.failed(kind)
    await t.gate.verdict(t.subject())
    expect(t.checks() > first).toBe(forces)
  })

  it('re-checks after a Linear call through the app context is rejected', async () => {
    const t = rig()
    await t.gate.verdict(t.subject())
    const first = t.checks()
    await t.callThrough({ ok: false, kind: 'unauthenticated', message: 'revoked', resetAt: null })
    await t.gate.verdict(t.subject())
    expect(t.checks()).toBeGreaterThan(first + 1)
  })
})
