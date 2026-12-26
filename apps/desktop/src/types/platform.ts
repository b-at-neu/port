import type { LinearTransport } from '@/types/linear'
import type { FileDownload, InstallTargetInput, NativeUpdater } from '@/types/update'
import type { InstallationTokenRead } from '@/types/token'
import type { GitHubRepoRef } from '@/types/github'
import type { IdentityService } from '@/types/identity'

export type ClaudeOptions =Omit<RunCommandOptions, 'whichEnv' | 'platform'>

export type ReadLinesFromResult = FileResult<ReadLinesFromValue>

export interface ReadLinesFromValue {
  readonly lines: readonly string[]
  /** The caller's next `start`. A partial trailing line is never counted here, so a resumed read picks it up whole. */
  readonly bytesConsumed: number
  /** The only honest "there may be more past this window" signal; `nextOffset < size` is not one. */
  readonly filledBudget: boolean
}

export interface ReadLinesFromOptions {
  readonly maxBytes: number
}

export type DirEntryKind = 'file' | 'directory' | 'symlink' | 'other'

export interface DirEntry {
  readonly name: string
  readonly kind: DirEntryKind
}

export interface StatInfo {
  readonly kind: 'file' | 'directory' | 'other'
  readonly size: number
  readonly modifiedAt: string
}

/** `code` is the errno string (`EBUSY`), kept so a caller can tell a held file from a long path. */
export type RemoveDirectoryResult = { readonly ok: true } | { readonly ok: false; readonly code: string | null; readonly message: string }

export type FileResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly kind: FileFailureKind; readonly message: string }

/** ENOENT is a value, never an exception — callers must distinguish "no config" from "unreadable". */
export type FileFailureKind = 'not-found' | 'not-a-file' | 'permission-denied' | 'too-large' | 'unparseable' | 'io'

export type GhOptions = Omit<RunCommandOptions, 'whichEnv' | 'platform'>

export type GhClassification = 'unauthenticated' | 'rate-limited' | 'forbidden' | 'http-not-found' | 'network' | 'unknown'

/** An injectable `gh` invocation, so a test runs against a fake runner and needs no real `gh` binary. */
export type GhRunner = (args: readonly string[], options?: GhOptions) => Promise<GhResult>

export type GhResult =
  | { readonly ok: true; readonly stdout: string; readonly stderr: string }
  | Exclude<CommandResult, { ok: true } | { ok: false; kind: 'nonzero' }>
  | { readonly ok: false; readonly kind: GhClassification; readonly stdout: string; readonly stderr: string }

export interface GitHubRequest {
  readonly method: 'GET' | 'POST'
  /** `graphql` or `repos/…`, joined onto the API base. */
  readonly path: string
  readonly accept?: string
  /** JSON text, POST only. */
  readonly body?: string
  /** The target repository; used by the transport to select an installation token. Absent for public or repoless reads. */
  readonly repo?: GitHubRepoRef
}

export type GitHubHttpResult =
  | { readonly ok: true; readonly status: number; readonly headers: Readonly<Record<string, string>>; readonly body: string }
  | Exclude<CommandResult, { ok: true } | { ok: false; kind: 'nonzero' }>
  | { readonly ok: false; readonly kind: GhClassification; readonly status: number | null; readonly body: string; readonly message: string }
  | { readonly ok: false; readonly kind: 'app-not-installed'; readonly status: number | null; readonly body: string; readonly message: string; readonly installUrl?: string }
  | { readonly ok: false; readonly kind: 'service-unreachable'; readonly status: number | null; readonly body: string; readonly message: string }

/** Injectable, so a test runs against a fake and needs no network or token. */
export type GitHubTransport = (request: GitHubRequest) => Promise<GitHubHttpResult>

