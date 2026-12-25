import { gh } from '@/main/platform/gh'
import { githubAuth } from '@/main/platform/github-auth'
import { git } from '@/main/platform/git'
import { directorySize } from '@/main/platform/disk'
import { runCommand } from '@/main/platform/run'
import { defaultSdk, type Sdk } from '@/main/platform/sdk'
import { linearHttp } from '@/main/platform/linear-http'
import { createSecretStore } from '@/main/platform/secrets'
import { runShell } from '@/main/platform/shell'
import {
  appendTextFile,
  ensureDirectory,
  listDirectory,
  pathExists,
  readJsonFile,
  readLinesFrom,
  readTextFile,
  removeDirectory,
  removeFile,
  renamePath,
  statPath,
  writeJsonFileAtomic,
  writeTextFile,
} from '@/main/platform/files'
import { pathOps } from '@/main/platform/paths'
import { which } from '@/main/platform/which'
import type { GithubBinding } from '@/main/platform/github-binding'
import type { LinearTransport, SecretCipher, SecretStore } from '@/types/linear'
import type { AppInfo } from '@/types/settings'
import type { Clock, CommandRunner, ConditionalTransport, DirectorySizeResult, GhOptions, GhResult, GhRunner, GithubAuthClient, GitHubTransport, GitRunner, ImageTransport, NativeNotify, PlatformCapture, PlatformDialogs, PlatformFs, PlatformPaths, PlatformUpdates, ShellRunner, WhichEnv, WhichResult } from '@/types/platform'
import type { GitHubRepoRef } from '@/types/github'
import type { InstallTargetInput } from '@/types/update'

/** Every host adapter, bound once; an action reaches I/O only through these. */
export interface Platform {
  readonly gh: GhRunner
  readonly ghWrite: (repo: GitHubRepoRef, args: readonly string[], options?: GhOptions) => Promise<GhResult>
  readonly githubAuth: GithubAuthClient
  readonly git: GitRunner
  readonly run: CommandRunner
  readonly shell: ShellRunner
  readonly fs: PlatformFs
  readonly sdk: Sdk
  readonly githubHttp: GitHubTransport
  readonly githubConditional: ConditionalTransport
  readonly githubPublic: GitHubTransport
  readonly linearHttp: LinearTransport
  readonly images: ImageTransport
  readonly secrets: SecretStore
  readonly clock: Clock
  readonly paths: PlatformPaths
  readonly info: () => AppInfo
  readonly dialogs: PlatformDialogs
  readonly notify: NativeNotify
  readonly capture: PlatformCapture
  readonly which: (command: string) => Promise<WhichResult>
  readonly env: WhichEnv
  readonly claudeHome: string
  readonly claudeConfigFile: string
  readonly directorySize: (path: string) => Promise<DirectorySizeResult>
  readonly updates: PlatformUpdates
  /** Opens a file in the system's default app. Resolves with an error string, empty on success, like Electron's `shell.openPath`. */
  readonly openPath: (path: string) => Promise<string>
}

/** The Electron-bound facts, passed in by the composition root so this file imports no `electron`. */
export type PlatformHost = Pick<Platform, 'paths' | 'info' | 'dialogs' | 'notify' | 'capture' | 'updates' | 'openPath'> & { readonly cipher: SecretCipher }

/** With `claudeConfigFilePath`, the one place `CLAUDE_CONFIG_DIR` is read. */
export function claudeHomeDir(): string {
  const fromEnv = process.env['CLAUDE_CONFIG_DIR']
  if (typeof fromEnv === 'string' && fromEnv !== '') return fromEnv
  return pathOps.expandHome('~/.claude')
}

/** Claude Code's global config: inside `CLAUDE_CONFIG_DIR` when set, else in the home directory (not inside `~/.claude`). */
export function claudeConfigFilePath(): string {
  const fromEnv = process.env['CLAUDE_CONFIG_DIR']
  if (typeof fromEnv === 'string' && fromEnv !== '') return pathOps.join(fromEnv, '.claude.json')
  return pathOps.expandHome('~/.claude.json')
}

function unavailable(member: string): never {
  throw new Error(`${member} is not available without a window`)
}

/** The host for a thread with no window, such as the worker; its Electron-bound members throw. */
export function headlessHost(paths: PlatformPaths): PlatformHost {
  return {
    paths,
    info: () => unavailable('info'),
    cipher: {
      available: () => unavailable('cipher.available'),
      backend: () => unavailable('cipher.backend'),
      encrypt: () => unavailable('cipher.encrypt'),
      decrypt: () => unavailable('cipher.decrypt'),
    },
    dialogs: {
      chooseDirectory: () => unavailable('dialogs.chooseDirectory'),
      chooseFolder: () => unavailable('dialogs.chooseFolder'),
      chooseSavePath: () => unavailable('dialogs.chooseSavePath'),
    },
    notify: {
      focused: () => unavailable('notify.focused'),
      show: () => unavailable('notify.show'),
    },
    capture: {
      mockup: () => unavailable('capture.mockup'),
    },
    openPath: () => unavailable('openPath'),
    updates: {
      get isPackaged(): boolean {
        return unavailable('updates.isPackaged')
      },
      get installHost(): InstallTargetInput {
        return unavailable('updates.installHost')
      },
      downloadsDir: () => unavailable('updates.downloadsDir'),
      download: () => unavailable('updates.download'),
      open: () => unavailable('updates.open'),
      reveal: () => unavailable('updates.reveal'),
      native: () => unavailable('updates.native'),
    },
  }
}

export const hostFs: PlatformFs = {
  readJson: readJsonFile,
  writeJsonAtomic: writeJsonFileAtomic,
  ensureDir: ensureDirectory,
  exists: pathExists,
  readText: readTextFile,
  writeText: writeTextFile,
  appendText: appendTextFile,
  list: listDirectory,
  stat: statPath,
  remove: removeFile,
  removeDirectory,
  rename: renamePath,
  readLinesFrom,
}

export function createPlatform(host: PlatformHost, binding: GithubBinding, sharedSecrets?: SecretStore, sharedClock?: Clock): Platform {
  const { cipher, ...rest } = host
  return {
    gh,
    githubAuth,
    git: (args, cwd) => git(args, { cwd }),
    run: runCommand,
    shell: runShell,
    fs: hostFs,
    sdk: defaultSdk,
    linearHttp,
    secrets: sharedSecrets ?? createSecretStore({ fs: hostFs, file: pathOps.join(host.paths.userData, 'secrets.json'), cipher }),
    clock: sharedClock ?? { now: () => new Date() },
    which: (command) => which({ command, env: process.env, platform: process.platform }),
    env: process.env,
    claudeHome: claudeHomeDir(),
    claudeConfigFile: claudeConfigFilePath(),
    directorySize: (path) => directorySize(path),
    ...binding,
    ...rest,
  }
}
