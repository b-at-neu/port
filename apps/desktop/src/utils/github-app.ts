// Build-time constants for the port GitHub App — public values only.
// A missing or empty GITHUB_CLIENT_ID degrades to the `unavailable` sign-in
// state, never a crash. TOKEN_SERVICE_URL falls back to production when unset.

const DEFAULT_TOKEN_SERVICE_URL = 'https://port-token-service.vercel.app'

export const GITHUB_CLIENT_ID: string | null =
  typeof __PORT_GITHUB_CLIENT_ID__ === 'string' && __PORT_GITHUB_CLIENT_ID__ !== ''
    ? __PORT_GITHUB_CLIENT_ID__
    : null

export const TOKEN_SERVICE_URL: string =
  typeof __PORT_TOKEN_SERVICE_URL__ === 'string' && __PORT_TOKEN_SERVICE_URL__ !== ''
    ? __PORT_TOKEN_SERVICE_URL__
    : DEFAULT_TOKEN_SERVICE_URL
