// I/O adapter: owns node:http, like the other platform/ files.
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { InstallationTokenRead } from '@/types/token'
import type { GitHubRepoRef } from '@/types/github'
import type { TokenBridge, BridgeScope } from '@/types/token-bridge'

export interface TokenBridgeOptions {
  readonly mint: (repo: GitHubRepoRef) => Promise<InstallationTokenRead>
  readonly randomSecret?: () => string
}

function defaultRandomSecret(): string {
  return randomBytes(32).toString('base64url')
}

function statusFor(kind: Exclude<InstallationTokenRead, { ok: true }>['kind']): number {
  if (kind === 'signed-out') return 401
  if (kind === 'forbidden') return 403
  if (kind === 'app-not-installed') return 404
  return 503
}

function handleRequest(
  req: IncomingMessage,
  res: ServerResponse,
  secrets: ReadonlyMap<string, BridgeScope>,
  mint: (repo: GitHubRepoRef) => Promise<InstallationTokenRead>,
): void {
  if (req.method !== 'GET' || req.url !== '/token') {
    res.writeHead(404).end()
    return
  }
  const auth = typeof req.headers['authorization'] === 'string' ? req.headers['authorization'] : ''
  const prefix = 'Bearer '
  if (!auth.startsWith(prefix)) {
    res.writeHead(401, { 'Content-Type': 'application/json' }).end(JSON.stringify({ message: 'Missing bearer token' }))
    return
  }
  const secret = auth.slice(prefix.length)
  const scope = secrets.get(secret)
  if (scope === undefined) {
    res.writeHead(401, { 'Content-Type': 'application/json' }).end(JSON.stringify({ message: 'Unknown secret' }))
    return
  }
  void mint(scope).then(
    (result) => {
      if (result.ok) {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ token: result.token }))
      } else {
        const status = statusFor(result.kind)
        res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ message: result.message }))
      }
    },
    (err: unknown) => {
      const message = err instanceof Error ? err.message : 'Internal error'
      res.writeHead(500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ message }))
    },
  )
}

/** Creates and starts a loopback HTTP token bridge on an ephemeral port. */
export function createTokenBridge(options: TokenBridgeOptions): TokenBridge {
  const { mint, randomSecret = defaultRandomSecret } = options
  // secret → scope (what that secret is authorised for)
  const secrets = new Map<string, BridgeScope>()
  // repo key → secret (memoised per repo so the same session always uses the same secret)
  const repoSecrets = new Map<string, string>()

  const server = createServer((req, res) => handleRequest(req, res, secrets, mint))
  const ready = new Promise<string | null>((resolve) => {
    server.once('listening', () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`))
    server.on('error', () => resolve(null))
  })
  server.listen(0, '127.0.0.1')

  function secretFor(repo: GitHubRepoRef): string {
    const key = `${repo.owner}/${repo.name}`
    const existing = repoSecrets.get(key)
    if (existing !== undefined) return existing
    const secret = randomSecret()
    repoSecrets.set(key, secret)
    secrets.set(secret, { owner: repo.owner, name: repo.name })
    return secret
  }

  function close(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      server.close((err) => { if (err) reject(err); else resolve() })
    })
  }

  return {
    ready,
    secretFor,
    close,
  }
}
