// A scripted `ctx.run` for release scenarios: the git calls a versionCommand's worktree makes and the `node` it runs, recorded.
import type { CommandResult, KnownCommand } from '@/types/platform'

export interface RecordedCall {
  readonly command: KnownCommand
  readonly args: readonly string[]
  readonly cwd: string | undefined
}

export interface FakeReleaseGit {
  readonly run: (command: KnownCommand, args: readonly string[], options?: { readonly cwd?: string }) => Promise<CommandResult>
  readonly calls: RecordedCall[]
  /** Called for `node`; its result is the command's exit. Defaults to success. */
  node: (args: readonly string[], cwd: string | undefined) => CommandResult
  /** What `git diff --name-only -z --diff-filter=M` lists after the command ran. */
  modified: string[]
}

const ok = (stdout = ''): CommandResult => ({ ok: true, stdout, stderr: '' })

export function createFakeReleaseGit(): FakeReleaseGit {
  const calls: RecordedCall[] = []
  const fake: FakeReleaseGit = {
    calls,
    node: () => ok(),
    modified: [],
    run: (command, args, options) => {
      calls.push({ command, args, cwd: options?.cwd })
      if (command === 'node') return Promise.resolve(fake.node(args, options?.cwd))
      return Promise.resolve(args[0] === 'diff' ? ok(fake.modified.map((path) => `${path}\0`).join('')) : ok())
    },
  }
  return fake
}
