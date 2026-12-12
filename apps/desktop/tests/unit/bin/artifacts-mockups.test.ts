import { describe, expect, it } from 'vitest'
import { MOCKUP_KEY, manifestViolation } from '../../../bin/artifacts.mjs'

describe('mockup publishing key', () => {
  it.each([
    ['scope-a1b2c3d4', true],
    ['scope-A1B2C3D4', false],
    ['scope-a1b2c3', false],
    ['scope-a1b2c3d45', false],
    ['scope-../../x1', false],
    ['other-a1b2c3d4', false],
  ])('%s', (key, valid) => {
    expect(MOCKUP_KEY.test(key)).toBe(valid)
  })
})

describe('mockup manifest', () => {
  const exists = (known: readonly string[]) => (file: string) => known.includes(file)
  it.each([
    ['a captured png', [{ file: 'abc-1.png', label: 'A' }], ['abc-1.png'], false],
    ['a file that was never captured', [{ file: 'abc-1.png', label: 'A' }], [], true],
    ['a path that escapes the folder', [{ file: '../abc-1.png', label: 'A' }], ['../abc-1.png'], true],
    ['an absolute path', [{ file: '/tmp/abc-1.png', label: 'A' }], ['/tmp/abc-1.png'], true],
    ['a label that breaks the markdown', [{ file: 'abc-1.png', label: 'A]' }], ['abc-1.png'], true],
    ['one file named twice', [{ file: 'a/x.png', label: 'A' }, { file: 'b/x.png', label: 'B' }], ['a/x.png', 'b/x.png'], true],
  ])('%s', (_name, manifest, known, violated) => {
    expect(manifestViolation(manifest, exists(known)) !== null).toBe(violated)
  })
})
