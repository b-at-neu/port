export const runtime = 'nodejs'

import { getConfig } from '@/lib/config.ts'
import { checkRefreshLimit } from '@/lib/rate-limit.ts'
import { json, err } from '@/lib/http.ts'

export async function POST(request: Request): Promise<Response> {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return err(400, 'invalid JSON body')
  }
  const refreshToken = (body as Record<string, unknown>)['refresh_token']
  if (typeof refreshToken !== 'string' || !refreshToken) return err(400, 'missing refresh_token')

  if (!checkRefreshLimit(refreshToken)) return err(429, 'rate limit exceeded')

  let cfg
  try {
    cfg = getConfig()
  } catch {
    return err(500, 'service misconfigured')
  }

  const params = new URLSearchParams({
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  })

  let res
  try {
    res = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    })
  } catch {
    return err(502, 'upstream error')
  }

  if (!res.ok) return err(502, 'upstream error')

  const data = (await res.json()) as Record<string, unknown>
  if (typeof data['error'] === 'string') {
    const status = data['error'] === 'bad_refresh_token' ? 401 : 400
    return err(status, 'refresh failed')
  }

  return json(200, {
    access_token: data['access_token'],
    refresh_token: data['refresh_token'],
    expires_in: data['expires_in'],
    refresh_token_expires_in: data['refresh_token_expires_in'],
    token_type: data['token_type'],
  })
}
