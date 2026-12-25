import { request as httpRequest } from 'node:http'
import type { IncomingMessage } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { createTokenBridge } from '@/main/platform/token-bridge'
import type { InstallationTokenRead } from '@/types/token'
import type { GitHubRepoRef } from '@/types/github'

function httpGet(url: string, secret: string): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url)
    const req = httpRequest(
      { hostname: parsed.hostname, port: parseInt(parsed.port), path: parsed.pathname, method: 'GET', headers: { Authorization: `Bearer ${secret}` } },
      (res: IncomingMessage) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString()
          try { resolve({ status: res.statusCode ?? 0, body: JSON.parse(text) }) } catch { resolve({ status: res.statusCode ?? 0, body: text }) }
        })
      },
    )
    req.on('error', reject)
    req.end()
  })
}

function httpGetNoAuth(url: string): Promise<{ status: number }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url)
    const req = httpRequest({ hostname: parsed.hostname, port: parseInt(parsed.port), path: parsed.pathname, method: 'GET' }, (res: IncomingMessage) => {
      res.resume()
      res.on('end', () => resolve({ status: res.statusCode ?? 0 }))
    })
    req.on('error', reject)
    req.end()
  })
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

describe('createTokenBridge', () => {
  let closeFn: (() => Promise<void>) | undefined

  afterEach(async () => {
    if (closeFn) await closeFn()
    closeFn = undefined
  })

  it('GET /token with valid secret returns 200 with the minted token', async () => {
    const mint = async (): Promise<InstallationTokenRead> => ({ ok: true, token: 'ghs_abc', expiresAt: '2099-01-01T00:00:00Z' })
    const bridge = createTokenBridge({ mint })
    closeFn = bridge.close.bind(bridge)
    await delay(10)

    const secret = bridge.secretFor({ owner: 'acme', name: 'repo' })
    const result = await httpGet(`${bridge.url}/token`, secret)
    expect(result.status).toBe(200)
    expect((result.body as { token: string }).token).toBe('ghs_abc')
  })

  it('unknown secret returns 401 with no token in body', async () => {
    const bridge = createTokenBridge({ mint: async () => ({ ok: true, token: 'ghs_abc', expiresAt: '2099-01-01T00:00:00Z' }) })
    closeFn = bridge.close.bind(bridge)
    await delay(10)

    const result = await httpGet(`${bridge.url}/token`, 'not-a-registered-secret')
    expect(result.status).toBe(401)
    expect((result.body as { token?: unknown }).token).toBeUndefined()
  })

  it('secret minted for repo A never yields repo B token', async () => {
    const mintsFor: GitHubRepoRef[] = []
    const mint = async (repo: GitHubRepoRef): Promise<InstallationTokenRead> => {
      mintsFor.push(repo)
      return { ok: true, token: `tok-${repo.name}`, expiresAt: '2099-01-01T00:00:00Z' }
    }
    const bridge = createTokenBridge({ mint })
    closeFn = bridge.close.bind(bridge)
    await delay(10)

    const secretA = bridge.secretFor({ owner: 'o', name: 'alpha' })
    bridge.secretFor({ owner: 'o', name: 'beta' })

    const result = await httpGet(`${bridge.url}/token`, secretA)
    expect(result.status).toBe(200)
    expect((result.body as { token: string }).token).toBe('tok-alpha')
    expect(mintsFor.map((r) => r.name)).toEqual(['alpha'])
  })

  it.each([
    ['signed-out', 401],
    ['forbidden', 403],
    ['app-not-installed', 404],
    ['service-unreachable', 503],
  ] as const)('mint failure %s maps to %d with no token', async (kind, expectedStatus) => {
    const mint = async (): Promise<InstallationTokenRead> => ({ ok: false, kind, message: `Failure: ${kind}` })
    const bridge = createTokenBridge({ mint })
    closeFn = bridge.close.bind(bridge)
    await delay(10)

    const secret = bridge.secretFor({ owner: 'o', name: 'r' })
    const result = await httpGet(`${bridge.url}/token`, secret)
    expect(result.status).toBe(expectedStatus)
    expect((result.body as { token?: unknown }).token).toBeUndefined()
    expect((result.body as { message: string }).message).toContain(kind)
  })

  it('close() stops the listener', async () => {
    const bridge = createTokenBridge({ mint: async () => ({ ok: true, token: 'x', expiresAt: '2099-01-01T00:00:00Z' }) })
    await delay(10)
    const url = bridge.url
    await bridge.close()
    closeFn = undefined
    await expect(httpGet(`${url}/token`, 'any')).rejects.toThrow()
  })

  it('secretFor memoises per repo key', () => {
    const bridge = createTokenBridge({ mint: async () => ({ ok: true, token: 'x', expiresAt: '2099-01-01T00:00:00Z' }) })
    closeFn = bridge.close.bind(bridge)
    const s1 = bridge.secretFor({ owner: 'o', name: 'r' })
    const s2 = bridge.secretFor({ owner: 'o', name: 'r' })
    const s3 = bridge.secretFor({ owner: 'o', name: 'r2' })
    expect(s1).toBe(s2)
    expect(s1).not.toBe(s3)
  })

  it('missing Authorization header returns 401', async () => {
    const bridge = createTokenBridge({ mint: async () => ({ ok: true, token: 'x', expiresAt: '2099-01-01T00:00:00Z' }) })
    closeFn = bridge.close.bind(bridge)
    await delay(10)
    const result = await httpGetNoAuth(`${bridge.url}/token`)
    expect(result.status).toBe(401)
  })
})
