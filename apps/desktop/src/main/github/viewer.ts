import type { IdentityService } from '@/types/identity'
import type { ViewerLoginRead } from '@/types/tracker'

/** The operator's signed-in login, resolved from the identity service; synchronously cached when available. */
export function createViewerReader(identity: Pick<IdentityService, 'status' | 'identity'>): () => Promise<ViewerLoginRead> {
  return async () => {
    const cached = identity.identity()
    if (cached !== null) return { ok: true, login: cached }
    const status = await identity.status()
    if (status.kind === 'signed-in') return { ok: true, login: status.login }
    return { ok: false, kind: 'no-data', message: 'not signed in to GitHub' }
  }
}
