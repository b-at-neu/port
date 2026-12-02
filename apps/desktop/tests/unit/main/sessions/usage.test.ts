import { describe, expect, it } from 'vitest'
import { readUsage, withContextWindow } from '@/main/sessions/hosting/usage'

const AT = '2026-01-01T00:00:00.000Z'

function assistant(usage: unknown): unknown {
  return { type: 'assistant', parent_tool_use_id: null, message: { model: 'opus', usage } }
}

describe('usage window learned early', () => {
  it('carries a window learned before any assistant message into the first reading', () => {
    const learned = withContextWindow(null, 200_000, AT)
    expect(learned.usage).toBeNull()
    const reading = readUsage(assistant({ input_tokens: 50_000 }), learned, AT)
    expect(reading?.usage?.contextWindow).toBe(200_000)
    expect(reading?.usage?.contextTokens).toBe(50_000)
  })

  it('lets a result modelUsage window override a learned one', () => {
    const first = readUsage(assistant({ input_tokens: 10 }), withContextWindow(null, 200_000, AT), AT)
    const result = { type: 'result', total_cost_usd: 1, modelUsage: { opus: { contextWindow: 1_000_000 } } }
    const reading = readUsage(result, first, AT)
    expect(reading?.contextWindow).toBe(1_000_000)
    expect(reading?.usage?.contextWindow).toBe(1_000_000)
  })

  it('keeps the previous reading on a malformed assistant usage', () => {
    const learned = withContextWindow(null, 200_000, AT)
    expect(readUsage(assistant({ input_tokens: 'many' }), learned, AT)).toBe(learned)
  })

  it('updates the window on an existing usage', () => {
    const first = readUsage(assistant({ input_tokens: 10 }), null, AT)
    expect(withContextWindow(first, 1_000_000, AT).usage?.contextWindow).toBe(1_000_000)
  })
})
