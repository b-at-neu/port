import { describe, expect, it } from 'vitest'
import { linearKeyStatus, resolveLinearKey } from '@/main/linear/credential'
import { saveLinearKey } from '@/main/features/linear/resolve'
import { createLinearSetupGate } from '@/main/linear/setup-gate'
import { createFakeFs, fakeCipher } from '../../../support/fake-platform'
import { createSecretStore } from '@/main/platform/secrets'
import type { SecretBackend } from '@/types/linear'

const FILE = '/data/secrets.json'

async function ctx(options: { backend?: SecretBackend; stored?: string; corrupt?: boolean; env?: string }) {
  const fs = createFakeFs()
  const cipher = fakeCipher({ backend: options.backend ?? 'gnome_libsecret' })
  const secrets = createSecretStore({ fs, file: FILE, cipher })
  if (options.stored !== undefined) await secrets.write('linear.apiKey', options.stored)
  if (options.corrupt === true) await fs.writeText(FILE, '{ nope')
  const fresh = createSecretStore({ fs, file: FILE, cipher })
  return { secrets: fresh, env: options.env === undefined ? {} : { LINEAR_API_KEY: options.env } }
}

describe('resolveLinearKey', () => {
  it.each([
    ['stored key wins over env', { stored: 'S', env: 'E' }, { ok: true, key: 'S', source: 'stored' }],
    ['env when nothing is stored', { env: 'E' }, { ok: true, key: 'E', source: 'env' }],
    ['blank env is missing', { env: '  ' }, { ok: false, kind: 'missing' }],
    ['nothing at all is missing', {}, { ok: false, kind: 'missing' }],
    ['plaintext backend falls back to env', { backend: 'basic_text', env: 'E' }, { ok: true, key: 'E', source: 'env' }],
    ['unknown backend falls back to env', { backend: 'unknown', env: 'E' }, { ok: true, key: 'E', source: 'env' }],
    ['plaintext backend without env is refused', { backend: 'basic_text' }, { ok: false, kind: 'plaintext-backend' }],
    ['unreadable store fails closed even with env', { corrupt: true, env: 'E' }, { ok: false, kind: 'store-unreadable' }],
  ] as const)('%s', async (_name, options, expected) => {
    expect(await resolveLinearKey(await ctx(options))).toMatchObject(expected)
  })

  it('fails closed when the stored key cannot be decrypted, even with env', async () => {
    const fs = createFakeFs()
    await fs.writeJsonAtomic(FILE, { version: 1, entries: { 'linear.apiKey': { ciphertext: 'bm90LWVuYw==', backend: 'os', savedAt: 'now' } } })
    const secrets = createSecretStore({ fs, file: FILE, cipher: fakeCipher() })
    expect(await resolveLinearKey({ secrets, env: { LINEAR_API_KEY: 'E' } })).toMatchObject({ ok: false, kind: 'undecryptable' })
  })
})

describe('saveLinearKey', () => {
  it.each([
    ['plaintext', 'basic_text', 'plaintext-backend'],
    ['unknown', 'unknown', 'unknown-backend'],
  ] as const)('refuses on a %s backend before any request', async (_name, backend, kind) => {
    const { secrets } = await ctx({ backend })
    const requests: unknown[] = []
    const linearHttp = (request: unknown) => {
      requests.push(request)
      return Promise.reject(new Error('unexpected request'))
    }
    expect(await saveLinearKey({ secrets, env: {}, linearHttp, linearSetup: createLinearSetupGate({ secrets, env: {}, linearHttp, clock: { now: () => new Date() } }) }, 'KEY')).toMatchObject({ ok: false, kind })
    expect(requests).toEqual([])
  })
})

describe('linearKeyStatus', () => {
  it('reports the source and never the key', async () => {
    const status = await linearKeyStatus(await ctx({ stored: 'S' }))
    expect(status).toEqual({ source: 'stored', refusal: null })
  })

  it('reports the refusal', async () => {
    const status = await linearKeyStatus(await ctx({}))
    expect(status.refusal?.kind).toBe('missing')
  })
})