export interface ConditionalRequest {
  readonly method: 'GET'
  readonly path: string
  readonly accept?: string
  /** Sent verbatim as `If-None-Match`; absent → an unconditional GET. */
  readonly ifNoneMatch?: string
  /** The target repository; used by the transport to select an installation token. */
  readonly repo?: GitHubRepoRef
}

/** A 304 is a success here — `notModified` is the discriminant, and only a request that sent a validator can produce one. */
export type ConditionalHttpResult =
  | { readonly ok: true; readonly notModified: false; readonly status: number; readonly headers: Readonly<Record<string, string>>; readonly body: string }
  | { readonly ok: true; readonly notModified: true; readonly status: 304; readonly headers: Readonly<Record<string, string>> }
  | Exclude<GitHubHttpResult, { ok: true }>

export type ConditionalTransport = (request: ConditionalRequest) => Promise<ConditionalHttpResult>

export type DirectorySizeResult =
  | { readonly ok: true; readonly bytes: number; readonly entries: number; readonly truncated: boolean }
  | { readonly ok: false; readonly kind: 'not-found' | 'io'; readonly message: string }

export type GitRunner = (args: readonly string[], cwd: string) => Promise<CommandResult>

export type GitLinesResult = { readonly ok: true; readonly lines: readonly string[] } | Exclude<CommandResult, { ok: true }>

export type PathFlavour = 'posix' | 'win32'

declare const repoKeyBrand: unique symbol

/** Branded so a plain string path can never be passed where a normalised key is expected. */
export type RepoKey = string & { readonly [repoKeyBrand]: true }

export interface PathOps {
  readonly flavour: PathFlavour
  toNative(p: string): string
  toPosix(p: string): string
  pathKey(p: string): RepoKey
  samePath(a: string, b: string): boolean
  contains(parent: string, child: string): boolean
  expandHome(p: string): string
  resolveFrom(base: string, p: string): string
  join(base: string, ...segments: string[]): string
  dirname(p: string): string
  basename(p: string): string
}

/** A literal union, so an adapter reaching for a POSIX-only utility is a compile-time error. */
export type KnownCommand = 'git' | 'gh' | 'node' | 'claude'

interface SpawnOutcome {
  readonly stdout: string
  readonly stderr: string
}

interface SpawnParams {
  readonly cwd: string | undefined
  readonly timeout: number
  readonly maxBuffer: number
  readonly env: NodeJS.ProcessEnv
  readonly verbatim: boolean
  readonly encoding: OutputEncoding
}

/** How stdout is decoded; `base64` carries bytes that aren't text. */
export type OutputEncoding = 'utf8' | 'base64'

/** Rejects with a plain, duck-typed failure, so a fake spawner in a test needs no real
 *  spawn-error shape. */
export type Spawner = (absPath: string, args: readonly string[], params: SpawnParams) => Promise<SpawnOutcome>

export interface RunExecutableOptions {
  readonly cwd?: string
  readonly timeoutMs?: number
  readonly maxBytes?: number
  readonly env?: NodeJS.ProcessEnv
  /** Windows only: pass the arguments to the executable without re-quoting them. */
  readonly verbatim?: boolean
  readonly encoding?: OutputEncoding
  readonly spawner?: Spawner
}

/** Unlike `GitRunner`, takes an env and a stdout encoding. */
export type EnvGitRunner = (args: readonly string[], options: { readonly cwd: string; readonly env?: NodeJS.ProcessEnv; readonly encoding?: OutputEncoding; readonly timeoutMs?: number }) => Promise<CommandResult>

export interface RunCommandOptions extends RunExecutableOptions {
  readonly whichEnv?: WhichEnv
  readonly platform?: NodeJS.Platform
  readonly resolve?: (options: { command: KnownCommand; env: WhichEnv; platform: NodeJS.Platform }) => Promise<WhichResult>
}

