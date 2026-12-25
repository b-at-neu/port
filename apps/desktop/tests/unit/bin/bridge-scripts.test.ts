import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { spawn } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

const __dirname = dirname(fileURLToPath(import.meta.url))
const BIN_BRIDGE = join(__dirname, '../../../bin/bridge')
const NODE = process.execPath

async function loadFetchToken(): Promise<() => Promise<string>> {
  const client = (await import(pathToFileURL(join(BIN_BRIDGE, 'client.mjs')).href)) as { fetchToken: () => Promise<string> }
  return client.fetchToken
}

/** Spawns without blocking the event loop, so the in-process mock bridge can answer the child. */
function run(args: readonly string[], env: NodeJS.ProcessEnv, input = '', command = NODE): Promise<{ stdout: string; status: number | null }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env })
    let stdout = ''
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => { stdout += chunk })
    child.on('error', reject)
    child.on('close', (status) => resolve({ stdout, status }))
    child.stdin.end(input)
  })
}

/** Starts a mock bridge that always returns the given token (or an error status). */
function withBridgeServer(token: string | null): Promise<{ url: string; secret: string; stop: () => Promise<void> }> {
  return new Promise((resolve) => {
    const server = createServer((_req: IncomingMessage, res: ServerResponse) => {
      if (token === null) { res.writeHead(401).end(JSON.stringify({ message: 'Signed out' })); return }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ token }))
    })
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number }
      resolve({
        url: `http://127.0.0.1:${addr.port}`,
        secret: 'test-secret',
        stop: () => new Promise<void>((r, j) => server.close((e) => { if (e) j(e); else r() })),
      })
    })
  })
}

// --- client.mjs: fetchToken ---

describe('client.mjs fetchToken', () => {
  it('returns the token when bridge responds 200', async () => {
    const { url, secret, stop } = await withBridgeServer('ghs_test_token')
    try {
      const fetchToken = await loadFetchToken()
      process.env.PORT_TOKEN_BRIDGE_URL = url
      process.env.PORT_TOKEN_BRIDGE_SECRET = secret
      await expect(fetchToken()).resolves.toBe('ghs_test_token')
    } finally {
      await stop()
      delete process.env.PORT_TOKEN_BRIDGE_URL
      delete process.env.PORT_TOKEN_BRIDGE_SECRET
    }
  })

  it('throws when bridge returns a non-200 status', async () => {
    const { url, secret, stop } = await withBridgeServer(null)
    try {
      const fetchToken = await loadFetchToken()
      process.env.PORT_TOKEN_BRIDGE_URL = url
      process.env.PORT_TOKEN_BRIDGE_SECRET = secret
      await expect(fetchToken()).rejects.toThrow()
    } finally {
      await stop()
      delete process.env.PORT_TOKEN_BRIDGE_URL
      delete process.env.PORT_TOKEN_BRIDGE_SECRET
    }
  })

  it('throws when env vars are not set', async () => {
    const fetchToken = await loadFetchToken()
    delete process.env.PORT_TOKEN_BRIDGE_URL
    delete process.env.PORT_TOKEN_BRIDGE_SECRET
    await expect(fetchToken()).rejects.toThrow('PORT_TOKEN_BRIDGE_URL')
  })
})

// --- gh wrapper: GH_TOKEN injection ---

/** The "real gh" is Node itself running this script: it prints its GH_TOKEN (or "none"). */
const FAKE_GH_SCRIPT = `process.stdout.write(process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN ?? 'none')`

function runWrapper(url: string, secret: string): Promise<{ stdout: string; status: number | null }> {
  // The operator's own tokens are set, so both cases prove they never reach the real gh.
  const env: NodeJS.ProcessEnv = { ...process.env, PORT_TOKEN_BRIDGE_URL: url, PORT_TOKEN_BRIDGE_SECRET: secret, PORT_REAL_GH: NODE, GH_TOKEN: 'operator', GITHUB_TOKEN: 'operator' }
  return run([join(BIN_BRIDGE, 'gh'), '-e', FAKE_GH_SCRIPT], env)
}

describe('gh wrapper', () => {
  it('passes GH_TOKEN to the real gh on a successful bridge fetch', async () => {
    const { url, secret, stop } = await withBridgeServer('ghs_wrapper_tok')
    try {
      const { stdout } = await runWrapper(url, secret)
      expect(stdout).toBe('ghs_wrapper_tok')
    } finally {
      await stop()
    }
  })

  it('does not run the real gh on a failed bridge fetch', async () => {
    const { url, secret, stop } = await withBridgeServer(null)
    try {
      const { stdout, status } = await runWrapper(url, secret)
      expect(stdout).toBe('')
      expect(status).toBe(1)
    } finally {
      await stop()
    }
  })

  it.runIf(process.platform === 'win32')('is reachable from cmd and PowerShell through gh.cmd', async () => {
    const { url, secret, stop } = await withBridgeServer('ghs_cmd_tok')
    try {
      const env = { ...process.env, PORT_TOKEN_BRIDGE_URL: url, PORT_TOKEN_BRIDGE_SECRET: secret, PORT_REAL_GH: NODE }
      const { stdout } = await run(['/c', join(BIN_BRIDGE, 'gh.cmd'), '-p', 'process.env.GH_TOKEN'], env, '', 'cmd.exe')
      expect(stdout.trim()).toBe('ghs_cmd_tok')
    } finally {
      await stop()
    }
  })
})

// --- git-credential-port.mjs: credential output ---

async function runCredentialHelper(token: string | null, action: string, input: string): Promise<{ stdout: string; status: number | null }> {
  const { url, secret, stop } = await withBridgeServer(token)
  try {
    const env = { ...process.env, PORT_TOKEN_BRIDGE_URL: url, PORT_TOKEN_BRIDGE_SECRET: secret }
    return await run([join(BIN_BRIDGE, 'git-credential-port.mjs'), action], env, input)
  } finally {
    await stop()
  }
}

describe('git-credential-port.mjs', () => {
  it('emits username=x-access-token and the token for get/github.com', async () => {
    const { stdout, status } = await runCredentialHelper('ghs_cred_tok', 'get', 'protocol=https\nhost=github.com\n\n')
    expect(status).toBe(0)
    expect(stdout).toContain('username=x-access-token')
    expect(stdout).toContain('password=ghs_cred_tok')
  })

  it.each([
    ['get on a non-github.com host', 'ghs_cred_tok', 'get', 'protocol=https\nhost=gitlab.com\n\n'],
    ['the store action', 'ghs_cred_tok', 'store', 'protocol=https\nhost=github.com\npassword=x\n\n'],
  ])('emits nothing for %s', async (_name, token, action, input) => {
    const { stdout, status } = await runCredentialHelper(token, action, input)
    expect(status).toBe(0)
    expect(stdout).toBe('')
  })

  it('tells git to quit on a bridge failure', async () => {
    const { stdout } = await runCredentialHelper(null, 'get', 'protocol=https\nhost=github.com\n\n')
    expect(stdout).toBe('quit=1\n')
  })
})
