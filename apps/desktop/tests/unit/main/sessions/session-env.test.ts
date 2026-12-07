import { describe, expect, it } from 'vitest'
import { buildSessionOptions } from '@/main/sessions/hosting/options'
import { linearSessionEnv } from '@/main/linear/session-env'
import { createSecretStore } from '@/main/platform/secrets'
import { DEFAULT_SESSION_DEFAULTS } from '@/types/hosting'
import type { SecretBackend } from '@/types/linear'
import { createFakeFs, fakeCipher } from '../../../support/fake-platform'

const SECRETS_FILE = '/data/secrets.json'
const CONFIG = '/repo/.claude/port.config.json'

async function ctx(options: { config?: string; backend?: SecretBackend; stored?: string; env?: string }) {
  const fs = createFakeFs()
  const secrets = createSecretStore({ fs, file: SECRETS_FILE, cipher: fakeCipher({ backend: options.backend ?? 'gnome_libsecret' }) })
  if (options.stored !== undefined) await secrets.write('linear.apiKey', options.stored)
  if (options.config !== undefined) await fs.writeText(CONFIG, options.config)
  return { fs, secrets, env: { PATH: '/bin', ...(options.env === undefined ? {} : { LINEAR_API_KEY: options.env }) } }
}

const LINEAR = JSON.stringify({ tracker: 'linear' })

describe('linearSessionEnv', () => {
  it.each([
    ['a GitHub config', { config: JSON.stringify({ repo: 'o/r' }), stored: 'S' }],
    ['no config', { stored: 'S' }],
    ['an unparsable config', { config: '{ nope', stored: 'S' }],
    ['Linear with an env-only key', { config: LINEAR, env: 'E' }],
    ['Linear with no key', { config: LINEAR }],
    ['Linear on a plaintext backend', { config: LINEAR, backend: 'basic_text', stored: 'S' }],
  ] as const)('injects nothing for %s', async (_name, options) => {
    expect(await linearSessionEnv(await ctx(options), '/repo')).toBeNull()
  })

  it('carries the stored key and the inherited variables for a Linear repository', async () => {
    expect(await linearSessionEnv(await ctx({ config: LINEAR, stored: 'S' }), '/repo')).toEqual({ PATH: '/bin', LINEAR_API_KEY: 'S' })
  })
})

describe('buildSessionOptions env', () => {
  const base = { mode: { kind: 'fresh' as const }, cwd: '/repo', executablePath: '/bin/claude', canUseTool: () => Promise.reject(new Error('unused')), defaults: DEFAULT_SESSION_DEFAULTS, stage: null, flow: null }

  it('sets env only when one is passed', () => {
    expect('env' in buildSessionOptions({ ...base, env: null })).toBe(false)
    expect(buildSessionOptions({ ...base, env: { LINEAR_API_KEY: 'S' } }).env).toEqual({ LINEAR_API_KEY: 'S' })
  })
})
