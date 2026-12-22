export interface ErrorBody {
  error: string
  install_url?: string
}

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

export function err(status: number, error: string, install_url?: string): Response {
  const body: ErrorBody = install_url ? { error, install_url } : { error }
  return json(status, body)
}
