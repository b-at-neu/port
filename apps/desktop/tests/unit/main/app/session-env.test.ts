import { describe, expect, it, vi } from 'vitest'
import { sessionEnvFor } from '@/main/app/session-env'
import type { TokenBridge } from '@/types/token-bridge'
import type { PlatformFs, WhichEnv, WhichResult } from '@/types/platform'
import type { SecretStore } from '@/types/linear'

function makeFs(repo: string | null = 'acme/my-repo', tracker: string | null = null): Pick<PlatformFs, 'readJson' | 'ensureDir'> {
  const value: Record<string, unknown> = {}
  if (repo !== null) value['repo'] = repo
  if (tracker !== null) value['tracker'] = tracker
  return {
    readJson: vi.fn().mockResolvedValue(repo !== null || tracker !== null ? { ok: true, value } : { ok: false, kind: 'not-found', message: 'x' }),
    ensureDir: vi.fn().mockResolvedValue({ ok: true }),
  }
}

function makeSecrets(key: string | null): SecretStore {
  return {
    read: vi.fn().mockResolvedValue(key !== null ? { ok: true, value: key } : { ok: true, value: null }),
    canStore: vi.fn().mockReturnValue(null),
    write: vi.fn(),
    remove: vi.fn(),
  }
}

function makeWhich(ghPath = '/usr/bin/gh', nodePath = '/usr/bin/node'): (command: string) => Promise<WhichResult> {
  return vi.fn((cmd: string) => {
    if (cmd === 'gh') return Promise.resolve({ ok: true as const, path: ghPath })
    if (cmd === 'node') return Promise.resolve({ ok: true as const, path: nodePath })
    return Promise.resolve({ ok: false as const, kind: 'not-found' as const, command: cmd, searched: [] as const })
  })
}

function makeBridge(url = 'http://127.0.0.1:9999', secret = 'sec-abc'): TokenBridge {
  return { url, secretFor: vi.fn().mockReturnValue(secret), close: vi.fn().mockResolvedValue(undefined) }
}

const BASE_ENV: WhichEnv = { PATH: '/usr/bin:/bin', HOME: '/home/user' }
const BIN = '/app/bin/bridge'
const USER_DATA = '/home/user/.config/port'

describe('sessionEnvFor', () => {
  it('returns null when neither Linear nor bridge applies', async () => {
    const ctx = { fs: makeFs(null) as PlatformFs, secrets: makeSecrets(null), which: makeWhich(), env: BASE_ENV, bin: BIN, userData: USER_DATA }
    const result = await sessionEnvFor(ctx, makeBridge(), '/repo')
    expect(result).toBeNull()
  })

  it('merges bridge env over ctx.env for a GitHub repo', async () => {
    const ctx = { fs: makeFs('acme/my-repo') as PlatformFs, secrets: makeSecrets(null), which: makeWhich(), env: BASE_ENV, bin: BIN, userData: USER_DATA }
    const bridge = makeBridge('http://127.0.0.1:1234', 'bridge-secret')
    const result = await sessionEnvFor(ctx, bridge, '/repo')
    expect(result).not.toBeNull()
    expect(result?.PATH).toContain(BIN)
    expect(result?.PORT_TOKEN_BRIDGE_URL).toBe('http://127.0.0.1:1234')
    expect(result?.PORT_TOKEN_BRIDGE_SECRET).toBe('bridge-secret')
    expect(result?.HOME).toBe('/home/user')
  })

  it('merges both Linear key and bridge vars for a Linear+GitHub repo', async () => {
    const ctx = { fs: makeFs('acme/my-repo', 'linear') as PlatformFs, secrets: makeSecrets('lin_key_xyz'), which: makeWhich(), env: BASE_ENV, bin: BIN, userData: USER_DATA }
    const result = await sessionEnvFor(ctx, makeBridge(), '/repo')
    expect(result?.LINEAR_API_KEY).toBe('lin_key_xyz')
    expect(result?.PORT_TOKEN_BRIDGE_URL).toBe('http://127.0.0.1:9999')
    expect(result?.HOME).toBe('/home/user')
  })

  it('bridge delta owns PATH; Linear delta does not collide', async () => {
    const ctx = { fs: makeFs('acme/r', 'linear') as PlatformFs, secrets: makeSecrets('lin_key'), which: makeWhich(), env: BASE_ENV, bin: BIN, userData: USER_DATA }
    const result = await sessionEnvFor(ctx, makeBridge(), '/repo')
    expect(result?.PATH).toContain(BIN)
    expect(result?.LINEAR_API_KEY).toBe('lin_key')
  })

  it('returns env spread over ctx.env, not null, when only bridge applies', async () => {
    const ctx = { fs: makeFs('acme/r') as PlatformFs, secrets: makeSecrets(null), which: makeWhich(), env: { ...BASE_ENV, EXTRA: 'x' }, bin: BIN, userData: USER_DATA }
    const result = await sessionEnvFor(ctx, makeBridge(), '/repo')
    expect(result?.EXTRA).toBe('x')
  })
})
