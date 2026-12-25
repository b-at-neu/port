import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { bridgeSessionEnv } from '@/main/github/bridge/session-env'
import type { TokenBridge } from '@/types/token-bridge'
import type { PlatformFs, WhichEnv, WhichResult } from '@/types/platform'

const fs = { ensureDir: vi.fn().mockResolvedValue({ ok: true }) } as Pick<PlatformFs, 'ensureDir'> as PlatformFs

function makeWhich(ghPath = '/usr/bin/gh', nodePath = '/usr/bin/node'): (command: string) => Promise<WhichResult> {
  return vi.fn((cmd: string) => {
    if (cmd === 'gh') return Promise.resolve({ ok: true as const, path: ghPath })
    if (cmd === 'node') return Promise.resolve({ ok: true as const, path: nodePath })
    return Promise.resolve({ ok: false as const, kind: 'not-found' as const, command: cmd, searched: [] as const })
  })
}

function without(command: string): (command: string) => Promise<WhichResult> {
  return vi.fn((cmd: string) =>
    Promise.resolve(cmd === command ? { ok: false as const, kind: 'not-found' as const, command: cmd, searched: [] } : { ok: true as const, path: `/usr/bin/${cmd}` }),
  )
}

const BIN = '/app/resources/bin/bridge'
const USER_DATA = '/home/user/.config/port'
const REPO = { owner: 'acme', name: 'my-repo' }

function makeBridge(url: string | null = 'http://127.0.0.1:9999', secret = 'sec-abc'): TokenBridge {
  return {
    ready: Promise.resolve(url),
    secretFor: vi.fn().mockReturnValue(secret),
    close: vi.fn().mockResolvedValue(undefined),
  }
}

const makeCtx = (env: WhichEnv = {}, which = makeWhich()) => ({ fs, which, env, bin: BIN, userData: USER_DATA })

describe('bridgeSessionEnv', () => {
  it('prefixes PATH with the bridge bin dir', async () => {
    const delta = await bridgeSessionEnv(makeCtx({ PATH: '/usr/bin:/bin' }), makeBridge(), REPO)
    expect(delta.PATH?.startsWith(BIN)).toBe(true)
    expect(delta.PATH).toContain('/usr/bin:/bin')
  })

  it('sets PORT_TOKEN_BRIDGE_URL and PORT_TOKEN_BRIDGE_SECRET', async () => {
    const delta = await bridgeSessionEnv(makeCtx(), makeBridge('http://127.0.0.1:1234', 'my-secret'), REPO)
    expect(delta.PORT_TOKEN_BRIDGE_URL).toBe('http://127.0.0.1:1234')
    expect(delta.PORT_TOKEN_BRIDGE_SECRET).toBe('my-secret')
  })

  it('replaces an inherited GH_TOKEN with an invalid one, even when the bridge could not bind', async () => {
    const delta = await bridgeSessionEnv(makeCtx({ GH_TOKEN: 'operator' }), makeBridge(null), REPO)
    expect(delta.GH_TOKEN).toBe('port-token-bridge-required')
    expect(delta.PORT_TOKEN_BRIDGE_URL).toBeUndefined()
  })

  it('sets PORT_REAL_GH to the resolved gh path', async () => {
    const delta = await bridgeSessionEnv(makeCtx({}, makeWhich('/opt/homebrew/bin/gh')), makeBridge(), REPO)
    expect(delta.PORT_REAL_GH).toBe('/opt/homebrew/bin/gh')
  })

  it('omits PORT_REAL_GH when gh is not found', async () => {
    const delta = await bridgeSessionEnv(makeCtx({}, without('gh')), makeBridge(), REPO)
    expect(delta.PORT_REAL_GH).toBeUndefined()
  })

  it('sets GH_CONFIG_DIR to <userData>/bridge/gh-config', async () => {
    const delta = await bridgeSessionEnv(makeCtx(), makeBridge(), REPO)
    expect(delta.GH_CONFIG_DIR).toBe(join(USER_DATA, 'bridge', 'gh-config'))
  })

  it('injects two GIT_CONFIG_* entries for the github.com credential helper', async () => {
    const delta = await bridgeSessionEnv(makeCtx(), makeBridge(), REPO)
    expect(delta.GIT_CONFIG_COUNT).toBe('2')
    expect(delta.GIT_CONFIG_KEY_0).toBe('credential.https://github.com.helper')
    expect(delta.GIT_CONFIG_VALUE_0).toBe('')
    expect(delta.GIT_CONFIG_KEY_1).toBe('credential.https://github.com.helper')
    expect(delta.GIT_CONFIG_VALUE_1).toContain('git-credential-port.mjs')
    expect(delta.GIT_CONFIG_VALUE_1).toMatch(/^!"/)
  })

  it('accumulates on top of a pre-existing GIT_CONFIG_COUNT', async () => {
    const delta = await bridgeSessionEnv(makeCtx({ GIT_CONFIG_COUNT: '3' }), makeBridge(), REPO)
    expect(delta.GIT_CONFIG_COUNT).toBe('5')
    expect(delta.GIT_CONFIG_KEY_3).toBe('credential.https://github.com.helper')
    expect(delta.GIT_CONFIG_KEY_4).toBe('credential.https://github.com.helper')
  })

  it('still resets the operator credential helpers when node is not found', async () => {
    const delta = await bridgeSessionEnv(makeCtx({}, without('node')), makeBridge(), REPO)
    expect(delta.GIT_CONFIG_COUNT).toBe('1')
    expect(delta.GIT_CONFIG_KEY_0).toBe('credential.https://github.com.helper')
    expect(delta.GIT_CONFIG_VALUE_0).toBe('')
  })

  it('calls secretFor with the given repository', async () => {
    const secretFor = vi.fn().mockReturnValue('sec-abc')
    await bridgeSessionEnv(makeCtx(), { ...makeBridge(), secretFor }, REPO)
    expect(secretFor).toHaveBeenCalledWith(REPO)
  })
})
