import { describe, expect, it, vi } from 'vitest'
import { sessionEnvFor, type SessionEnvCtx } from '@/main/app/session-env'
import type { TokenBridge } from '@/types/token-bridge'
import type { PlatformFs, WhichEnv, WhichResult } from '@/types/platform'
import type { SecretStore } from '@/types/linear'
import type { RepoId } from '@/utils/repos'

/** What the session's checkout says, which is branch content. */
function makeFs(tracker: string | null = null): PlatformFs {
  const value = { repo: 'other/branch-repo', ...(tracker === null ? {} : { tracker }) }
  return {
    readJson: vi.fn().mockResolvedValue({ ok: true, value }),
    ensureDir: vi.fn().mockResolvedValue({ ok: true }),
  } as Pick<PlatformFs, 'readJson' | 'ensureDir'> as PlatformFs
}

function makeSecrets(key: string | null): SecretStore {
  return {
    read: vi.fn().mockResolvedValue({ ok: true, value: key }),
    canStore: vi.fn().mockReturnValue(null),
    write: vi.fn(),
    remove: vi.fn(),
  }
}

const which = (command: string): Promise<WhichResult> => Promise.resolve({ ok: true, path: `/usr/bin/${command}` })

const repos = {
  list: vi.fn().mockResolvedValue({ ok: true, repositories: [{ id: 'r1', path: '/repo', state: 'ready', config: { owner: 'acme', name: 'my-repo' } }] }),
} as unknown as SessionEnvCtx['repos']

const REGISTERED = 'r1' as RepoId

function makeBridge(): TokenBridge {
  return { ready: Promise.resolve('http://127.0.0.1:9999'), secretFor: vi.fn().mockReturnValue('sec-abc'), close: vi.fn().mockResolvedValue(undefined) }
}

const BASE_ENV: WhichEnv = { PATH: '/usr/bin:/bin', HOME: '/home/user' }

function makeCtx(tracker: string | null = null, key: string | null = null): SessionEnvCtx {
  return { fs: makeFs(tracker), secrets: makeSecrets(key), which, env: BASE_ENV, repos, bin: '/app/bin/bridge', userData: '/home/user/.config/port' }
}

describe('sessionEnvFor', () => {
  it('returns null when neither Linear nor bridge applies', async () => {
    expect(await sessionEnvFor(makeCtx(), makeBridge(), '/elsewhere', null)).toBeNull()
  })

  it('scopes the bridge to the registered repository, not the checkout config', async () => {
    const secretFor = vi.fn().mockReturnValue('sec-abc')
    const result = await sessionEnvFor(makeCtx(), { ...makeBridge(), secretFor }, '/repo', REGISTERED)
    expect(secretFor).toHaveBeenCalledWith({ owner: 'acme', name: 'my-repo' })
    expect(result?.PORT_TOKEN_BRIDGE_SECRET).toBe('sec-abc')
    expect(result?.HOME).toBe('/home/user')
  })

  it.each([
    ['the registry cannot be read', { ok: false }],
    ['the repository is no longer ready', { ok: true, repositories: [] }],
  ])('fails closed when %s', async (_case, listed) => {
    const unresolved = { list: vi.fn().mockResolvedValue(listed) } as unknown as SessionEnvCtx['repos']
    const env: WhichEnv = { ...BASE_ENV, GH_TOKEN: 'operator', PORT_TOKEN_BRIDGE_SECRET: 'inherited' }
    const result = await sessionEnvFor({ ...makeCtx(), env, repos: unresolved }, makeBridge(), '/repo', REGISTERED)
    expect(result?.GH_TOKEN).toBe('port-token-bridge-required')
    expect(result?.PORT_TOKEN_BRIDGE_SECRET).toBeUndefined()
    expect(result?.GIT_CONFIG_VALUE_0).toBe('')
  })

  it('merges both Linear key and bridge vars for a Linear+GitHub repo', async () => {
    const result = await sessionEnvFor(makeCtx('linear', 'lin_key_xyz'), makeBridge(), '/repo', REGISTERED)
    expect(result?.LINEAR_API_KEY).toBe('lin_key_xyz')
    expect(result?.PORT_TOKEN_BRIDGE_URL).toBe('http://127.0.0.1:9999')
    expect(result?.PATH).toContain('/app/bin/bridge')
  })
})
