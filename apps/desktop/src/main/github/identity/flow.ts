// Pure poll-step decision — no I/O, fully testable.
import type { DeviceTokenPayload } from '@/types/platform'

export type PollStep =
  | { readonly kind: 'wait'; readonly delayMs: number }
  | { readonly kind: 'slow-down'; readonly delayMs: number }
  | { readonly kind: 'done'; readonly tokens: { readonly accessToken: string; readonly refreshToken: string; readonly expiresIn: number; readonly refreshTokenExpiresIn: number } }
  | { readonly kind: 'denied' }
  | { readonly kind: 'expired' }
  | { readonly kind: 'error'; readonly message: string }

/** Maps a raw poll response to the next action the caller should take.
 *  `deadline` is the device-code's expiry epoch ms. */
export function nextPollStep(response: DeviceTokenPayload, now: Date, deadline: number, currentIntervalMs: number): PollStep {
  if (now.getTime() >= deadline) return { kind: 'expired' }

  if (response.error !== undefined) {
    if (response.error === 'authorization_pending') return { kind: 'wait', delayMs: currentIntervalMs }
    if (response.error === 'slow_down') {
      const bumped = (typeof response.interval === 'number' ? response.interval * 1000 : currentIntervalMs) + 5_000
      return { kind: 'slow-down', delayMs: bumped }
    }
    if (response.error === 'access_denied') return { kind: 'denied' }
    if (response.error === 'expired_token') return { kind: 'expired' }
    return { kind: 'error', message: `Unexpected poll error: ${response.error}` }
  }

  if (typeof response.access_token === 'string' && typeof response.refresh_token === 'string') {
    return {
      kind: 'done',
      tokens: {
        accessToken: response.access_token,
        refreshToken: response.refresh_token,
        expiresIn: typeof response.expires_in === 'number' ? response.expires_in : 28_800,
        refreshTokenExpiresIn: typeof response.refresh_token_expires_in === 'number' ? response.refresh_token_expires_in : 15_897_600,
      },
    }
  }

  return { kind: 'error', message: 'Poll response had neither a token nor a known error.' }
}