// One error rule, everywhere: a condition a human could cause is a value; a programmer mistake is a throw.
export type CommandResult =
  | { readonly ok: true; readonly stdout: string; readonly stderr: string }
  | { readonly ok: false; readonly kind: 'not-found'; readonly command: string; readonly searched: readonly string[] }
  | { readonly ok: false; readonly kind: 'cwd-missing'; readonly cwd: string }
  | { readonly ok: false; readonly kind: 'nonzero'; readonly code: number; readonly stdout: string; readonly stderr: string }
  | { readonly ok: false; readonly kind: 'signalled'; readonly signal: string; readonly stderr: string }
  | { readonly ok: false; readonly kind: 'timeout'; readonly timeoutMs: number; readonly stderr: string }
  | { readonly ok: false; readonly kind: 'output-too-large'; readonly maxBytes: number }
  | { readonly ok: false; readonly kind: 'spawn-failed'; readonly message: string }

/** Main's one clock; a caller that needs milliseconds calls `now().getTime()`. */
export interface Clock {
  readonly now: () => Date
}

/** Runs one command line through the operator's login shell. */
export type ShellRunner = (command: string, options: { readonly cwd: string; readonly timeoutMs: number }) => Promise<CommandResult>

export type CommandRunner = (command: KnownCommand, args: readonly string[], options?: RunCommandOptions) => Promise<CommandResult>

/** Member names match `StoreFs`, so `createJsonStore({ fs: ctx.fs })` needs no adapter. */
export interface PlatformFs {
  readonly readJson: <T = unknown>(path: string) => Promise<FileResult<T>>
  readonly writeJsonAtomic: (path: string, value: unknown) => Promise<FileResult<void>>
  readonly ensureDir: (path: string) => Promise<FileResult<void>>
  readonly exists: (path: string) => Promise<boolean>
  readonly readText: (path: string) => Promise<FileResult<string>>
  readonly writeText: (path: string, text: string) => Promise<FileResult<void>>
  readonly appendText: (path: string, text: string) => Promise<FileResult<void>>
  readonly list: (path: string) => Promise<FileResult<readonly DirEntry[]>>
  readonly stat: (path: string) => Promise<FileResult<StatInfo>>
  readonly remove: (path: string) => Promise<FileResult<void>>
  readonly removeDirectory: (path: string) => Promise<RemoveDirectoryResult>
  readonly rename: (from: string, to: string) => Promise<FileResult<void>>
  readonly readLinesFrom: (path: string, start: number, options: ReadLinesFromOptions) => Promise<ReadLinesFromResult>
}

export interface PlatformPaths {
  readonly userData: string
  readonly temp: string
  readonly logs: string
}

export interface PlatformDialogs {
  readonly chooseDirectory: () => Promise<string | null>
  readonly chooseFolder: () => Promise<string | null>
  readonly chooseSavePath: (defaultName: string) => Promise<string | null>
}

/** The Electron-bound update I/O: where installers land, how they download and open, and the native updater. */
export interface PlatformUpdates {
  readonly isPackaged: boolean
  readonly installHost: InstallTargetInput
  readonly downloadsDir: () => string
  readonly download: FileDownload
  /** Resolves with an error string, empty on success, like Electron's `shell.openPath`. */
  readonly open: (path: string) => Promise<string>
  readonly reveal: (path: string) => void
  readonly native: () => NativeUpdater
}

export interface NativeNotify {
  readonly focused: () => boolean
  readonly show: (notice: { readonly title: string; readonly body: string }, onClick: () => void) => void
}

/** One mockup to render: `file` is where the PNG is written, `html` is an untrusted fragment. */
export interface MockupCaptureRequest {
  readonly html: string
  readonly theme: 'light' | 'dark'
  readonly width: number
  readonly height: number
  /** The screen scrolls in the finished app, so content taller than the window is allowed. */
  readonly scrolls: boolean
  readonly file: string
}

export type MockupCaptureResult = { readonly ok: true; readonly dataUrl: string } | { readonly ok: false; readonly message: string }

