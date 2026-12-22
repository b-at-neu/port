export const runtime = 'nodejs'

import { getUser } from '@/lib/github-user.ts'
import { installationRepos } from '@/lib/github-user.ts'
import { resolveInstallation, installUrl, mintToken } from '@/lib/github-app.ts'
import { decideAccess } from '@/lib/access.ts'
import { checkTokenLimit } from '@/lib/rate-limit.ts'
import { emit } from '@/lib/audit.ts'
import { json, err } from '@/lib/http.ts'
import { PERMISSIONS } from '@/lib/permissions.ts'

function parseRepo(raw: string): { owner: string; name: string } | null {
  const m = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(raw)
  if (!m) return null
  return { owner: m[1], name: m[2] }
}

export async function POST(request: Request): Promise<Response> {
  const auth = request.headers.get('authorization') ?? ''
  const userToken = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (!userToken) return err(400, 'missing Authorization header')

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return err(400, 'invalid JSON body')
  }
  const rawRepo = (body as Record<string, unknown>)['repo']
  if (typeof rawRepo !== 'string') return err(400, 'missing repo field')
  const parsed = parseRepo(rawRepo)
  if (!parsed) return err(400, 'repo must be owner/name')

  const { owner, name } = parsed
  const repo = `${owner}/${name}`

  let user
  try {
    user = await getUser(userToken)
  } catch (e) {
    const status = (e as { status?: number }).status
    if (status === 401) return err(401, 'invalid user token')
    return err(502, 'upstream error')
  }

  if (!checkTokenLimit(user.id)) {
    await emit({
      githubUserId: user.id,
      githubLogin: user.login,
      repo,
      installationId: null,
      permissions: null,
      outcome: 'refused',
      reason: 'rate_limited',
    })
    return err(429, 'rate limit exceeded')
  }

  let installation
  try {
    installation = await resolveInstallation(owner, name)
  } catch {
    return err(502, 'upstream error')
  }

  if (!installation) {
    let url: string
    try {
      url = await installUrl()
    } catch {
      url = ''
    }
    await emit({
      githubUserId: user.id,
      githubLogin: user.login,
      repo,
      installationId: null,
      permissions: null,
      outcome: 'refused',
      reason: 'not_installed',
    })
    return err(403, 'not_installed', url || undefined)
  }

  let repos
  try {
    repos = await installationRepos(userToken, installation.id)
  } catch {
    return err(502, 'upstream error')
  }

  const access = decideAccess({ repos, owner, name })
  if (!access.ok) {
    const error = access.reason === 'not_accessible' ? 'no_access' : 'insufficient_access'
    await emit({
      githubUserId: user.id,
      githubLogin: user.login,
      repo,
      installationId: installation.id,
      permissions: null,
      outcome: 'refused',
      reason: access.reason,
    })
    return err(403, error)
  }

  let minted
  try {
    minted = await mintToken(installation.id, name)
  } catch {
    return err(500, 'token mint failed')
  }

  await emit({
    githubUserId: user.id,
    githubLogin: user.login,
    repo,
    installationId: installation.id,
    permissions: PERMISSIONS,
    outcome: 'granted',
  })

  return json(200, { token: minted.token, expires_at: minted.expires_at })
}
