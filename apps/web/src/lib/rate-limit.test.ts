import { describe, it, expect } from 'vitest'
import { withinWindow, TOKEN_LIMIT, REFRESH_LIMIT, WINDOW_MS } from './rate-limit.ts'

describe('withinWindow', () => {
  it('allows when history is empty', () => {
    expect(withinWindow([], Date.now(), TOKEN_LIMIT, WINDOW_MS)).toBe(true)
  })

  it('allows when count is below the limit', () => {
    const now = Date.now()
    const history = Array.from({ length: TOKEN_LIMIT - 1 }, (_, i) => now - i * 1000)
    expect(withinWindow(history, now, TOKEN_LIMIT, WINDOW_MS)).toBe(true)
  })

  it('denies when count equals the limit', () => {
    const now = Date.now()
    const history = Array.from({ length: TOKEN_LIMIT }, (_, i) => now - i * 1000)
    expect(withinWindow(history, now, TOKEN_LIMIT, WINDOW_MS)).toBe(false)
  })

  it('denies when count exceeds the limit', () => {
    const now = Date.now()
    const history = Array.from({ length: TOKEN_LIMIT + 5 }, (_, i) => now - i * 1000)
    expect(withinWindow(history, now, TOKEN_LIMIT, WINDOW_MS)).toBe(false)
  })

  it('allows after the window has expired', () => {
    const now = Date.now()
    const expiredHistory = Array.from({ length: TOKEN_LIMIT }, () => now - WINDOW_MS - 1000)
    expect(withinWindow(expiredHistory, now, TOKEN_LIMIT, WINDOW_MS)).toBe(true)
  })

  it('counts only events within the window', () => {
    const now = Date.now()
    const mix = [
      ...Array.from({ length: TOKEN_LIMIT - 1 }, () => now - 1000),
      now - WINDOW_MS - 1,
    ]
    expect(withinWindow(mix, now, TOKEN_LIMIT, WINDOW_MS)).toBe(true)
  })

  it('refresh limit is lower than token limit', () => {
    expect(REFRESH_LIMIT).toBeLessThan(TOKEN_LIMIT)
  })

  it('denies at refresh limit', () => {
    const now = Date.now()
    const history = Array.from({ length: REFRESH_LIMIT }, (_, i) => now - i * 1000)
    expect(withinWindow(history, now, REFRESH_LIMIT, WINDOW_MS)).toBe(false)
  })
})
