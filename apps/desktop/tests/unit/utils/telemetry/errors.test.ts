import { describe, expect, it } from 'vitest'
import { errorClassOf, scrubError } from '@/utils/telemetry/errors'
import { FRAME } from '@/utils/telemetry/properties'

function stackOf(...frames: string[]): { name: string; stack: string } {
  return { name: 'Error', stack: ['Error: /home/alice/secret', ...frames.map((f) => `    at ${f}`)].join('\n') }
}

describe('scrubError top_frame', () => {
  it.each([
    ['macOS app.asar', 'run (/Applications/Port.app/Contents/Resources/app.asar/out/main/index.js:12:3)', 'out/main/index.js:12'],
    ['Windows app.asar', 'run (C:\\Users\\Alice\\AppData\\Local\\Port\\resources\\app.asar\\out\\main\\index.js:12:3)', 'out/main/index.js:12'],
    ['file URL', 'file:///opt/Port/resources/app.asar/out/renderer/assets/index-AbC1.js:1:999', 'out/renderer/assets/index-abc1.js:1'],
  ])('reduces a %s frame to an out/ path', (_name, frame, expected) => {
    const { top_frame } = scrubError(stackOf(frame))
    expect(top_frame).toBe(expected)
    expect(top_frame).toMatch(FRAME)
  })

  it('gives null and leaks no message text when every frame is internal', () => {
    const scrubbed = scrubError(stackOf('node:internal/process/task_queues:95:5', 'electron/js2c/browser_init:2:1'))
    expect(scrubbed.top_frame).toBeNull()
    expect(JSON.stringify(scrubbed)).not.toContain('alice')
  })

  it('skips node_modules frames', () => {
    const scrubbed = scrubError(stackOf('x (/app/out/main/node_modules/zod/index.js:3:4)', 'y (/app/out/main/index.js:7:8)'))
    expect(scrubbed.top_frame).toBe('out/main/index.js:7')
  })

  it('never throws on a non-error value', () => {
    expect(scrubError(null).top_frame).toBeNull()
    expect(scrubError('boom').error_class).toBe('other')
  })
})

describe('errorClassOf', () => {
  class FooError extends Error {
    override name = 'FooError'
  }
  it.each([
    [new TypeError('x'), 'TypeError'],
    [new FooError('x'), 'other'],
    ['thrown string', 'other'],
    [42, 'other'],
  ])('maps %s to %s', (value, expected) => {
    expect(errorClassOf(value)).toBe(expected)
  })
})

describe('fingerprint', () => {
  const at = (column: number) => scrubError(stackOf(`f (/app/out/main/index.js:12:${column})`)).fingerprint

  it('is stable for one site and differs by column', () => {
    expect(at(3)).toBe(at(3))
    expect(at(3)).not.toBe(at(4))
  })

  it('is 16 lowercase hex characters, with or without frames', () => {
    expect(at(3)).toMatch(/^[0-9a-f]{16}$/)
    expect(scrubError(undefined).fingerprint).toMatch(/^[0-9a-f]{16}$/)
  })
})
