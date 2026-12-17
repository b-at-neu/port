import { describe, expect, it } from 'vitest'
import { createPathOps } from '@/main/platform/paths'
import { trustFromGlobalConfig } from '@/main/repos/config/trust'

const posix = createPathOps('posix', { home: '/home/me' })
const win32 = createPathOps('win32', { home: 'C:\\Users\\me' })
const accepted = { hasTrustDialogAccepted: true }

describe('trustFromGlobalConfig', () => {
  it.each([
    ['root trusted', { projects: { '/work/demo': accepted } }, 'trusted'],
    ['parent trusted', { projects: { '/work': accepted } }, 'trusted'],
    ['only a child trusted', { projects: { '/work/demo/sub': accepted } }, 'untrusted'],
    ['sibling sharing a prefix', { projects: { '/work/demo2': accepted } }, 'untrusted'],
    ['entry not accepted', { projects: { '/work/demo': { hasTrustDialogAccepted: false } } }, 'untrusted'],
    ['relative key ignored', { projects: { 'work/demo': accepted } }, 'untrusted'],
    ['no projects', {}, 'unknown'],
    ['not an object', 'text', 'unknown'],
  ])('%s is %s', (_name, value, expected) => {
    expect(trustFromGlobalConfig(value, '/work/demo', posix)).toBe(expected)
  })

  it('matches a forward-slash Windows key against a native root', () => {
    expect(trustFromGlobalConfig({ projects: { 'C:/Work/Demo': accepted } }, 'C:\\work\\demo', win32)).toBe('trusted')
  })
})
