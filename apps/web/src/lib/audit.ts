import { getConfig } from '@/lib/config.ts'
import type { Permissions } from '@/lib/permissions.ts'

export interface AuditEvent {
  githubUserId: number
  githubLogin: string
  repo: string
  installationId: number | null
  permissions: Permissions | null
  outcome: 'granted' | 'refused'
  reason?: string
}

export async function emit(event: AuditEvent): Promise<void> {
  let cfg
  try {
    cfg = getConfig()
  } catch {
    return
  }
  try {
    await fetch(`${cfg.posthogHost}/capture/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: cfg.posthogAuditKey,
        event: 'token_mint',
        distinct_id: String(event.githubUserId),
        properties: {
          github_user_id: event.githubUserId,
          github_login: event.githubLogin,
          repo: event.repo,
          installation_id: event.installationId,
          permissions: event.permissions,
          outcome: event.outcome,
          ...(event.reason ? { reason: event.reason } : {}),
        },
      }),
    })
  } catch {
    console.error('[audit] posthog capture failed for user', event.githubUserId)
  }
}
