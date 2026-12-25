import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { bridgeSessionEnv } from '@/main/github/bridge/session-env'
import type { TokenBridge } from '@/types/token-bridge'
import type { PlatformFs, WhichEnv, WhichResult } from '@/types/platform'

function makeFsOk(repo: string | null = 'acme/my-repo'): Pick<PlatformFs, 'readJson' | 'ensureDir'> {
  return {
    readJson: vi.fn().mockResolvedValue(repo !== null ? { ok: true, value: { repo } } : { ok: false, kind: 'not-found', message: 'x' }),
    ensureDir: vi.fn().mockResolvedValue({ ok: true }),
  }
}

function makeWhich(ghPath = '/usr/bin/gh', nodePath = '/usr/bin/node'): (command: string) => Promise<WhichResult> {
  return vi.fn((cmd: string) => {
    if (cmd === 'gh') return Promise.resolve({ ok: true as const, path: ghPath })
    if (cmd === 'node') return Promise.resolve({ ok: true as const, path: nodePath })
    return Promise.resolve({ ok: false as const, kind: 'not-found' as const, command: cmd, searched: [] as const })
  })
}

const BIN = '/app/resources/bin/bridge'
const USER_DATA = '/home/user/.config/port'

function makeBridge(url = 'http://127.0.0.1:9999', secret = 'sec-abc'): TokenBridge {
  return {
    url,
    secretFor: vi.fn().mockReturnValue(secret),
    close: vi.fn().mockResolvedValue(undefined),
  }
}

