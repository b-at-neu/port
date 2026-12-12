import { describe, expect, it } from 'vitest'
import { shellInvocation } from '@/main/platform/shell'

describe('shellInvocation', () => {
  it.each<[string, NodeJS.Platform, NodeJS.ProcessEnv, { file: string; args: string[]; verbatim: boolean }]>([
    ['POSIX with an absolute SHELL', 'linux', { SHELL: '/bin/zsh' }, { file: '/bin/zsh', args: ['-l', '-c', 'pnpm lint'], verbatim: false }],
    ['POSIX without SHELL', 'darwin', {}, { file: '/bin/sh', args: ['-l', '-c', 'pnpm lint'], verbatim: false }],
    ['POSIX with a relative SHELL', 'linux', { SHELL: 'zsh' }, { file: '/bin/sh', args: ['-l', '-c', 'pnpm lint'], verbatim: false }],
    ['Windows with ComSpec', 'win32', { ComSpec: 'C:\\Windows\\System32\\cmd.exe' }, { file: 'C:\\Windows\\System32\\cmd.exe', args: ['/d', '/s', '/c', '"pnpm lint"'], verbatim: true }],
    ['Windows without ComSpec', 'win32', {}, { file: 'cmd.exe', args: ['/d', '/s', '/c', '"pnpm lint"'], verbatim: true }],
  ])('%s', (_name, platform, env, expected) => {
    expect(shellInvocation({ platform, env, command: 'pnpm lint' })).toEqual(expected)
  })
})
