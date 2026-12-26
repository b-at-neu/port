// The E2E build's route: every command and every GitHub request goes to the fake, never to a host binary or the network.
import { readFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { toConditionalResult, toResult, type Exchange } from '@/main/platform/github-wire'
import type { CommandResult, PlatformRoute } from '@/types/platform'

function fromFake(result: CommandResult): Exchange {
  if (!result.ok) {
    if (result.kind !== 'nonzero') return result
    return { ok: false, kind: 'unknown', status: null, body: '', message: result.stderr.trim() }
  }
  try {
    const reply = JSON.parse(result.stdout) as { status: number; headers: Record<string, string>; body: string }
    return { ok: true, status: reply.status, headers: reply.headers, body: reply.body }
  } catch {
    return { ok: false, kind: 'unknown', status: null, body: '', message: "the e2e fake's reply wasn't JSON" }
  }
}

export const resolveCommand: PlatformRoute['resolveCommand'] = (command, args, options) => {
  const fake = process.env['PORT_E2E_FAKE']
  if (fake === undefined || !isAbsolute(fake)) return Promise.resolve({ ok: false, kind: 'spawn-failed', message: 'PORT_E2E_FAKE must be set to an absolute path' })
  return Promise.resolve({ ok: true, path: process.execPath, args: [fake, command, ...args], env: { ...(options.env ?? process.env), ELECTRON_RUN_AS_NODE: '1' } })
}

export const linearTransport: PlatformRoute['linearTransport'] = () => () =>
  Promise.resolve({ ok: false, kind: 'network', message: 'Linear is not reachable in the E2E build', resetAt: null })

export const imageTransport: PlatformRoute['imageTransport'] = () => () =>
  Promise.resolve({ ok: false, kind: 'blocked' })

/** The state file's `auth`, re-read on every call so a flow can change it mid-run. */
function sandboxAuth(): { readonly signedIn: boolean; readonly installed: boolean; readonly serviceUp: boolean } {
  const path = process.env['PORT_E2E_STATE']
  const state = path === undefined ? {} : (JSON.parse(readFileSync(path, 'utf8')) as { auth?: Record<string, boolean> })
  return { signedIn: true, installed: true, serviceUp: true, ...state.auth }
}

// No real keychain, device flow or POST /token: the token cache receives a fixed fake installation token.
export const authOverrides: PlatformRoute['authOverrides'] = (real) => {
  const viewer = process.env['PORT_E2E_VIEWER'] ?? 'e2e-user'
  const login = (): string | null => (sandboxAuth().signedIn ? viewer : null)
  return {
    identity: {
      start: () => Promise.resolve({ error: 'Sign-in not available in E2E mode' }),
      status: () => Promise.resolve(sandboxAuth().signedIn ? { kind: 'signed-in', login: viewer } : { kind: 'signed-out' }),
      signOut: () => Promise.resolve(),
      identity: login,
      userToken: () => Promise.resolve(sandboxAuth().signedIn ? { ok: true, token: 'e2e-user-token' } : { ok: false, kind: 'signed-out' }),
      tokenServiceReachable: () => Promise.resolve(sandboxAuth().serviceUp),
    },
    githubAuth: {
      ...real,
      mintInstallationToken: () => {
        const auth = sandboxAuth()
        if (!auth.serviceUp) return Promise.resolve({ ok: false, kind: 'service-unreachable', message: 'Token service error: 502.' })
        if (!auth.installed) return Promise.resolve({ ok: false, kind: 'app-not-installed', message: 'port GitHub App is not installed.', installUrl: INSTALL_URL })
        return Promise.resolve({ ok: true, token: 'e2e-installation-token', expiresAt: new Date(Date.now() + 3_600_000).toISOString() })
      },
    },
  }
}

const INSTALL_URL = 'https://github.com/apps/port-e2e/installations/new'

/** The real client has no token in these states, so an authenticated request never leaves it. */
function refusal(): Extract<Exchange, { ok: false }> | null {
  const auth = sandboxAuth()
  if (!auth.signedIn) return { ok: false, kind: 'unauthenticated', status: null, body: '', message: 'Not signed in.' }
  if (!auth.installed) return { ok: false, kind: 'app-not-installed', status: null, body: '', message: 'port GitHub App is not installed.', installUrl: INSTALL_URL }
  return null
}

export const githubClient: PlatformRoute['githubClient'] = (_real, run) => {
  const send = async (request: unknown): Promise<Exchange> => fromFake(await run('gh', ['e2e-http', JSON.stringify(request)]))
  const authenticated = async (request: unknown): Promise<Exchange> => refusal() ?? send(request)
  return {
    request: async (request) => {
      const reply = await authenticated(request)
      return reply.ok ? toResult(reply.status, reply.headers, reply.body) : reply
    },
    conditional: async (request) => toConditionalResult(await authenticated(request), request.ifNoneMatch !== undefined),
    public: async (request) => {
      const reply = await send(request)
      return reply.ok ? toResult(reply.status, reply.headers, reply.body) : reply
    },
  }
}
