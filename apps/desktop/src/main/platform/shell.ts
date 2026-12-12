import { runExecutable } from '@/main/platform/run'
import type { ShellRunner } from '@/types/platform'

interface ShellInvocation {
  readonly file: string
  readonly args: readonly string[]
  readonly verbatim: boolean
}

/** A login shell on POSIX so the operator's PATH applies; `cmd.exe` on Windows, with its own quoting left untouched. */
export function shellInvocation(params: { readonly platform: NodeJS.Platform; readonly env: NodeJS.ProcessEnv; readonly command: string }): ShellInvocation {
  const { platform, env, command } = params
  if (platform === 'win32') return { file: env['ComSpec'] ?? 'cmd.exe', args: ['/d', '/s', '/c', `"${command}"`], verbatim: true }
  const shell = env['SHELL']
  return { file: shell !== undefined && shell.startsWith('/') ? shell : '/bin/sh', args: ['-l', '-c', command], verbatim: false }
}

export const runShell: ShellRunner = (command, options) => {
  const { file, args, verbatim } = shellInvocation({ platform: process.platform, env: process.env, command })
  return runExecutable(file, args, { cwd: options.cwd, timeoutMs: options.timeoutMs, env: process.env, verbatim })
}
