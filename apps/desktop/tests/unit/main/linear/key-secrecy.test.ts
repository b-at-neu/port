import { inspect } from 'node:util'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { z } from 'zod'
import { linearSave } from '@/main/features/linear/actions/save'
import { saveLinearKey } from '@/main/features/linear/resolve'
import { runLinear } from '@/main/linear/client'
import { LINEAR_KEY_SECRET, type LinearKeyRefusalKind } from '@/main/linear/credential'
import { readTeam } from '@/main/linear/reads'
import { checkLinearSetup } from '@/main/linear/setup'
import { createLinearTransport } from '@/main/platform/linear-http'
import { createSecretStore } from '@/main/platform/secrets'
import { validateConfig } from '@/main/repos/config/schema'
import type { LinearFailureKind, LinearSetupSubject, SecretBackend } from '@/types/linear'
import { resolveDisplayVocabulary } from '@/utils/labels/display'
import { createFakeClock, createFakeFs, fakeCipher } from '../../../support/fake-platform'

const KEY = 'lin_api_SECRET_7f3c'
const FILE = '/data/secrets.json'
const MAX_BYTES = 1024

interface Reply {
  readonly status?: number
  readonly body?: string
}

const json = (value: unknown): string => JSON.stringify(value)
const VIEWER = json({ data: { viewer: { id: 'u1', name: 'Ada', email: 'ada@example.test', organization: { name: 'Acme', urlKey: 'acme' } } } })

const TRANSPORT_ROWS = {
  unauthenticated: { status: 401, body: json({ errors: [{ message: `bad key ${KEY}`, extensions: { code: 'AUTHENTICATION_ERROR' } }] }) },
  forbidden: { status: 403, body: json({ errors: [{ message: 'no', extensions: { code: 'FORBIDDEN', userPresentableMessage: `denied for ${KEY}` } }] }) },
  'rate-limited': { status: 429, body: `slow down ${KEY}` },
  network: new Error(`connect failed for ${KEY}`),
  graphql: { body: json({ errors: [{ message: `broken ${KEY}` }] }) },
  unparseable: { body: `not json ${KEY}` },
  timeout: Object.assign(new Error(`timed out ${KEY}`), { name: 'TimeoutError' }),
  'output-too-large': { body: KEY.repeat(Math.ceil(MAX_BYTES / KEY.length) + 1) },
} satisfies Record<LinearFailureKind, Reply | Error>

const CASES: readonly (readonly [string, LinearFailureKind, Reply | Error])[] = [
  ...(Object.entries(TRANSPORT_ROWS) as [LinearFailureKind, Reply | Error][]).map(([kind, reply]) => [kind, kind, reply] as const),
  ['network (502)', 'network', { status: 502, body: `bad gateway ${KEY}` }],
]

function fetchOf(reply: Reply | Error) {
  return (): ReturnType<Parameters<typeof createLinearTransport>[0]['fetch']> => {
    if (reply instanceof Error) return Promise.reject(reply)
    return Promise.resolve({ status: reply.status ?? 200, headers: { forEach: () => undefined }, text: () => Promise.resolve(reply.body ?? VIEWER) })
  }
}

interface Setup {
  readonly backend?: SecretBackend
  readonly available?: boolean
  readonly env?: Record<string, string>
  readonly reply?: Reply | Error
  readonly fs?: ReturnType<typeof createFakeFs>
}

function setup(options: Setup = {}) {
  const fs = options.fs ?? createFakeFs()
  const secrets = createSecretStore({ fs, file: FILE, cipher: fakeCipher({ backend: options.backend, available: options.available }) })
  const linearHttp = createLinearTransport({ fetch: fetchOf(options.reply ?? {}), now: () => 0, endpoint: 'https://example.test/graphql', timeoutMs: 1000, maxBytes: MAX_BYTES })
  const ctx = { secrets, env: options.env ?? {}, linearHttp, linearSetup: { verdict: () => Promise.resolve(null), run: () => Promise.reject(new Error('unscripted')), failed: () => undefined, invalidate: () => undefined }, clock: createFakeClock() }
  return { fs, secrets, ctx }
}

const subject: LinearSetupSubject = { tracker: 'linear', ticketPrefix: 'ENG', displayVocabulary: resolveDisplayVocabulary({ tracker: 'linear', states: {} }) }
const anySchema = z.object({ viewer: z.object({ id: z.string() }) })

let spies: MockInstance[] = []