describe('bridgeSessionEnv', () => {
  it('returns null when the config file is missing', async () => {
    const ctx = { fs: makeFsOk(null) as PlatformFs, which: makeWhich(), env: {} as WhichEnv, bin: BIN, userData: USER_DATA }
    const result = await bridgeSessionEnv(ctx, makeBridge(), '/repo')
    expect(result).toBeNull()
  })

  it('returns null when the repo field is not a string', async () => {
    const fs: Pick<PlatformFs, 'readJson' | 'ensureDir'> = { readJson: vi.fn().mockResolvedValue({ ok: true, value: { repo: 42 } }), ensureDir: vi.fn().mockResolvedValue({ ok: true }) }
    const ctx = { fs: fs as PlatformFs, which: makeWhich(), env: {} as WhichEnv, bin: BIN, userData: USER_DATA }
    expect(await bridgeSessionEnv(ctx, makeBridge(), '/repo')).toBeNull()
  })

  it('returns null when the slug has no slash', async () => {
    const ctx = { fs: makeFsOk('no-slash') as PlatformFs, which: makeWhich(), env: {} as WhichEnv, bin: BIN, userData: USER_DATA }
    expect(await bridgeSessionEnv(ctx, makeBridge(), '/repo')).toBeNull()
  })

  it('returns null when the slug has multiple slashes', async () => {
    const ctx = { fs: makeFsOk('a/b/c') as PlatformFs, which: makeWhich(), env: {} as WhichEnv, bin: BIN, userData: USER_DATA }
    expect(await bridgeSessionEnv(ctx, makeBridge(), '/repo')).toBeNull()
  })

  it('prefixes PATH with the bridge bin dir', async () => {
    const ctx = { fs: makeFsOk() as PlatformFs, which: makeWhich(), env: { PATH: '/usr/bin:/bin' } as WhichEnv, bin: BIN, userData: USER_DATA }
    const delta = await bridgeSessionEnv(ctx, makeBridge(), '/repo')
    expect(delta?.PATH).toMatch(new RegExp(`^${BIN.replace(/\//g, '\\/')}`))
    expect(delta?.PATH).toContain('/usr/bin:/bin')
  })

  it('sets PORT_TOKEN_BRIDGE_URL and PORT_TOKEN_BRIDGE_SECRET', async () => {
    const bridge = makeBridge('http://127.0.0.1:1234', 'my-secret')
    const ctx = { fs: makeFsOk() as PlatformFs, which: makeWhich(), env: {} as WhichEnv, bin: BIN, userData: USER_DATA }
    const delta = await bridgeSessionEnv(ctx, bridge, '/repo')
    expect(delta?.PORT_TOKEN_BRIDGE_URL).toBe('http://127.0.0.1:1234')
    expect(delta?.PORT_TOKEN_BRIDGE_SECRET).toBe('my-secret')
  })

  it('sets PORT_REAL_GH to the resolved gh path', async () => {
    const ctx = { fs: makeFsOk() as PlatformFs, which: makeWhich('/opt/homebrew/bin/gh'), env: {} as WhichEnv, bin: BIN, userData: USER_DATA }
    const delta = await bridgeSessionEnv(ctx, makeBridge(), '/repo')
    expect(delta?.PORT_REAL_GH).toBe('/opt/homebrew/bin/gh')
  })

  it('omits PORT_REAL_GH when gh is not found', async () => {
    const which = vi.fn((cmd: string) => {
      if (cmd === 'gh') return Promise.resolve({ ok: false as const, kind: 'not-found' as const, command: 'gh', searched: [] })
      return Promise.resolve({ ok: true as const, path: '/usr/bin/node' })
    })
    const ctx = { fs: makeFsOk() as PlatformFs, which, env: {} as WhichEnv, bin: BIN, userData: USER_DATA }
    const delta = await bridgeSessionEnv(ctx, makeBridge(), '/repo')
    expect(delta?.PORT_REAL_GH).toBeUndefined()
  })

  it('sets GH_CONFIG_DIR to <userData>/bridge/gh-config', async () => {
    const ctx = { fs: makeFsOk() as PlatformFs, which: makeWhich(), env: {} as WhichEnv, bin: BIN, userData: USER_DATA }
    const delta = await bridgeSessionEnv(ctx, makeBridge(), '/repo')
    expect(delta?.GH_CONFIG_DIR).toBe(join(USER_DATA, 'bridge', 'gh-config'))
  })

  it('injects two GIT_CONFIG_* entries for the github.com credential helper', async () => {
    const ctx = { fs: makeFsOk() as PlatformFs, which: makeWhich('/usr/bin/gh', '/usr/bin/node'), env: {} as WhichEnv, bin: BIN, userData: USER_DATA }
    const delta = await bridgeSessionEnv(ctx, makeBridge(), '/repo')
    expect(delta?.GIT_CONFIG_COUNT).toBe('2')
    expect(delta?.GIT_CONFIG_KEY_0).toBe('credential.https://github.com.helper')
    expect(delta?.GIT_CONFIG_VALUE_0).toBe('')
    expect(delta?.GIT_CONFIG_KEY_1).toBe('credential.https://github.com.helper')
    expect(delta?.GIT_CONFIG_VALUE_1).toContain('node')
    expect(delta?.GIT_CONFIG_VALUE_1).toContain('git-credential-port.mjs')
    expect(delta?.GIT_CONFIG_VALUE_1).toMatch(/^!"/)
  })

  it('accumulates on top of a pre-existing GIT_CONFIG_COUNT', async () => {
    const ctx = { fs: makeFsOk() as PlatformFs, which: makeWhich(), env: { GIT_CONFIG_COUNT: '3' } as WhichEnv, bin: BIN, userData: USER_DATA }
    const delta = await bridgeSessionEnv(ctx, makeBridge(), '/repo')
    expect(delta?.GIT_CONFIG_COUNT).toBe('5')
    expect(delta?.GIT_CONFIG_KEY_3).toBe('credential.https://github.com.helper')
    expect(delta?.GIT_CONFIG_KEY_4).toBe('credential.https://github.com.helper')
  })

  it('omits GIT_CONFIG_* when node is not found', async () => {
    const which = vi.fn((cmd: string) => {
      if (cmd === 'node') return Promise.resolve({ ok: false as const, kind: 'not-found' as const, command: 'node', searched: [] })
      return Promise.resolve({ ok: true as const, path: '/usr/bin/gh' })
    })
    const ctx = { fs: makeFsOk() as PlatformFs, which, env: {} as WhichEnv, bin: BIN, userData: USER_DATA }
    const delta = await bridgeSessionEnv(ctx, makeBridge(), '/repo')
    expect(delta?.GIT_CONFIG_COUNT).toBeUndefined()
  })

  it('calls secretFor with the parsed owner and name', async () => {
    const secretFor = vi.fn().mockReturnValue('sec-abc')
    const ctx = { fs: makeFsOk('myorg/my-repo') as PlatformFs, which: makeWhich(), env: {} as WhichEnv, bin: BIN, userData: USER_DATA }
    await bridgeSessionEnv(ctx, { ...makeBridge(), secretFor }, '/repo')
    expect(secretFor).toHaveBeenCalledWith({ owner: 'myorg', name: 'my-repo' })
  })
})
