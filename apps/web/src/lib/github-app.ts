import { createSign } from 'node:crypto'
import { getConfig } from '@/lib/config.ts'
import { PERMISSIONS } from '@/lib/permissions.ts'

function base64url(buf: Buffer | string): string {
  const b = typeof buf === 'string' ? Buffer.from(buf) : buf
  return b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
}

export function buildAppJwt(): string {
  const cfg = getConfig()
  const now = Math.floor(Date.now() / 1000)
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const payload = base64url(JSON.stringify({ iat: now - 60, exp: now + 540, iss: cfg.appId }))
  const data = `${header}.${payload}`
  const sign = createSign('RSA-SHA256')
  sign.update(data)
  const sig = sign.sign(cfg.appPrivateKey.replace(/\\n/g, '\n'), 'base64')
  return `${data}.${base64url(Buffer.from(sig, 'base64'))}`
}

export async function resolveInstallation(
  owner: string,
  repo: string,
): Promise<{ id: number } | null> {
  const jwt = buildAppJwt()
  const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/installation`, {
    headers: { Authorization: `Bearer ${jwt}`, Accept: 'application/vnd.github+json' },
  })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`installation lookup failed: ${res.status}`)
  const data = (await res.json()) as { id: number }
  return { id: data.id }
}

export async function installUrl(): Promise<string> {
  const jwt = buildAppJwt()
  const res = await fetch('https://api.github.com/app', {
    headers: { Authorization: `Bearer ${jwt}`, Accept: 'application/vnd.github+json' },
  })
  if (!res.ok) throw new Error(`app metadata fetch failed: ${res.status}`)
  const data = (await res.json()) as { slug: string }
  return `https://github.com/apps/${data.slug}/installations/new`
}

export async function mintToken(
  installationId: number,
  repo: string,
): Promise<{ token: string; expires_at: string }> {
  const jwt = buildAppJwt()
  const res = await fetch(
    `https://api.github.com/app/installations/${installationId}/access_tokens`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${jwt}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ repositories: [repo], permissions: PERMISSIONS }),
    },
  )
  if (!res.ok) throw new Error(`token mint failed: ${res.status}`)
  const data = (await res.json()) as { token: string; expires_at: string }
  return { token: data.token, expires_at: data.expires_at }
}
