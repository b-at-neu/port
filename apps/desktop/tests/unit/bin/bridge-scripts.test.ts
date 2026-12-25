import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { spawnSync } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const __dirname = dirname(fileURLToPath(import.meta.url))
const BIN_BRIDGE = join(__dirname, '../../../bin/bridge')
const NODE = process.execPath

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
      // Set env and import dynamically so each test gets a fresh call (env changes are picked up)
      const { fetchToken } = await import(`file://${join(BIN_BRIDGE, 'client.mjs')}`)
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
      const { fetchToken } = await import(`file://${join(BIN_BRIDGE, 'client.mjs')}`)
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
    const { fetchToken } = await import(`file://${join(BIN_BRIDGE, 'client.mjs')}`)
    delete process.env.PORT_TOKEN_BRIDGE_URL
    delete process.env.PORT_TOKEN_BRIDGE_SECRET
    await expect(fetchToken()).rejects.toThrow('PORT_TOKEN_BRIDGE_URL')
  })
})

// --- gh wrapper: GH_TOKEN injection ---

/** A fake "real gh" script that prints its GH_TOKEN env var (or the string "none") to stdout and exits 0. */
const FAKE_GH_SCRIPT = `process.stdout.write(process.env.GH_TOKEN ?? 'none'); process.exit(0)`

describe('gh wrapper', () => {
  it('passes GH_TOKEN to the real gh on a successful bridge fetch', async () => {
    const { url, secret, stop } = await withBridgeServer('ghs_wrapper_tok')
    try {
      const result = spawnSync(NODE, [join(BIN_BRIDGE, 'gh'), '--version'], {
        env: {
          ...process.env,
          PORT_TOKEN_BRIDGE_URL: url,
          PORT_TOKEN_BRIDGE_SECRET: secret,
          PORT_REAL_GH: `${NODE} -e "${FAKE_GH_SCRIPT}"`,
        },
        encoding: 'utf8',
      })
      expect(result.stdout).toBe('ghs_wrapper_tok')
    } finally {
      await stop()
    }
  })

  it('runs the real gh without GH_TOKEN on a failed bridge fetch', async () => {
    const { url, secret, stop } = await withBridgeServer(null)
    try {
      const result = spawnSync(NODE, [join(BIN_BRIDGE, 'gh'), '--version'], {
        env: {
          ...process.env,
          PORT_TOKEN_BRIDGE_URL: url,
          PORT_TOKEN_BRIDGE_SECRET: secret,
          PORT_REAL_GH: `${NODE} -e "${FAKE_GH_SCRIPT}"`,
        },
        encoding: 'utf8',
      })
      expect(result.stdout).toBe('none')
    } finally {
      await stop()
    }
  })
})

// --- git-credential-port.mjs: credential output ---

function runCredentialHelper(action: string, input: string, env: NodeJS.ProcessEnv): { stdout: string; status: number | null } {
  const result = spawnSync(NODE, [join(BIN_BRIDGE, 'git-credential-port.mjs'), action], {
    input,
    env,
    encoding: 'utf8',
  })
  return { stdout: result.stdout as string, status: result.status }
}

describe('git-credential-port.mjs', () => {
  it('emits username=x-access-token and the token for get/github.com', async () => {
    const { url, secret, stop } = await withBridgeServer('ghs_cred_tok')
    try {
      const { stdout, status } = runCredentialHelper('get', 'protocol=https\nhost=github.com\n\n', {
        ...process.env,
        PORT_TOKEN_BRIDGE_URL: url,
        PORT_TOKEN_BRIDGE_SECRET: secret,
      })
      expect(status).toBe(0)
      expect(stdout).toContain('username=x-access-token')
      expect(stdout).toContain('password=ghs_cred_tok')
    } finally {
      await stop()
    }
  })

  it('emits nothing for get/non-github.com host', async () => {
    const { url, secret, stop } = await withBridgeServer('ghs_cred_tok')
    try {
      const { stdout, status } = runCredentialHelper('get', 'protocol=https\nhost=gitlab.com\n\n', {
        ...process.env,
        PORT_TOKEN_BRIDGE_URL: url,
        PORT_TOKEN_BRIDGE_SECRET: secret,
      })
      expect(status).toBe(0)
      expect(stdout).toBe('')
    } finally {
      await stop()
    }
  })

  it('emits nothing for the store action', async () => {
    const { url, secret, stop } = await withBridgeServer('ghs_cred_tok')
    try {
      const { stdout, status } = runCredentialHelper('store', 'protocol=https\nhost=github.com\npassword=x\n\n', {
        ...process.env,
        PORT_TOKEN_BRIDGE_URL: url,
        PORT_TOKEN_BRIDGE_SECRET: secret,
      })
      expect(status).toBe(0)
      expect(stdout).toBe('')
    } finally {
      await stop()
    }
  })

  it('emits nothing on a bridge failure', async () => {
    const { url, secret, stop } = await withBridgeServer(null)
    try {
      const { stdout, status } = runCredentialHelper('get', 'protocol=https\nhost=github.com\n\n', {
        ...process.env,
        PORT_TOKEN_BRIDGE_URL: url,
        PORT_TOKEN_BRIDGE_SECRET: secret,
      })
      expect(status).toBe(0)
      expect(stdout).toBe('')
    } finally {
      await stop()
    }
  })
})
