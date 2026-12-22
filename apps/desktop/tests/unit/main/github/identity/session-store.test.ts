import { describe, expect, it } from 'vitest'
import { createSessionStore, refreshTokenExpired, userTokenExpired } from '@/main/github/identity/session-store'
import { createSecretStore } from '@/main/platform/secrets'
import { createFakeClock, createFakeFs, fakeCipher } from '../../../../support/fake-platform'
import type { GithubSession } from '@/types/identity'

const NOW = new Date('2026-01-01T12:00:00.000Z')
const FUTURE = new Date(NOW.getTime() + 3_600_000).toISOString() // 1h later
const PAST = new Date(NOW.getTime() - 3_600_000).toISOString() // 1h earlier

const FILE = '/data/secrets.json'

const VALID_SESSION: GithubSession = {
  userToken: 'ghu_abc',
  refreshToken: 'ghr_xyz',
  userTokenExpiresAt: FUTURE,
  refreshTokenExpiresAt: FUTURE,
  login: 'octo-operator',
  userId: 1,
}

function makeStore(options: { available?: boolean; backend?: 'basic_text' | 'gnome_libsecret' | 'unknown' } = {}) {
  const fs = createFakeFs()
  const cipher = fakeCipher({ backend: options.backend ?? 'gnome_libsecret', available: options.available ?? true })
  const secrets = createSecretStore({ fs, file: FILE, cipher })
  const clock = createFakeClock(NOW)
  return { store: createSessionStore({ secrets, clock }), secrets }
}

describe('userTokenExpired', () => {
  it.each([
    ['expired when expiresAt equals now', { ...VALID_SESSION, userTokenExpiresAt: NOW.toISOString() }, true],
    ['expired when expiresAt is in the past', { ...VALID_SESSION, userTokenExpiresAt: PAST }, true],
    ['valid when expiresAt is in the future', VALID_SESSION, false],
  ] as const)('%s', (_name, session, expected) => {
    expect(userTokenExpired(session, NOW)).toBe(expected)
  })
})

describe('refreshTokenExpired', () => {
  it.each([
    ['expired when expiresAt equals now', { ...VALID_SESSION, refreshTokenExpiresAt: NOW.toISOString() }, true],
    ['expired when expiresAt is in the past', { ...VALID_SESSION, refreshTokenExpiresAt: PAST }, true],
    ['valid when expiresAt is in the future', VALID_SESSION, false],
  ] as const)('%s', (_name, session, expected) => {
    expect(refreshTokenExpired(session, NOW)).toBe(expected)
  })
})

describe('createSessionStore.read', () => {
  it('returns null when no session is stored', async () => {
    const { store } = makeStore()
    expect(await store.read(NOW)).toBeNull()
  })

  it('returns unavailable when cipher is not available', async () => {
    const { store } = makeStore({ available: false })
    expect(await store.read(NOW)).toBe('unavailable')
  })

  it('returns unavailable on a plaintext backend', async () => {
    const { store } = makeStore({ backend: 'basic_text' })
    expect(await store.read(NOW)).toBe('unavailable')
  })

  it('returns the session after a successful write', async () => {
    const { store } = makeStore()
    await store.write(VALID_SESSION)
    expect(await store.read(NOW)).toEqual(VALID_SESSION)
  })

  it('returns null on malformed JSON', async () => {
    const fs = createFakeFs()
    const cipher = fakeCipher()
    const secrets = createSecretStore({ fs, file: FILE, cipher })
    // Write raw garbage via secrets to simulate a corrupted entry
    await secrets.write('github-session', '{ not json !')
    const store = createSessionStore({ secrets, clock: createFakeClock(NOW) })
    expect(await store.read(NOW)).toBeNull()
  })

  it('returns null when the stored object fails the schema', async () => {
    const { store, secrets } = makeStore()
    await secrets.write('github-session', JSON.stringify({ login: 'x' /* missing required fields */ }))
    expect(await store.read(NOW)).toBeNull()
  })
})

describe('createSessionStore.remove', () => {
  it('clears a stored session', async () => {
    const { store } = makeStore()
    await store.write(VALID_SESSION)
    await store.remove()
    expect(await store.read(NOW)).toBeNull()
  })
})
