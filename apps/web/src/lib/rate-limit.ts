export const TOKEN_LIMIT = 60
export const REFRESH_LIMIT = 20
export const WINDOW_MS = 60 * 60 * 1000

const tokenHistory = new Map<string | number, number[]>()
const refreshHistory = new Map<string, number[]>()

export function withinWindow(
  history: number[],
  now: number,
  limit: number,
  windowMs: number,
): boolean {
  const cutoff = now - windowMs
  const recent = history.filter((t) => t > cutoff)
  return recent.length < limit
}

export function checkTokenLimit(userId: number): boolean {
  const now = Date.now()
  const hist = tokenHistory.get(userId) ?? []
  if (!withinWindow(hist, now, TOKEN_LIMIT, WINDOW_MS)) return false
  const cutoff = now - WINDOW_MS
  const recent = hist.filter((t) => t > cutoff)
  tokenHistory.set(userId, [...recent, now])
  return true
}

export function checkRefreshLimit(refreshToken: string): boolean {
  // prefix only: avoids storing the full token in memory; key collisions are acceptable for a best-effort limiter
  const key = refreshToken.slice(0, 16)
  const now = Date.now()
  const hist = refreshHistory.get(key) ?? []
  if (!withinWindow(hist, now, REFRESH_LIMIT, WINDOW_MS)) return false
  const cutoff = now - WINDOW_MS
  const recent = hist.filter((t) => t > cutoff)
  refreshHistory.set(key, [...recent, now])
  return true
}