beforeEach(() => {
  spies = [vi.spyOn(console, 'log'), vi.spyOn(console, 'info'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')]
})

afterEach(() => {
  for (const spy of spies) for (const call of spy.mock.calls) expect(inspect(call, { depth: null })).not.toContain(KEY)
  vi.restoreAllMocks()
})

describe('the transport taxonomy', () => {
  it.each(CASES)('keeps the key out of every result on %s', async (_name, kind, reply) => {
    const stored = setup({ reply })
    await stored.secrets.write(LINEAR_KEY_SECRET, KEY)
    const viaRun = await runLinear(stored.ctx, 'query { x }', {}, anySchema)
    expect(viaRun).toMatchObject({ ok: false, kind })
    expect(JSON.stringify(viaRun)).not.toContain(KEY)

    const viaSave = await saveLinearKey(setup({ reply }).ctx, KEY)
    expect(viaSave).toMatchObject({ ok: false, kind })
    expect(JSON.stringify(viaSave)).not.toContain(KEY)

    const viaCheck = await checkLinearSetup(stored.ctx, subject)
    expect(viaCheck.kind).not.toBe('passed')
    expect(JSON.stringify(viaCheck)).not.toContain(KEY)
  })

  it('reports a reply of the wrong shape as unparseable, without the key', async () => {
    const { ctx, secrets } = setup({ reply: { body: json({ data: { viewer: { id: KEY, extra: [KEY] } } }) } })
    await secrets.write(LINEAR_KEY_SECRET, KEY)
    const result = await runLinear(ctx, 'query { x }', {}, z.object({ viewer: z.string() }))
    expect(result).toMatchObject({ ok: false, kind: 'unparseable' })
    expect(JSON.stringify(result)).not.toContain(KEY)
  })
})

describe('the key refusals', () => {
  const REFUSALS = {
    'plaintext-backend': () => saveLinearKey(setup({ backend: 'basic_text' }).ctx, KEY),
    'unknown-backend': () => saveLinearKey(setup({ backend: 'unknown' }).ctx, KEY),
    'encryption-unavailable': () => saveLinearKey(setup({ available: false }).ctx, KEY),
    'store-unreadable': async () => {
      const fs = createFakeFs()
      await fs.writeText(FILE, '{ nope')
      return runLinear(setup({ fs, env: { LINEAR_API_KEY: KEY } }).ctx, 'query { x }', {}, anySchema)
    },
    undecryptable: async () => {
      const fs = createFakeFs()
      await fs.writeJsonAtomic(FILE, { version: 1, entries: { [LINEAR_KEY_SECRET]: { ciphertext: 'bm90LWVuYw==', backend: 'os', savedAt: 'now' } } })
      return runLinear(setup({ fs, env: { LINEAR_API_KEY: KEY } }).ctx, 'query { x }', {}, anySchema)
    },
    io: () => {
      const fs = { ...createFakeFs(), writeJsonAtomic: () => Promise.resolve({ ok: false as const, kind: 'io' as const, message: 'disk full' }) } as ReturnType<typeof createFakeFs>
      return saveLinearKey(setup({ fs }).ctx, KEY)
    },
    missing: () => runLinear(setup().ctx, 'query { x }', {}, anySchema),
  } satisfies Record<LinearKeyRefusalKind, () => Promise<unknown>>

  it.each(Object.entries(REFUSALS))('keeps the key out of the %s result', async (kind, run) => {
    const result = await run()
    expect(result).toMatchObject({ ok: false, kind })
    expect(JSON.stringify(result)).not.toContain(KEY)
  })
})

describe('the other failures', () => {
  it('keeps the key out of a missing team', async () => {
    const { ctx, secrets } = setup({ reply: { body: json({ data: { teams: { nodes: [] } } }) } })
    await secrets.write(LINEAR_KEY_SECRET, KEY)
    const result = await readTeam(ctx, 'ENG')
    expect(result).toMatchObject({ ok: false, kind: 'team-not-found' })
    expect(JSON.stringify(result)).not.toContain(KEY)
  })

  it.each([`${KEY} x`, `${KEY}${'k'.repeat(182)}`])('keeps the key out of a refused input (%#)', (apiKey) => {
    const parsed = linearSave.input.safeParse({ apiKey })
    expect(parsed.success).toBe(false)
    if (parsed.success) return
    expect(String(parsed.error)).not.toContain(KEY)
    expect(JSON.stringify(parsed.error.issues)).not.toContain(KEY)
  })
})

describe('at rest', () => {
  it('stores only ciphertext on disk', async () => {
    const { ctx, fs } = setup()
    expect(await saveLinearKey(ctx, KEY)).toMatchObject({ ok: true })
    const listed = await fs.list('/data')
    expect(listed.ok && listed.value.map((entry) => entry.name)).toEqual(['secrets.json'])
    const text = await fs.readText(FILE)
    expect(text.ok && text.value).not.toContain(KEY)
  })

  it('has no config field for the key', () => {
    expect(validateConfig({ repo: 'acme/widgets', linearApiKey: KEY }).violations.length).toBeGreaterThan(0)
  })
})
