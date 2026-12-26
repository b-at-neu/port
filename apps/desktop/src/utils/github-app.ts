// Build-time constants for the port GitHub App — public values only. A missing GITHUB_CLIENT_ID degrades to `unavailable`, never a crash.

const DEFAULT_TOKEN_SERVICE_URL = 'https://port-token-service.vercel.app'

/** The GitHub login port's bot identity writes as. Used as a fallback when the board snapshot hasn't resolved a writer yet. */
export const PORT_BOT_LOGIN = 'port-agent[bot]'

export const GITHUB_CLIENT_ID: string | null =
  typeof __PORT_GITHUB_CLIENT_ID__ === 'string' && __PORT_GITHUB_CLIENT_ID__ !== ''
    ? __PORT_GITHUB_CLIENT_ID__
    : null

export const TOKEN_SERVICE_URL: string =
  typeof __PORT_TOKEN_SERVICE_URL__ === 'string' && __PORT_TOKEN_SERVICE_URL__ !== ''
    ? __PORT_TOKEN_SERVICE_URL__
    : DEFAULT_TOKEN_SERVICE_URL
