import type { DisplayKey } from '@/utils/labels/display'
import type { ResolvedRepoConfig } from '@/utils/repos'

export type LinearFailureKind = 'unauthenticated' | 'forbidden' | 'rate-limited' | 'unparseable' | 'graphql' | 'network' | 'timeout' | 'output-too-large'

export interface RateLimitInfo {
  /** `null` when Linear sent no rate-limit header. */
  readonly remaining: number | null
  /** Epoch ms, `null` when unknown. */
  readonly resetAt: number | null
}

/** A failure never carries a body or headers. */
export type LinearHttpResult =
  | { readonly ok: true; readonly data: unknown; readonly rateLimit: RateLimitInfo }
  | { readonly ok: false; readonly kind: LinearFailureKind; readonly message: string; readonly resetAt: number | null }

export interface LinearRequest {
  readonly query: string
  readonly variables: Record<string, unknown>
  readonly apiKey: string
}

export type LinearTransport = (request: LinearRequest) => Promise<LinearHttpResult>

/** `os` stands for macOS and Windows, where Electron names no backend. */
export type SecretBackend = 'basic_text' | 'gnome_libsecret' | 'kwallet' | 'kwallet5' | 'kwallet6' | 'unknown' | 'os'

export interface SecretCipher {
  available(): boolean
  backend(): SecretBackend
  /** Returns base64. */
  encrypt(text: string): string
  decrypt(base64: string): string
}

/** What a setup check needs from a repository's config. */
export type LinearSetupSubject = Pick<ResolvedRepoConfig, 'tracker' | 'ticketPrefix' | 'displayVocabulary'>

export type LinearSetupProblem = { readonly team: string; readonly message: string } & (
  | { readonly kind: 'key' }
  | { readonly kind: 'team-not-found' }
  | { readonly kind: 'state-missing'; readonly name: string }
  | { readonly kind: 'state-duplicated'; readonly name: string; readonly count: number }
  | { readonly kind: 'state-wrong-type'; readonly name: string; readonly type: string }
  | { readonly kind: 'label-missing'; readonly name: string }
  | { readonly kind: 'label-is-group'; readonly name: string }
)

export type LinearSetupWarning = { readonly message: string } & (
  | { readonly kind: 'git-automation'; readonly event: 'draft' | 'start' | 'review' | 'mergeable'; readonly state: string }
  | { readonly kind: 'git-automation-unknown' }
)

export type LinearSetupResult = { readonly team: string; readonly checkedAt: string } & (
  | { readonly kind: 'passed'; readonly warnings: readonly LinearSetupWarning[] }
  | { readonly kind: 'failed'; readonly problems: readonly LinearSetupProblem[]; readonly warnings: readonly LinearSetupWarning[] }
  | { readonly kind: 'unavailable'; readonly message: string }
)

/** `kind` is the client's failure kind, never one that carries a key. */
export interface LinearReplyFailure {
  readonly ok: false
  readonly kind: string
  readonly message: string
}

export type LinearTeamList = { readonly ok: true; readonly teams: readonly { readonly id: string; readonly key: string; readonly name: string }[]; readonly complete: boolean } | LinearReplyFailure

/** One state or label a setup check found missing and the app may add. */
export interface Creatable {
  readonly kind: 'state' | 'label'
  readonly key: DisplayKey
  readonly name: string
  readonly color: string
}

export type LinearCreateReply =
  | { readonly ok: true; readonly created: readonly string[]; readonly failure: { readonly name: string; readonly kind: string; readonly message: string } | null; readonly result: LinearSetupResult }
  | LinearReplyFailure

export type LinearConnectResult =
  | { readonly kind: 'proposed' | 'already-proposed'; readonly number: number; readonly url: string }
  | { readonly kind: 'already-connected'; readonly integration: string }
  | { readonly kind: 'failed'; readonly step: 'read' | 'ticket' | 'commit' | 'pr'; readonly message: string }

export interface LinearSetupGate {
  /** `null` means the repository doesn't use Linear. */
  verdict(subject: LinearSetupSubject): Promise<LinearSetupResult | null>
  /** Always checks, then records the result. */
  run(subject: LinearSetupSubject): Promise<LinearSetupResult>
  invalidate(): void
  /** Reports a Linear call's failure; an auth or schema failure invalidates every cached result. */
  failed(kind: string): void
}

export type SecretRefusalKind = 'plaintext-backend' | 'unknown-backend' | 'encryption-unavailable' | 'store-unreadable' | 'undecryptable' | 'io'

export type SecretRefusal = { readonly ok: false; readonly kind: SecretRefusalKind; readonly message: string }

export type SecretReadResult = { readonly ok: true; readonly value: string | null } | SecretRefusal

export type SecretWriteResult = { readonly ok: true } | SecretRefusal

export interface SecretStore {
  read(name: string): Promise<SecretReadResult>
  /** The refusal a write would hit from the backend, so a caller can fail before spending a network call. */
  canStore(): SecretRefusal | null
  write(name: string, value: string): Promise<SecretWriteResult>
  /** Never guarded, so a user on a plaintext backend can still clear an old entry. */
  remove(name: string): Promise<SecretWriteResult>
}
