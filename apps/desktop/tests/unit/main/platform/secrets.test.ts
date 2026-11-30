import { describe, expect, it } from 'vitest'
import { createSecretStore } from '@/main/platform/secrets'
import { createFakeFs, fakeCipher } from '../../../support/fake-platform'
import type { SecretBackend } from '@/types/linear'

const FILE = '/data/secrets.json'
const KEY = 'lin_api_PLAINTEXT'

function setup(options: { backend?: SecretBackend; available?: boolean } = {}) {
  const fs = createFakeFs()
  const store = createSecretStore({ fs, file: FILE, cipher: fakeCipher(options) })
  return { fs, store }
}

describe('guard', () => {
  it.each([
    ['basic_text', true, 'plaintext-backend'],
    ['unknown', true, 'unknown-backend'],
    ['gnome_libsecret', false, 'encryption-unavailable'],
  ] as const)('%s (available %s) refuses read and write but allows remove → %s', async (backend, available, kind) => {
    const { store } = setup({ backend, available })
    expect(await store.read('a')).toMatchObject({ ok: false, kind })
    expect(await store.write('a', KEY)).toMatchObject({ ok: false, kind })
    expect(await store.remove('a')).toEqual({ ok: true })
  })
})

describe('storage', () => {
  it('round-trips and never writes the plaintext', async () => {
    const { fs, store } = setup()
    expect(await store.read('a')).toEqual({ ok: true, value: null })
    expect(await store.write('a', KEY)).toEqual({ ok: true })
    expect(await store.read('a')).toEqual({ ok: true, value: KEY })
    const text = await fs.readText(FILE)
    expect(text.ok && text.value).not.toContain(KEY)
  })

  it('removes an entry', async () => {
    const { store } = setup()
    await store.write('a', KEY)
    await store.remove('a')
    expect(await store.read('a')).toEqual({ ok: true, value: null })
  })

  it('reports a throwing decrypt as undecryptable', async () => {
    const { fs, store } = setup()
    await fs.writeJsonAtomic(FILE, { version: 1, entries: { a: { ciphertext: 'bm90LWVuYw==', backend: 'os', savedAt: 'now' } } })
    expect(await store.read('a')).toMatchObject({ ok: false, kind: 'undecryptable' })
  })

  it('never overwrites a malformed file', async () => {
    const { fs, store } = setup()
    await fs.writeText(FILE, '{ nope')
    expect(await store.read('a')).toMatchObject({ ok: false, kind: 'store-unreadable' })
    expect(await store.write('a', KEY)).toMatchObject({ ok: false, kind: 'store-unreadable' })
    const text = await fs.readText(FILE)
    expect(text).toEqual({ ok: true, value: '{ nope' })
  })
})
