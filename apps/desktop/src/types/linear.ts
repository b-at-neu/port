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
