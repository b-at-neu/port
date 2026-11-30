// Key resolution fails closed: only a refusal from the encryption backend falls back to LINEAR_API_KEY.
import type { Platform } from '@/main/platform'
import type { SecretRefusalKind } from '@/types/linear'

export const LINEAR_KEY_SECRET = 'linear.apiKey'

export type LinearKeySource = 'stored' | 'env'

export type LinearKeyRefusalKind = SecretRefusalKind | 'missing'

export interface LinearKeyRefusal {
  readonly kind: LinearKeyRefusalKind
  readonly message: string
}

export type LinearKeyResult = { readonly ok: true; readonly key: string; readonly source: LinearKeySource } | ({ readonly ok: false } & LinearKeyRefusal)

type CredentialContext = Pick<Platform, 'secrets' | 'env'>

const MISSING = 'No Linear API key. Add one in port, or set LINEAR_API_KEY.'

/** Refusals that say the backend cannot hold a key, so the user's chosen key is not at stake. */
const BACKEND_REFUSALS: readonly SecretRefusalKind[] = ['plaintext-backend', 'unknown-backend', 'encryption-unavailable']

function envKey(ctx: CredentialContext): string | null {
  const value = ctx.env['LINEAR_API_KEY']?.trim()
  return value === undefined || value === '' ? null : value
}

export async function resolveLinearKey(ctx: CredentialContext): Promise<LinearKeyResult> {
  const stored = await ctx.secrets.read(LINEAR_KEY_SECRET)
  const env = envKey(ctx)
  if (stored.ok) {
    if (stored.value !== null) return { ok: true, key: stored.value, source: 'stored' }
    return env === null ? { ok: false, kind: 'missing', message: MISSING } : { ok: true, key: env, source: 'env' }
  }
  if (env !== null && BACKEND_REFUSALS.includes(stored.kind)) return { ok: true, key: env, source: 'env' }
  return { ok: false, kind: stored.kind, message: stored.message }
}

/** The same answer as `resolveLinearKey`, without the key. */
export async function linearKeyStatus(ctx: CredentialContext): Promise<{ readonly source: LinearKeySource | null; readonly refusal: LinearKeyRefusal | null }> {
  const resolved = await resolveLinearKey(ctx)
  if (resolved.ok) return { source: resolved.source, refusal: null }
  return { source: null, refusal: { kind: resolved.kind, message: resolved.message } }
}
