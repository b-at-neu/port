// The pure half of `POST /token`: the request body the token service reads, and what each of its replies means.
import type { InstallationTokenRead } from '@/types/token'

export function tokenRequestBody(owner: string, name: string): string {
  return JSON.stringify({ repo: `${owner}/${name}` })
}

/** `body` is the parsed reply, or `undefined` when it wasn't JSON. The service's `error` field decides and is never shown. */
export function tokenReply(status: number, body: unknown, repo: string): InstallationTokenRead {
  const fields = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>
  if (status === 200) {
    if (typeof fields['token'] !== 'string' || typeof fields['expires_at'] !== 'string') {
      return { ok: false, kind: 'service-unreachable', message: 'Unexpected /token response shape.' }
    }
    return { ok: true, token: fields['token'], expiresAt: fields['expires_at'] }
  }
  if (status === 401) return { ok: false, kind: 'signed-out', message: `Not signed in (${status}).` }
  if (status === 403) {
    if (fields['error'] === 'not_installed') {
      const installUrl = typeof fields['install_url'] === 'string' ? fields['install_url'] : undefined
      return { ok: false, kind: 'app-not-installed', message: `port GitHub App is not installed on ${repo}.`, installUrl }
    }
    // Any other 403 is a refusal, so it never offers an install that wouldn't help.
    return { ok: false, kind: 'forbidden', message: `Your GitHub account needs write access to ${repo}` }
  }
  return { ok: false, kind: 'service-unreachable', message: `Token service error: ${status}.` }
}
