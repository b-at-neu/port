// The only fetch caller in the app for GitHub auth endpoints; all other GitHub I/O goes through the existing transport members on Platform.
import { GITHUB_CLIENT_ID, TOKEN_SERVICE_URL } from '@/utils/github-app'
import type { DeviceCodeDetails, DeviceTokenPayload, GithubAuthClient, GithubAuthResult, GithubUserInfo, TokenPair } from '@/types/platform'
import type { InstallationTokenRead } from '@/types/token'

const GITHUB_DEVICE_CODE_URL = 'https://github.com/login/device/code'
const GITHUB_ACCESS_TOKEN_URL = 'https://github.com/login/oauth/access_token'
const GITHUB_API_USER_URL = 'https://api.github.com/user'
const TIMEOUT_MS = 15_000

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function requestDeviceCode(): Promise<GithubAuthResult<DeviceCodeDetails>> {
  if (GITHUB_CLIENT_ID === null) {
    return { ok: false, message: 'No GitHub App client ID configured.' }
  }
  try {
    const response = await fetchWithTimeout(GITHUB_DEVICE_CODE_URL, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: GITHUB_CLIENT_ID }),
    })
    if (!response.ok) return { ok: false, message: `Device code request failed: ${response.status}` }
    const data = (await response.json()) as Record<string, unknown>
    if (typeof data['user_code'] !== 'string' || typeof data['device_code'] !== 'string' || typeof data['verification_uri'] !== 'string') {
      return { ok: false, message: 'Unexpected device code response shape.' }
    }
    return {
      ok: true,
      value: {
        userCode: data['user_code'],
        deviceCode: data['device_code'],
        verificationUri: data['verification_uri'],
        expiresInMs: (typeof data['expires_in'] === 'number' ? data['expires_in'] : 900) * 1000,
        intervalMs: (typeof data['interval'] === 'number' ? data['interval'] : 5) * 1000,
      },
    }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Network error requesting device code.' }
  }
}

async function pollDeviceToken(deviceCode: string): Promise<GithubAuthResult<DeviceTokenPayload>> {
  if (GITHUB_CLIENT_ID === null) {
    return { ok: false, message: 'No GitHub App client ID configured.' }
  }
  try {
    const response = await fetchWithTimeout(GITHUB_ACCESS_TOKEN_URL, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: GITHUB_CLIENT_ID, device_code: deviceCode, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }),
    })
    if (!response.ok) return { ok: false, message: `Token poll failed: ${response.status}` }
    const data = (await response.json()) as DeviceTokenPayload
    return { ok: true, value: data }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Network error polling device token.' }
  }
}

async function fetchUser(userToken: string): Promise<GithubAuthResult<GithubUserInfo>> {
  try {
    const response = await fetchWithTimeout(GITHUB_API_USER_URL, {
      method: 'GET',
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${userToken}` },
    })
    if (!response.ok) return { ok: false, message: `GET /user failed: ${response.status}` }
    const data = (await response.json()) as Record<string, unknown>
    if (typeof data['id'] !== 'number' || typeof data['login'] !== 'string') {
      return { ok: false, message: 'Unexpected /user response shape.' }
    }
    return { ok: true, value: { id: data['id'], login: data['login'] } }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Network error fetching user.' }
  }
}

async function refresh(refreshToken: string): Promise<GithubAuthResult<TokenPair>> {
  try {
    const response = await fetchWithTimeout(`${TOKEN_SERVICE_URL}/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    })
    if (!response.ok) return { ok: false, message: `Refresh failed: ${response.status}` }
    const data = (await response.json()) as Record<string, unknown>
    if (
      typeof data['access_token'] !== 'string' ||
      typeof data['refresh_token'] !== 'string' ||
      typeof data['expires_in'] !== 'number' ||
      typeof data['refresh_token_expires_in'] !== 'number'
    ) {
      return { ok: false, message: 'Unexpected refresh response shape.' }
    }
    return {
      ok: true,
      value: {
        userToken: data['access_token'],
        refreshToken: data['refresh_token'],
        userTokenExpiresIn: data['expires_in'],
        refreshTokenExpiresIn: data['refresh_token_expires_in'],
      },
    }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Network error refreshing token.' }
  }
}

async function mintInstallationToken(userToken: string, owner: string, name: string): Promise<InstallationTokenRead> {
  try {
    const response = await fetchWithTimeout(`${TOKEN_SERVICE_URL}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
      body: JSON.stringify({ owner, repo: name }),
    })
    const status = response.status
    if (response.ok) {
      const data = (await response.json()) as Record<string, unknown>
      if (typeof data['token'] !== 'string' || typeof data['expires_at'] !== 'string') {
        return { ok: false, kind: 'service-unreachable', message: 'Unexpected /token response shape.' }
      }
      return { ok: true, token: data['token'], expiresAt: data['expires_at'] }
    }
    if (status === 401) {
      return { ok: false, kind: 'signed-out', message: `Not signed in (${status}).` }
    }
    if (status === 403) {
      return { ok: false, kind: 'forbidden', message: `Access denied to ${owner}/${name} (${status}).` }
    }
    if (status === 404) {
      let installUrl: string | undefined
      try {
        const body = (await response.json()) as Record<string, unknown>
        if (typeof body['install_url'] === 'string') installUrl = body['install_url']
      } catch {
        // body is not JSON — that's fine
      }
      return { ok: false, kind: 'app-not-installed', message: `port GitHub App is not installed on ${owner}/${name}.`, installUrl }
    }
    return { ok: false, kind: 'service-unreachable', message: `Token service error: ${status}.` }
  } catch (error) {
    return { ok: false, kind: 'service-unreachable', message: error instanceof Error ? error.message : 'Network error minting installation token.' }
  }
}

const PROBE_TIMEOUT_MS = 5_000

async function probeTokenService(): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
  try {
    await fetch(`${TOKEN_SERVICE_URL}/`, { method: 'GET', signal: controller.signal })
    return true
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

export const githubAuth: GithubAuthClient = { requestDeviceCode, pollDeviceToken, fetchUser, refresh, mintInstallationToken, probeTokenService }
