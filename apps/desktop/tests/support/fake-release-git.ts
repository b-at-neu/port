// A scripted `ctx.run` for release scenarios: the git calls the bump makes and the `node` a versionCommand runs, recorded, with the remote's branches held in a map.
import { readFileSync } from 'node:fs'
import type { CommandResult, KnownCommand } from '@/types/platform'

export interface RecordedCall {
  readonly command: KnownCommand
  readonly args: readonly string[]
  readonly cwd: string | undefined
}

export interface FakeReleaseGit {
  readonly run: (command: KnownCommand, args: readonly string[], options?: { readonly cwd?: string }) => Promise<CommandResult>
  readonly calls: RecordedCall[]
  /** `bump/v…` branch name to tip sha on origin. */
  readonly remote: Map<string, string>
  /** Branch to the tip it moves to right after the next `ls-remote` answers, as a push from someone else would. */
  readonly moveAfterLookup: Map<string, string>
  /** Path to content staged for the last commit built. */
  readonly staged: Map<string, string>
  /** Called for `node`; its result is the command's exit. Defaults to success. */
  node: (args: readonly string[], cwd: string | undefined) => CommandResult
  /** What `git diff --name-only -z --diff-filter=M` lists after the command ran. */
  modified: string[]
}

const ok = (stdout = ''): CommandResult => ({ ok: true, stdout, stderr: '' })

export function createFakeReleaseGit(): FakeReleaseGit {
  const calls: RecordedCall[] = []
  const remote = new Map<string, string>()
  const staged = new Map<string, string>()
  const blobs = new Map<string, string>()
  const moveAfterLookup = new Map<string, string>()
  const fake: FakeReleaseGit = {
    calls,
    remote,
    moveAfterLookup,
    staged,
    node: () => ok(),
    modified: [],
    run: (command, args, options) => {
      calls.push({ command, args, cwd: options?.cwd })
      if (command === 'node') return Promise.resolve(fake.node(args, options?.cwd))
      const [verb, ...rest] = args
      switch (verb) {
        case 'ls-remote': {
          const branch = (rest.at(-1) ?? '').replace('refs/heads/', '')
          const tip = remote.get(branch)
          const moved = moveAfterLookup.get(branch)
          if (moved !== undefined) {
            remote.set(branch, moved)
            moveAfterLookup.delete(branch)
          }
          return Promise.resolve(ok(tip === undefined ? '' : `${tip}\trefs/heads/${branch}\n`))
        }
        case 'read-tree':
          staged.clear()
          return Promise.resolve(ok())
        case 'hash-object': {
          const sha = `blob-${String(blobs.size)}`
          blobs.set(sha, readFileSync(rest.at(-1) ?? '', 'utf8'))
          return Promise.resolve(ok(`${sha}\n`))
        }
        case 'update-index': {
          const [, sha = '', path = ''] = (rest.at(-1) ?? '').split(',')
          staged.set(path, blobs.get(sha) ?? '')
          return Promise.resolve(ok())
        }
        case 'diff':
          return Promise.resolve(ok(fake.modified.map((path) => `${path}\0`).join('')))
        case 'write-tree':
          return Promise.resolve(ok('tree-sha\n'))
        case 'commit-tree':
          return Promise.resolve(ok('bump-sha\n'))
        case 'cat-file':
          return Promise.resolve(ok(rest[0] === 'commit' ? 'tree tree-sha\ngpgsig -----BEGIN SIGNATURE-----\n sig\n\nsubject\n' : ''))
        case 'push': {
          const refspec = rest.at(-1) ?? ''
          const [sha = '', ref = ''] = refspec.split(':')
          remote.set(ref.replace('refs/heads/', ''), sha)
          return Promise.resolve(ok())
        }
        default:
          return Promise.resolve(ok())
      }
    },
  }
  return fake
}
