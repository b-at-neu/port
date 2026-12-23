import { describe, expect, it } from 'vitest'
import { nextPollStep } from '@/main/github/identity/flow'
import type { DeviceTokenPayload } from '@/types/platform'

const NOW = new Date('2026-01-01T00:00:00.000Z')
const DEADLINE = NOW.getTime() + 300_000 // 5 minutes from now
const INTERVAL = 5_000

const pending: DeviceTokenPayload = { error: 'authorization_pending' }
const slowDown: DeviceTokenPayload = { error: 'slow_down', interval: 10 }
const denied: DeviceTokenPayload = { error: 'access_denied' }
const expiredToken: DeviceTokenPayload = { error: 'expired_token' }
const unknownError: DeviceTokenPayload = { error: 'some_other_error' }
const tokenPair: DeviceTokenPayload = { access_token: 'ghu_abc', refresh_token: 'ghr_xyz', expires_in: 28800, refresh_token_expires_in: 15897600 }
const noToken: DeviceTokenPayload = {}

describe('nextPollStep', () => {
  it('returns expired when the deadline has passed', () => {
    const past = new Date(DEADLINE + 1)
    expect(nextPollStep(pending, past, DEADLINE, INTERVAL)).toEqual({ kind: 'expired' })
  })

  it.each([
    ['authorization_pending waits at current interval', pending, { kind: 'wait', delayMs: INTERVAL }],
    ['access_denied is denied', denied, { kind: 'denied' }],
    ['expired_token is expired', expiredToken, { kind: 'expired' }],
    ['unknown error is an error', unknownError, { kind: 'error' }],
    ['empty response is an error', noToken, { kind: 'error' }],
  ] as const)('%s', (_name, payload, expected) => {
    expect(nextPollStep(payload, NOW, DEADLINE, INTERVAL)).toMatchObject(expected)
  })

  it('slow_down bumps the interval from the response hint by 5 s', () => {
    const result = nextPollStep(slowDown, NOW, DEADLINE, INTERVAL)
    expect(result).toEqual({ kind: 'slow-down', delayMs: 15_000 }) // 10 s * 1000 + 5000
  })

  it('slow_down without a hint bumps the current interval by 5 s', () => {
    const result = nextPollStep({ error: 'slow_down' }, NOW, DEADLINE, INTERVAL)
    expect(result).toEqual({ kind: 'slow-down', delayMs: 10_000 })
  })

  it('token pair resolves as done with correct fields', () => {
    const result = nextPollStep(tokenPair, NOW, DEADLINE, INTERVAL)
    expect(result).toEqual({
      kind: 'done',
      tokens: { accessToken: 'ghu_abc', refreshToken: 'ghr_xyz', expiresIn: 28800, refreshTokenExpiresIn: 15897600 },
    })
  })

  it('token pair uses defaults when expiry fields are absent', () => {
    const result = nextPollStep({ access_token: 'ghu_abc', refresh_token: 'ghr_xyz' }, NOW, DEADLINE, INTERVAL)
    expect(result).toMatchObject({ kind: 'done', tokens: { expiresIn: 28_800, refreshTokenExpiresIn: 15_897_600 } })
  })
})
