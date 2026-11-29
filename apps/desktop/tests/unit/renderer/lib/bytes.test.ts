import { describe, expect, it } from 'vitest'
import { formatBytes } from '@/renderer/lib/bytes'

describe('formatBytes', () => {
  it.each([
    [0, '0 B'],
    [512, '512 B'],
    [1536, '1.5 KB'],
    [38 * 1024 ** 2, '38.0 MB'],
    [Math.round(1.2 * 1024 ** 3), '1.2 GB'],
  ])('formats %d as %s', (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text)
  })
})
