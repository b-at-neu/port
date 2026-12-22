// Encrypted single-entry session store for the GitHub user session.
// Tokens are never stored in plaintext — a plaintext or unknown keyring
// refuses the write, exactly as the Linear key does.
import type { SecretStore } from '@/types/linear'
import type { Clock } from '@/types/platform'
import { githubSessionSchema, type GithubSession } from '@/types/identity'

const SECRET_NAME = 'github-session'

export interface SessionStore {
  read(now: Date): Promise<GithubSession | null | 'unavailable'>
  write(session: GithubSession): Promise<{ readonly ok: true } | { readonly ok: false; readonly message: string }>
  remove(): Promise<void>
}

export interface SessionStoreOptions {
  readonly secrets: SecretStore
  readonly clock: Clock
}

export function userTokenExpired(session: GithubSession, now: Date): boolean {
  return new Date(session.userTokenExpiresAt).getTime() <= now.getTime()
}

export function refreshTokenExpired(session: GithubSession, now: Date): boolean {
  return new Date(session.refreshTokenExpiresAt).getTime() <= now.getTime()
}

export function createSessionStore(options: SessionStoreOptions): SessionStore {
  const { secrets } = options

  async function read(now: Date): Promise<GithubSession | null | 'unavailable'> {
    const refusal = secrets.canStore()
    if (refusal !== null) return 'unavailable'
    const result = await secrets.read(SECRET_NAME)
    if (!result.ok) {
      if (result.kind === 'plaintext-backend' || result.kind === 'unknown-backend' || result.kind === 'encryption-unavailable') return 'unavailable'
      return null
    }
    if (result.value === null) return null
    try {
      const parsed = githubSessionSchema.safeParse(JSON.parse(result.value))
      if (!parsed.success) return null
      void now
      return parsed.data
    } catch {
      return null
    }
  }

  async function write(session: GithubSession): Promise<{ readonly ok: true } | { readonly ok: false; readonly message: string }> {
    const refusal = secrets.canStore()
    if (refusal !== null) return { ok: false, message: refusal.message }
    const written = await secrets.write(SECRET_NAME, JSON.stringify(session))
    return written.ok ? { ok: true } : { ok: false, message: written.message }
  }

  async function remove(): Promise<void> {
    await secrets.remove(SECRET_NAME)
  }

  return { read, write, remove }
}
