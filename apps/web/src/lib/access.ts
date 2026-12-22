import type { RepoEntry } from '@/lib/github-user.ts'

export type DenyReason = 'not_accessible' | 'insufficient'

export type AccessResult = { ok: true } | { ok: false; reason: DenyReason }

export interface AccessParams {
  repos: RepoEntry[]
  owner: string
  name: string
}

export function decideAccess({ repos, owner, name }: AccessParams): AccessResult {
  const target = repos.find(
    (r) => r.name.toLowerCase() === `${owner}/${name}`.toLowerCase() || r.name.toLowerCase() === name.toLowerCase(),
  )
  if (!target) return { ok: false, reason: 'not_accessible' }
  if (!target.permissions.push) return { ok: false, reason: 'insufficient' }
  return { ok: true }
}