export interface PlatformCapture {
  /** Renders the fragment in a sandboxed window with no script and no network, writes the PNG to `request.file` and returns it as a data URL. Never throws. */
  readonly mockup: (request: MockupCaptureRequest, signal: AbortSignal) => Promise<MockupCaptureResult>
}

export type GithubAuthResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string }

export interface DeviceCodeDetails {
  readonly userCode: string
  readonly deviceCode: string
  readonly verificationUri: string
  readonly expiresInMs: number
  readonly intervalMs: number
}

export interface DeviceTokenPayload {
  readonly access_token?: string
  readonly refresh_token?: string
  readonly expires_in?: number
  readonly refresh_token_expires_in?: number
  readonly error?: string
  readonly interval?: number
}

export interface GithubUserInfo {
  readonly id: number
  readonly login: string
}

export interface TokenPair {
  readonly userToken: string
  readonly refreshToken: string
  readonly userTokenExpiresIn: number
  readonly refreshTokenExpiresIn: number
}

/** All GitHub auth HTTP calls, isolated so the rest of main never imports fetch. */
export interface GithubAuthClient {
  requestDeviceCode(): Promise<GithubAuthResult<DeviceCodeDetails>>
  pollDeviceToken(deviceCode: string): Promise<GithubAuthResult<DeviceTokenPayload>>
  fetchUser(userToken: string): Promise<GithubAuthResult<GithubUserInfo>>
  refresh(refreshToken: string): Promise<GithubAuthResult<TokenPair>>
  mintInstallationToken(userToken: string, owner: string, name: string): Promise<InstallationTokenRead>
  /** GET to the token service root with a short timeout; `true` on any HTTP reply, `false` on network error or timeout. */
  probeTokenService(): Promise<boolean>
}

/** The three GitHub transports one client carries; the host's reads GitHub, the E2E build's reads the fake. */
export interface GitHubClient {
  readonly request: GitHubTransport
  readonly conditional: ConditionalTransport
  readonly public: GitHubTransport
}

/** What `runCommand` executes, or the failure that stops it before a spawn. */
export type ResolvedCommand = { readonly ok: true; readonly path: string; readonly args: readonly string[]; readonly env: NodeJS.ProcessEnv | undefined } | Extract<CommandResult, { readonly ok: false }>

export type ImageFetchResult =
  | { readonly ok: true; readonly dataUrl: string; readonly contentType: string; readonly bytes: number }
  | { readonly ok: false; readonly kind: 'blocked' | 'not-found' | 'too-large' | 'not-image' | 'network' }

export type ImageTransport = (url: string) => Promise<ImageFetchResult>

/** The one seam between the app and the host: the E2E build swaps it for a route that never reaches a host binary or the network. */
export interface PlatformRoute {
  resolveCommand(command: KnownCommand, args: readonly string[], options: RunCommandOptions): Promise<ResolvedCommand>
  githubClient(real: GitHubClient, run: (command: KnownCommand, args: readonly string[]) => Promise<CommandResult>): GitHubClient
  linearTransport(real: LinearTransport): LinearTransport
  imageTransport(real: ImageTransport): ImageTransport
  /** Replaces the GitHub identity and token mint; empty on the host route. */
  authOverrides(real: GithubAuthClient): { readonly identity?: IdentityService; readonly githubAuth?: GithubAuthClient }
}

export type WhichResult =
  | { readonly ok: true; readonly path: string }
  | { readonly ok: false; readonly kind: 'not-found'; readonly command: string; readonly searched: readonly string[] }

export interface WhichOptions {
  readonly command: string
  readonly env: WhichEnv
  readonly platform: NodeJS.Platform
  /** Injectable existence/executable probe — real filesystem access by
   *  default, a stub in tests so no binary needs to actually be installed. */
  readonly probe?: (candidate: string) => Promise<boolean>
}

export interface WhichEnv {
  readonly PATH?: string
  readonly PATHEXT?: string
  readonly [key: string]: string | undefined
}
