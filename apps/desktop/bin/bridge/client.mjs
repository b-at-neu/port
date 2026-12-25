#!/usr/bin/env node
// Shared bridge fetch used by the gh wrapper and git-credential-port.mjs.
// Reads PORT_TOKEN_BRIDGE_URL and PORT_TOKEN_BRIDGE_SECRET from the session env.

const TIMEOUT_MS = 5_000

/** Fetches a fresh installation token from the per-run loopback bridge.
 *  Throws with a one-line message on any failure (network, auth, bad response). */
export async function fetchToken() {
  const url = process.env.PORT_TOKEN_BRIDGE_URL
  const secret = process.env.PORT_TOKEN_BRIDGE_SECRET
  if (!url || !secret) throw new Error('PORT_TOKEN_BRIDGE_URL or PORT_TOKEN_BRIDGE_SECRET not set')

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const response = await fetch(`${url}/token`, {
      headers: { Authorization: `Bearer ${secret}` },
      signal: controller.signal,
    })
    if (!response.ok) {
      let message = `Bridge returned ${response.status}`
      try {
        const body = /** @type {any} */ (await response.json())
        if (typeof body?.message === 'string' && body.message) message = body.message
      } catch {}
      throw new Error(message)
    }
    const data = /** @type {any} */ (await response.json())
    if (typeof data?.token !== 'string' || !data.token) throw new Error('Bridge returned no token')
    return data.token
  } finally {
    clearTimeout(timer)
  }
}
