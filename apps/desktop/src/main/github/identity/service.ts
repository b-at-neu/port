// The GitHub identity service: device-flow sign-in, silent refresh, sign-out. No token appears in a log line or an IPC reply.
import { GITHUB_CLIENT_ID } from '@/utils/github-app'
import { nextPollStep } from '@/main/github/identity/flow'
import { createSessionStore, refreshTokenExpired, userTokenExpired } from '@/main/github/identity/session-store'
import type { GithubAuthClient } from '@/types/platform'
import type { SecretStore } from '@/types/linear'
import type { Clock } from '@/types/platform'
import type { DeviceFlowStart, GithubSession, IdentityService, IdentityStatus } from '@/types/identity'

export interface IdentityServiceOptions {
  readonly githubAuth: GithubAuthClient
  readonly secrets: SecretStore
  readonly clock: Clock
}

interface PendingFlow {
  readonly deviceCode: string
  readonly userCode: string
  readonly verificationUri: string
  readonly expiresAt: string
  readonly cancel: () => void
}

export function createIdentityService(options: IdentityServiceOptions): IdentityService {
  const { githubAuth, clock } = options
  const sessionStore = createSessionStore({ secrets: options.secrets, clock })
  let pendingFlow: PendingFlow | null = null
  let flowFailed = false
  let cancelledBySignOut = false
  let cachedLogin: string | null = null

  async function start(): Promise<DeviceFlowStart | { readonly error: string }> {
    if (GITHUB_CLIENT_ID === null) return { error: 'No GitHub App client ID configured.' }

    cancelledBySignOut = false
    pendingFlow?.cancel()
    pendingFlow = null
    flowFailed = false

    const codeResult = await githubAuth.requestDeviceCode()
    if (!codeResult.ok) {
      flowFailed = true
      return { error: codeResult.message }
    }

    const { userCode, deviceCode, verificationUri, expiresInMs, intervalMs } = codeResult.value
    const expiresAt = new Date(clock.now().getTime() + expiresInMs).toISOString()
    const deadline = clock.now().getTime() + expiresInMs

    let cancelled = false
    const cancel = (): void => { cancelled = true }
    pendingFlow = { deviceCode, userCode, verificationUri, expiresAt, cancel }

    let currentIntervalMs = intervalMs

    // Background poll loop — bounded by the deadline, never busywaits
    const poll = async (): Promise<void> => {
      if (cancelled || cancelledBySignOut) return

      const pollResult = await githubAuth.pollDeviceToken(deviceCode)
      if (cancelled || cancelledBySignOut) return

      if (!pollResult.ok) {
        flowFailed = true
        pendingFlow = null
        return
      }

      const step = nextPollStep(pollResult.value, clock.now(), deadline, currentIntervalMs)

      if (step.kind === 'done') {
        const { accessToken, refreshToken, expiresIn, refreshTokenExpiresIn } = step.tokens
        const userResult = await githubAuth.fetchUser(accessToken)
        if (cancelled || cancelledBySignOut) return
        if (!userResult.ok) {
          pendingFlow = null
          flowFailed = true
          return
        }
        const session: GithubSession = {
          userToken: accessToken,
          refreshToken,
          userTokenExpiresAt: new Date(clock.now().getTime() + expiresIn * 1000).toISOString(),
          refreshTokenExpiresAt: new Date(clock.now().getTime() + refreshTokenExpiresIn * 1000).toISOString(),
          login: userResult.value.login,
          userId: userResult.value.id,
        }
        const writeResult = await sessionStore.write(session)
        if (!writeResult.ok) {
          flowFailed = true
          pendingFlow = null
          return
        }
        cachedLogin = session.login
        pendingFlow = null
        return
      }

      if (step.kind === 'slow-down') {
        currentIntervalMs = step.delayMs
        setTimeout(() => void poll(), step.delayMs)
        return
      }

      if (step.kind === 'wait') {
        setTimeout(() => void poll(), step.delayMs)
        return
      }

      pendingFlow = null
      flowFailed = true
    }

    setTimeout(() => void poll(), currentIntervalMs)
    return { userCode, verificationUri, expiresAt }
  }

  async function status(): Promise<IdentityStatus> {
    if (GITHUB_CLIENT_ID === null) {
      return { kind: 'unavailable', message: 'port can\'t securely store a GitHub sign-in on this system.' }
    }

    if (pendingFlow !== null) {
      return { kind: 'authorizing', userCode: pendingFlow.userCode, verificationUri: pendingFlow.verificationUri, expiresAt: pendingFlow.expiresAt }
    }

    if (flowFailed) {
      return { kind: 'failed' }
    }

    const now = clock.now()
    const stored = await sessionStore.read()

    if (stored === 'unavailable') {
      return { kind: 'unavailable', message: 'port can\'t securely store a GitHub sign-in on this system.' }
    }

    if (stored === null) {
      cachedLogin = null
      return { kind: 'signed-out' }
    }

    if (userTokenExpired(stored, now)) {
      if (refreshTokenExpired(stored, now)) {
        cachedLogin = null
        return { kind: 'signed-out' }
      }
      // Silent refresh
      const refreshResult = await githubAuth.refresh(stored.refreshToken)
      if (!refreshResult.ok) {
        cachedLogin = null
        return { kind: 'signed-out' }
      }
      const { userToken, refreshToken, userTokenExpiresIn, refreshTokenExpiresIn } = refreshResult.value
      const refreshed: GithubSession = {
        ...stored,
        userToken,
        refreshToken,
        userTokenExpiresAt: new Date(now.getTime() + userTokenExpiresIn * 1000).toISOString(),
        refreshTokenExpiresAt: new Date(now.getTime() + refreshTokenExpiresIn * 1000).toISOString(),
      }
      await sessionStore.write(refreshed)
      cachedLogin = refreshed.login
      return { kind: 'signed-in', login: refreshed.login }
    }

    cachedLogin = stored.login
    return { kind: 'signed-in', login: stored.login }
  }

  async function signOut(): Promise<void> {
    cancelledBySignOut = true
    pendingFlow?.cancel()
    pendingFlow = null
    flowFailed = false
    cachedLogin = null
    await sessionStore.remove()
  }

  function identity(): string | null {
    return cachedLogin
  }

  return { start, status, signOut, identity }
}
