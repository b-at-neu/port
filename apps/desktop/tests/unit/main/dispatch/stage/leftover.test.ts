import { describe, expect, it } from 'vitest'
import { isLeftover, isLockfileOnly } from '@/main/dispatch/stage/leftover'

describe('isLockfileOnly', () => {
  it.each([
    [['package-lock.json'], true],
    [['package-lock.json', 'apps/web/pnpm-lock.yaml'], true],
    [['yarn.lock', 'bun.lockb'], true],
    [[], false],
    [['package-lock.json', 'src/index.ts'], false],
    [['package.json'], false],
    [['docs/package-lock.json.bak'], false],
  ])('%j → %s', (paths, expected) => {
    expect(isLockfileOnly(paths)).toBe(expected)
  })
})

describe('isLeftover', () => {
  it('is true only for a cleanup failure', () => {
    expect(isLeftover({ reason: 'cleanup-failed' })).toBe(true)
    expect(isLeftover({ reason: 'error' })).toBe(false)
    expect(isLeftover({ reason: 'crash' })).toBe(false)
  })
})
